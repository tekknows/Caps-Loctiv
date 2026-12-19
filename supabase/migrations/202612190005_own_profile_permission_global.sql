insert into public.role_permissions(role, permission)
values
  ('administrator', 'employees.profile.edit'),
  ('it_staff', 'employees.profile.edit')
on conflict (role, permission) do nothing;

delete from public.employee_permission_overrides
where permission_key = 'employees.profile.edit';

alter table public.employee_permission_overrides
  drop constraint if exists employee_permission_overrides_profile_edit_global_check;
alter table public.employee_permission_overrides
  add constraint employee_permission_overrides_profile_edit_global_check
  check (permission_key <> 'employees.profile.edit');
