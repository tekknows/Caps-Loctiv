alter table public.profiles
  add column if not exists phone text;

create or replace function public.create_employee_account(
  p_profile_id uuid,
  p_email text,
  p_full_name text,
  p_employee_number text,
  p_department text,
  p_position text,
  p_phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  existing_profile public.profiles%rowtype;
  existing_employee public.employees%rowtype;
  created_employee public.employees%rowtype;
begin
  if auth.uid() is null or not public.is_administrator() then
    raise exception 'Only administrators can create employees';
  end if;

  select * into existing_profile
  from public.profiles
  where id = p_profile_id or lower(email) = lower(p_email);

  if found and existing_profile.id <> p_profile_id then
    raise exception 'This email is already linked to another profile';
  end if;

  if found then
    update public.profiles
    set email = lower(p_email),
        full_name = p_full_name,
        phone = p_phone,
        role = 'employee',
        is_active = true
    where id = p_profile_id
    returning * into existing_profile;
  else
    insert into public.profiles(id, email, full_name, phone, role, is_active)
    values(p_profile_id, lower(p_email), p_full_name, p_phone, 'employee', true)
    returning * into existing_profile;
  end if;

  select * into existing_employee
  from public.employees
  where profile_id = p_profile_id or employee_number = p_employee_number;

  if found and existing_employee.profile_id <> p_profile_id then
    raise exception 'This employee number is already in use';
  end if;

  if found then
    update public.employees
    set employee_number = p_employee_number,
        department = p_department,
        position = p_position,
        status = 'active'
    where profile_id = p_profile_id
    returning * into created_employee;
  else
    insert into public.employees(profile_id, employee_number, department, position, status)
    values(p_profile_id, p_employee_number, p_department, p_position, 'active')
    returning * into created_employee;
  end if;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(auth.uid(), 'CREATE', 'employees', created_employee.id::text,
    jsonb_build_object('employee_name', p_full_name, 'employee_email', p_email,
      'employee_number', p_employee_number, 'initiated_by', auth.uid()));

  return jsonb_build_object(
    'employee', row_to_json(created_employee),
    'profile', row_to_json(existing_profile)
  );
end;
$$;

revoke all on function public.create_employee_account(uuid, text, text, text, text, text, text) from public, anon;
grant execute on function public.create_employee_account(uuid, text, text, text, text, text, text) to authenticated;
