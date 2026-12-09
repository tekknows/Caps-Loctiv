alter table public.devices
  add column if not exists installation_id text,
  add column if not exists public_key jsonb,
  add column if not exists platform_info jsonb not null default '{}'::jsonb,
  add column if not exists registration_date timestamptz,
  add column if not exists last_verified_at timestamptz;

alter table public.device_approval_requests
  add column if not exists installation_id text,
  add column if not exists public_key jsonb,
  add column if not exists request_platform jsonb not null default '{}'::jsonb,
  add column if not exists verified_asset_id text,
  add column if not exists verified_serial_number text;

alter table public.device_approval_requests
  drop constraint if exists device_approval_requests_device_id_key;

drop index if exists public.device_registration_credential_hash_idx;

create index if not exists device_approval_requests_device_record_idx
  on public.device_approval_requests(device_record_id, created_at desc);

create unique index if not exists device_registration_pending_installation_idx
  on public.device_approval_requests(installation_id)
  where installation_id is not null and status = 'pending_verification';

create index if not exists device_registration_employee_status_idx
  on public.device_approval_requests(employee_id, status, created_at desc);

create table if not exists public.device_auth_challenges (
  id uuid primary key default gen_random_uuid(),
  nonce text not null unique,
  profile_id uuid not null references public.profiles(id),
  employee_id uuid not null references public.employees(id),
  device_record_id uuid not null references public.devices(id),
  installation_id text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '2 minutes'),
  consumed_at timestamptz,
  check (expires_at > created_at)
);

create index if not exists device_auth_challenges_expiry_idx
  on public.device_auth_challenges(expires_at)
  where consumed_at is null;

create table if not exists public.device_platform_history (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id),
  employee_id uuid not null references public.employees(id),
  installation_id text not null,
  platform_info jsonb not null,
  reported_at timestamptz not null default now()
);

create index if not exists device_platform_history_assignment_idx
  on public.device_platform_history(device_id, employee_id, reported_at desc);

alter table public.device_auth_challenges enable row level security;
revoke all on public.device_auth_challenges from public, anon, authenticated;
alter table public.device_platform_history enable row level security;
revoke all on public.device_platform_history from public, anon, authenticated;
grant select on public.device_platform_history to authenticated;
drop policy if exists "device platform history administrator read" on public.device_platform_history;
create policy "device platform history administrator read" on public.device_platform_history
  for select using (public.is_admin());

create or replace function public.current_employee_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select e.id
  from public.employees e
  where e.profile_id = auth.uid()
    and e.status = 'active'
    and exists (
      select 1
      from public.profiles p
      where p.id = e.profile_id
        and p.is_active
        and p.role = 'employee'
    )
    and exists (
      select 1
      from public.employee_device_assignments a
      join public.devices d on d.id = a.device_id
      where a.employee_id = e.id
        and a.status = 'active'
        and d.availability = 'assigned'
        and d.authorization_status = 'approved'
        and d.public_key is not null
        and d.installation_id is not null
        and d.last_verified_at >= now() - interval '2 minutes'
    )
$$;

drop policy if exists "profiles read self or admin" on public.profiles;
drop policy if exists "profiles read verified self or admin staff" on public.profiles;
create policy "profiles read verified self or admin staff" on public.profiles
  for select using (
    public.is_admin()
    or (id = auth.uid() and public.current_employee_id() is not null)
  );

drop policy if exists "employees read self or admin staff" on public.employees;
drop policy if exists "employees read verified self or admin staff" on public.employees;
create policy "employees read verified self or admin staff" on public.employees
  for select using (
    public.is_admin()
    or (profile_id = auth.uid() and public.current_employee_id() = id)
  );

create or replace function public.validate_registered_device(
  p_device_id text,
  p_device_credential text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  employee_record uuid;
  device_record uuid;
  credential_digest text;
begin
  if auth.uid() is null or p_device_id is null
    or p_device_credential is null
    or p_device_credential !~ '^[A-Za-z0-9+/]{43}=$'
    or octet_length(decode(p_device_credential, 'base64')) <> 32 then
    return jsonb_build_object('authorized', false, 'reason', 'invalid_device_credential');
  end if;
  credential_digest := encode(digest(decode(p_device_credential, 'base64'), 'sha256'), 'hex');
  employee_record := public.current_employee_id();

  select d.id into device_record
  from public.devices d
  join public.employee_device_assignments a on a.device_id = d.id and a.status = 'active'
  where d.device_id = trim(p_device_id)
    and d.authorization_status = 'approved'
    and d.availability = 'assigned'
    and d.device_credential_hash = credential_digest
    and d.public_key is not null
    and d.installation_id is not null
    and d.last_verified_at >= now() - interval '2 minutes'
    and a.employee_id = employee_record;

  if device_record is null or employee_record is null then
    return jsonb_build_object('authorized', false, 'reason', 'device_or_employee_not_authorized');
  end if;
  return jsonb_build_object('authorized', true, 'employee_id', employee_record, 'device_id', device_record);
end;
$$;

create or replace function public.begin_employee_device_registration(
  p_installation_id text,
  p_public_key jsonb,
  p_device_credential text,
  p_device_info jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  profile_row public.profiles%rowtype;
  employee_row public.employees%rowtype;
  device_row public.devices%rowtype;
  request_row public.device_approval_requests%rowtype;
  registration_code_value text;
  platform_value jsonb := coalesce(p_device_info, '{}'::jsonb);
begin
  if auth.uid() is null then raise exception 'Sign in is required'; end if;
  if p_installation_id is null or length(p_installation_id) < 16 or length(p_installation_id) > 128 then
    raise exception 'Invalid extension installation identifier';
  end if;
  if p_device_credential is null or p_device_credential !~ '^[A-Za-z0-9+/]{43}=$'
    or octet_length(decode(p_device_credential, 'base64')) <> 32 then
    raise exception 'Invalid device credential';
  end if;
  if jsonb_typeof(p_public_key) <> 'object'
    or p_public_key->>'kty' <> 'EC'
    or p_public_key->>'crv' <> 'P-256'
    or coalesce(length(p_public_key->>'x'), 0) <> 43
    or coalesce(length(p_public_key->>'y'), 0) <> 43 then
    raise exception 'Invalid extension public key';
  end if;
  if jsonb_typeof(platform_value) <> 'object' or octet_length(platform_value::text) > 4096 then
    raise exception 'Invalid platform information';
  end if;

  select * into profile_row
  from public.profiles
  where id = auth.uid() and is_active and role = 'employee';
  if not found then
    return jsonb_build_object('status', 'account_inactive', 'reason', 'account_inactive');
  end if;
  select * into employee_row
  from public.employees
  where profile_id = profile_row.id and status = 'active';
  if not found then
    return jsonb_build_object('status', 'account_inactive', 'reason', 'account_inactive');
  end if;
  select d.* into device_row
  from public.employee_device_assignments a
  join public.devices d on d.id = a.device_id
  where a.employee_id = employee_row.id
    and a.status = 'active'
    and d.availability = 'assigned'
  order by a.assigned_at desc
  limit 1
  for update of d;
  if not found then
    select * into request_row
    from public.device_approval_requests
    where installation_id = p_installation_id
      and employee_id = employee_row.id
      and status = 'terminated'
    order by created_at desc
    limit 1;
    if found then
      return jsonb_build_object('status', 'terminated', 'reason', 'device_revoked');
    end if;
    return jsonb_build_object('status', 'no_assignment', 'reason', 'no_assignment');
  end if;

  if exists (
    select 1
    from public.device_approval_requests pending_request
    where pending_request.installation_id = p_installation_id
      and pending_request.status = 'pending_verification'
      and pending_request.employee_id <> employee_row.id
  ) then
    return jsonb_build_object('status', 'device_mismatch', 'reason', 'device_mismatch');
  end if;

  if device_row.authorization_status = 'approved'
    and device_row.installation_id = p_installation_id
    and device_row.public_key = p_public_key
    and device_row.device_credential_hash = encode(digest(decode(p_device_credential, 'base64'), 'sha256'), 'hex') then
    if device_row.platform_info is distinct from platform_value then
      insert into public.device_platform_history(device_id, employee_id, installation_id, platform_info)
      values(device_row.id, employee_row.id, p_installation_id, platform_value);
    end if;
    update public.devices
    set platform_info = platform_value,
        updated_at = now()
    where id = device_row.id;
    return jsonb_build_object(
      'status', 'active',
      'device_id', device_row.device_id,
      'asset_id', device_row.asset_id,
      'brand', device_row.brand,
      'model', device_row.model,
      'serial_number', device_row.serial_number,
      'platform_info', platform_value,
      'registration_date', device_row.registration_date,
      'last_verified_at', device_row.last_verified_at
    );
  end if;

  select * into request_row
  from public.device_approval_requests
  where installation_id = p_installation_id
    and employee_id = employee_row.id
  order by created_at desc
  limit 1
  for update;
  if found then
    if request_row.public_key is distinct from p_public_key
      or request_row.credential_hash is distinct from encode(digest(decode(p_device_credential, 'base64'), 'sha256'), 'hex')
      or (
        request_row.device_record_id is distinct from device_row.id
        and request_row.status not in ('terminated', 'rejected')
      ) then
      return jsonb_build_object('status', 'device_mismatch', 'reason', 'device_mismatch');
    end if;
    if request_row.status = 'pending_verification' then
      update public.device_approval_requests
      set device_info = platform_value,
          request_platform = platform_value
      where id = request_row.id;
      return jsonb_build_object(
        'status', request_row.status,
        'registration_code', request_row.registration_code,
        'request_id', request_row.id,
        'asset_id', device_row.asset_id,
        'brand', device_row.brand,
        'model', device_row.model
      );
    elsif request_row.status = 'rejected' and request_row.device_record_id = device_row.id then
      return jsonb_build_object('status', 'rejected', 'registration_code', request_row.registration_code);
    elsif request_row.status = 'active' and device_row.authorization_status = 'revoked' then
      return jsonb_build_object('status', 'revoked', 'reason', 'device_revoked');
    end if;
  end if;

  if device_row.authorization_status = 'approved'
    and device_row.installation_id is distinct from p_installation_id then
    return jsonb_build_object('status', 'device_mismatch', 'reason', 'device_mismatch');
  end if;

  loop
    registration_code_value := 'REG-' || upper(encode(gen_random_bytes(32), 'hex'));
    exit when not exists (
      select 1 from public.device_approval_requests
      where registration_code = registration_code_value
    );
  end loop;

  insert into public.device_approval_requests(
    device_id, registration_code, device_info, employee_id, device_record_id,
    status, installation_id, public_key, request_platform, credential_hash
  ) values (
    device_row.device_id, registration_code_value, platform_value, employee_row.id,
    device_row.id, 'pending_verification', p_installation_id, p_public_key, platform_value,
    encode(digest(decode(p_device_credential, 'base64'), 'sha256'), 'hex')
  ) returning * into request_row;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(
    profile_row.id,
    'device.registration_submitted',
    'device_approval_request',
    request_row.id::text,
    jsonb_build_object('employee_id', employee_row.id, 'device_record_id', device_row.id,
      'registration_code', request_row.registration_code, 'platform', platform_value)
  );

  insert into public.notifications(recipient_profile_id, type, title, body, payload)
  select p.id, 'device_registration_request', 'Device registration request',
    'An employee has requested registration for their assigned laptop.',
    jsonb_build_object('request_id', request_row.id, 'registration_code', request_row.registration_code)
  from public.profiles p
  where p.role = 'administrator' and p.is_active;

  return jsonb_build_object(
    'status', request_row.status,
    'registration_code', request_row.registration_code,
    'request_id', request_row.id,
    'asset_id', device_row.asset_id,
    'brand', device_row.brand,
    'model', device_row.model
  );
end;
$$;

create or replace function public.verify_device_registration_request(
  p_request_id uuid
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.device_approval_requests%rowtype;
  device_row public.devices%rowtype;
  assignment_row public.employee_device_assignments%rowtype;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  select * into request_row
  from public.device_approval_requests
  where id = p_request_id;
  if not found or request_row.status <> 'pending_verification' then
    raise exception 'Registration request is not pending verification';
  end if;
  if request_row.employee_id is null or request_row.device_record_id is null
    or request_row.installation_id is null or request_row.public_key is null then
    raise exception 'Registration request is missing its employee, laptop, or public key';
  end if;
  select * into assignment_row
  from public.employee_device_assignments
  where employee_id = request_row.employee_id
    and device_id = request_row.device_record_id
    and status = 'active'
  for update;
  if not found then
    raise exception 'The laptop is no longer assigned to this employee';
  end if;
  select * into device_row
  from public.devices
  where id = request_row.device_record_id
  for share;
  if not found then raise exception 'The assigned laptop was not found'; end if;
  if nullif(trim(coalesce(device_row.asset_id, '')), '') is null
    and nullif(trim(coalesce(device_row.serial_number, '')), '') is null then
    raise exception 'The laptop has no Asset ID or serial number to verify';
  end if;
  select * into request_row
  from public.device_approval_requests
  where id = p_request_id
  for update;
  if not found or request_row.status <> 'pending_verification'
    or request_row.employee_id <> assignment_row.employee_id
    or request_row.device_record_id <> assignment_row.device_id then
    raise exception 'Registration request changed while it was being verified';
  end if;

  update public.device_approval_requests
  set verified_at = now(),
      verified_by = auth.uid(),
      verified_asset_id = device_row.asset_id,
      verified_serial_number = device_row.serial_number
  where id = p_request_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.registration_verified', 'device_approval_request', p_request_id::text,
    jsonb_build_object('asset_id', (select asset_id from public.devices where id = request_row.device_record_id),
      'serial_number', (select serial_number from public.devices where id = request_row.device_record_id)));
end;
$$;

create or replace function public.approve_employee_device_registration_request(
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.device_approval_requests%rowtype;
  device_row public.devices%rowtype;
  assignment_row public.employee_device_assignments%rowtype;
  assigned_device_id text;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  select * into request_row
  from public.device_approval_requests
  where id = p_request_id;
  if not found or request_row.status <> 'pending_verification' then
    raise exception 'Registration request is not pending verification';
  end if;
  if request_row.employee_id is null or request_row.device_record_id is null
    or request_row.installation_id is null or request_row.public_key is null then
    raise exception 'Registration request is missing device identity information';
  end if;

  select * into assignment_row
  from public.employee_device_assignments
  where employee_id = request_row.employee_id
    and device_id = request_row.device_record_id
    and status = 'active'
  for update;
  if not found then raise exception 'The laptop is no longer assigned to this employee'; end if;

  select d.* into device_row
  from public.devices d
  where d.id = assignment_row.device_id
    and d.availability = 'assigned'
  for update;
  if not found then raise exception 'The laptop is no longer assigned to this employee'; end if;

  select * into request_row
  from public.device_approval_requests
  where id = p_request_id
  for update;
  if not found or request_row.status <> 'pending_verification'
    or request_row.employee_id <> assignment_row.employee_id
    or request_row.device_record_id <> assignment_row.device_id then
    raise exception 'Registration request changed before approval';
  end if;
  if request_row.verified_at is null then raise exception 'Verify the asset ID or serial number before approval'; end if;
  if request_row.verified_asset_id is distinct from device_row.asset_id
    or request_row.verified_serial_number is distinct from device_row.serial_number then
    raise exception 'The laptop inventory identifiers changed; verify the physical device again';
  end if;
  if not exists (
    select 1 from public.employees e
    join public.profiles p on p.id = e.profile_id
    where e.id = request_row.employee_id and e.status = 'active' and p.is_active
  ) then raise exception 'The employee account is inactive'; end if;

  assigned_device_id := coalesce(device_row.device_id, 'DEV-' || upper(replace(gen_random_uuid()::text, '-', '')));
  update public.devices
  set device_id = assigned_device_id,
      authorization_status = 'approved',
      device_credential_hash = request_row.credential_hash,
      installation_id = request_row.installation_id,
      public_key = request_row.public_key,
      platform_info = request_row.request_platform,
      registration_date = coalesce(registration_date, now()),
      verified_at = now(),
      verified_by = auth.uid(),
      last_verified_at = null,
      updated_at = now()
  where id = request_row.device_record_id;

  insert into public.device_platform_history(device_id, employee_id, installation_id, platform_info)
  values(request_row.device_record_id, request_row.employee_id, request_row.installation_id, request_row.request_platform);

  update public.device_approval_requests
  set status = 'active',
      approved_at = now(),
      approved_by = auth.uid(),
      resolved_at = now()
  where id = p_request_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.registration_activated', 'device_approval_request', p_request_id::text,
    jsonb_build_object('device_record_id', request_row.device_record_id,
      'employee_id', request_row.employee_id, 'asset_id', device_row.asset_id,
      'registration_code', request_row.registration_code));

  return jsonb_build_object('device_id', assigned_device_id, 'status', 'active');
end;
$$;

create or replace function public.reject_employee_device_registration_request(
  p_request_id uuid,
  p_reason text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.device_approval_requests%rowtype;
  reason_text text := nullif(left(trim(coalesce(p_reason, '')), 500), '');
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  select * into request_row
  from public.device_approval_requests
  where id = p_request_id and status = 'pending_verification'
  for update;
  if not found then raise exception 'Pending registration request not found'; end if;

  update public.device_approval_requests
  set status = 'rejected', rejected_at = now(), rejected_by = auth.uid(),
      rejection_reason = reason_text, resolved_at = now()
  where id = p_request_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.registration_rejected', 'device_approval_request', p_request_id::text,
    jsonb_build_object('employee_id', request_row.employee_id, 'reason', reason_text));
end;
$$;

create or replace function public.assign_employee_laptop(
  p_employee_id uuid,
  p_device_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  assignment_id uuid;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  if not exists (
    select 1 from public.employees e join public.profiles p on p.id = e.profile_id
    where e.id = p_employee_id and e.status = 'active' and p.is_active
  ) then raise exception 'Select an active employee'; end if;
  if exists (
    select 1 from public.employee_device_assignments
    where status = 'active' and employee_id = p_employee_id
  ) then raise exception 'Employee already has an active laptop assignment'; end if;

  update public.devices
  set availability = 'assigned',
      authorization_status = 'pending_verification',
      device_credential_hash = null,
      installation_id = null,
      public_key = null,
      last_verified_at = null,
      updated_at = now()
  where id = p_device_id and availability = 'available';
  if not found then raise exception 'Laptop is unavailable or already assigned'; end if;

  insert into public.employee_device_assignments(employee_id, device_id, assigned_by)
  values(p_employee_id, p_device_id, auth.uid())
  returning id into assignment_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.assigned', 'assignment', assignment_id::text,
    jsonb_build_object('employee_id', p_employee_id, 'device_id', p_device_id));
  return assignment_id;
end;
$$;

create or replace function public.reassign_employee_laptop(
  p_assignment_id uuid,
  p_employee_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  assignment_row public.employee_device_assignments%rowtype;
  device_row public.devices%rowtype;
  next_assignment_id uuid;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  select * into assignment_row
  from public.employee_device_assignments
  where id = p_assignment_id and status = 'active'
  for update;
  if not found then raise exception 'Active assignment was not found'; end if;
  if assignment_row.employee_id = p_employee_id then raise exception 'Choose a different employee'; end if;
  if exists (
    select 1 from public.employee_device_assignments
    where employee_id = p_employee_id and status = 'active'
  ) then raise exception 'The selected employee already has an active laptop assignment'; end if;
  if not exists (
    select 1 from public.employees e join public.profiles p on p.id = e.profile_id
    where e.id = p_employee_id and e.status = 'active' and p.is_active
  ) then raise exception 'Select an active employee'; end if;

  select * into device_row from public.devices where id = assignment_row.device_id for update;
  update public.employee_device_assignments
  set status = 'ended', ended_at = now()
  where id = p_assignment_id;
  update public.devices
  set authorization_status = 'revoked',
      device_credential_hash = null,
      installation_id = null,
      public_key = null,
      last_verified_at = null,
      availability = case when availability = 'maintenance' then 'maintenance' else 'assigned' end,
      updated_at = now()
  where id = assignment_row.device_id;
  update public.device_approval_requests
  set status = 'terminated', resolved_at = now()
  where device_record_id = assignment_row.device_id
    and employee_id = assignment_row.employee_id
    and status in ('active', 'pending_verification');
  update public.work_sessions
  set status = 'terminated', terminated_at = now(), clock_out_at = coalesce(clock_out_at, now()), updated_at = now()
  where device_id = assignment_row.device_id
    and employee_id = assignment_row.employee_id
    and status in ('working', 'lunch', 'overtime', 'extended', 'scheduled');
  delete from auth.sessions s
  using public.employees e
  where e.id = assignment_row.employee_id and s.user_id = e.profile_id;

  insert into public.employee_device_assignments(employee_id, device_id, assigned_by)
  values(p_employee_id, assignment_row.device_id, auth.uid())
  returning id into next_assignment_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.reassigned', 'assignment', p_assignment_id::text,
    jsonb_build_object('previous_employee_id', assignment_row.employee_id,
      'new_employee_id', p_employee_id, 'device_id', assignment_row.device_id,
      'new_assignment_id', next_assignment_id, 'asset_id', device_row.asset_id));
  return next_assignment_id;
end;
$$;

create or replace function public.terminate_employee_device_assignment(
  p_assignment_id uuid
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  assignment_row public.employee_device_assignments%rowtype;
  device_row public.devices%rowtype;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  select * into assignment_row
  from public.employee_device_assignments
  where id = p_assignment_id and status = 'active'
  for update;
  if not found then raise exception 'Active assignment was not found'; end if;
  select * into device_row from public.devices where id = assignment_row.device_id for update;

  update public.employee_device_assignments set status = 'ended', ended_at = now()
  where id = p_assignment_id;
  update public.devices
  set authorization_status = 'revoked',
      device_credential_hash = null,
      installation_id = null,
      public_key = null,
      last_verified_at = null,
      availability = case when availability = 'maintenance' then 'maintenance' else 'available' end,
      updated_at = now()
  where id = assignment_row.device_id;
  update public.device_approval_requests
  set status = 'terminated', resolved_at = now()
  where device_record_id = assignment_row.device_id
    and employee_id = assignment_row.employee_id
    and status in ('active', 'pending_verification');
  update public.work_sessions
  set status = 'terminated', terminated_at = now(), clock_out_at = coalesce(clock_out_at, now()), updated_at = now()
  where device_id = assignment_row.device_id
    and employee_id = assignment_row.employee_id
    and status in ('working', 'lunch', 'overtime', 'extended', 'scheduled');
  delete from auth.sessions s
  using public.employees e
  where e.id = assignment_row.employee_id and s.user_id = e.profile_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.assignment_terminated', 'assignment', p_assignment_id::text,
    jsonb_build_object('employee_id', assignment_row.employee_id,
      'device_id', assignment_row.device_id, 'asset_id', device_row.asset_id));
end;
$$;

create or replace function public.create_employee_device_challenge(
  p_installation_id text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  employee_record uuid;
  device_row public.devices%rowtype;
  challenge_id uuid;
  challenge_nonce text;
begin
  if auth.uid() is null then raise exception 'Sign in is required'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_active and role = 'employee') then
    raise exception 'Employee account is inactive';
  end if;
  select id into employee_record from public.employees
  where profile_id = auth.uid() and status = 'active';
  if employee_record is null then raise exception 'Employee account is inactive'; end if;
  select d.* into device_row
  from public.employee_device_assignments a
  join public.devices d on d.id = a.device_id
  where a.employee_id = employee_record
    and a.status = 'active'
    and d.authorization_status = 'approved'
    and d.installation_id = p_installation_id
    and d.availability = 'assigned'
    and d.public_key is not null
  limit 1;
  if not found then raise exception 'This device is not authorized for your account'; end if;

  challenge_nonce := encode(gen_random_bytes(32), 'base64');
  insert into public.device_auth_challenges(nonce, profile_id, employee_id, device_record_id, installation_id)
  values(challenge_nonce, auth.uid(), employee_record, device_row.id, p_installation_id)
  returning id into challenge_id;

  return jsonb_build_object(
    'challenge_id', challenge_id,
    'nonce', challenge_nonce,
    'device_id', device_row.device_id,
    'public_key', device_row.public_key
  );
end;
$$;

create or replace function public.get_employee_device_challenge_context(
  p_challenge_id uuid
) returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'challenge_id', c.id,
    'nonce', c.nonce,
    'profile_id', c.profile_id,
    'employee_id', c.employee_id,
    'device_record_id', d.id,
    'device_id', d.device_id,
    'installation_id', c.installation_id,
    'public_key', d.public_key,
    'expires_at', c.expires_at
  )
  from public.device_auth_challenges c
  join public.devices d on d.id = c.device_record_id
  where c.id = p_challenge_id and c.consumed_at is null and c.expires_at > now()
$$;

create or replace function public.complete_employee_device_challenge(
  p_challenge_id uuid,
  p_signature_valid boolean
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  challenge_row public.device_auth_challenges%rowtype;
begin
  if auth.role() <> 'service_role' then raise exception 'Forbidden'; end if;
  if p_signature_valid is distinct from true then raise exception 'Device signature is invalid'; end if;
  select * into challenge_row
  from public.device_auth_challenges
  where id = p_challenge_id and consumed_at is null and expires_at > now()
  for update;
  if not found then raise exception 'Device challenge expired or already used'; end if;
  if not exists (
    select 1
    from public.profiles p
    join public.employees e on e.profile_id = p.id and e.status = 'active'
    join public.employee_device_assignments a on a.employee_id = e.id and a.status = 'active'
    join public.devices d on d.id = a.device_id
    where p.id = challenge_row.profile_id
      and p.is_active
      and p.role = 'employee'
      and e.id = challenge_row.employee_id
      and d.id = challenge_row.device_record_id
      and d.installation_id = challenge_row.installation_id
      and d.authorization_status = 'approved'
      and d.availability = 'assigned'
      and d.public_key is not null
  ) then raise exception 'Device is no longer assigned to this employee'; end if;

  update public.device_auth_challenges set consumed_at = now() where id = p_challenge_id;
  update public.devices set last_verified_at = now(), updated_at = now()
  where id = challenge_row.device_record_id;
  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(challenge_row.profile_id, 'device.login_verified', 'device', challenge_row.device_record_id::text,
    jsonb_build_object('employee_id', challenge_row.employee_id, 'challenge_id', challenge_row.id));
  return jsonb_build_object('authorized', true, 'verified_at', now());
end;
$$;

revoke execute on function public.create_device_registration_request(text, jsonb) from public, anon, authenticated;
revoke execute on function public.submit_device_registration_request(text) from public, anon, authenticated;
revoke execute on function public.get_device_registration_status(text) from public, anon, authenticated;
revoke execute on function public.verify_device_registration_request(uuid) from public, anon, authenticated;
revoke execute on function public.approve_device_registration_request(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.reject_device_registration_request(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.assign_employee_device(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.terminate_employee_device_assignment(uuid) from public, anon, authenticated;

revoke all on function public.begin_employee_device_registration(text, jsonb, text, jsonb) from public, anon;
revoke all on function public.verify_device_registration_request(uuid) from public, anon;
revoke all on function public.approve_employee_device_registration_request(uuid) from public, anon;
revoke all on function public.reject_employee_device_registration_request(uuid, text) from public, anon;
revoke all on function public.assign_employee_laptop(uuid, uuid) from public, anon;
revoke all on function public.reassign_employee_laptop(uuid, uuid) from public, anon;
revoke all on function public.terminate_employee_device_assignment(uuid) from public, anon;
revoke all on function public.create_employee_device_challenge(text) from public, anon;
revoke all on function public.get_employee_device_challenge_context(uuid) from public, anon, authenticated;
revoke all on function public.complete_employee_device_challenge(uuid, boolean) from public, anon, authenticated;
revoke all on function public.validate_registered_device(text, text) from public, anon;

grant execute on function public.begin_employee_device_registration(text, jsonb, text, jsonb) to authenticated;
grant execute on function public.verify_device_registration_request(uuid) to authenticated;
grant execute on function public.approve_employee_device_registration_request(uuid) to authenticated;
grant execute on function public.reject_employee_device_registration_request(uuid, text) to authenticated;
grant execute on function public.assign_employee_laptop(uuid, uuid) to authenticated;
grant execute on function public.reassign_employee_laptop(uuid, uuid) to authenticated;
grant execute on function public.terminate_employee_device_assignment(uuid) to authenticated;
grant execute on function public.create_employee_device_challenge(text) to authenticated;
grant execute on function public.validate_registered_device(text, text) to authenticated;
grant execute on function public.get_employee_device_challenge_context(uuid) to service_role;
grant execute on function public.complete_employee_device_challenge(uuid, boolean) to service_role;
