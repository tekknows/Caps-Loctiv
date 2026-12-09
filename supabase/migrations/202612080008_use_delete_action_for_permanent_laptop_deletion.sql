update public.audit_logs log
set action = 'DELETE',
    description = case
      when log.description ilike 'Permanently deleted laptop%' then log.description
      else format('Permanently deleted laptop (Asset ID %s, Device ID %s)',
        coalesce(log.metadata->>'asset_id', 'unknown'),
        coalesce(log.metadata->>'device_id', log.entity_id))
    end,
    search_text = lower(concat_ws(' ',
      coalesce(log.actor_name, 'System'),
      coalesce(log.actor_role, 'system'),
      'Device Management DELETE Permanently deleted laptop',
      log.metadata->>'asset_id',
      log.metadata->>'device_id',
      log.entity_id
    ))
where log.module = 'Device Management'
  and log.action = 'DELETE PERMANENTLY';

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
  action_value text;
  action_description text;
begin
  if auth.uid() is null then raise exception 'Administrator identity is required for audit logging'; end if;
  if p_action not in ('ARCHIVE', 'UNARCHIVE', 'DELETE', 'DELETE PERMANENTLY') then
    raise exception 'Unsupported laptop lifecycle audit action';
  end if;

  action_value := case p_action
    when 'DELETE PERMANENTLY' then 'DELETE'
    else p_action
  end;
  select profile.role::text, coalesce(profile.full_name, profile.email)
  into actor_role_value, actor_name_value
  from public.profiles profile
  where profile.id = auth.uid()
    and profile.is_active;
  if actor_role_value is null then raise exception 'Active administrator identity is required for audit logging'; end if;

  action_description := case action_value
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
    action_value,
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
      action_value, action_description, p_device_record_id::text, p_asset_id, p_device_identifier)),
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
