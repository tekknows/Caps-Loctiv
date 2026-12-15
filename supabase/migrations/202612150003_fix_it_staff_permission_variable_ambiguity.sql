create or replace function public.has_system_permission(p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_current_profile public.profiles%rowtype;
  v_current_employee uuid;
  v_module_key text;
  v_page_key text;
  v_permission_allowed boolean;
begin
  if auth.uid() is null or p_permission is null then
    return false;
  end if;

  if p_permission not in (
    'dashboard.view', 'dashboard.notifications.view', 'dashboard.activities.view',
    'dashboard.access', 'dashboard.pages.overview.access',
    'dashboard.pages.notifications.access', 'dashboard.pages.recent_activities.access',
    'analytics.view', 'analytics.employee_usage.view', 'analytics.website_usage.view',
    'analytics.device_stats.view', 'analytics.export', 'analytics.access',
    'analytics.pages.overview.access', 'analytics.pages.employee_usage.access',
    'analytics.pages.website_usage.access', 'analytics.pages.device_statistics.access',
    'analytics.pages.reports.access',
    'schedules.view', 'schedules.create', 'schedules.edit', 'schedules.delete',
    'schedule.access', 'schedule.pages.shift_schedules.access',
    'blocking.view', 'blocking.create', 'blocking.edit', 'blocking.delete', 'blocking.assign',
    'blocking.access', 'blocking.pages.blocking_schedules.access',
    'employees.view', 'employees.create', 'employees.edit', 'employees.delete', 'employees.export',
    'employees.access', 'employees.pages.employee_directory.access',
    'devices.view', 'devices.register', 'devices.edit', 'devices.approve', 'devices.reject',
    'devices.delete', 'devices.archive', 'devices.unarchive', 'devices.delete_permanently',
    'devices.access', 'devices.pages.laptop_inventory.access', 'devices.pages.device_verification.access',
    'assignments.view', 'assignments.create', 'assignments.edit', 'assignments.terminate',
    'assignment_history.view', 'assign_device.access',
    'assign_device.pages.active_assignments.access', 'assign_device.pages.assignment_history.access',
    'tickets.view', 'tickets.create', 'tickets.edit', 'tickets.assign', 'tickets.respond',
    'tickets.status', 'tickets.resolve', 'tickets.close', 'tickets.delete', 'tickets.manage',
    'tickets.access', 'tickets.pages.ticket_management.access',
    'tickets.categories.view', 'tickets.categories.create', 'tickets.categories.edit',
    'tickets.categories.deactivate', 'tickets.priorities.view', 'tickets.priorities.create',
    'tickets.priorities.edit', 'tickets.priorities.deactivate', 'tickets.priorities.delete',
    'settings.view', 'settings.general.edit', 'settings.preferences.manage',
    'settings.theme.edit', 'settings.retention.manage', 'settings.credentials.manage',
    'settings.access', 'settings.pages.general.access', 'settings.pages.preferences.access',
    'settings.pages.theme.access', 'settings.pages.retention.access',
    'settings.pages.account_security.access',
    'audit.view', 'audit.filter', 'audit.export', 'audit.access',
    'audit.pages.audit_trail.access'
  ) then
    return false;
  end if;

  select * into v_current_profile
  from public.profiles
  where id = auth.uid()
    and is_active;
  if not found then
    return false;
  end if;
  if v_current_profile.role = 'administrator' then
    return true;
  end if;
  if v_current_profile.role <> 'it_staff' then
    return false;
  end if;

  select employee.id into v_current_employee
  from public.employees employee
  where employee.profile_id = v_current_profile.id;

  v_module_key := case
    when p_permission like 'dashboard.%' then 'dashboard'
    when p_permission like 'analytics.%' then 'analytics'
    when p_permission like 'schedules.%' or p_permission like 'schedule.%' then 'schedule'
    when p_permission like 'blocking.%' then 'blocking'
    when p_permission like 'employees.%' then 'employees'
    when p_permission like 'devices.%' then 'devices'
    when p_permission like 'assignments.%'
      or p_permission like 'assignment_history.%'
      or p_permission like 'assign_device.%' then 'assign_device'
    when p_permission like 'tickets.%' then 'tickets'
    when p_permission like 'settings.%' then 'settings'
    when p_permission like 'audit.%' then 'audit'
    else null
  end;
  if v_module_key is null then
    return false;
  end if;

  v_page_key := case
    when p_permission like 'dashboard.pages.%' then split_part(split_part(p_permission, '.pages.', 2), '.access', 1)
    when p_permission like 'dashboard.notifications.%' then 'notifications'
    when p_permission like 'dashboard.activities.%' then 'recent_activities'
    when p_permission like 'dashboard.%' then 'overview'
    when p_permission like 'analytics.pages.%' then split_part(split_part(p_permission, '.pages.', 2), '.access', 1)
    when p_permission = 'analytics.employee_usage.view' then 'employee_usage'
    when p_permission = 'analytics.website_usage.view' then 'website_usage'
    when p_permission = 'analytics.device_stats.view' then 'device_statistics'
    when p_permission = 'analytics.export' then 'reports'
    when p_permission like 'analytics.%' then 'overview'
    when p_permission like 'schedules.%' or p_permission like 'schedule.%' then 'shift_schedules'
    when p_permission like 'blocking.%' then 'blocking_schedules'
    when p_permission like 'employees.%' then 'employee_directory'
    when p_permission in ('devices.approve', 'devices.reject') then 'device_verification'
    when p_permission like 'devices.%' then 'laptop_inventory'
    when p_permission = 'assignment_history.view' then 'assignment_history'
    when p_permission like 'assignments.%' or p_permission like 'assign_device.%' then 'active_assignments'
    when p_permission like 'tickets.%' then 'ticket_management'
    when p_permission like 'settings.preferences.%' then 'preferences'
    when p_permission like 'settings.theme.%' then 'theme'
    when p_permission like 'settings.retention.%' then 'retention'
    when p_permission like 'settings.credentials.%' then 'account_security'
    when p_permission like 'settings.%' then 'general'
    when p_permission like 'audit.%' then 'audit_trail'
    else null
  end;

  if v_current_employee is not null and exists (
    select 1
    from public.employee_permission_overrides override
    where override.employee_id = v_current_employee
      and override.override_state = 'denied'
      and (
        override.permission_key = p_permission
        or override.permission_key = v_module_key || '.access'
        or (v_page_key is not null
          and override.permission_key = v_module_key || '.pages.' || v_page_key || '.access')
      )
  ) then
    return false;
  end if;

  if v_current_employee is not null and exists (
    select 1
    from public.employee_permission_overrides override
    where override.employee_id = v_current_employee
      and override.permission_key = p_permission
      and override.override_state = 'allowed'
  ) then
    return true;
  end if;

  select exists (
    select 1
    from public.role_permissions permission
    where permission.role = v_current_profile.role
      and (
        permission.permission in ('admin.full', p_permission)
        or (p_permission = 'dashboard.view' and permission.permission = 'admin.view')
        or (
          p_permission like 'devices.%'
          and p_permission not in ('devices.archive', 'devices.unarchive', 'devices.delete_permanently')
          and permission.permission = 'devices.manage'
        )
        or (p_permission like 'tickets.%' and permission.permission = 'tickets.manage')
      )
  ) into v_permission_allowed;

  return v_permission_allowed;
end;
$$;

revoke all on function public.has_system_permission(text) from public, anon;
grant execute on function public.has_system_permission(text) to authenticated;
