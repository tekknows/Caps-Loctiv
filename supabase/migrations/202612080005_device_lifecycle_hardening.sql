alter table public.devices
  add column if not exists archived_at timestamptz;

revoke insert, update, delete on public.devices from public, anon, authenticated;
grant insert (name, model, device_type, serial_number, asset_id, brand, specifications, availability)
  on public.devices to authenticated;
grant update (name, model, device_type, serial_number, asset_id, brand, specifications, availability)
  on public.devices to authenticated;

create or replace function public.guard_device_inventory_mutations()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  lifecycle_action text := current_setting('loctiv.device_lifecycle_action', true);
begin
  if tg_op = 'INSERT' and new.availability <> 'available' then
    raise exception 'New inventory devices must start as available';
  end if;
  if tg_op = 'UPDATE' then
    if new.archived_at is distinct from old.archived_at and lifecycle_action is distinct from 'archive' then
      raise exception 'Use the device archive action to change archived status';
    end if;
    if new.availability = 'assigned'
      and lifecycle_action is distinct from 'assign'
      and not exists (
        select 1 from public.employee_device_assignments assignment
        where assignment.device_id = new.id and assignment.status = 'active'
      ) then
      raise exception 'Use the assignment workflow to mark a device assigned';
    end if;
    if new.availability <> 'assigned' and exists (
      select 1 from public.employee_device_assignments assignment
      where assignment.device_id = new.id and assignment.status = 'active'
    ) then
      raise exception 'End the active employee assignment before changing device availability';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_device_inventory_mutations on public.devices;
create trigger guard_device_inventory_mutations
before insert or update on public.devices
for each row execute function public.guard_device_inventory_mutations();
revoke all on function public.guard_device_inventory_mutations() from public, anon, authenticated;

create or replace function public.get_device_inventory_actionability()
returns table(
  device_record_id uuid,
  has_active_assignment boolean,
  has_assignment_history boolean,
  has_registration_history boolean,
  has_dependent_records boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  device_row record;
  dependency record;
  has_reference boolean;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;

  for device_row in
    select d.id, d.device_id
    from public.devices d
    where d.archived_at is null
  loop
    has_reference := false;
    for dependency in
      select child_namespace.nspname as schema_name,
             child_table.relname as table_name,
             child_column.attname as column_name
      from pg_constraint foreign_key
      join pg_class child_table on child_table.oid = foreign_key.conrelid
      join pg_namespace child_namespace on child_namespace.oid = child_table.relnamespace
      join pg_attribute child_column
        on child_column.attrelid = child_table.oid
        and child_column.attnum = foreign_key.conkey[1]
      where foreign_key.contype = 'f'
        and foreign_key.confrelid = 'public.devices'::regclass
        and array_length(foreign_key.conkey, 1) = 1
        and foreign_key.confkey = array[(
          select parent_column.attnum
          from pg_attribute parent_column
          where parent_column.attrelid = 'public.devices'::regclass
            and parent_column.attname = 'id'
            and not parent_column.attisdropped
        )]::smallint[]
    loop
      execute format(
        'select exists (select 1 from %I.%I where %I = $1)',
        dependency.schema_name,
        dependency.table_name,
        dependency.column_name
      )
      into has_reference
      using device_row.id;
      exit when has_reference;
    end loop;

    device_record_id := device_row.id;
    select exists (
      select 1 from public.employee_device_assignments assignment
      where assignment.device_id = device_row.id and assignment.status = 'active'
    ) into has_active_assignment;
    select exists (
      select 1 from public.employee_device_assignments assignment
      where assignment.device_id = device_row.id
    ) into has_assignment_history;
    select exists (
      select 1 from public.device_approval_requests request
      where request.device_record_id = device_row.id
        or (device_row.device_id is not null and request.device_id = device_row.device_id)
    ) into has_registration_history;
    has_dependent_records := has_reference
      or has_registration_history
      or exists (
        select 1
        from public.audit_logs log
        where (log.entity_type in ('device', 'devices') and log.entity_id = device_row.id::text)
          or (device_row.device_id is not null and log.metadata->>'device_id' = device_row.device_id)
      );
    return next;
  end loop;
end;
$$;

revoke all on function public.get_device_inventory_actionability() from public, anon;
grant execute on function public.get_device_inventory_actionability() to authenticated;

create or replace function public.delete_device_from_inventory(
  p_device_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  device_row public.devices%rowtype;
  actionability record;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;

  select * into device_row
  from public.devices
  where id = p_device_id
  for update;
  if not found or device_row.archived_at is not null then
    raise exception 'Device was not found or is already archived';
  end if;
  if device_row.availability <> 'available' then
    raise exception 'Only available devices can be permanently deleted';
  end if;

  select * into actionability
  from public.get_device_inventory_actionability()
  where device_record_id = p_device_id;
  if not found then raise exception 'Device inventory state could not be verified'; end if;
  if actionability.has_active_assignment then
    raise exception 'End the active employee assignment before changing this device';
  end if;
  if actionability.has_assignment_history
    or actionability.has_registration_history
    or actionability.has_dependent_records then
    raise exception 'This laptop has assignment, registration, or dependent history; archive it instead';
  end if;

  begin
    delete from public.devices where id = p_device_id;
  exception when foreign_key_violation then
    raise exception using
      errcode = '23503',
      message = 'This laptop has dependent records; archive it instead of permanently deleting it';
  end;
  return jsonb_build_object('deleted', true);
end;
$$;

revoke all on function public.delete_device_from_inventory(uuid) from public, anon;
grant execute on function public.delete_device_from_inventory(uuid) to authenticated;

create or replace function public.archive_device_from_inventory(
  p_device_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  device_row public.devices%rowtype;
  actionability record;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;

  select * into device_row
  from public.devices
  where id = p_device_id
  for update;
  if not found or device_row.archived_at is not null then
    raise exception 'Device was not found or is already archived';
  end if;
  if device_row.availability <> 'available' then
    raise exception 'Only available devices can be archived';
  end if;

  select * into actionability
  from public.get_device_inventory_actionability()
  where device_record_id = p_device_id;
  if not found then raise exception 'Device inventory state could not be verified'; end if;
  if actionability.has_active_assignment then
    raise exception 'End the active employee assignment before changing this device';
  end if;
  if not (
    actionability.has_assignment_history
    or actionability.has_registration_history
    or actionability.has_dependent_records
  ) then
    raise exception 'This laptop has no historical records; permanently delete it instead';
  end if;

  update public.device_approval_requests
  set status = 'terminated',
      resolved_at = coalesce(resolved_at, now())
  where (device_record_id = p_device_id
      or (device_row.device_id is not null and device_id = device_row.device_id))
    and status in ('generated', 'pending_verification', 'active');
  update public.device_auth_challenges
  set consumed_at = coalesce(consumed_at, now())
  where device_record_id = p_device_id;
  perform set_config('loctiv.device_lifecycle_action', 'archive', true);
  update public.devices
  set archived_at = now(),
      availability = 'maintenance',
      authorization_status = 'revoked',
      device_credential_hash = null,
      installation_id = null,
      public_key = null,
      platform_info = '{}'::jsonb,
      registration_date = null,
      last_verified_at = null,
      updated_at = now()
  where id = p_device_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.archived', 'device', p_device_id::text,
    jsonb_build_object('asset_id', device_row.asset_id, 'device_id', device_row.device_id));
  return jsonb_build_object('archived', true);
end;
$$;

revoke all on function public.archive_device_from_inventory(uuid) from public, anon;
grant execute on function public.archive_device_from_inventory(uuid) to authenticated;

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

  select * into assignment_row
  from public.employee_device_assignments
  where id = p_assignment_id and status = 'active'
  for update;
  if not found then raise exception 'Active assignment was not found'; end if;
  select * into device_row
  from public.devices
  where id = assignment_row.device_id
  for update;
  if not found then raise exception 'Assigned laptop was not found'; end if;

  update public.employee_device_assignments
  set status = 'ended', ended_at = now()
  where id = p_assignment_id;
  update public.device_auth_challenges
  set consumed_at = coalesce(consumed_at, now())
  where assignment_id = p_assignment_id
    or (assignment_id is null
      and device_record_id = assignment_row.device_id
      and employee_id = assignment_row.employee_id);
  insert into public.revoked_employee_sessions(session_id, profile_id, assignment_id)
  select session.id::text, employee.profile_id, p_assignment_id
  from auth.sessions session
  join public.employees employee on employee.profile_id = session.user_id
  where employee.id = assignment_row.employee_id
  on conflict (session_id) do nothing;
  delete from auth.sessions session
  using public.employees employee
  where employee.id = assignment_row.employee_id
    and session.user_id = employee.profile_id;
  update public.devices
  set authorization_status = 'revoked',
      device_credential_hash = null,
      installation_id = null,
      public_key = null,
      platform_info = '{}'::jsonb,
      registration_date = null,
      last_verified_at = null,
      availability = 'available',
      updated_at = now()
  where id = assignment_row.device_id;
  update public.device_approval_requests
  set status = 'terminated', resolved_at = coalesce(resolved_at, now())
  where (assignment_id = p_assignment_id
      or (assignment_id is null
        and device_record_id = assignment_row.device_id
        and employee_id = assignment_row.employee_id))
    and status in ('generated', 'pending_verification', 'active');
  update public.work_sessions
  set status = 'terminated',
      terminated_at = coalesce(terminated_at, now()),
      clock_out_at = coalesce(clock_out_at, now()),
      updated_at = now()
  where device_id = assignment_row.device_id
    and employee_id = assignment_row.employee_id
    and status in ('working', 'lunch', 'overtime', 'extended', 'scheduled');

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.assignment_terminated', 'assignment', p_assignment_id::text,
    jsonb_build_object('employee_id', assignment_row.employee_id,
      'device_id', device_row.device_id, 'asset_id', device_row.asset_id));
end;
$$;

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
    select 1
    from public.employees employee
    join public.profiles profile on profile.id = employee.profile_id
    where employee.id = p_employee_id
      and employee.status = 'active'
      and profile.is_active
  ) then
    raise exception 'Select an active employee';
  end if;
  if exists (
    select 1 from public.employee_device_assignments
    where status = 'active' and employee_id = p_employee_id
  ) then
    raise exception 'Employee already has an active laptop assignment';
  end if;

  perform set_config('loctiv.device_lifecycle_action', 'assign', true);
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
  where id = p_device_id
    and availability = 'available'
    and archived_at is null;
  if not found then raise exception 'Laptop is unavailable, archived, or already assigned'; end if;
  if exists (
    select 1 from public.employee_device_assignments
    where device_id = p_device_id and status = 'active'
  ) then
    raise exception 'Laptop already has an active employee assignment';
  end if;

  insert into public.employee_device_assignments(employee_id, device_id, assigned_by)
  values(p_employee_id, p_device_id, auth.uid())
  returning id into assignment_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.assigned', 'assignment', assignment_id::text,
    jsonb_build_object('employee_id', p_employee_id, 'device_id', p_device_id));
  return assignment_id;
end;
$$;

revoke all on function public.terminate_employee_device_assignment(uuid) from public, anon;
grant execute on function public.terminate_employee_device_assignment(uuid) to authenticated;
revoke all on function public.assign_employee_laptop(uuid, uuid) from public, anon;
grant execute on function public.assign_employee_laptop(uuid, uuid) to authenticated;
