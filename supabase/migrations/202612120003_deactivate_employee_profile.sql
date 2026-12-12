create or replace function public.deactivate_employee_account(p_employee_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  employee_row public.employees%rowtype;
  profile_row public.profiles%rowtype;
begin
  if auth.uid() is null or not public.is_administrator() then
    raise exception 'Only administrators can deactivate employees';
  end if;

  select * into employee_row
  from public.employees
  where id = p_employee_id
  for update;

  if not found then
    raise exception 'Employee record was not found';
  end if;

  select * into profile_row
  from public.profiles
  where id = employee_row.profile_id
  for update;

  if not found then
    raise exception 'Employee profile was not found';
  end if;

  if profile_row.role = 'administrator' then
    raise exception 'Administrator accounts cannot be deactivated as employees';
  end if;

  update public.employees
  set status = 'inactive', updated_at = now()
  where id = employee_row.id;

  update public.profiles
  set role = 'employee', is_active = false, updated_at = now()
  where id = profile_row.id;

  delete from public.user_roles
  where profile_id = profile_row.id;

  delete from public.employee_permission_overrides
  where employee_id = employee_row.id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(
    auth.uid(),
    'DEACTIVATE',
    'employees',
    employee_row.id::text,
    jsonb_build_object(
      'employee_name', profile_row.full_name,
      'employee_email', profile_row.email,
      'employee_number', employee_row.employee_number,
      'profile_id', profile_row.id,
      'deletion_type', 'soft',
      'operation_result', 'success'
    )
  );

  return jsonb_build_object(
    'employee_id', employee_row.id,
    'profile_id', profile_row.id,
    'status', 'inactive',
    'is_active', false
  );
end;
$$;

revoke all on function public.deactivate_employee_account(uuid) from public, anon;
grant execute on function public.deactivate_employee_account(uuid) to authenticated;
