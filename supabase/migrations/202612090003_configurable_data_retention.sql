alter table public.tickets
  add column if not exists final_status_at timestamptz;

create or replace function public.update_ticket_final_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status in ('resolved', 'closed') then
    if tg_op = 'INSERT'
      or old.status not in ('resolved', 'closed')
      or new.status is distinct from old.status then
      new.final_status_at := now();
    elsif new.final_status_at is null then
      new.final_status_at := coalesce(old.updated_at, now());
    end if;
  else
    new.final_status_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists update_ticket_final_status on public.tickets;
create trigger update_ticket_final_status
  before insert or update of status on public.tickets
  for each row execute function public.update_ticket_final_status();

update public.tickets
set final_status_at = coalesce(updated_at, created_at)
where status in ('resolved', 'closed')
  and final_status_at is null;

create index if not exists tickets_retention_idx
  on public.tickets(status, final_status_at);

create index if not exists employee_device_assignments_retention_idx
  on public.employee_device_assignments(status, ended_at);

create or replace function public.execute_retention()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ticket_days integer := 0;
  assignment_days integer := 0;
  audit_days integer := 0;
  removed_tickets bigint := 0;
  removed_assignments bigint := 0;
  removed_audit_logs bigint := 0;
  attachment_path text;
begin
  if auth.uid() is not null and not public.is_administrator() then
    raise exception 'Forbidden';
  end if;

  select greatest(0, coalesce((value->>'days')::integer, 0))
  into ticket_days
  from public.system_settings
  where key = 'ticket_retention';

  select greatest(0, coalesce((value->>'days')::integer, 0))
  into assignment_days
  from public.system_settings
  where key = 'assignment_history_retention';
  if assignment_days = 0 then
    select greatest(0, coalesce((value->>'days')::integer, 0))
    into assignment_days
    from public.system_settings
    where key = 'device_assignment_retention';
  end if;

  select greatest(0, coalesce((value->>'days')::integer, 0))
  into audit_days
  from public.system_settings
  where key = 'audit_trail_retention';

  if ticket_days > 0 then
    for attachment_path in
      select ta.storage_path
      from public.ticket_attachments ta
      join public.tickets t on t.id = ta.ticket_id
      where t.status in ('resolved', 'closed')
        and coalesce(t.final_status_at, t.updated_at) < now() - make_interval(days => ticket_days)
    loop
      delete from storage.objects
      where bucket_id = 'ticket-attachments'
        and name = attachment_path;
    end loop;

    with removed as (
      delete from public.tickets t
      where t.status in ('resolved', 'closed')
        and coalesce(t.final_status_at, t.updated_at) < now() - make_interval(days => ticket_days)
      returning 1
    )
    select count(*) into removed_tickets from removed;
  end if;

  if assignment_days > 0 then
    with removed as (
      delete from public.employee_device_assignments
      where status::text in ('ended', 'terminated', 'rejected')
        and coalesce(ended_at, assigned_at) < now() - make_interval(days => assignment_days)
      returning 1
    )
    select count(*) into removed_assignments from removed;
  end if;

  if audit_days > 0 then
    with removed as (
      delete from public.audit_logs
      where created_at < now() - make_interval(days => audit_days)
      returning 1
    )
    select count(*) into removed_audit_logs from removed;
  end if;

  insert into public.retention_logs(entity_type, records_removed, details)
  values(
    'mixed',
    removed_tickets + removed_assignments + removed_audit_logs,
    jsonb_build_object(
      'tickets', removed_tickets,
      'assignment_history', removed_assignments,
      'audit_logs', removed_audit_logs,
      'ticket_retention_days', ticket_days,
      'assignment_history_retention_days', assignment_days,
      'audit_trail_retention_days', audit_days
    )
  );

  return jsonb_build_object(
    'tickets', removed_tickets,
    'assignment_history', removed_assignments,
    'audit_logs', removed_audit_logs
  );
end;
$$;

revoke execute on function public.execute_retention() from public, anon;
grant execute on function public.execute_retention() to authenticated;

create extension if not exists pg_cron;

do $$
declare
  retention_job_id bigint;
begin
  if to_regnamespace('cron') is not null then
    for retention_job_id in
      select jobid from cron.job where jobname = 'loctiv-data-retention'
    loop
      perform cron.unschedule(retention_job_id);
    end loop;
    perform cron.schedule(
      'loctiv-data-retention',
      '*/30 * * * *',
      'select public.execute_retention();'
    );
  end if;
end;
$$;
