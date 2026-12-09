update public.audit_logs log
set actor_role = coalesce(log.actor_role, profile.role::text, 'system'),
    actor_name = coalesce(log.actor_name, profile.full_name, profile.email, 'System'),
    action = case log.action
      when 'device.archived' then 'ARCHIVE'
      when 'device.unarchived' then 'UNARCHIVE'
      when 'device.permanently_deleted' then 'DELETE PERMANENTLY'
      else log.action
    end,
    module = 'Device Management',
    description = case log.action
      when 'device.archived' then format('Archived laptop (Asset ID %s, Device ID %s)',
        coalesce(log.metadata->>'asset_id', 'unknown'), coalesce(log.metadata->>'device_id', log.entity_id))
      when 'device.unarchived' then format('Unarchived laptop (Asset ID %s, Device ID %s)',
        coalesce(log.metadata->>'asset_id', 'unknown'), coalesce(log.metadata->>'device_id', log.entity_id))
      when 'device.permanently_deleted' then format('Permanently deleted laptop (Asset ID %s, Device ID %s)',
        coalesce(log.metadata->>'asset_id', 'unknown'), coalesce(log.metadata->>'device_id', log.entity_id))
      else log.description
    end,
    record_id = log.entity_id,
    new_values = coalesce(log.new_values, jsonb_build_object(
      'asset_id', log.metadata->>'asset_id',
      'device_id', log.metadata->>'device_id'
    )),
    search_text = lower(concat_ws(' ',
      coalesce(log.actor_name, profile.full_name, profile.email, 'System'),
      coalesce(log.actor_role, profile.role::text, 'system'),
      'Device Management',
      case log.action
        when 'device.archived' then 'ARCHIVE Archived laptop'
        when 'device.unarchived' then 'UNARCHIVE Unarchived laptop'
        when 'device.permanently_deleted' then 'DELETE PERMANENTLY Permanently deleted laptop'
        else log.action
      end,
      log.metadata->>'asset_id',
      log.metadata->>'device_id',
      log.entity_id
    ))
from public.profiles profile
where profile.id = log.actor_profile_id
  and log.entity_type = 'device'
  and log.action in ('device.archived', 'device.unarchived', 'device.permanently_deleted');

update public.audit_logs log
set actor_role = coalesce(log.actor_role, 'system'),
    actor_name = coalesce(log.actor_name, 'System'),
    action = case log.action
      when 'device.archived' then 'ARCHIVE'
      when 'device.unarchived' then 'UNARCHIVE'
      when 'device.permanently_deleted' then 'DELETE PERMANENTLY'
      else log.action
    end,
    module = 'Device Management',
    description = case log.action
      when 'device.archived' then format('Archived laptop (Asset ID %s, Device ID %s)',
        coalesce(log.metadata->>'asset_id', 'unknown'), coalesce(log.metadata->>'device_id', log.entity_id))
      when 'device.unarchived' then format('Unarchived laptop (Asset ID %s, Device ID %s)',
        coalesce(log.metadata->>'asset_id', 'unknown'), coalesce(log.metadata->>'device_id', log.entity_id))
      when 'device.permanently_deleted' then format('Permanently deleted laptop (Asset ID %s, Device ID %s)',
        coalesce(log.metadata->>'asset_id', 'unknown'), coalesce(log.metadata->>'device_id', log.entity_id))
      else log.description
    end,
    record_id = log.entity_id,
    new_values = coalesce(log.new_values, jsonb_build_object(
      'asset_id', log.metadata->>'asset_id',
      'device_id', log.metadata->>'device_id'
    )),
    search_text = lower(concat_ws(' ',
      coalesce(log.actor_name, 'System'), coalesce(log.actor_role, 'system'),
      'Device Management',
      case log.action
        when 'device.archived' then 'ARCHIVE Archived laptop'
        when 'device.unarchived' then 'UNARCHIVE Unarchived laptop'
        when 'device.permanently_deleted' then 'DELETE PERMANENTLY Permanently deleted laptop'
        else log.action
      end,
      log.metadata->>'asset_id', log.metadata->>'device_id', log.entity_id
    ))
where log.actor_profile_id is null
  and log.entity_type = 'device'
  and log.action in ('device.archived', 'device.unarchived', 'device.permanently_deleted');

create or replace function public.record_laptop_lifecycle_audit(
  p_action text,
  p_device_record_id uuid,
  p_asset_id text,
  p_device_identifier text
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_role_value text;
  actor_name_value text;
  action_description text;
begin
  if auth.uid() is null then raise exception 'Administrator identity is required for audit logging'; end if;
  if p_action not in ('ARCHIVE', 'UNARCHIVE', 'DELETE PERMANENTLY') then
    raise exception 'Unsupported laptop lifecycle audit action';
  end if;

  select profile.role::text, coalesce(profile.full_name, profile.email)
  into actor_role_value, actor_name_value
  from public.profiles profile
  where profile.id = auth.uid()
    and profile.is_active;
  if actor_role_value is null then raise exception 'Active administrator identity is required for audit logging'; end if;

  action_description := case p_action
    when 'ARCHIVE' then 'Archived laptop'
    when 'UNARCHIVE' then 'Unarchived laptop'
    else 'Permanently deleted laptop'
  end || format(' (Asset ID %s, Device ID %s)',
    coalesce(nullif(trim(p_asset_id), ''), 'unknown'),
    coalesce(nullif(trim(p_device_identifier), ''), p_device_record_id::text));

  insert into public.audit_logs(
    actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
    module, description, record_id, new_values, search_text, ip_address, status, metadata
  ) values (
    auth.uid(),
    actor_role_value,
    actor_name_value,
    p_action,
    'device',
    p_device_record_id::text,
    'Device Management',
    action_description,
    p_device_record_id::text,
    jsonb_build_object(
      'asset_id', p_asset_id,
      'device_id', p_device_identifier,
      'device_record_id', p_device_record_id
    ),
    lower(concat_ws(' ', actor_name_value, actor_role_value, 'Device Management',
      p_action, action_description, p_device_record_id::text, p_asset_id, p_device_identifier)),
    inet_client_addr(),
    'success',
    jsonb_build_object(
      'asset_id', p_asset_id,
      'device_id', p_device_identifier,
      'device_record_id', p_device_record_id
    )
  );
end;
$$;

revoke all on function public.record_laptop_lifecycle_audit(text, uuid, text, text) from public, anon, authenticated;

drop trigger if exists audit_log_changes on public.devices;
drop trigger if exists audit_device_insert on public.devices;
drop trigger if exists audit_device_update on public.devices;
drop trigger if exists audit_device_delete on public.devices;

create trigger audit_device_insert
after insert on public.devices
for each row execute function public.capture_audit_log();

create trigger audit_device_update
after update on public.devices
for each row
when (old.archived_at is not distinct from new.archived_at)
execute function public.capture_audit_log();

create trigger audit_device_delete
after delete on public.devices
for each row
when (current_setting('loctiv.device_lifecycle_action', true) is distinct from 'delete')
execute function public.capture_audit_log();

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

  select * into device_row from public.devices where id = p_device_id for update;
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

  perform set_config('loctiv.device_lifecycle_action', 'delete', true);
  begin
    delete from public.devices where id = p_device_id;
  exception when foreign_key_violation then
    raise exception using
      errcode = '23503',
      message = 'This laptop has dependent records; archive it instead of permanently deleting it';
  end;
  perform public.record_laptop_lifecycle_audit(
    'DELETE PERMANENTLY', p_device_id, device_row.asset_id, device_row.device_id
  );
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

  select * into device_row from public.devices where id = p_device_id for update;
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
  set status = 'terminated', resolved_at = coalesce(resolved_at, now())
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
  perform public.record_laptop_lifecycle_audit(
    'ARCHIVE', p_device_id, device_row.asset_id, device_row.device_id
  );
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

  select * into device_row from public.devices where id = p_device_id for update;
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
  perform public.record_laptop_lifecycle_audit(
    'UNARCHIVE', p_device_id, device_row.asset_id, device_row.device_id
  );
  return jsonb_build_object('unarchived', true, 'availability', 'available');
end;
$$;

revoke all on function public.delete_device_from_inventory(uuid) from public, anon;
grant execute on function public.delete_device_from_inventory(uuid) to authenticated;
revoke all on function public.archive_device_from_inventory(uuid) from public, anon;
grant execute on function public.archive_device_from_inventory(uuid) to authenticated;
revoke all on function public.unarchive_device_from_inventory(uuid) from public, anon;
grant execute on function public.unarchive_device_from_inventory(uuid) to authenticated;
