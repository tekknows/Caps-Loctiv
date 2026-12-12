create or replace function public.assign_employee_laptop(
  p_employee_id uuid,
  p_device_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  employee_row public.employees%rowtype;
  device_row public.devices%rowtype;
  assignment_id uuid;
begin
  if auth.uid() is null or not public.has_system_permission('assignments.create') then
    raise exception 'Laptop assignment permission is required';
  end if;

  select employee.*
  into employee_row
  from public.employees employee
  where employee.id = p_employee_id
    and employee.status = 'active'
  for update;
  if not found then
    raise exception 'Select an active employee';
  end if;

  perform 1
  from public.profiles profile
  where profile.id = employee_row.profile_id
    and profile.is_active
  for update;
  if not found then
    raise exception 'Select an active employee';
  end if;

  select device.*
  into device_row
  from public.devices device
  where device.id = p_device_id
  for update;
  if not found
    or device_row.availability <> 'available'
    or device_row.archived_at is not null then
    raise exception 'Laptop is unavailable, archived, or already assigned';
  end if;

  if exists (
    select 1
    from public.employee_device_assignments assignment
    where assignment.status = 'active'
      and (
        assignment.employee_id = p_employee_id
        or assignment.device_id = p_device_id
      )
  ) then
    raise exception 'Employee or laptop already has an active assignment';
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
  where id = p_device_id;

  insert into public.employee_device_assignments(employee_id, device_id, assigned_by)
  values(p_employee_id, p_device_id, auth.uid())
  returning id into assignment_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(
    auth.uid(),
    'device.assigned',
    'assignment',
    assignment_id::text,
    jsonb_build_object('employee_id', p_employee_id, 'device_id', p_device_id)
  );

  return assignment_id;
end;
$$;

revoke all on function public.assign_employee_laptop(uuid, uuid) from public, anon;
grant execute on function public.assign_employee_laptop(uuid, uuid) to authenticated;
