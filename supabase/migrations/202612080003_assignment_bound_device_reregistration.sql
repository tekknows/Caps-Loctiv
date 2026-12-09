alter table public.device_approval_requests
  add column if not exists assignment_id uuid references public.employee_device_assignments(id),
  add column if not exists submitted_at timestamptz;

alter table public.device_platform_history
  add column if not exists assignment_id uuid references public.employee_device_assignments(id);

alter table public.device_auth_challenges
  add column if not exists assignment_id uuid references public.employee_device_assignments(id),
  add column if not exists auth_session_id text;

create table if not exists public.revoked_employee_sessions (
  session_id text primary key,
  profile_id uuid not null references public.profiles(id),
  assignment_id uuid not null references public.employee_device_assignments(id),
  revoked_at timestamptz not null default now()
);

create index if not exists revoked_employee_sessions_profile_idx
  on public.revoked_employee_sessions(profile_id, revoked_at desc);

alter table public.revoked_employee_sessions enable row level security;
revoke all on public.revoked_employee_sessions from public, anon, authenticated;

create or replace function public.employee_session_is_valid()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and nullif(auth.jwt()->>'session_id', '') is not null
    and not exists (
      select 1
      from public.revoked_employee_sessions revoked
      where revoked.session_id = auth.jwt()->>'session_id'
        and revoked.profile_id = auth.uid()
    )
$$;

revoke all on function public.employee_session_is_valid() from public, anon, authenticated;

create or replace function public.current_employee_id()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select e.id
  from public.employees e
  where e.profile_id = auth.uid()
    and e.status = 'active'
    and public.employee_session_is_valid()
    and exists (
      select 1 from public.profiles p
      where p.id = e.profile_id and p.is_active and p.role = 'employee'
    )
    and exists (
      select 1
      from public.employee_device_assignments a
      join public.devices d on d.id = a.device_id
      join public.device_approval_requests request
        on request.assignment_id = a.id
        and request.employee_id = e.id
        and request.device_record_id = d.id
        and request.status = 'active'
        and request.public_key = d.public_key
        and request.credential_hash = d.device_credential_hash
      where a.employee_id = e.id
        and a.status = 'active'
        and d.availability = 'assigned'
        and d.authorization_status = 'approved'
        and d.public_key is not null
        and d.installation_id = request.installation_id
        and d.last_verified_at >= now() - interval '2 minutes'
    )
$$;

update public.device_approval_requests request
set assignment_id = assignment.id
from public.employee_device_assignments assignment
where request.assignment_id is null
  and request.status in ('active', 'generated', 'pending_verification')
  and assignment.employee_id = request.employee_id
  and assignment.device_id = request.device_record_id
  and assignment.status = 'active';

update public.device_approval_requests
set status = 'terminated', resolved_at = coalesce(resolved_at, now())
where assignment_id is null
  and status in ('active', 'generated', 'pending_verification');

with ranked_open_requests as (
  select id, row_number() over (
    partition by assignment_id
    order by case when status = 'pending_verification' then 0 else 1 end, created_at desc
  ) as rank
  from public.device_approval_requests
  where assignment_id is not null
    and status in ('generated', 'pending_verification')
)
update public.device_approval_requests request
set status = 'terminated', resolved_at = now()
from ranked_open_requests ranked
where request.id = ranked.id and ranked.rank > 1;

drop index if exists public.device_registration_pending_installation_idx;
drop index if exists public.device_registration_open_assignment_idx;
create unique index device_registration_open_assignment_idx
  on public.device_approval_requests(assignment_id)
  where assignment_id is not null
    and status in ('generated', 'pending_verification');

create index if not exists device_registration_assignment_idx
  on public.device_approval_requests(assignment_id, created_at desc);

create index if not exists device_platform_assignment_fk_idx
  on public.device_platform_history(assignment_id, reported_at desc);

drop function if exists public.reassign_employee_laptop(uuid, uuid);

create or replace function public.assign_employee_laptop(
  p_employee_id uuid,
  p_device_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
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
      platform_info = '{}'::jsonb,
      registration_date = null,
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

create or replace function public.get_employee_device_registration_state(
  p_installation_id text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  profile_row public.profiles%rowtype;
  employee_row public.employees%rowtype;
  assignment_row public.employee_device_assignments%rowtype;
  device_row public.devices%rowtype;
  request_row public.device_approval_requests%rowtype;
  result_status text;
begin
  if auth.uid() is null then raise exception 'Sign in is required'; end if;
  if not public.employee_session_is_valid() then
    return jsonb_build_object('status', 'session_revoked');
  end if;
  if p_installation_id is null or length(p_installation_id) < 16 or length(p_installation_id) > 128 then
    raise exception 'Invalid extension installation identifier';
  end if;

  select * into profile_row
  from public.profiles
  where id = auth.uid() and is_active and role = 'employee';
  if not found then return jsonb_build_object('status', 'account_inactive'); end if;

  select * into employee_row
  from public.employees
  where profile_id = profile_row.id and status = 'active';
  if not found then return jsonb_build_object('status', 'account_inactive'); end if;

  select * into assignment_row
  from public.employee_device_assignments
  where employee_id = employee_row.id and status = 'active'
  limit 1;
  if not found then
    return jsonb_build_object(
      'status', 'no_assignment',
      'employee_name', profile_row.full_name,
      'employee_id', employee_row.employee_number
    );
  end if;

  select * into device_row from public.devices where id = assignment_row.device_id;
  if not found or device_row.availability <> 'assigned' then
    return jsonb_build_object('status', 'device_mismatch', 'assignment_id', assignment_row.id);
  end if;

  select * into request_row
  from public.device_approval_requests
  where assignment_id = assignment_row.id
    and installation_id = p_installation_id
  order by created_at desc
  limit 1;

  if not found then
    result_status := 'unregistered';
  elsif request_row.status = 'active'
    and device_row.authorization_status = 'approved'
    and device_row.installation_id = p_installation_id then
    result_status := 'active';
  elsif request_row.status in ('generated', 'pending_verification', 'rejected', 'terminated', 'revoked') then
    result_status := request_row.status;
  else
    result_status := 'unregistered';
  end if;

  return jsonb_build_object(
    'status', result_status,
    'assignment_id', assignment_row.id,
    'employee_name', profile_row.full_name,
    'employee_id', employee_row.employee_number,
    'asset_id', device_row.asset_id,
    'brand', device_row.brand,
    'model', coalesce(device_row.model, device_row.name),
    'serial_number', device_row.serial_number,
    'device_id', case when result_status = 'active' then device_row.device_id else null end,
    'registration_code', request_row.registration_code,
    'request_id', request_row.id,
    'request_platform', request_row.request_platform,
    'registration_date', coalesce(request_row.submitted_at, request_row.created_at),
    'rejection_reason', request_row.rejection_reason,
    'platform_info', device_row.platform_info,
    'last_verified_at', device_row.last_verified_at,
    'can_register', result_status in ('unregistered', 'rejected')
  );
end;
$$;

create or replace function public.prepare_employee_device_registration(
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
  assignment_row public.employee_device_assignments%rowtype;
  device_row public.devices%rowtype;
  request_row public.device_approval_requests%rowtype;
  platform_value jsonb := coalesce(p_device_info, '{}'::jsonb);
  credential_digest text;
begin
  if auth.uid() is null then raise exception 'Sign in is required'; end if;
  if not public.employee_session_is_valid() then
    return jsonb_build_object('status', 'session_revoked');
  end if;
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
  if not found then return jsonb_build_object('status', 'account_inactive'); end if;
  select * into employee_row
  from public.employees
  where profile_id = profile_row.id and status = 'active';
  if not found then return jsonb_build_object('status', 'account_inactive'); end if;

  select * into assignment_row
  from public.employee_device_assignments
  where employee_id = employee_row.id and status = 'active'
  for update;
  if not found then return jsonb_build_object('status', 'no_assignment'); end if;
  select * into device_row from public.devices where id = assignment_row.device_id for update;
  if not found or device_row.availability <> 'assigned' then
    return jsonb_build_object('status', 'device_mismatch');
  end if;
  if device_row.authorization_status = 'approved' then
    raise exception 'This assignment already has an approved device registration';
  end if;

  credential_digest := encode(digest(decode(p_device_credential, 'base64'), 'sha256'), 'hex');
  select * into request_row
  from public.device_approval_requests
  where assignment_id = assignment_row.id
    and status in ('generated', 'pending_verification')
  order by created_at desc
  limit 1
  for update;
  if found then
    if request_row.installation_id is distinct from p_installation_id then
      raise exception 'A registration request is already in progress for this assignment';
    end if;
    if request_row.public_key is distinct from p_public_key
      or request_row.credential_hash is distinct from credential_digest then
      raise exception 'This extension installation already has a registration request for this assignment';
    end if;
    if request_row.status = 'generated' then
      update public.device_approval_requests
      set device_info = platform_value,
          request_platform = platform_value
      where id = request_row.id;
      request_row.request_platform := platform_value;
    end if;
    return jsonb_build_object(
      'status', request_row.status,
      'registration_code', request_row.registration_code,
      'request_id', request_row.id,
      'assignment_id', assignment_row.id,
      'employee_name', profile_row.full_name,
      'employee_id', employee_row.employee_number,
      'asset_id', device_row.asset_id,
      'brand', device_row.brand,
      'model', coalesce(device_row.model, device_row.name),
      'request_platform', request_row.request_platform
    );
  end if;

  insert into public.device_approval_requests(
    device_id, device_info, employee_id, device_record_id, assignment_id,
    status, installation_id, public_key, request_platform, credential_hash
  ) values (
    coalesce(device_row.device_id, 'PENDING-' || upper(replace(gen_random_uuid()::text, '-', ''))),
    platform_value, employee_row.id, device_row.id, assignment_row.id,
    'generated', p_installation_id, p_public_key, platform_value, credential_digest
  ) returning * into request_row;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(profile_row.id, 'device.registration_id_generated', 'device_approval_request', request_row.id::text,
    jsonb_build_object('employee_id', employee_row.id, 'assignment_id', assignment_row.id,
      'device_record_id', device_row.id, 'registration_code', request_row.registration_code));

  return jsonb_build_object(
    'status', 'generated',
    'registration_code', request_row.registration_code,
    'request_id', request_row.id,
    'assignment_id', assignment_row.id,
    'employee_name', profile_row.full_name,
    'employee_id', employee_row.employee_number,
    'asset_id', device_row.asset_id,
    'brand', device_row.brand,
    'model', coalesce(device_row.model, device_row.name),
    'request_platform', platform_value
  );
end;
$$;

create or replace function public.submit_employee_device_registration(
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  profile_row public.profiles%rowtype;
  employee_row public.employees%rowtype;
  request_row public.device_approval_requests%rowtype;
  assignment_row public.employee_device_assignments%rowtype;
  device_row public.devices%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in is required'; end if;
  if not public.employee_session_is_valid() then
    return jsonb_build_object('status', 'session_revoked');
  end if;
  select * into profile_row from public.profiles
  where id = auth.uid() and is_active and role = 'employee';
  if not found then return jsonb_build_object('status', 'account_inactive'); end if;
  select * into employee_row from public.employees
  where profile_id = profile_row.id and status = 'active';
  if not found then return jsonb_build_object('status', 'account_inactive'); end if;

  select * into request_row from public.device_approval_requests
  where id = p_request_id and employee_id = employee_row.id;
  if not found then raise exception 'Registration request was not found'; end if;
  select * into assignment_row from public.employee_device_assignments
  where id = request_row.assignment_id
    and employee_id = employee_row.id
    and status = 'active'
  for update;
  if not found then raise exception 'This registration is not for the current active assignment'; end if;
  select * into device_row from public.devices
  where id = assignment_row.device_id
    and availability = 'assigned'
  for update;
  if not found then raise exception 'The assigned laptop is unavailable'; end if;

  select * into request_row from public.device_approval_requests
  where id = p_request_id
  for update;
  if request_row.status = 'pending_verification' then
    return jsonb_build_object(
      'status', request_row.status,
      'registration_code', request_row.registration_code,
      'request_id', request_row.id,
      'assignment_id', assignment_row.id
    );
  end if;
  if request_row.status <> 'generated'
    or request_row.assignment_id <> assignment_row.id
    or request_row.device_record_id <> device_row.id then
    raise exception 'This registration request cannot be submitted';
  end if;

  update public.device_approval_requests
  set status = 'pending_verification',
      submitted_at = now(),
      created_at = now()
  where id = request_row.id
  returning * into request_row;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(profile_row.id, 'device.registration_submitted', 'device_approval_request', request_row.id::text,
    jsonb_build_object(
      'employee_id', employee_row.id,
      'assignment_id', assignment_row.id,
      'device_record_id', device_row.id,
      'registration_code', request_row.registration_code,
      'platform', request_row.request_platform
    ));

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
    'assignment_id', assignment_row.id
  );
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
  state_row jsonb;
  assignment_id_value uuid;
  profile_row public.profiles%rowtype;
  employee_row public.employees%rowtype;
  device_row public.devices%rowtype;
  platform_value jsonb := coalesce(p_device_info, '{}'::jsonb);
  credential_digest text;
begin
  if auth.uid() is null then raise exception 'Sign in is required'; end if;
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

  state_row := public.get_employee_device_registration_state(p_installation_id);
  if state_row->>'status' <> 'active' then return state_row; end if;
  assignment_id_value := (state_row->>'assignment_id')::uuid;
  select * into profile_row from public.profiles where id = auth.uid();
  select * into employee_row from public.employees where profile_id = profile_row.id and status = 'active';
  credential_digest := encode(digest(decode(p_device_credential, 'base64'), 'sha256'), 'hex');

  select d.* into device_row
  from public.employee_device_assignments assignment
  join public.devices d on d.id = assignment.device_id
  join public.device_approval_requests request
    on request.assignment_id = assignment.id
    and request.device_record_id = d.id
    and request.employee_id = assignment.employee_id
    and request.installation_id = p_installation_id
    and request.status = 'active'
    and request.public_key = p_public_key
    and request.credential_hash = credential_digest
  where assignment.id = assignment_id_value
    and assignment.employee_id = employee_row.id
    and assignment.status = 'active'
    and d.availability = 'assigned'
    and d.authorization_status = 'approved'
    and d.installation_id = p_installation_id
    and d.public_key = p_public_key
    and d.device_credential_hash = credential_digest
  limit 1
  for update of d;
  if not found then
    return jsonb_build_object('status', 'device_mismatch', 'reason', 'device_mismatch');
  end if;

  if device_row.platform_info is distinct from platform_value then
    insert into public.device_platform_history(device_id, employee_id, installation_id, assignment_id, platform_info)
    values(device_row.id, employee_row.id, p_installation_id, assignment_id_value, platform_value);
  end if;
  update public.devices set platform_info = platform_value, updated_at = now()
  where id = device_row.id;

  return state_row || jsonb_build_object(
    'status', 'active',
    'device_id', device_row.device_id,
    'platform_info', platform_value,
    'registration_date', device_row.registration_date,
    'last_verified_at', device_row.last_verified_at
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
  assignment_row public.employee_device_assignments%rowtype;
  device_row public.devices%rowtype;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  select * into request_row from public.device_approval_requests where id = p_request_id;
  if not found or request_row.status <> 'pending_verification' or request_row.assignment_id is null then
    raise exception 'Registration request is not pending or is missing its assignment';
  end if;
  if request_row.installation_id is null or request_row.public_key is null
    or request_row.credential_hash is null then
    raise exception 'Registration request is missing its cryptographic identity';
  end if;
  select * into assignment_row from public.employee_device_assignments
  where id = request_row.assignment_id
    and employee_id = request_row.employee_id
    and device_id = request_row.device_record_id
    and status = 'active'
  for update;
  if not found then raise exception 'The laptop is no longer assigned to this employee'; end if;
  select * into device_row from public.devices where id = assignment_row.device_id for share;
  if not found or device_row.availability <> 'assigned' then
    raise exception 'The assigned laptop is unavailable';
  end if;
  if nullif(trim(coalesce(device_row.asset_id, '')), '') is null
    and nullif(trim(coalesce(device_row.serial_number, '')), '') is null then
    raise exception 'The laptop has no Asset ID or serial number to verify';
  end if;
  select * into request_row from public.device_approval_requests where id = p_request_id for update;
  if not found or request_row.status <> 'pending_verification'
    or request_row.assignment_id <> assignment_row.id then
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
    jsonb_build_object('assignment_id', assignment_row.id,
      'asset_id', device_row.asset_id, 'serial_number', device_row.serial_number));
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
  select * into request_row from public.device_approval_requests where id = p_request_id;
  if not found or request_row.status <> 'pending_verification' or request_row.assignment_id is null then
    raise exception 'Registration request is not pending verification';
  end if;
  if request_row.installation_id is null or request_row.public_key is null
    or request_row.credential_hash is null then
    raise exception 'Registration request is missing its cryptographic identity';
  end if;
  select * into assignment_row from public.employee_device_assignments
  where id = request_row.assignment_id
    and employee_id = request_row.employee_id
    and device_id = request_row.device_record_id
    and status = 'active'
  for update;
  if not found then raise exception 'The laptop is no longer assigned to this employee'; end if;
  select * into device_row from public.devices
  where id = assignment_row.device_id and availability = 'assigned'
  for update;
  if not found then raise exception 'The laptop is no longer assigned to this employee'; end if;
  select * into request_row from public.device_approval_requests where id = p_request_id for update;
  if not found or request_row.status <> 'pending_verification'
    or request_row.assignment_id <> assignment_row.id then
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
      registration_date = now(),
      verified_at = now(),
      verified_by = auth.uid(),
      last_verified_at = null,
      updated_at = now()
  where id = request_row.device_record_id;

  insert into public.device_platform_history(device_id, employee_id, installation_id, assignment_id, platform_info)
  values(request_row.device_record_id, request_row.employee_id, request_row.installation_id,
    assignment_row.id, request_row.request_platform);

  update public.device_approval_requests
  set status = 'active', approved_at = now(), approved_by = auth.uid(), resolved_at = now()
  where id = p_request_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.registration_activated', 'device_approval_request', p_request_id::text,
    jsonb_build_object('assignment_id', assignment_row.id, 'device_record_id', request_row.device_record_id,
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
  assignment_row public.employee_device_assignments%rowtype;
  reason_text text := nullif(left(trim(coalesce(p_reason, '')), 500), '');
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  select * into request_row from public.device_approval_requests
  where id = p_request_id and status = 'pending_verification';
  if not found or request_row.assignment_id is null then raise exception 'Pending registration request not found'; end if;
  select * into assignment_row from public.employee_device_assignments
  where id = request_row.assignment_id
    and employee_id = request_row.employee_id
    and device_id = request_row.device_record_id
    and status = 'active'
  for update;
  if not found then raise exception 'The laptop is no longer assigned to this employee'; end if;
  select * into request_row from public.device_approval_requests
  where id = p_request_id and status = 'pending_verification'
  for update;
  if not found or request_row.assignment_id <> assignment_row.id then
    raise exception 'Pending registration request changed before rejection';
  end if;

  update public.device_approval_requests
  set status = 'rejected', rejected_at = now(), rejected_by = auth.uid(),
      rejection_reason = reason_text, resolved_at = now()
  where id = p_request_id;

  insert into public.notifications(recipient_profile_id, type, title, body, payload)
  select e.profile_id, 'device_registration_rejected', 'Device registration rejected',
    coalesce(reason_text, 'Contact your administrator before requesting registration again.'),
    jsonb_build_object('request_id', p_request_id)
  from public.employees e where e.id = request_row.employee_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.registration_rejected', 'device_approval_request', p_request_id::text,
    jsonb_build_object('employee_id', request_row.employee_id,
      'assignment_id', assignment_row.id, 'reason', reason_text));
end;
$$;

create or replace function public.terminate_employee_device_assignment(
  p_assignment_id uuid
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  assignment_row public.employee_device_assignments%rowtype;
  device_row public.devices%rowtype;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  select * into assignment_row from public.employee_device_assignments
  where id = p_assignment_id and status = 'active'
  for update;
  if not found then raise exception 'Active assignment was not found'; end if;
  select * into device_row from public.devices where id = assignment_row.device_id for update;

  update public.employee_device_assignments
  set status = 'ended', ended_at = now()
  where id = p_assignment_id;
  update public.devices
  set authorization_status = 'revoked',
      device_credential_hash = null,
      installation_id = null,
      public_key = null,
      platform_info = '{}'::jsonb,
      registration_date = null,
      last_verified_at = null,
      availability = case when availability = 'maintenance' then 'maintenance' else 'available' end,
      updated_at = now()
  where id = assignment_row.device_id;
  update public.device_approval_requests
  set status = 'terminated', resolved_at = now()
  where (assignment_id = p_assignment_id
      or (assignment_id is null and device_record_id = assignment_row.device_id and employee_id = assignment_row.employee_id))
    and status in ('generated', 'active', 'pending_verification');
  update public.work_sessions
  set status = 'terminated', terminated_at = now(),
      clock_out_at = coalesce(clock_out_at, now()), updated_at = now()
  where device_id = assignment_row.device_id
    and employee_id = assignment_row.employee_id
    and status in ('working', 'lunch', 'overtime', 'extended', 'scheduled');
  insert into public.revoked_employee_sessions(session_id, profile_id, assignment_id)
  select s.id::text, e.profile_id, p_assignment_id
  from auth.sessions s
  join public.employees e on e.profile_id = s.user_id
  where e.id = assignment_row.employee_id
  on conflict (session_id) do nothing;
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
  assignment_row public.employee_device_assignments%rowtype;
  device_row public.devices%rowtype;
  challenge_id uuid;
  challenge_nonce text;
begin
  if auth.uid() is null then raise exception 'Sign in is required'; end if;
  if not public.employee_session_is_valid() then
    raise exception 'Employee session was revoked; sign in again';
  end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_active and role = 'employee') then
    raise exception 'Employee account is inactive';
  end if;
  select id into employee_record from public.employees
  where profile_id = auth.uid() and status = 'active';
  if employee_record is null then raise exception 'Employee account is inactive'; end if;
  select a.* into assignment_row
  from public.employee_device_assignments a
  join public.devices d on d.id = a.device_id
  join public.device_approval_requests request
    on request.assignment_id = a.id     and request.status = 'active'
    and request.employee_id = a.employee_id
    and request.device_record_id = d.id
    and request.public_key = d.public_key
    and request.credential_hash = d.device_credential_hash
    and request.installation_id = p_installation_id
  where a.employee_id = employee_record
    and a.status = 'active'
    and d.authorization_status = 'approved'
    and d.installation_id = p_installation_id
    and d.availability = 'assigned'
    and d.public_key is not null
  limit 1;
  if not found then raise exception 'This device is not authorized for your account'; end if;
  select * into device_row from public.devices where id = assignment_row.device_id;

  challenge_nonce := encode(gen_random_bytes(32), 'base64');
  insert into public.device_auth_challenges(
    nonce, profile_id, employee_id, device_record_id, installation_id, assignment_id, auth_session_id
  ) values(
    challenge_nonce, auth.uid(), employee_record, device_row.id, p_installation_id,
    assignment_row.id, auth.jwt()->>'session_id'
  )
  returning id into challenge_id;

  return jsonb_build_object(
    'challenge_id', challenge_id,
    'nonce', challenge_nonce,
    'device_id', device_row.device_id,
    'assignment_id', assignment_row.id,
    'installation_id', p_installation_id,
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
    'assignment_id', c.assignment_id,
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
  select * into challenge_row from public.device_auth_challenges
  where id = p_challenge_id and consumed_at is null and expires_at > now()
  for update;
  if not found then raise exception 'Device challenge expired or already used'; end if;
  if challenge_row.auth_session_id is null or exists (
    select 1 from public.revoked_employee_sessions revoked
    where revoked.session_id = challenge_row.auth_session_id
      and revoked.profile_id = challenge_row.profile_id
  ) then raise exception 'Employee session was revoked'; end if;
  if not exists (
    select 1
    from public.profiles p
    join public.employees e on e.profile_id = p.id and e.status = 'active'
    join public.employee_device_assignments a on a.employee_id = e.id and a.status = 'active'
    join public.devices d on d.id = a.device_id
    join public.device_approval_requests request
      on request.assignment_id = a.id
      and request.device_record_id = d.id
      and request.employee_id = e.id
      and request.installation_id = challenge_row.installation_id
      and request.status = 'active'
      and request.public_key = d.public_key
      and request.credential_hash = d.device_credential_hash
    where p.id = challenge_row.profile_id
      and p.is_active
      and p.role = 'employee'
      and e.id = challenge_row.employee_id
      and a.id = challenge_row.assignment_id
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
    jsonb_build_object('employee_id', challenge_row.employee_id,
      'assignment_id', challenge_row.assignment_id, 'challenge_id', challenge_row.id));
  return jsonb_build_object('authorized', true, 'verified_at', now());
end;
$$;

revoke all on function public.get_employee_device_registration_state(text) from public, anon;
revoke all on function public.prepare_employee_device_registration(text, jsonb, text, jsonb) from public, anon;
revoke all on function public.submit_employee_device_registration(uuid) from public, anon;
revoke all on function public.begin_employee_device_registration(text, jsonb, text, jsonb) from public, anon;
revoke all on function public.verify_device_registration_request(uuid) from public, anon;
revoke all on function public.approve_employee_device_registration_request(uuid) from public, anon;
revoke all on function public.reject_employee_device_registration_request(uuid, text) from public, anon;
revoke all on function public.terminate_employee_device_assignment(uuid) from public, anon;
revoke all on function public.create_employee_device_challenge(text) from public, anon;
revoke all on function public.complete_employee_device_challenge(uuid, boolean) from public, anon, authenticated;
revoke all on function public.get_employee_device_challenge_context(uuid) from public, anon, authenticated;

grant execute on function public.get_employee_device_registration_state(text) to authenticated;
grant execute on function public.prepare_employee_device_registration(text, jsonb, text, jsonb) to authenticated;
grant execute on function public.submit_employee_device_registration(uuid) to authenticated;
grant execute on function public.begin_employee_device_registration(text, jsonb, text, jsonb) to authenticated;
grant execute on function public.verify_device_registration_request(uuid) to authenticated;
grant execute on function public.approve_employee_device_registration_request(uuid) to authenticated;
grant execute on function public.reject_employee_device_registration_request(uuid, text) to authenticated;
grant execute on function public.terminate_employee_device_assignment(uuid) to authenticated;
grant execute on function public.create_employee_device_challenge(text) to authenticated;
grant execute on function public.complete_employee_device_challenge(uuid, boolean) to service_role;
grant execute on function public.get_employee_device_challenge_context(uuid) to service_role;
