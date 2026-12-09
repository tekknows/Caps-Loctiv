create index if not exists device_registration_request_retention_idx
  on public.device_approval_requests(status, resolved_at, created_at);

do $drop_revoked_assignment_fk$
declare
  fk_name text;
begin
  select conname
  into fk_name
  from pg_constraint
  where conrelid = 'public.revoked_employee_sessions'::regclass
    and confrelid = 'public.employee_device_assignments'::regclass
    and contype = 'f'
  limit 1;
  if fk_name is not null then
    execute format('alter table public.revoked_employee_sessions drop constraint %I', fk_name);
  end if;
end;
$drop_revoked_assignment_fk$;

create or replace function public.execute_retention()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ticket_days integer := 0;
  assignment_days integer := 0;
  registration_request_days integer := 0;
  audit_days integer := 0;
  removed_tickets bigint := 0;
  removed_assignments bigint := 0;
  removed_registration_requests bigint := 0;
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
  into registration_request_days
  from public.system_settings
  where key = 'device_registration_request_retention';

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
    update public.device_approval_requests request
    set assignment_id = null
    where request.assignment_id in (
      select id
      from public.employee_device_assignments
      where status::text in ('ended', 'terminated', 'rejected')
        and coalesce(ended_at, assigned_at) < now() - make_interval(days => assignment_days)
    );
    update public.device_platform_history history
    set assignment_id = null
    where history.assignment_id in (
      select id
      from public.employee_device_assignments
      where status::text in ('ended', 'terminated', 'rejected')
        and coalesce(ended_at, assigned_at) < now() - make_interval(days => assignment_days)
    );
    update public.device_auth_challenges challenge
    set assignment_id = null
    where challenge.assignment_id in (
      select id
      from public.employee_device_assignments
      where status::text in ('ended', 'terminated', 'rejected')
        and coalesce(ended_at, assigned_at) < now() - make_interval(days => assignment_days)
    );

    with removed as (
      delete from public.employee_device_assignments
      where status::text in ('ended', 'terminated', 'rejected')
        and coalesce(ended_at, assigned_at) < now() - make_interval(days => assignment_days)
      returning id, status::text as assignment_status, employee_id, device_id, assigned_at, ended_at
    )
    insert into public.audit_logs(
      actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
      module, description, record_id, old_values, new_values, search_text,
      status, metadata
    )
    select
      null,
      'system',
      'System',
      'DELETE',
      'assignment',
      removed.id::text,
      'Device Assignment',
      format(
        'Automatically deleted expired assignment history after %s day%s',
        assignment_days,
        case when assignment_days = 1 then '' else 's' end
      ),
      removed.id::text,
      jsonb_build_object(
        'assignment_status', removed.assignment_status,
        'employee_id', removed.employee_id,
        'device_id', removed.device_id,
        'assigned_at', removed.assigned_at,
        'ended_at', removed.ended_at
      ),
      jsonb_build_object(
        'deleted', true,
        'reason', 'assignment_history_retention',
        'retention_days', assignment_days
      ),
      lower(concat_ws(
        ' ',
        'System',
        'system',
        'DELETE',
        'Device Assignment',
        removed.id,
        removed.employee_id,
        removed.device_id,
        'assignment history retention'
      )),
      'success',
      jsonb_build_object(
        'retention_days', assignment_days,
        'assigned_at', removed.assigned_at,
        'ended_at', removed.ended_at
      )
    from removed;
    get diagnostics removed_assignments = row_count;
  end if;

  if registration_request_days > 0 then
    with removed as (
      delete from public.device_approval_requests
      where status in ('rejected', 'terminated', 'revoked')
        and coalesce(resolved_at, rejected_at, created_at)
          < now() - make_interval(days => registration_request_days)
      returning id, status, employee_id, device_record_id, assignment_id,
        created_at, submitted_at, resolved_at, rejected_at
    )
    insert into public.audit_logs(
      actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
      module, description, record_id, old_values, new_values, search_text,
      status, metadata
    )
    select
      null,
      'system',
      'System',
      'DELETE',
      'device_approval_request',
      removed.id::text,
      'Device Registration Requests',
      format(
        'Automatically deleted resolved device registration request after %s day%s',
        registration_request_days,
        case when registration_request_days = 1 then '' else 's' end
      ),
      removed.id::text,
      jsonb_build_object(
        'request_status', removed.status,
        'employee_id', removed.employee_id,
        'device_record_id', removed.device_record_id,
        'assignment_id', removed.assignment_id,
        'created_at', removed.created_at,
        'submitted_at', removed.submitted_at,
        'resolved_at', removed.resolved_at,
        'rejected_at', removed.rejected_at
      ),
      jsonb_build_object(
        'deleted', true,
        'reason', 'device_registration_request_retention',
        'retention_days', registration_request_days
      ),
      lower(concat_ws(
        ' ',
        'System',
        'system',
        'DELETE',
        'Device Registration Requests',
        removed.id,
        removed.employee_id,
        removed.device_record_id,
        'device registration request retention'
      )),
      'success',
      jsonb_build_object(
        'retention_days', registration_request_days,
        'created_at', removed.created_at,
        'resolved_at', removed.resolved_at
      )
    from removed;
    get diagnostics removed_registration_requests = row_count;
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
    removed_tickets + removed_assignments + removed_registration_requests + removed_audit_logs,
    jsonb_build_object(
      'tickets', removed_tickets,
      'assignment_history', removed_assignments,
      'device_registration_requests', removed_registration_requests,
      'audit_logs', removed_audit_logs,
      'ticket_retention_days', ticket_days,
      'assignment_history_retention_days', assignment_days,
      'device_registration_request_retention_days', registration_request_days,
      'audit_trail_retention_days', audit_days
    )
  );

  return jsonb_build_object(
    'tickets', removed_tickets,
    'assignment_history', removed_assignments,
    'device_registration_requests', removed_registration_requests,
    'audit_logs', removed_audit_logs
  );
end;
$$;
