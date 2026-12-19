alter table public.employee_device_assignments
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.set_employee_assignment_retention_timestamps()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if new.status::text in ('ended', 'terminated', 'rejected') then
      new.ended_at := coalesce(new.ended_at, now());
    end if;
  elsif old.status::text is distinct from new.status::text then
    if new.status::text in ('ended', 'terminated', 'rejected') then
      new.ended_at := now();
    else
      new.ended_at := null;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists employee_device_assignments_retention_timestamps
  on public.employee_device_assignments;
create trigger employee_device_assignments_retention_timestamps
  before insert or update on public.employee_device_assignments
  for each row execute function public.set_employee_assignment_retention_timestamps();

update public.employee_device_assignments
set ended_at = now()
where status::text in ('ended', 'terminated', 'rejected')
  and ended_at is null;

create index if not exists employee_device_assignments_retention_recent_idx
  on public.employee_device_assignments(status, ended_at, updated_at);

create or replace function public.validate_retention_days_setting()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  days_value text;
begin
  if new.key not in (
    'ticket_retention',
    'assignment_history_retention',
    'device_assignment_retention',
    'device_registration_request_retention',
    'audit_trail_retention'
  ) then
    return new;
  end if;

  if jsonb_typeof(new.value->'days') is distinct from 'number' then
    raise exception 'Retention days must be a non-negative whole number.';
  end if;
  days_value := new.value->>'days';
  if days_value !~ '^[0-9]+$' or days_value::numeric > 2000000 then
    raise exception 'Retention days must be a non-negative whole number within the supported range.';
  end if;
  return new;
end;
$$;

drop trigger if exists system_settings_validate_retention_days
  on public.system_settings;
create trigger system_settings_validate_retention_days
  before insert or update of key, value on public.system_settings
  for each row execute function public.validate_retention_days_setting();

create or replace function public.execute_retention_without_notifications()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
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
  ticket_details jsonb := '[]'::jsonb;
  assignment_details jsonb := '[]'::jsonb;
  registration_details jsonb := '[]'::jsonb;
  audit_details jsonb := '[]'::jsonb;
  assignment_row jsonb;
begin
  if auth.uid() is not null and not public.is_administrator() then
    raise exception 'Forbidden';
  end if;

  select coalesce((
    select greatest(0, coalesce((value->>'days')::integer, 0))
    from public.system_settings
    where key = 'ticket_retention'
  ), 0)
  into ticket_days;

  select coalesce(
    (
      select greatest(0, coalesce((value->>'days')::integer, 0))
      from public.system_settings
      where key = 'assignment_history_retention'
    ),
    (
      select greatest(0, coalesce((value->>'days')::integer, 0))
      from public.system_settings
      where key = 'device_assignment_retention'
    ),
    0
  )
  into assignment_days;

  select coalesce((
    select greatest(0, coalesce((value->>'days')::integer, 0))
    from public.system_settings
    where key = 'device_registration_request_retention'
  ), 0)
  into registration_request_days;

  select coalesce((
    select greatest(0, coalesce((value->>'days')::integer, 0))
    from public.system_settings
    where key = 'audit_trail_retention'
  ), 0)
  into audit_days;

  if ticket_days > 0 then
    for attachment_path in
      select attachment.storage_path
      from public.ticket_attachments attachment
      join public.tickets ticket on ticket.id = attachment.ticket_id
      where ticket.status in ('resolved', 'closed')
        and ticket.created_at < now() - interval '2 hours'
        and ticket.updated_at < now() - interval '2 hours'
        and coalesce(ticket.final_status_at, ticket.updated_at)
          < now() - make_interval(days => ticket_days)
    loop
      delete from storage.objects
      where bucket_id = 'ticket-attachments'
        and name = attachment_path;
    end loop;

    with candidates as materialized (
      select ticket.id, ticket.ticket_number, ticket.subject,
        ticket.employee_id, employee.employee_number, profile.full_name
      from public.tickets ticket
      join public.employees employee on employee.id = ticket.employee_id
      left join public.profiles profile on profile.id = employee.profile_id
      where ticket.status in ('resolved', 'closed')
        and ticket.created_at < now() - interval '2 hours'
        and ticket.updated_at < now() - interval '2 hours'
        and coalesce(ticket.final_status_at, ticket.updated_at)
          < now() - make_interval(days => ticket_days)
    ), removed as (
      delete from public.tickets ticket
      using candidates
      where ticket.id = candidates.id
      returning ticket.id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'record_id', candidates.id,
      'record_name', coalesce(
        'Ticket #' || candidates.ticket_number::text,
        nullif(candidates.subject, ''),
        candidates.id::text
      ),
      'employee_id', candidates.employee_id,
      'employee_name', candidates.full_name,
      'employee_number', candidates.employee_number,
      'result', 'success'
    ) order by candidates.ticket_number, candidates.id), '[]'::jsonb)
    into ticket_details
    from candidates
    join removed on removed.id = candidates.id;
    removed_tickets := jsonb_array_length(ticket_details);
  end if;

  if assignment_days > 0 then
    update public.device_approval_requests request
    set assignment_id = null
    where request.assignment_id in (
      select id
      from public.employee_device_assignments
      where status::text in ('ended', 'terminated', 'rejected')
        and assigned_at < now() - interval '2 hours'
        and updated_at < now() - interval '2 hours'
        and coalesce(ended_at, assigned_at) < now() - interval '2 hours'
        and coalesce(ended_at, assigned_at) < now() - make_interval(days => assignment_days)
    );
    update public.device_platform_history history
    set assignment_id = null
    where history.assignment_id in (
      select id
      from public.employee_device_assignments
      where status::text in ('ended', 'terminated', 'rejected')
        and assigned_at < now() - interval '2 hours'
        and updated_at < now() - interval '2 hours'
        and coalesce(ended_at, assigned_at) < now() - interval '2 hours'
        and coalesce(ended_at, assigned_at) < now() - make_interval(days => assignment_days)
    );
    update public.device_auth_challenges challenge
    set assignment_id = null
    where challenge.assignment_id in (
      select id
      from public.employee_device_assignments
      where status::text in ('ended', 'terminated', 'rejected')
        and assigned_at < now() - interval '2 hours'
        and updated_at < now() - interval '2 hours'
        and coalesce(ended_at, assigned_at) < now() - interval '2 hours'
        and coalesce(ended_at, assigned_at) < now() - make_interval(days => assignment_days)
    );

    with candidates as materialized (
      select assignment.id, assignment.status::text as assignment_status,
        assignment.employee_id, employee.employee_number, profile.full_name,
        assignment.device_id, device.name as device_name,
        coalesce(device.asset_id, device.device_id, device.id::text) as device_identifier,
        assignment.assigned_at, assignment.ended_at
      from public.employee_device_assignments assignment
      join public.employees employee on employee.id = assignment.employee_id
      left join public.profiles profile on profile.id = employee.profile_id
      join public.devices device on device.id = assignment.device_id
      where assignment.status::text in ('ended', 'terminated', 'rejected')
        and assignment.assigned_at < now() - interval '2 hours'
        and assignment.updated_at < now() - interval '2 hours'
        and coalesce(assignment.ended_at, assignment.assigned_at) < now() - interval '2 hours'
        and coalesce(assignment.ended_at, assignment.assigned_at)
          < now() - make_interval(days => assignment_days)
    ), removed as (
      delete from public.employee_device_assignments assignment
      using candidates
      where assignment.id = candidates.id
      returning assignment.id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'record_id', candidates.id,
      'record_name', coalesce(candidates.employee_number, candidates.id::text)
        || ' - ' || coalesce(candidates.device_name, candidates.device_identifier),
      'employee_id', candidates.employee_id,
      'employee_name', candidates.full_name,
      'employee_number', candidates.employee_number,
      'device_id', candidates.device_id,
      'device_name', candidates.device_name,
      'device_identifier', candidates.device_identifier,
      'assignment_status', candidates.assignment_status,
      'assigned_at', candidates.assigned_at,
      'ended_at', candidates.ended_at,
      'result', 'success'
    ) order by candidates.ended_at nulls first, candidates.id), '[]'::jsonb)
    into assignment_details
    from candidates
    join removed on removed.id = candidates.id;
    removed_assignments := jsonb_array_length(assignment_details);

    for assignment_row in
      select value from jsonb_array_elements(assignment_details)
    loop
      insert into public.audit_logs(
        actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
        module, description, record_id, old_values, new_values, search_text,
        status, metadata
      )
      values(
        null,
        'system',
        'System',
        'DELETE',
        'assignment',
        assignment_row->>'record_id',
        'Device Assignment',
        format(
          'Automatically deleted expired assignment history after %s day%s',
          assignment_days,
          case when assignment_days = 1 then '' else 's' end
        ),
        assignment_row->>'record_id',
        jsonb_build_object(
          'assignment_status', assignment_row->>'assignment_status',
          'employee_id', assignment_row->>'employee_id',
          'device_id', assignment_row->>'device_id',
          'assigned_at', assignment_row->>'assigned_at',
          'ended_at', assignment_row->>'ended_at'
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
          assignment_row->>'record_id',
          assignment_row->>'employee_id',
          assignment_row->>'device_id',
          'assignment history retention'
        )),
        'success',
        jsonb_build_object(
          'retention_days', assignment_days,
          'assigned_at', assignment_row->>'assigned_at',
          'ended_at', assignment_row->>'ended_at'
        )
      );
    end loop;
  end if;

  if registration_request_days > 0 then
    with candidates as materialized (
      select request.id, request.status, request.employee_id,
        employee.employee_number, profile.full_name,
        request.device_record_id, device.name as device_name,
        coalesce(device.asset_id, device.device_id, device.id::text) as device_identifier,
        request.assignment_id, request.created_at, request.submitted_at,
        request.resolved_at, request.rejected_at
      from public.device_approval_requests request
      left join public.employees employee on employee.id = request.employee_id
      left join public.profiles profile on profile.id = employee.profile_id
      left join public.devices device on device.id = request.device_record_id
      where request.status in ('rejected', 'terminated', 'revoked')
        and request.created_at < now() - interval '2 hours'
        and coalesce(request.resolved_at, request.rejected_at, request.created_at) < now() - interval '2 hours'
        and coalesce(request.resolved_at, request.rejected_at, request.created_at)
          < now() - make_interval(days => registration_request_days)
    ), removed as (
      delete from public.device_approval_requests request
      using candidates
      where request.id = candidates.id
      returning request.id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'record_id', candidates.id,
      'record_name', coalesce(
        candidates.employee_number || ' - ' || candidates.device_name,
        candidates.employee_number,
        candidates.device_identifier,
        candidates.id::text
      ),
      'employee_id', candidates.employee_id,
      'employee_name', candidates.full_name,
      'employee_number', candidates.employee_number,
      'device_id', candidates.device_record_id,
      'device_name', candidates.device_name,
      'device_identifier', candidates.device_identifier,
      'request_status', candidates.status,
      'assignment_id', candidates.assignment_id,
      'created_at', candidates.created_at,
      'resolved_at', candidates.resolved_at,
      'result', 'success'
    ) order by candidates.resolved_at nulls first, candidates.id), '[]'::jsonb)
    into registration_details
    from candidates
    join removed on removed.id = candidates.id;
    removed_registration_requests := jsonb_array_length(registration_details);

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
      item->>'record_id',
      'Device Registration Requests',
      format(
        'Automatically deleted resolved device registration request after %s day%s',
        registration_request_days,
        case when registration_request_days = 1 then '' else 's' end
      ),
      item->>'record_id',
      jsonb_build_object(
        'request_status', item->>'request_status',
        'employee_id', item->>'employee_id',
        'device_record_id', item->>'device_id',
        'assignment_id', item->>'assignment_id',
        'created_at', item->>'created_at',
        'resolved_at', item->>'resolved_at'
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
        item->>'record_id',
        item->>'employee_id',
        item->>'device_id',
        'device registration request retention'
      )),
      'success',
      jsonb_build_object(
        'retention_days', registration_request_days,
        'created_at', item->>'created_at',
        'resolved_at', item->>'resolved_at'
      )
    from jsonb_array_elements(registration_details) item;
  end if;

  if audit_days > 0 then
    with removed as (
      delete from public.audit_logs
      where created_at < now() - interval '2 hours'
        and created_at < now() - make_interval(days => audit_days)
      returning id, action, actor_name, actor_role, module, description,
        record_id, entity_type, entity_id, created_at
    )
    select
      count(*),
      coalesce(jsonb_agg(jsonb_build_object(
        'record_id', coalesce(removed.record_id, removed.entity_id, removed.id::text),
        'record_name', coalesce(
          nullif(concat_ws(' · ', nullif(removed.action, ''), nullif(removed.module, '')), ''),
          nullif(removed.action, ''),
          removed.id::text
        ),
        'actor_name', removed.actor_name,
        'actor_role', removed.actor_role,
        'module', removed.module,
        'action', removed.action,
        'created_at', removed.created_at,
        'result', 'success'
      ) order by removed.created_at, removed.id), '[]'::jsonb)
    into removed_audit_logs, audit_details
    from removed;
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
      'audit_trail_retention_days', audit_days,
      'ticket_details', ticket_details,
      'assignment_history_details', assignment_details,
      'device_registration_request_details', registration_details,
      'audit_record_details', audit_details
    )
  );

  return jsonb_build_object(
    'tickets', removed_tickets,
    'assignment_history', removed_assignments,
    'device_registration_requests', removed_registration_requests,
    'audit_logs', removed_audit_logs,
    'ticket_details', ticket_details,
    'assignment_history_details', assignment_details,
    'device_registration_request_details', registration_details,
    'audit_record_details', audit_details
  );
end;
$$;
