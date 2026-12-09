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
  employee_number_value text;
  employee_name_value text;
  actor_role_value text;
  actor_name_value text;
  audit_description text;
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

  select employee.employee_number, coalesce(profile.full_name, profile.email)
  into employee_number_value, employee_name_value
  from public.employees employee
  join public.profiles profile on profile.id = employee.profile_id
  where employee.id = assignment_row.employee_id;
  select profile.role::text, coalesce(profile.full_name, profile.email)
  into actor_role_value, actor_name_value
  from public.profiles profile
  where profile.id = auth.uid();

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

  audit_description := format(
    'Revoked device access and terminated assignment for %s (Employee ID %s, Asset ID %s)',
    coalesce(employee_name_value, 'employee'),
    coalesce(employee_number_value, assignment_row.employee_id::text),
    coalesce(device_row.asset_id, 'unknown')
  );
  insert into public.audit_logs(
    actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
    module, description, record_id, old_values, new_values, search_text, status, metadata
  ) values (
    auth.uid(),
    coalesce(actor_role_value, 'system'),
    coalesce(actor_name_value, 'System'),
    'REVOKE',
    'assignment',
    p_assignment_id::text,
    'Device Assignment',
    audit_description,
    p_assignment_id::text,
    jsonb_build_object(
      'assignment_status', 'active',
      'device_authorization_status', device_row.authorization_status,
      'employee_id', assignment_row.employee_id,
      'device_record_id', assignment_row.device_id
    ),
    jsonb_build_object(
      'assignment_status', 'ended',
      'device_authorization_status', 'revoked',
      'employee_id', assignment_row.employee_id,
      'employee_name', employee_name_value,
      'employee_number', employee_number_value,
      'device_record_id', assignment_row.device_id,
      'device_id', device_row.device_id,
      'asset_id', device_row.asset_id
    ),
    lower(concat_ws(' ', actor_name_value, actor_role_value, 'Device Assignment',
      'REVOKE', audit_description, employee_name_value, employee_number_value,
      assignment_row.employee_id, assignment_row.device_id, device_row.device_id,
      device_row.asset_id, p_assignment_id)),
    'success',
    jsonb_build_object(
      'assignment_id', p_assignment_id,
      'employee_id', assignment_row.employee_id,
      'device_record_id', assignment_row.device_id,
      'device_id', device_row.device_id,
      'asset_id', device_row.asset_id
    )
  );
end;
$$;

revoke all on function public.terminate_employee_device_assignment(uuid) from public, anon;
grant execute on function public.terminate_employee_device_assignment(uuid) to authenticated;
