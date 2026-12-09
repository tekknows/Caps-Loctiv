alter table public.devices
  add column if not exists archived_at timestamptz;

create or replace function public.archive_device_from_inventory(
  p_device_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  device_row public.devices%rowtype;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;

  select * into device_row
  from public.devices
  where id = p_device_id
  for update;
  if not found or device_row.archived_at is not null then
    raise exception 'Device was not found or is already archived';
  end if;
  if device_row.availability <> 'available' or exists (
    select 1 from public.employee_device_assignments
    where device_id = p_device_id and status = 'active'
  ) then
    raise exception 'Only available devices can be archived';
  end if;

  update public.device_approval_requests
  set status = 'terminated',
      resolved_at = coalesce(resolved_at, now())
  where device_record_id = p_device_id
    and status in ('pending_verification', 'active');

  update public.devices
  set archived_at = now(),
      availability = 'maintenance',
      authorization_status = 'revoked',
      device_credential_hash = null,
      updated_at = now()
  where id = p_device_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'device.archived', 'device', p_device_id::text,
    jsonb_build_object('asset_id', device_row.asset_id, 'device_id', device_row.device_id));

  return jsonb_build_object('archived', true);
end;
$$;

revoke execute on function public.archive_device_from_inventory(uuid) from public;
grant execute on function public.archive_device_from_inventory(uuid) to authenticated;
