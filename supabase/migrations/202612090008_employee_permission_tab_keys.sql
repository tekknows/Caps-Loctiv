create or replace function public.set_employee_permission_overrides(
  p_employee_id uuid,
  p_overrides jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_employee public.employees%rowtype;
  target_profile public.profiles%rowtype;
  override_item record;
  previous_overrides jsonb;
  saved_overrides jsonb;
  saved_count integer := 0;
  removed_count integer := 0;
begin
  if not public.is_administrator() then
    raise exception 'Forbidden';
  end if;
  if p_employee_id is null or p_overrides is null or jsonb_typeof(p_overrides) <> 'array' then
    raise exception 'Invalid IT Staff permission overrides';
  end if;

  select * into target_employee
  from public.employees
  where id = p_employee_id
    and status = 'active';
  if not found then
    raise exception 'Active IT Staff member was not found';
  end if;

  select * into target_profile
  from public.profiles
  where id = target_employee.profile_id
    and is_active;
  if not found or target_profile.role <> 'it_staff' then
    raise exception 'Individual permission overrides are only available for active IT Staff accounts';
  end if;
  if target_profile.id = auth.uid() then
    raise exception 'Administrators cannot change their own individual permission overrides';
  end if;

  for override_item in
    select *
    from jsonb_array_elements(p_overrides)
  loop
    if coalesce(override_item.value->>'module_key', '') not in (
      'dashboard', 'analytics', 'schedule', 'blocking', 'employees',
      'devices', 'assign_device', 'tickets', 'settings', 'audit'
    )
      or coalesce(override_item.value->>'override_state', '') not in ('allowed', 'denied')
      or coalesce(override_item.value->>'permission_key', '') not in (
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
        'schedule.pages.templates.access', 'schedule.pages.create.access', 'schedule.pages.history.access',
        'blocking.view', 'blocking.create', 'blocking.edit', 'blocking.delete', 'blocking.assign',
        'blocking.access', 'blocking.pages.blocking_schedules.access', 'blocking.pages.templates.access',
        'employees.view', 'employees.create', 'employees.edit', 'employees.delete', 'employees.export',
        'employees.access', 'employees.pages.employee_directory.access',
        'devices.view', 'devices.register', 'devices.edit', 'devices.approve', 'devices.reject', 'devices.delete',
        'devices.access', 'devices.pages.laptop_inventory.access', 'devices.pages.device_verification.access',
        'assignments.view', 'assignments.create', 'assignments.edit', 'assignments.terminate',
        'assignment_history.view', 'assign_device.access',
        'assign_device.pages.active_assignments.access', 'assign_device.pages.assignment_history.access',
        'assign_device.pages.registration_requests.access',
        'tickets.view', 'tickets.create', 'tickets.edit', 'tickets.assign', 'tickets.respond',
        'tickets.status', 'tickets.resolve', 'tickets.close', 'tickets.delete',
        'tickets.access', 'tickets.pages.ticket_management.access', 'tickets.pages.all.access',
        'tickets.pages.categories.access', 'tickets.pages.priorities.access',
        'settings.view', 'settings.general.edit', 'settings.preferences.manage',
        'settings.theme.edit', 'settings.retention.manage',
        'settings.access', 'settings.pages.general.access', 'settings.pages.preferences.access',
        'settings.pages.theme.access', 'settings.pages.retention.access',
        'settings.pages.schedule_policy.access',
        'settings.pages.notifications.access', 'settings.pages.privacy.access',
        'settings.pages.overtime.access',
        'audit.view', 'audit.filter', 'audit.export', 'audit.access',
        'audit.pages.audit_trail.access'
      )
      or not (
        (override_item.value->>'module_key' = 'dashboard'
          and (override_item.value->>'permission_key') like 'dashboard.%')
        or (override_item.value->>'module_key' = 'analytics'
          and (override_item.value->>'permission_key') like 'analytics.%')
        or (override_item.value->>'module_key' = 'schedule'
          and ((override_item.value->>'permission_key') like 'schedules.%'
            or (override_item.value->>'permission_key') like 'schedule.%'))
        or (override_item.value->>'module_key' = 'blocking'
          and (override_item.value->>'permission_key') like 'blocking.%')
        or (override_item.value->>'module_key' = 'employees'
          and (override_item.value->>'permission_key') like 'employees.%')
        or (override_item.value->>'module_key' = 'devices'
          and (override_item.value->>'permission_key') like 'devices.%')
        or (override_item.value->>'module_key' = 'assign_device'
          and ((override_item.value->>'permission_key') like 'assignments.%'
            or override_item.value->>'permission_key' = 'assignment_history.view'
            or (override_item.value->>'permission_key') like 'assign_device.%'))
        or (override_item.value->>'module_key' = 'tickets'
          and (override_item.value->>'permission_key') like 'tickets.%')
        or (override_item.value->>'module_key' = 'settings'
          and (override_item.value->>'permission_key') like 'settings.%')
        or (override_item.value->>'module_key' = 'audit'
          and (override_item.value->>'permission_key') like 'audit.%')
      ) then
      raise exception 'Invalid IT Staff permission override';
    end if;
  end loop;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'module_key', module_key,
        'permission_key', permission_key,
        'override_state', override_state
      )
      order by permission_key
    ),
    '[]'::jsonb
  )
  into previous_overrides
  from public.employee_permission_overrides
  where employee_id = p_employee_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'module_key', item.value->>'module_key',
        'permission_key', item.value->>'permission_key',
        'override_state', item.value->>'override_state'
      )
      order by item.value->>'permission_key'
    ),
    '[]'::jsonb
  )
  into saved_overrides
  from jsonb_array_elements(p_overrides) item;

  delete from public.employee_permission_overrides
  where employee_id = p_employee_id;
  get diagnostics removed_count = row_count;

  insert into public.employee_permission_overrides(
    employee_id, module_key, permission_key, override_state, assigned_by
  )
  select
    p_employee_id,
    item.value->>'module_key',
    item.value->>'permission_key',
    item.value->>'override_state',
    auth.uid()
  from jsonb_array_elements(p_overrides) item;
  get diagnostics saved_count = row_count;

  insert into public.audit_logs(
    actor_profile_id, action, entity_type, entity_id, metadata
  )
  values(
    auth.uid(),
    'UPDATE',
    'employee_permission_overrides',
    p_employee_id::text,
    jsonb_build_object(
      'employee_id', p_employee_id,
      'target_role', target_profile.role,
      'previous_overrides', previous_overrides,
      'new_overrides', saved_overrides,
      'removed_overrides', removed_count,
      'saved_overrides', saved_count
    )
  );

  return jsonb_build_object(
    'employee_id', p_employee_id,
    'removed_overrides', removed_count,
    'saved_overrides', saved_count
  );
end;
$$;

revoke execute on function public.set_employee_permission_overrides(uuid, jsonb) from public, anon;
grant execute on function public.set_employee_permission_overrides(uuid, jsonb) to authenticated;

delete from public.employee_permission_overrides
where module_key = 'settings'
  and permission_key in ('settings.credentials.manage', 'settings.pages.account_security.access');
