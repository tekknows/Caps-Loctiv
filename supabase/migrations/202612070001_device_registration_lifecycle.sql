alter table public.devices
  add column if not exists asset_id text unique,
  add column if not exists brand text,
  add column if not exists specifications text,
  add column if not exists availability text not null default 'available',
  add column if not exists device_credential_hash text;

alter table public.device_approval_requests
  alter column device_id drop not null;

alter table public.device_approval_requests
  add column if not exists registration_code text unique,
  add column if not exists credential_hash text,
  add column if not exists device_info jsonb not null default '{}'::jsonb,
  add column if not exists employee_id uuid references public.employees(id),
  add column if not exists device_record_id uuid references public.devices(id),
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references public.profiles(id),
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references public.profiles(id),
  add column if not exists rejected_at timestamptz,
  add column if not exists rejected_by uuid references public.profiles(id),
  add column if not exists rejection_reason text;

revoke execute on function public.submit_device_approval_request(text, text) from public, anon, authenticated;
revoke execute on function public.approve_device(uuid, text) from public, anon, authenticated;

update public.devices d
set availability = case when exists (
  select 1 from public.employee_device_assignments a
  where a.device_id = d.id and a.status = 'active'
) then 'assigned' else 'available' end;

alter table public.devices
  drop constraint if exists devices_availability_check;
alter table public.devices
  add constraint devices_availability_check check (availability in ('available', 'assigned', 'maintenance'));

create unique index if not exists device_registration_credential_hash_idx
  on public.device_approval_requests(credential_hash)
  where credential_hash is not null;

create or replace function public.create_device_registration_request(
  p_device_credential text,
  p_device_info jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  request_row public.device_approval_requests%rowtype;
  new_code text;
  credential_digest text;
begin
  if p_device_credential is null or p_device_credential !~ '^[A-Za-z0-9+/]{43}=$'
    or octet_length(decode(p_device_credential, 'base64')) <> 32 then
    raise exception 'Invalid device credential';
  end if;
  credential_digest := encode(digest(decode(p_device_credential, 'base64'), 'sha256'), 'hex');
  if jsonb_typeof(coalesce(p_device_info, '{}'::jsonb)) <> 'object'
    or octet_length(coalesce(p_device_info, '{}'::jsonb)::text) > 2048 then
    raise exception 'Invalid device information';
  end if;

  select * into request_row
  from public.device_approval_requests
  where credential_hash = credential_digest
  for update;
  if found then
    if request_row.status <> 'pending_verification' then
      return jsonb_build_object('registration_code', request_row.registration_code, 'status', request_row.status);
    end if;
    return jsonb_build_object('registration_code', request_row.registration_code, 'status', request_row.status);
  end if;

  loop
    new_code := 'REG-' || upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 4))
      || '-' || upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 4));
    exit when not exists (
      select 1 from public.device_approval_requests where registration_code = new_code
    );
  end loop;

  insert into public.device_approval_requests(
    device_id, registration_code, credential_hash, device_info, status
  ) values (
    null, new_code, credential_digest,
    coalesce(p_device_info, '{}'::jsonb), 'generated'
  ) returning * into request_row;

  return jsonb_build_object('registration_code', new_code, 'status', request_row.status);
end;
$$;

revoke execute on function public.create_device_registration_request(text, jsonb) from public;
grant execute on function public.create_device_registration_request(text, jsonb) to anon, authenticated;

create or replace function public.submit_device_registration_request(
  p_device_credential text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  request_row public.device_approval_requests%rowtype;
  credential_digest text;
begin
  if p_device_credential is null or p_device_credential !~ '^[A-Za-z0-9+/]{43}=$'
    or octet_length(decode(p_device_credential, 'base64')) <> 32 then
    raise exception 'Invalid device credential';
  end if;
  credential_digest := encode(digest(decode(p_device_credential, 'base64'), 'sha256'), 'hex');
  select * into request_row from public.device_approval_requests
  where credential_hash = credential_digest for update;
  if not found then raise exception 'Generate a registration code before submitting'; end if;
  if request_row.status = 'pending_verification' then
    return jsonb_build_object('registration_code', request_row.registration_code, 'status', request_row.status);
  end if;
  if request_row.status <> 'generated' then
    raise exception 'This registration code cannot be submitted again';
  end if;

  update public.device_approval_requests
  set status = 'pending_verification'
  where id = request_row.id;

  insert into public.notifications(recipient_profile_id, type, title, body, payload)
  select p.id, 'device_registration_request', 'Device registration request',
    'A new device is waiting for verification.',
    jsonb_build_object('request_id', request_row.id, 'registration_code', request_row.registration_code)
  from public.profiles p
  where p.role = 'administrator' and p.is_active;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(null, 'device.registration_submitted', 'device_approval_request', request_row.id::text,
    jsonb_build_object('registration_code', request_row.registration_code));

  return jsonb_build_object('registration_code', request_row.registration_code, 'status', 'pending_verification');
end;
$$;

revoke execute on function public.submit_device_registration_request(text) from public;
grant execute on function public.submit_device_registration_request(text) to anon, authenticated;

create or replace function public.get_device_registration_status(
  p_device_credential text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  request_row public.device_approval_requests%rowtype;
  assigned_device_id text;
  assigned_asset_id text;
  assigned_model text;
  credential_digest text;
begin
  if p_device_credential is null or p_device_credential !~ '^[A-Za-z0-9+/]{43}=$'
    or octet_length(decode(p_device_credential, 'base64')) <> 32 then
    raise exception 'Invalid device credential';
  end if;
  credential_digest := encode(digest(decode(p_device_credential, 'base64'), 'sha256'), 'hex');

  select * into request_row
  from public.device_approval_requests
  where credential_hash = credential_digest
  order by created_at desc
  limit 1;

  if not found then
    return jsonb_build_object('status', 'unregistered');
  end if;

  if request_row.status = 'active' then
    select d.device_id, d.asset_id, d.model
    into assigned_device_id, assigned_asset_id, assigned_model
    from public.devices d
    join public.employee_device_assignments a on a.device_id = d.id
      and a.status = 'active' and a.employee_id = request_row.employee_id
    where d.id = request_row.device_record_id
      and d.authorization_status = 'approved'
      and d.device_credential_hash = credential_digest;
    if assigned_device_id is null then
      return jsonb_build_object('status', 'terminated');
    end if;
  end if;

  return jsonb_build_object(
    'registration_code', request_row.registration_code,
    'status', request_row.status,
    'device_id', assigned_device_id,
    'asset_id', assigned_asset_id,
    'model', assigned_model
  );
end;
$$;

revoke execute on function public.get_device_registration_status(text) from public;
grant execute on function public.get_device_registration_status(text) to anon, authenticated;

create or replace function public.verify_device_registration_request(
  p_request_id uuid
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  request_row public.device_approval_requests%rowtype;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  select * into request_row from public.device_approval_requests
  where id = p_request_id for update;
  if not found or request_row.status <> 'pending_verification' then
    raise exception 'Registration request is not pending verification';
  end if;

  update public.device_approval_requests
  set verified_at = now(), verified_by = auth.uid()
  where id = p_request_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id)
  values(auth.uid(), 'device.registration_verified', 'device_approval_request', p_request_id::text);
end;
$$;

revoke execute on function public.verify_device_registration_request(uuid) from public;
grant execute on function public.verify_device_registration_request(uuid) to authenticated;

create or replace function public.approve_device_registration_request(
  p_request_id uuid,
  p_device_record_id uuid,
  p_employee_id uuid
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  request_row public.device_approval_requests%rowtype;
  assigned_device_id text;
  assignment_id uuid;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  select * into request_row from public.device_approval_requests
  where id = p_request_id for update;
  if not found or request_row.status <> 'pending_verification' then
    raise exception 'Registration request is not pending verification';
  end if;
  if request_row.verified_at is null then raise exception 'Verify the device before approving'; end if;
  if request_row.credential_hash is null then raise exception 'Registration credential is no longer active'; end if;
  if not exists (select 1 from public.employees where id = p_employee_id and status = 'active') then
    raise exception 'Select an active employee';
  end if;

  select device_id into assigned_device_id from public.devices
  where id = p_device_record_id and availability = 'available'
  for update;
  if not found then raise exception 'Laptop is unavailable or already assigned'; end if;
  if exists (
    select 1 from public.employee_device_assignments
    where status = 'active' and (device_id = p_device_record_id or employee_id = p_employee_id)
  ) then raise exception 'Laptop or employee already has an active assignment'; end if;

  assigned_device_id := coalesce(assigned_device_id, 'DEV-' || upper(replace(gen_random_uuid()::text, '-', '')));
  update public.devices
  set device_id = assigned_device_id,
      authorization_status = 'approved',
      device_credential_hash = request_row.credential_hash,
      availability = 'assigned',
      verified_at = now(),
      verified_by = auth.uid(),
      updated_at = now()
  where id = p_device_record_id;

  insert into public.employee_device_assignments(employee_id, device_id, assigned_by)
  values(p_employee_id, p_device_record_id, auth.uid()) returning id into assignment_id;

  update public.device_approval_requests
  set employee_id = p_employee_id,
      device_record_id = p_device_record_id,
      status = 'active',
      approved_at = now(),
      approved_by = auth.uid(),
      resolved_at = now()
  where id = p_request_id;

  insert into public.notifications(recipient_profile_id, type, title, body, payload)
  select e.profile_id, 'device_registration_approved', 'Device registration approved',
    'Your laptop has been assigned and is ready to use.',
    jsonb_build_object('device_id', assigned_device_id, 'request_id', p_request_id)
  from public.employees e where e.id = p_employee_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.registration_activated', 'device_approval_request', p_request_id::text,
    jsonb_build_object('device_record_id', p_device_record_id, 'employee_id', p_employee_id, 'assignment_id', assignment_id));

  return jsonb_build_object('device_id', assigned_device_id, 'assignment_id', assignment_id);
end;
$$;

revoke execute on function public.approve_device_registration_request(uuid, uuid, uuid) from public;
grant execute on function public.approve_device_registration_request(uuid, uuid, uuid) to authenticated;

create or replace function public.reject_device_registration_request(
  p_request_id uuid,
  p_employee_id uuid default null,
  p_reason text default null
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  request_row public.device_approval_requests%rowtype;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  select * into request_row from public.device_approval_requests
  where id = p_request_id for update;
  if not found or request_row.status <> 'pending_verification' then
    raise exception 'Registration request is not pending verification';
  end if;

  update public.device_approval_requests
  set status = 'rejected', employee_id = coalesce(p_employee_id, employee_id),
      rejected_at = now(), rejected_by = auth.uid(),
      rejection_reason = nullif(left(trim(coalesce(p_reason, '')), 500), ''), resolved_at = now()
  where id = p_request_id;

  if coalesce(p_employee_id, request_row.employee_id) is not null then
    insert into public.notifications(recipient_profile_id, type, title, body, payload)
    select e.profile_id, 'device_registration_rejected', 'Device registration rejected',
      coalesce(nullif(left(trim(coalesce(p_reason, '')), 500), ''), 'Contact your administrator before requesting registration again.'),
      jsonb_build_object('request_id', p_request_id)
    from public.employees e where e.id = coalesce(p_employee_id, request_row.employee_id);
  end if;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.registration_rejected', 'device_approval_request', p_request_id::text,
    jsonb_build_object('employee_id', coalesce(p_employee_id, request_row.employee_id), 'reason', p_reason));
end;
$$;

revoke execute on function public.reject_device_registration_request(uuid, uuid, text) from public;
grant execute on function public.reject_device_registration_request(uuid, uuid, text) to authenticated;

create or replace function public.terminate_employee_device_assignment(
  p_assignment_id uuid
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  assignment_row public.employee_device_assignments%rowtype;
  device_row public.devices%rowtype;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  select * into assignment_row from public.employee_device_assignments
  where id = p_assignment_id and status = 'active' for update;
  if not found then raise exception 'Active assignment was not found'; end if;
  select * into device_row from public.devices where id = assignment_row.device_id for update;

  update public.employee_device_assignments
  set status = 'ended', ended_at = now()
  where id = p_assignment_id;
  update public.devices
  set authorization_status = 'revoked', device_credential_hash = null,
      availability = 'available', updated_at = now()
  where id = assignment_row.device_id;
  update public.device_approval_requests
  set status = 'terminated', resolved_at = now()
  where device_record_id = assignment_row.device_id and status = 'active';

  insert into public.notifications(recipient_profile_id, type, title, body, payload)
  select e.profile_id, 'device_registration_terminated', 'Laptop access revoked',
    'Your laptop assignment has ended and access from that device has been revoked.',
    jsonb_build_object('device_id', device_row.device_id, 'assignment_id', p_assignment_id)
  from public.employees e where e.id = assignment_row.employee_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id)
  values(auth.uid(), 'device.assignment_terminated', 'assignment', p_assignment_id::text);
end;
$$;

revoke execute on function public.terminate_employee_device_assignment(uuid) from public;
grant execute on function public.terminate_employee_device_assignment(uuid) to authenticated;

create or replace function public.validate_device_employee(
  p_device_id text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  employee_record uuid;
  device_record uuid;
  assigned_employee uuid;
begin
  select id into device_record
  from public.devices
  where device_id = trim(p_device_id) and authorization_status = 'approved'
    and device_credential_hash is not null;
  if device_record is null then
    return jsonb_build_object('authorized', false, 'reason', 'device_not_registered');
  end if;

  employee_record := public.current_employee_id();
  select employee_id into assigned_employee
  from public.employee_device_assignments
  where device_id = device_record and status = 'active';
  if employee_record is null or assigned_employee is distinct from employee_record then
    return jsonb_build_object('authorized', false, 'reason', 'assignment_mismatch');
  end if;

  return jsonb_build_object('authorized', true, 'employee_id', employee_record, 'device_id', device_record);
end;
$$;

create or replace function public.validate_registered_device(
  p_device_id text,
  p_device_credential text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  employee_record uuid;
  device_record uuid;
  assigned_employee uuid;
  credential_digest text;
begin
  if p_device_credential is null or p_device_credential !~ '^[A-Za-z0-9+/]{43}=$'
    or octet_length(decode(p_device_credential, 'base64')) <> 32 then
    return jsonb_build_object('authorized', false, 'reason', 'invalid_device_credential');
  end if;
  credential_digest := encode(digest(decode(p_device_credential, 'base64'), 'sha256'), 'hex');
  employee_record := public.current_employee_id();
  select d.id, a.employee_id into device_record, assigned_employee
  from public.devices d
  join public.employee_device_assignments a on a.device_id = d.id and a.status = 'active'
  where d.device_id = trim(p_device_id)
    and d.authorization_status = 'approved'
    and d.device_credential_hash = credential_digest;
  if device_record is null then
    return jsonb_build_object('authorized', false, 'reason', 'device_not_registered');
  end if;
  if employee_record is null or assigned_employee is distinct from employee_record then
    return jsonb_build_object('authorized', false, 'reason', 'assignment_mismatch');
  end if;
  return jsonb_build_object('authorized', true, 'employee_id', employee_record, 'device_id', device_record);
end;
$$;

revoke execute on function public.validate_registered_device(text, text) from public;
grant execute on function public.validate_registered_device(text, text) to authenticated;

create or replace function public.clock_in(
  p_device_id text,
  p_device_credential text
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  validation jsonb;
begin
  validation := public.validate_registered_device(p_device_id, p_device_credential);
  if coalesce((validation->>'authorized')::boolean, false) = false then
    raise exception 'Device and employee are not authorized';
  end if;
  return public.clock_in(p_device_id);
end;
$$;

create or replace function public.clock_out(
  p_session_id uuid,
  p_device_id text,
  p_device_credential text
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  validation jsonb;
begin
  validation := public.validate_registered_device(p_device_id, p_device_credential);
  if coalesce((validation->>'authorized')::boolean, false) = false
    or not exists (
      select 1 from public.work_sessions
      where id = p_session_id
        and employee_id = (validation->>'employee_id')::uuid
        and device_id = (validation->>'device_id')::uuid
    ) then
    raise exception 'Device and employee are not authorized for this session';
  end if;
  perform public.clock_out(p_session_id);
end;
$$;

create or replace function public.record_heartbeat(
  p_session_id uuid,
  p_device_id text,
  p_device_credential text,
  p_metadata jsonb default '{}'::jsonb
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  validation jsonb;
begin
  validation := public.validate_registered_device(p_device_id, p_device_credential);
  if coalesce((validation->>'authorized')::boolean, false) = false then
    raise exception 'Device and employee are not authorized';
  end if;
  perform public.record_heartbeat(p_session_id, p_device_id, coalesce(p_metadata, '{}'::jsonb));
end;
$$;

create or replace function public.record_usage(
  p_device_id text,
  p_device_credential text,
  p_domain text,
  p_duration_seconds integer,
  p_blocked boolean,
  p_idempotency_key text
) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare
  validation jsonb;
begin
  validation := public.validate_registered_device(p_device_id, p_device_credential);
  if coalesce((validation->>'authorized')::boolean, false) = false then
    raise exception 'Device and employee are not authorized';
  end if;
  return public.record_usage(p_device_id, p_domain, p_duration_seconds, p_blocked, p_idempotency_key);
end;
$$;

revoke execute on function public.validate_device_employee(text) from public, anon, authenticated;
revoke execute on function public.clock_in(text) from public, anon, authenticated;
revoke execute on function public.clock_out(uuid) from public, anon, authenticated;
revoke execute on function public.record_heartbeat(uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public.record_usage(text, text, integer, boolean, text) from public, anon, authenticated;
revoke execute on function public.clock_in(text, text) from public;
revoke execute on function public.clock_out(uuid, text, text) from public;
revoke execute on function public.record_heartbeat(uuid, text, text, jsonb) from public;
revoke execute on function public.record_usage(text, text, text, integer, boolean, text) from public;
grant execute on function public.clock_in(text, text) to authenticated;
grant execute on function public.clock_out(uuid, text, text) to authenticated;
grant execute on function public.record_heartbeat(uuid, text, text, jsonb) to authenticated;
grant execute on function public.record_usage(text, text, text, integer, boolean, text) to authenticated;

create or replace function public.assign_employee_device(
  p_employee_id uuid,
  p_device_id uuid
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  assignment_id uuid;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  if not exists (
    select 1 from public.devices d
    join public.device_approval_requests r on r.device_record_id = d.id
      and r.employee_id = p_employee_id and r.status = 'active'
    where d.id = p_device_id and d.authorization_status = 'approved'
      and d.device_credential_hash = r.credential_hash
  ) then raise exception 'Device registration must be active for this employee'; end if;
  if exists (
    select 1 from public.employee_device_assignments
    where status = 'active' and (employee_id = p_employee_id or device_id = p_device_id)
  ) then raise exception 'Employee or device already has an active assignment'; end if;

  insert into public.employee_device_assignments(employee_id, device_id, assigned_by)
  values(p_employee_id, p_device_id, auth.uid()) returning id into assignment_id;
  return assignment_id;
end;
$$;

revoke insert, update, delete on public.employee_device_assignments from anon, authenticated;
drop policy if exists "assignments administrator manage" on public.employee_device_assignments;
drop policy if exists "assignments admin manage" on public.employee_device_assignments;
grant select on public.employee_device_assignments to authenticated;

revoke execute on function public.assign_employee_device(uuid, uuid) from public;
grant execute on function public.assign_employee_device(uuid, uuid) to authenticated;

drop policy if exists "schedules read self or admin staff" on public.schedules;
drop policy if exists "schedules read self assigned or admin staff" on public.schedules;
create policy "schedules read self assigned or admin staff" on public.schedules
  for select using (
    public.is_admin()
    or employee_id = public.current_employee_id()
    or exists (
      select 1 from public.employee_daily_schedule_assignments assignment
      where assignment.template_schedule_id = id
        and assignment.employee_id = public.current_employee_id()
    )
    or exists (
      select 1 from public.work_sessions session
      where session.schedule_id = id
        and session.employee_id = public.current_employee_id()
    )
  );

drop policy if exists "daily rules read self or admin staff" on public.daily_schedule_rules;
drop policy if exists "daily rules read self assigned or admin staff" on public.daily_schedule_rules;
create policy "daily rules read self assigned or admin staff" on public.daily_schedule_rules
  for select using (
    public.is_admin()
    or exists (
      select 1 from public.schedules s
      where s.id = schedule_id
        and (
          s.employee_id = public.current_employee_id()
          or exists (
            select 1 from public.employee_daily_schedule_assignments assignment
            where assignment.template_schedule_id = s.id
              and assignment.employee_id = public.current_employee_id()
          )
          or exists (
            select 1 from public.work_sessions session
            where session.schedule_id = s.id
              and session.employee_id = public.current_employee_id()
          )
        )
    )
  );