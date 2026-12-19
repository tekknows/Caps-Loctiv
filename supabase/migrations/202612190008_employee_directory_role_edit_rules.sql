create or replace function public.update_employee_details(
  p_employee_id uuid,
  p_employee_number text,
  p_department text,
  p_position text,
  p_full_name text,
  p_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_profile public.profiles%rowtype;
  employee_row public.employees%rowtype;
  profile_row public.profiles%rowtype;
begin
  if auth.uid() is null or not public.has_system_permission('employees.edit') then
    raise exception 'Employee editing permission is required';
  end if;

  select * into actor_profile
  from public.profiles
  where id = auth.uid()
    and is_active
  for share;
  if not found or actor_profile.role not in ('administrator', 'it_staff') then
    raise exception 'Only administrators and authorized IT Staff can edit employee records';
  end if;
  if nullif(trim(p_employee_number), '') is null
    or nullif(trim(p_full_name), '') is null then
    raise exception 'Employee number and full name are required';
  end if;

  select * into employee_row
  from public.employees
  where id = p_employee_id
  for update;
  if not found or employee_row.status = 'inactive' then
    raise exception 'Active employee was not found';
  end if;

  select * into profile_row
  from public.profiles
  where id = employee_row.profile_id
  for update;
  if not found or not profile_row.is_active then
    raise exception 'The selected account is not active';
  end if;
  if actor_profile.role = 'administrator' then
    if profile_row.id = auth.uid() then
      if profile_row.role <> 'administrator' then
        raise exception 'Your own account must have the Administrator role';
      end if;
      if not public.get_own_profile_edit_access() then
        raise exception 'Own Profile editing is disabled';
      end if;
    elsif profile_row.role not in ('employee', 'it_staff') then
      raise exception 'Administrators can edit Employee and IT Staff records only';
    end if;
  elsif actor_profile.role = 'it_staff' then
    if profile_row.id = auth.uid() or profile_row.role <> 'employee' then
      raise exception 'IT Staff can edit Employee records only';
    end if;
  end if;

  update public.employees
  set employee_number = trim(p_employee_number),
      department = nullif(trim(coalesce(p_department, '')), ''),
      position = nullif(trim(coalesce(p_position, '')), ''),
      updated_at = now()
  where id = p_employee_id
  returning * into employee_row;

  update public.profiles
  set full_name = trim(p_full_name),
      phone = nullif(trim(coalesce(p_phone, '')), ''),
      updated_at = now()
  where id = employee_row.profile_id
  returning * into profile_row;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'UPDATE', 'employees', employee_row.id::text,
    jsonb_build_object(
      'employee_number', employee_row.employee_number,
      'employee_name', profile_row.full_name,
      'employee_email', profile_row.email
    ));

  return jsonb_build_object(
    'employee', row_to_json(employee_row),
    'profile', row_to_json(profile_row)
  );
end;
$$;

revoke all on function public.update_employee_details(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.update_employee_details(uuid, text, text, text, text, text) to authenticated;
