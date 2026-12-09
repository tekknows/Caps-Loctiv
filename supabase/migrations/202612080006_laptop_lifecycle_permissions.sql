insert into public.role_permissions(role, permission)
values
  ('administrator', 'devices.archive'),
  ('administrator', 'devices.unarchive'),
  ('administrator', 'devices.delete_permanently')
on conflict (role, permission) do nothing;

create or replace function public.has_laptop_lifecycle_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_admin()
    and p_permission in ('devices.archive', 'devices.unarchive', 'devices.delete_permanently')
    and exists (
      select 1
      from public.profiles profile
      join public.role_permissions permission
        on permission.role = profile.role
      where profile.id = auth.uid()
        and profile.is_active
        and permission.permission = p_permission
    );
$$;

revoke all on function public.has_laptop_lifecycle_permission(text) from public, anon;
grant execute on function public.has_laptop_lifecycle_permission(text) to authenticated;

create or replace function public.get_my_laptop_lifecycle_permissions()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  actor_role public.loctiv_role;
begin
  select profile.role into actor_role
  from public.profiles profile
  where profile.id = auth.uid()
    and profile.is_active
    and profile.role in ('administrator', 'it_staff');
  if actor_role is null then raise exception 'Forbidden'; end if;

  return jsonb_build_object(
    'role', actor_role,
    'can_configure', public.is_administrator(),
    'archive', public.has_laptop_lifecycle_permission('devices.archive'),
    'unarchive', public.has_laptop_lifecycle_permission('devices.unarchive'),
    'delete_permanently', public.has_laptop_lifecycle_permission('devices.delete_permanently')
  );
end;
$$;

revoke all on function public.get_my_laptop_lifecycle_permissions() from public, anon;
grant execute on function public.get_my_laptop_lifecycle_permissions() to authenticated;

create or replace function public.set_laptop_lifecycle_permission(
  p_role public.loctiv_role,
  p_permission text,
  p_enabled boolean
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  if p_role not in ('administrator', 'it_staff') then
    raise exception 'Laptop lifecycle permissions can only be assigned to admin roles';
  end if;
  if p_permission not in ('devices.archive', 'devices.unarchive', 'devices.delete_permanently') then
    raise exception 'Unknown laptop lifecycle permission';
  end if;
  if p_enabled is null then raise exception 'Permission state is required'; end if;

  if p_enabled then
    insert into public.role_permissions(role, permission)
    values(p_role, p_permission)
    on conflict (role, permission) do nothing;
  else
    delete from public.role_permissions
    where role = p_role and permission = p_permission;
  end if;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(
    auth.uid(),
    'device.lifecycle_permission_updated',
    'role_permission',
    p_role::text || ':' || p_permission,
    jsonb_build_object('role', p_role, 'permission', p_permission, 'enabled', p_enabled)
  );
end;
$$;

revoke all on function public.set_laptop_lifecycle_permission(public.loctiv_role, text, boolean) from public, anon;
grant execute on function public.set_laptop_lifecycle_permission(public.loctiv_role, text, boolean) to authenticated;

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
  if not public.is_admin() then raise exception 'Forbidden'; end if;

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
    if new.archived_at is distinct from old.archived_at
      and lifecycle_action is distinct from 'archive'
      and lifecycle_action is distinct from 'unarchive' then
      raise exception 'Use the device archive or unarchive action to change archived status';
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
  if not public.has_laptop_lifecycle_permission('devices.delete_permanently') then
    raise exception 'Forbidden: Permanently Delete Laptop permission is required';
  end if;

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
  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.permanently_deleted', 'device', p_device_id::text,
    jsonb_build_object('asset_id', device_row.asset_id, 'device_id', device_row.device_id));
  return jsonb_build_object('deleted', true);
end;
$$;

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
  if not public.has_laptop_lifecycle_permission('devices.archive') then
    raise exception 'Forbidden: Archive Laptop permission is required';
  end if;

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

create or replace function public.unarchive_device_from_inventory(
  p_device_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  device_row public.devices%rowtype;
begin
  if not public.has_laptop_lifecycle_permission('devices.unarchive') then
    raise exception 'Forbidden: Unarchive Laptop permission is required';
  end if;

  select * into device_row
  from public.devices
  where id = p_device_id
  for update;
  if not found or device_row.archived_at is null then
    raise exception 'Only archived laptops can be restored';
  end if;
  if exists (
    select 1 from public.employee_device_assignments assignment
    where assignment.device_id = p_device_id and assignment.status = 'active'
  ) then
    raise exception 'End the active employee assignment before restoring this laptop';
  end if;

  perform set_config('loctiv.device_lifecycle_action', 'unarchive', true);
  update public.devices
  set archived_at = null,
      availability = 'available',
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
  values(auth.uid(), 'device.unarchived', 'device', p_device_id::text,
    jsonb_build_object('asset_id', device_row.asset_id, 'device_id', device_row.device_id));
  return jsonb_build_object('unarchived', true, 'availability', 'available');
end;
$$;

revoke all on function public.delete_device_from_inventory(uuid) from public, anon;
grant execute on function public.delete_device_from_inventory(uuid) to authenticated;
revoke all on function public.archive_device_from_inventory(uuid) from public, anon;
grant execute on function public.archive_device_from_inventory(uuid) to authenticated;
revoke all on function public.unarchive_device_from_inventory(uuid) from public, anon;
grant execute on function public.unarchive_device_from_inventory(uuid) to authenticated;
