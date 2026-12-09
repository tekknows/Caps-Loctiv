create or replace function public.validate_device_employee(
  p_device_id text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  employee_record uuid;
  device_record uuid;
  authorization_state text;
  assigned_employee uuid;
begin
  select id, authorization_status::text
  into device_record, authorization_state
  from public.devices
  where device_id = trim(p_device_id);

  if device_record is null then
    return jsonb_build_object('authorized', false, 'reason', 'device_not_registered');
  end if;
  if authorization_state <> 'approved' then
    return jsonb_build_object('authorized', false, 'reason', 'device_not_approved');
  end if;

  employee_record := public.current_employee_id();
  select employee_id into assigned_employee
  from public.employee_device_assignments
  where device_id = device_record and status = 'active';

  if employee_record is null then
    return jsonb_build_object('authorized', false, 'reason', 'employee_not_found');
  end if;
  if assigned_employee is null or assigned_employee <> employee_record then
    return jsonb_build_object('authorized', false, 'reason', 'assignment_mismatch');
  end if;

  return jsonb_build_object(
    'authorized', true,
    'employee_id', employee_record,
    'device_id', device_record
  );
end;
$$;

revoke execute on function public.validate_device_employee(text) from public;
grant execute on function public.validate_device_employee(text) to authenticated;

create or replace function public.clock_in(
  p_device_id text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  validation jsonb;
  employee_record uuid;
  device_record uuid;
  existing_session uuid;
  schedule_record uuid;
  rule_record uuid;
begin
  validation := public.validate_device_employee(p_device_id);
  if coalesce((validation->>'authorized')::boolean, false) = false then
    raise exception 'Device and employee are not authorized';
  end if;

  employee_record := (validation->>'employee_id')::uuid;
  device_record := (validation->>'device_id')::uuid;

  select id into existing_session
  from public.work_sessions
  where employee_id = employee_record
    and status in ('working', 'lunch', 'overtime', 'extended', 'scheduled')
  limit 1;
  if existing_session is not null then
    raise exception 'An active work session already exists';
  end if;

  select id into schedule_record
  from public.schedules
  where employee_id = employee_record
    and status = 'active'
  order by updated_at desc
  limit 1;
  if schedule_record is null then
    raise exception 'No active assigned schedule';
  end if;

  select r.id into rule_record
  from public.daily_schedule_rules r
  where r.schedule_id = schedule_record
    and r.weekday = extract(dow from now())::smallint
    and r.enabled
    and r.start_time is not null
    and r.end_time is not null
    and (
      (r.overnight = false and (now()::time >= r.start_time - interval '15 minutes')
        and (now()::time <= r.end_time))
      or (r.overnight = true)
    );
  if rule_record is null then
    raise exception 'Clock-in is outside the permitted schedule window';
  end if;

  insert into public.work_sessions(
    employee_id, device_id, schedule_id, status, clock_in_at, last_heartbeat_at
  ) values(
    employee_record, device_record, schedule_record, 'working', now(), now()
  ) returning id into existing_session;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id)
  values(auth.uid(), 'session.clock_in', 'work_session', existing_session::text);

  return existing_session;
end;
$$;

revoke execute on function public.clock_in(text) from public;
grant execute on function public.clock_in(text) to authenticated;

create or replace function public.clock_out(
  p_session_id uuid
) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.work_sessions
    where id = p_session_id
      and employee_id = public.current_employee_id()
  ) then raise exception 'Forbidden'; end if;

  update public.work_sessions
  set status = 'clocked_out',
      clock_out_at = now(),
      updated_at = now()
  where id = p_session_id
    and status in ('working', 'lunch', 'overtime', 'extended');

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id)
  values(auth.uid(), 'session.clock_out', 'work_session', p_session_id::text);
end;
$$;

revoke execute on function public.clock_out(uuid) from public;
grant execute on function public.clock_out(uuid) to authenticated;

create or replace function public.record_heartbeat(
  p_session_id uuid,
  p_device_id text,
  p_metadata jsonb default '{}'::jsonb
) returns void language plpgsql security definer set search_path = public as $$
declare
  employee_record uuid;
  device_record uuid;
begin
  employee_record := public.current_employee_id();
  select id into device_record
  from public.devices
  where device_id = trim(p_device_id) and authorization_status = 'approved';

  if employee_record is null or device_record is null then
    raise exception 'Unauthorized heartbeat';
  end if;

  if not exists (
    select 1 from public.work_sessions
    where id = p_session_id
      and employee_id = employee_record
      and device_id = device_record
  ) then raise exception 'Session mismatch'; end if;

  update public.work_sessions
  set last_heartbeat_at = now(), updated_at = now()
  where id = p_session_id;

  insert into public.heartbeat_logs(
    employee_id, device_id, session_id, metadata
  ) values(employee_record, device_record, p_session_id, p_metadata);
end;
$$;

revoke execute on function public.record_heartbeat(uuid, text, jsonb) from public;
grant execute on function public.record_heartbeat(uuid, text, jsonb) to authenticated;

create or replace function public.record_usage(
  p_device_id text,
  p_domain text,
  p_duration_seconds integer,
  p_blocked boolean,
  p_idempotency_key text
) returns bigint language plpgsql security definer set search_path = public as $$
declare
  employee_record uuid;
  device_record uuid;
  usage_id bigint;
begin
  employee_record := public.current_employee_id();
  select id into device_record
  from public.devices
  where device_id = trim(p_device_id) and authorization_status = 'approved';

  if employee_record is null or device_record is null then
    raise exception 'Unauthorized usage record';
  end if;

  insert into public.website_usage_logs(
    employee_id, device_id, domain, normalized_domain,
    duration_seconds, blocked, idempotency_key
  ) values(
    employee_record, device_record, trim(p_domain),
    public.normalized_domain(p_domain),
    greatest(coalesce(p_duration_seconds, 0), 0),
    coalesce(p_blocked, false), p_idempotency_key
  )
  on conflict (device_id, idempotency_key) do nothing
  returning id into usage_id;

  return usage_id;
end;
$$;

revoke execute on function public.record_usage(text, text, integer, boolean, text) from public;
grant execute on function public.record_usage(text, text, integer, boolean, text) to authenticated;
