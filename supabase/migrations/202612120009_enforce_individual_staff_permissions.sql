create or replace function public.has_system_permission(p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  current_profile public.profiles%rowtype;
  current_employee uuid;
  module_key text;
  page_key text;
  permission_allowed boolean;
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

  select * into current_profile
  from public.profiles
  where id = auth.uid()
    and is_active;
  if not found then
    return false;
  end if;
  if current_profile.role = 'administrator' then
    return true;
  end if;
  if current_profile.role <> 'it_staff' then
    return false;
  end if;

  select employee.id into current_employee
  from public.employees employee
  where employee.profile_id = current_profile.id;

  module_key := case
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
  if module_key is null then
    return false;
  end if;

  page_key := case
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

  if current_employee is not null and exists (
    select 1
    from public.employee_permission_overrides override
    where override.employee_id = current_employee
      and override.override_state = 'denied'
      and (
        override.permission_key = p_permission
        or override.permission_key = module_key || '.access'
        or (page_key is not null
          and override.permission_key = module_key || '.pages.' || page_key || '.access')
      )
  ) then
    return false;
  end if;

  if current_employee is not null and exists (
    select 1
    from public.employee_permission_overrides override
    where override.employee_id = current_employee
      and override.permission_key = p_permission
      and override.override_state = 'allowed'
  ) then
    return true;
  end if;

  select exists (
    select 1
    from public.role_permissions permission
    where permission.role = current_profile.role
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
  ) into permission_allowed;

  return permission_allowed;
end;
$$;

create or replace function public.get_my_system_permissions()
returns text[]
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  permission_key text;
  permission_keys text[] := array[
    'dashboard.view', 'dashboard.notifications.view', 'dashboard.activities.view',
    'dashboard.pages.overview.access', 'dashboard.pages.notifications.access',
    'dashboard.pages.recent_activities.access',
    'analytics.view', 'analytics.employee_usage.view', 'analytics.website_usage.view',
    'analytics.device_stats.view', 'analytics.export',
    'analytics.pages.overview.access', 'analytics.pages.employee_usage.access',
    'analytics.pages.website_usage.access', 'analytics.pages.device_statistics.access',
    'analytics.pages.reports.access',
    'schedules.view', 'schedules.create', 'schedules.edit', 'schedules.delete',
    'schedule.pages.shift_schedules.access',
    'blocking.view', 'blocking.create', 'blocking.edit', 'blocking.delete', 'blocking.assign',
    'blocking.pages.blocking_schedules.access',
    'employees.view', 'employees.create', 'employees.edit', 'employees.delete', 'employees.export',
    'employees.pages.employee_directory.access',
    'devices.view', 'devices.register', 'devices.edit', 'devices.approve', 'devices.reject',
    'devices.delete', 'devices.archive', 'devices.unarchive', 'devices.delete_permanently',
    'devices.pages.laptop_inventory.access', 'devices.pages.device_verification.access',
    'assignments.view', 'assignments.create', 'assignments.edit', 'assignments.terminate',
    'assignment_history.view', 'assign_device.pages.active_assignments.access',
    'assign_device.pages.assignment_history.access',
    'tickets.view', 'tickets.create', 'tickets.edit', 'tickets.assign', 'tickets.respond',
    'tickets.status', 'tickets.resolve', 'tickets.close', 'tickets.delete',
    'tickets.categories.view', 'tickets.categories.create', 'tickets.categories.edit',
    'tickets.categories.deactivate', 'tickets.priorities.view', 'tickets.priorities.create',
    'tickets.priorities.edit', 'tickets.priorities.deactivate', 'tickets.priorities.delete',
    'tickets.pages.ticket_management.access',
    'settings.view', 'settings.general.edit', 'settings.preferences.manage',
    'settings.theme.edit', 'settings.retention.manage', 'settings.credentials.manage',
    'settings.pages.general.access', 'settings.pages.preferences.access',
    'settings.pages.theme.access', 'settings.pages.retention.access',
    'settings.pages.account_security.access',
    'audit.view', 'audit.filter', 'audit.export', 'audit.pages.audit_trail.access'
  ];
  result text[] := array[]::text[];
begin
  if auth.uid() is null then
    raise exception 'Sign in is required';
  end if;

  foreach permission_key in array permission_keys loop
    if public.has_system_permission(permission_key) then
      result := array_append(result, permission_key);
    end if;
  end loop;
  return result;
end;
$$;

create or replace function public.has_laptop_lifecycle_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_permission in ('devices.archive', 'devices.unarchive', 'devices.delete_permanently')
    and public.has_system_permission(p_permission);
$$;

create or replace function public.has_ticket_configuration_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_permission in (
      'tickets.categories.view', 'tickets.categories.create',
      'tickets.categories.edit', 'tickets.categories.deactivate',
      'tickets.priorities.view', 'tickets.priorities.create',
      'tickets.priorities.edit', 'tickets.priorities.deactivate',
      'tickets.priorities.delete'
    )
    and public.has_system_permission(p_permission);
$$;

create or replace function public.has_ticket_operations_permission()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_system_permission('tickets.create')
    or public.has_system_permission('tickets.edit')
    or public.has_system_permission('tickets.assign')
    or public.has_system_permission('tickets.respond')
    or public.has_system_permission('tickets.status')
    or public.has_system_permission('tickets.resolve')
    or public.has_system_permission('tickets.close')
    or public.has_system_permission('tickets.delete');
$$;

delete from public.role_permissions
where role = 'it_staff'
  and permission in ('devices.manage', 'tickets.manage');

revoke all on function public.has_system_permission(text) from public, anon;
revoke all on function public.get_my_system_permissions() from public, anon;
revoke all on function public.has_laptop_lifecycle_permission(text) from public, anon;
revoke all on function public.has_ticket_configuration_permission(text) from public, anon;
revoke all on function public.has_ticket_operations_permission() from public, anon;
grant execute on function public.has_system_permission(text) to authenticated;
grant execute on function public.get_my_system_permissions() to authenticated;
grant execute on function public.has_laptop_lifecycle_permission(text) to authenticated;
grant execute on function public.has_ticket_configuration_permission(text) to authenticated;
grant execute on function public.has_ticket_operations_permission() to authenticated;

do $$
declare
  policy_row record;
  scoped_tables text[] := array[
    'profiles', 'employees', 'devices', 'device_approval_requests',
    'employee_device_assignments', 'schedules', 'daily_schedule_rules',
    'employee_daily_schedule_assignments', 'work_sessions', 'website_templates',
    'website_template_domains', 'website_assignments', 'website_usage_logs',
    'website_block_events', 'tickets', 'ticket_messages', 'ticket_attachments',
    'notifications', 'ticket_categories', 'ticket_priorities',
    'ticket_category_priorities', 'system_settings', 'role_permissions',
    'user_roles', 'employee_permission_overrides', 'audit_logs',
    'retention_logs', 'extension_versions', 'heartbeat_logs',
    'device_platform_history', 'employee_monitoring_events',
    'device_connection_state'
  ];
begin
  for policy_row in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = any(scoped_tables)
  loop
    execute format('drop policy %I on %I.%I',
      policy_row.policyname, policy_row.schemaname, policy_row.tablename);
  end loop;
end;
$$;

create policy "profiles read self or permitted staff" on public.profiles
  for select using (
    (id = auth.uid() and (role <> 'employee' or public.current_employee_id() is not null))
    or public.is_administrator()
    or public.has_system_permission('employees.view')
  );
create policy "profiles update administrator only" on public.profiles
  for update using (public.is_administrator())
  with check (public.is_administrator());

create policy "employees read self or permitted staff" on public.employees
  for select using (
    public.is_administrator()
    or public.has_system_permission('employees.view')
    or (profile_id = auth.uid() and public.current_employee_id() = id)
  );
create policy "employees insert permitted" on public.employees
  for insert with check (public.has_system_permission('employees.create'));
create policy "employees update permitted" on public.employees
  for update using (public.has_system_permission('employees.edit'))
  with check (public.has_system_permission('employees.edit'));
create policy "employees delete permitted" on public.employees
  for delete using (public.has_system_permission('employees.delete'));
revoke insert, update, delete on public.employees from anon, authenticated;

create policy "devices read permitted" on public.devices
  for select using (public.has_system_permission('devices.view'));
create policy "devices insert permitted" on public.devices
  for insert with check (
    public.has_system_permission('devices.register')
    and authorization_status = 'pending_verification'
    and availability = 'available'
    and device_credential_hash is null
    and installation_id is null
    and public_key is null
  );
create policy "devices update permitted" on public.devices
  for update using (public.has_system_permission('devices.edit'))
  with check (public.has_system_permission('devices.edit'));
create policy "devices delete permitted" on public.devices
  for delete using (public.has_system_permission('devices.delete'));
revoke insert, update, delete on public.devices from anon, authenticated;
grant insert(name, model, device_type, serial_number, asset_id, brand, specifications)
  on public.devices to authenticated;
grant update(name, model, device_type, serial_number, asset_id, brand, specifications)
  on public.devices to authenticated;

create policy "device requests read permitted" on public.device_approval_requests
  for select using (public.has_system_permission('devices.view'));

create policy "assignments read self or permitted staff" on public.employee_device_assignments
  for select using (
    public.has_system_permission('assignments.view')
    or employee_id = public.current_employee_id()
  );

create policy "schedules read self or permitted staff" on public.schedules
  for select using (
    public.has_system_permission('schedules.view')
    or employee_id = public.current_employee_id()
    or exists (
      select 1 from public.employee_daily_schedule_assignments assignment
      where assignment.template_schedule_id = id
        and assignment.employee_id = public.current_employee_id()
    )
    or exists (
      select 1 from public.work_sessions session
      where session.schedule_id = id
        and session.employee_id = public.current_employee_id()
    )
  );
create policy "schedules insert permitted" on public.schedules
  for insert with check (public.has_system_permission('schedules.create'));
create policy "schedules update permitted" on public.schedules
  for update using (public.has_system_permission('schedules.edit'))
  with check (public.has_system_permission('schedules.edit'));
create policy "schedules delete permitted" on public.schedules
  for delete using (public.has_system_permission('schedules.delete'));

create policy "daily rules read permitted" on public.daily_schedule_rules
  for select using (
    public.has_system_permission('schedules.view')
    or exists (
      select 1
      from public.schedules schedule
      where schedule.id = schedule_id
        and (
          schedule.employee_id = public.current_employee_id()
          or exists (
            select 1 from public.employee_daily_schedule_assignments assignment
            where assignment.template_schedule_id = schedule.id
              and assignment.employee_id = public.current_employee_id()
          )
          or exists (
            select 1 from public.work_sessions session
            where session.schedule_id = schedule.id
              and session.employee_id = public.current_employee_id()
          )
        )
    )
  );
create policy "daily rules insert permitted" on public.daily_schedule_rules
  for insert with check (public.has_system_permission('schedules.create'));
create policy "daily rules update permitted" on public.daily_schedule_rules
  for update using (public.has_system_permission('schedules.edit'))
  with check (public.has_system_permission('schedules.edit'));
create policy "daily rules delete permitted" on public.daily_schedule_rules
  for delete using (public.has_system_permission('schedules.delete'));

create policy "daily assignments read self or permitted staff" on public.employee_daily_schedule_assignments
  for select using (
    public.has_system_permission('schedules.view')
    or employee_id = public.current_employee_id()
  );
create policy "daily assignments insert permitted" on public.employee_daily_schedule_assignments
  for insert with check (public.has_system_permission('schedules.edit'));
create policy "daily assignments update permitted" on public.employee_daily_schedule_assignments
  for update using (public.has_system_permission('schedules.edit'))
  with check (public.has_system_permission('schedules.edit'));
create policy "daily assignments delete permitted" on public.employee_daily_schedule_assignments
  for delete using (public.has_system_permission('schedules.delete'));

create policy "sessions read self or permitted staff" on public.work_sessions
  for select using (
    public.has_system_permission('analytics.employee_usage.view')
    or employee_id = public.current_employee_id()
  );

create policy "website templates read permitted" on public.website_templates
  for select using (public.has_system_permission('blocking.view'));
create policy "website templates insert permitted" on public.website_templates
  for insert with check (public.has_system_permission('blocking.create'));
create policy "website templates update permitted" on public.website_templates
  for update using (public.has_system_permission('blocking.edit'))
  with check (public.has_system_permission('blocking.edit'));
create policy "website templates delete permitted" on public.website_templates
  for delete using (public.has_system_permission('blocking.delete'));

create policy "template domains read permitted" on public.website_template_domains
  for select using (public.has_system_permission('blocking.view'));
create policy "template domains insert permitted" on public.website_template_domains
  for insert with check (public.has_system_permission('blocking.create'));
create policy "template domains update permitted" on public.website_template_domains
  for update using (public.has_system_permission('blocking.edit'))
  with check (public.has_system_permission('blocking.edit'));
create policy "template domains delete permitted" on public.website_template_domains
  for delete using (public.has_system_permission('blocking.delete'));

create policy "website assignments read self or permitted staff" on public.website_assignments
  for select using (
    public.has_system_permission('blocking.view')
    or employee_id = public.current_employee_id()
  );
create policy "website assignments insert permitted" on public.website_assignments
  for insert with check (public.has_system_permission('blocking.assign'));
create policy "website assignments update permitted" on public.website_assignments
  for update using (public.has_system_permission('blocking.assign'))
  with check (public.has_system_permission('blocking.assign'));
create policy "website assignments delete permitted" on public.website_assignments
  for delete using (public.has_system_permission('blocking.assign'));

create policy "website usage read self or permitted staff" on public.website_usage_logs
  for select using (
    public.has_system_permission('analytics.website_usage.view')
    or employee_id = public.current_employee_id()
  );
create policy "website usage insert verified employee" on public.website_usage_logs
  for insert with check (
    employee_id = public.current_employee_id()
    and exists (
      select 1
      from public.employee_device_assignments assignment
      join public.devices device on device.id = assignment.device_id
      where assignment.employee_id = public.current_employee_id()
        and assignment.device_id = website_usage_logs.device_id
        and assignment.status = 'active'
        and device.authorization_status = 'approved'
    )
  );

create policy "block events read self or permitted staff" on public.website_block_events
  for select using (
    public.has_system_permission('analytics.website_usage.view')
    or employee_id = public.current_employee_id()
  );
create policy "block events insert verified employee" on public.website_block_events
  for insert with check (
    employee_id = public.current_employee_id()
    and exists (
      select 1
      from public.employee_device_assignments assignment
      join public.devices device on device.id = assignment.device_id
      where assignment.employee_id = public.current_employee_id()
        and assignment.device_id = website_block_events.device_id
        and assignment.status = 'active'
        and device.authorization_status = 'approved'
    )
  );

create policy "tickets read self or permitted staff" on public.tickets
  for select using (
    public.has_system_permission('tickets.view')
    or employee_id = public.current_employee_id()
  );
create policy "tickets insert self or permitted staff" on public.tickets
  for insert with check (
    status = 'open'
    and assigned_to is null
    and (
      employee_id = public.current_employee_id()
      or public.has_system_permission('tickets.create')
    )
  );
create policy "tickets update permitted" on public.tickets
  for update using (
    public.has_system_permission('tickets.edit')
    or public.has_system_permission('tickets.assign')
    or public.has_system_permission('tickets.status')
    or public.has_system_permission('tickets.resolve')
    or public.has_system_permission('tickets.close')
  )
  with check (
    public.has_system_permission('tickets.edit')
    or public.has_system_permission('tickets.assign')
    or public.has_system_permission('tickets.status')
    or public.has_system_permission('tickets.resolve')
    or public.has_system_permission('tickets.close')
  );
create policy "tickets delete permitted" on public.tickets
  for delete using (public.has_system_permission('tickets.delete'));

create or replace function public.enforce_ticket_update_permissions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.assigned_to is distinct from old.assigned_to
    and not public.has_system_permission('tickets.assign') then
    raise exception 'Ticket assignment permission is required';
  end if;

  if new.status is distinct from old.status then
    if new.status = 'closed' then
      if not public.has_system_permission('tickets.close') then
        raise exception 'Ticket close permission is required';
      end if;
    elsif new.status = 'resolved' then
      if not public.has_system_permission('tickets.resolve') then
        raise exception 'Ticket resolve permission is required';
      end if;
    elsif not public.has_system_permission('tickets.status') then
      raise exception 'Ticket status permission is required';
    end if;
  end if;

  if (new.employee_id, new.subject, new.description, new.category_id, new.priority)
    is distinct from
    (old.employee_id, old.subject, old.description, old.category_id, old.priority)
    and not public.has_system_permission('tickets.edit') then
    raise exception 'Ticket edit permission is required';
  end if;

  return new;
end;
$$;
revoke all on function public.enforce_ticket_update_permissions() from public, anon, authenticated;
drop trigger if exists enforce_ticket_update_permissions on public.tickets;
create trigger enforce_ticket_update_permissions
  before update on public.tickets
  for each row execute function public.enforce_ticket_update_permissions();

create policy "ticket messages read self or permitted staff" on public.ticket_messages
  for select using (
    public.has_system_permission('tickets.view')
    or exists (
      select 1 from public.tickets ticket
      where ticket.id = ticket_id
        and ticket.employee_id = public.current_employee_id()
    )
  );
create policy "ticket messages insert self or permitted staff" on public.ticket_messages
  for insert with check (
    (author_profile_id = auth.uid() and exists (
      select 1 from public.tickets ticket
      where ticket.id = ticket_id
        and ticket.employee_id = public.current_employee_id()
    ))
    or (
      public.has_system_permission('tickets.respond')
      and author_profile_id = auth.uid()
    )
  );
create policy "ticket messages update permitted" on public.ticket_messages
  for update using (public.has_system_permission('tickets.respond'))
  with check (public.has_system_permission('tickets.respond'));
create policy "ticket messages delete permitted" on public.ticket_messages
  for delete using (public.has_system_permission('tickets.delete'));

create policy "ticket attachments read self or permitted staff" on public.ticket_attachments
  for select using (
    public.has_system_permission('tickets.view')
    or exists (
      select 1 from public.tickets ticket
      where ticket.id = ticket_id
        and ticket.employee_id = public.current_employee_id()
    )
  );
create policy "ticket attachments insert self or permitted staff" on public.ticket_attachments
  for insert with check (
    (uploaded_by = auth.uid() and exists (
      select 1 from public.tickets ticket
      where ticket.id = ticket_id
        and ticket.employee_id = public.current_employee_id()
    ))
    or (
      public.has_system_permission('tickets.respond')
      and uploaded_by = auth.uid()
    )
  );
create policy "ticket attachments delete permitted" on public.ticket_attachments
  for delete using (public.has_system_permission('tickets.delete'));

create policy "notifications read recipient or administrator" on public.notifications
  for select using (recipient_profile_id = auth.uid() or public.is_administrator());
create policy "notifications mark own read" on public.notifications
  for update using (recipient_profile_id = auth.uid())
  with check (recipient_profile_id = auth.uid());
create policy "notifications administrator manage" on public.notifications
  for all using (public.is_administrator())
  with check (public.is_administrator());
revoke update on public.notifications from anon, authenticated;
grant update(is_read) on public.notifications to authenticated;

create policy "ticket categories read permitted" on public.ticket_categories
  for select using (
    public.has_ticket_configuration_permission('tickets.categories.view')
    or public.has_ticket_configuration_permission('tickets.categories.create')
    or public.has_ticket_configuration_permission('tickets.categories.edit')
    or public.has_system_permission('tickets.view')
  );
create policy "ticket categories insert permitted" on public.ticket_categories
  for insert with check (public.has_ticket_configuration_permission('tickets.categories.create'));
create policy "ticket categories update permitted" on public.ticket_categories
  for update using (
    public.has_ticket_configuration_permission('tickets.categories.edit')
    or public.has_ticket_configuration_permission('tickets.categories.deactivate')
  )
  with check (
    public.has_ticket_configuration_permission('tickets.categories.edit')
    or public.has_ticket_configuration_permission('tickets.categories.deactivate')
  );
create policy "ticket categories delete permitted" on public.ticket_categories
  for delete using (public.has_ticket_configuration_permission('tickets.categories.deactivate'));

create policy "ticket priorities read permitted" on public.ticket_priorities
  for select using (
    public.has_ticket_configuration_permission('tickets.priorities.view')
    or public.has_ticket_configuration_permission('tickets.priorities.create')
    or public.has_ticket_configuration_permission('tickets.priorities.edit')
    or public.has_system_permission('tickets.view')
  );
create policy "ticket priorities insert permitted" on public.ticket_priorities
  for insert with check (public.has_ticket_configuration_permission('tickets.priorities.create'));
create policy "ticket priorities update permitted" on public.ticket_priorities
  for update using (
    public.has_ticket_configuration_permission('tickets.priorities.edit')
    or public.has_ticket_configuration_permission('tickets.priorities.deactivate')
  )
  with check (
    public.has_ticket_configuration_permission('tickets.priorities.edit')
    or public.has_ticket_configuration_permission('tickets.priorities.deactivate')
  );
create policy "ticket priorities delete permitted" on public.ticket_priorities
  for delete using (public.has_ticket_configuration_permission('tickets.priorities.delete'));

create policy "ticket category priorities read permitted" on public.ticket_category_priorities
  for select using (
    public.has_system_permission('tickets.view')
    or public.has_ticket_configuration_permission('tickets.categories.view')
    or public.has_ticket_configuration_permission('tickets.priorities.view')
  );
create policy "ticket category priorities manage permitted" on public.ticket_category_priorities
  for all using (
    public.has_ticket_configuration_permission('tickets.priorities.edit')
    or public.has_ticket_configuration_permission('tickets.categories.edit')
  )
  with check (
    public.has_ticket_configuration_permission('tickets.priorities.edit')
    or public.has_ticket_configuration_permission('tickets.categories.edit')
  );

create policy "settings read permitted" on public.system_settings
  for select using (
    (public.has_system_permission('settings.view')
      and key not like '%credential%'
      and key not like '%secret%')
    or public.has_system_permission(case
      when key in ('system_preferences', 'dashboard_defaults') then 'settings.preferences.manage'
      when key in ('theme', 'appearance') then 'settings.theme.edit'
      when key like '%retention%' then 'settings.retention.manage'
      when key like '%credential%' or key like '%secret%' then 'settings.credentials.manage'
      else 'settings.general.edit'
    end)
  );
create policy "settings insert permitted" on public.system_settings
  for insert with check (
    public.has_system_permission(case
      when key in ('system_preferences', 'dashboard_defaults') then 'settings.preferences.manage'
      when key in ('theme', 'appearance') then 'settings.theme.edit'
      when key like '%retention%' then 'settings.retention.manage'
      when key like '%credential%' or key like '%secret%' then 'settings.credentials.manage'
      else 'settings.general.edit'
    end)
  );
create policy "settings update permitted" on public.system_settings
  for update using (
    public.has_system_permission(case
      when key in ('system_preferences', 'dashboard_defaults') then 'settings.preferences.manage'
      when key in ('theme', 'appearance') then 'settings.theme.edit'
      when key like '%retention%' then 'settings.retention.manage'
      when key like '%credential%' or key like '%secret%' then 'settings.credentials.manage'
      else 'settings.general.edit'
    end)
  )
  with check (
    public.has_system_permission(case
      when key in ('system_preferences', 'dashboard_defaults') then 'settings.preferences.manage'
      when key in ('theme', 'appearance') then 'settings.theme.edit'
      when key like '%retention%' then 'settings.retention.manage'
      when key like '%credential%' or key like '%secret%' then 'settings.credentials.manage'
      else 'settings.general.edit'
    end)
  );
create policy "settings delete administrator only" on public.system_settings
  for delete using (public.is_administrator());

create policy "role permissions read self or administrator" on public.role_permissions
  for select using (
    public.is_administrator()
    or exists (
      select 1 from public.profiles profile
      where profile.id = auth.uid()
        and profile.is_active
        and profile.role = role_permissions.role
    )
  );
create policy "role permissions administrator manage" on public.role_permissions
  for all using (public.is_administrator())
  with check (public.is_administrator());
create policy "user roles read self or administrator" on public.user_roles
  for select using (profile_id = auth.uid() or public.is_administrator());
create policy "user roles administrator manage" on public.user_roles
  for all using (public.is_administrator())
  with check (public.is_administrator());
create policy "permission overrides administrator only" on public.employee_permission_overrides
  for all using (public.is_administrator())
  with check (public.is_administrator());

create policy "audit logs read permitted" on public.audit_logs
  for select using (public.has_system_permission('audit.view'));
create policy "retention logs read permitted" on public.retention_logs
  for select using (
    public.is_administrator()
    or public.has_system_permission('settings.retention.manage')
  );
create policy "extension versions published or administrator" on public.extension_versions
  for select using (is_published or public.is_administrator());
create policy "extension versions administrator manage" on public.extension_versions
  for all using (public.is_administrator())
  with check (public.is_administrator());

create policy "heartbeats read self or permitted staff" on public.heartbeat_logs
  for select using (
    public.has_system_permission('analytics.employee_usage.view')
    or employee_id = public.current_employee_id()
  );
create policy "heartbeats insert verified employee" on public.heartbeat_logs
  for insert with check (employee_id = public.current_employee_id());
create policy "device platform history read permitted" on public.device_platform_history
  for select using (public.has_system_permission('devices.view'));
create policy "monitoring events read permitted" on public.employee_monitoring_events
  for select using (
    public.has_system_permission('analytics.employee_usage.view')
    or employee_id = public.current_employee_id()
  );
create policy "connection state read permitted" on public.device_connection_state
  for select using (
    public.has_system_permission('analytics.employee_usage.view')
    or employee_id = public.current_employee_id()
  );

drop policy if exists "ticket attachments authorized staff read" on storage.objects;
drop policy if exists "ticket attachments authorized upload" on storage.objects;
drop policy if exists "ticket attachments employee upload" on storage.objects;
drop policy if exists "ticket attachments owner or authorized staff read" on storage.objects;
drop policy if exists "ticket attachments authorized staff delete" on storage.objects;
create policy "ticket attachments authorized staff read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'ticket-attachments'
    and (
      owner_id = auth.uid()::text
      or exists (
        select 1
        from public.ticket_attachments attachment
        join public.tickets ticket on ticket.id = attachment.ticket_id
        where attachment.storage_path = storage.objects.name
          and (
            public.has_system_permission('tickets.view')
            or ticket.employee_id = public.current_employee_id()
          )
      )
    )
  );
create policy "ticket attachments authorized upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'ticket-attachments'
    and owner_id = auth.uid()::text
    and (
      public.has_system_permission('tickets.respond')
      or public.current_employee_id() is not null
    )
  );
create policy "ticket attachments authorized staff delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'ticket-attachments'
    and owner_id = auth.uid()::text
    and (
      public.has_system_permission('tickets.delete')
      or public.has_system_permission('tickets.respond')
    )
  );

do $$
declare
  function_row record;
  original_definition text;
  updated_definition text;
  guard_pattern text :=
    'if[[:space:]]+not[[:space:]]+public\.is_administrator\(\)[[:space:]]+then[[:space:]]+raise[[:space:]]+exception[[:space:]]+''Forbidden'';[[:space:]]*end[[:space:]]+if;';
begin
  for function_row in
    select * from (values
      ('public.verify_device_registration_request(uuid)', 'devices.approve'),
      ('public.approve_employee_device_registration_request(uuid)', 'devices.approve'),
      ('public.reject_employee_device_registration_request(uuid,text)', 'devices.reject'),
      ('public.assign_employee_laptop(uuid,uuid)', 'assignments.create'),
      ('public.terminate_employee_device_assignment(uuid)', 'assignments.terminate'),
      ('public.reconcile_stale_device_connections()', 'employees.view')
    ) as functions(signature, permission_key)
  loop
    original_definition := pg_get_functiondef(function_row.signature::regprocedure);
    updated_definition := regexp_replace(
      original_definition,
      guard_pattern,
      format(
        'if not public.has_system_permission(%L) then raise exception ''Forbidden''; end if;',
        function_row.permission_key
      ),
      'gi'
    );
    if updated_definition = original_definition then
      raise exception 'Expected administrator guard not found in %', function_row.signature;
    end if;
    execute updated_definition;
  end loop;

  original_definition := pg_get_functiondef(
    'public.terminate_work_session(uuid)'::regprocedure
  );
  updated_definition := regexp_replace(
    original_definition,
    'if[[:space:]]+not[[:space:]]+public\.is_admin\(\)[[:space:]]+then[[:space:]]+raise[[:space:]]+exception[[:space:]]+''Forbidden'';[[:space:]]*end[[:space:]]+if;',
    'if not public.is_administrator() then raise exception ''Forbidden''; end if;',
    'gi'
  );
  if updated_definition = original_definition then
    raise exception 'Expected administrator-only session termination guard was not found';
  end if;
  execute updated_definition;

  for function_row in
    select * from (values
      ('public.assign_employee_device(uuid,uuid)', 'assignments.create'),
      ('public.change_website_assignment_template(uuid,uuid,uuid,uuid)', 'blocking.assign'),
      ('public.get_work_session_time_totals(timestamp with time zone,timestamp with time zone)', 'analytics.employee_usage.view'),
      ('public.get_device_inventory_actionability()', 'devices.view')
    ) as functions(signature, permission_key)
  loop
    original_definition := pg_get_functiondef(function_row.signature::regprocedure);
    updated_definition := regexp_replace(
      original_definition,
      'if[[:space:]]+not[[:space:]]+public\.is_admin\(\)[[:space:]]+then[[:space:]]+raise[[:space:]]+exception[[:space:]]+''Forbidden'';[[:space:]]*end[[:space:]]+if;',
      format(
        'if not public.has_system_permission(%L) then raise exception ''Forbidden''; end if;',
        function_row.permission_key
      ),
      'gi'
    );
    if updated_definition = original_definition then
      raise exception 'Expected administrator guard not found in %', function_row.signature;
    end if;
    execute updated_definition;
  end loop;

  for function_row in
    select * from (values
      ('public.get_idle_detection_settings()'),
      ('public.get_employee_monitoring_sync_enabled()'),
      ('public.get_employee_session_activity_tracking_enabled()')
    ) as functions(signature)
  loop
    original_definition := pg_get_functiondef(function_row.signature::regprocedure);
    updated_definition := regexp_replace(
      original_definition,
      'if[[:space:]]+public\.current_employee_id\(\)[[:space:]]+is[[:space:]]+null[[:space:]]+and[[:space:]]+not[[:space:]]+public\.is_admin\(\)[[:space:]]+then[[:space:]]+raise[[:space:]]+exception[[:space:]]+''Forbidden'';[[:space:]]*end[[:space:]]+if;',
      'if public.current_employee_id() is null and not public.has_system_permission(''settings.general.edit'') then raise exception ''Forbidden''; end if;',
      'gi'
    );
    if updated_definition = original_definition then
      raise exception 'Expected settings authorization guard not found in %', function_row.signature;
    end if;
    execute updated_definition;
  end loop;

  original_definition := pg_get_functiondef(
    'public.search_audit_logs(text,text,text,text,text,date,date,text,integer,integer,text)'::regprocedure
  );
  updated_definition := regexp_replace(
    original_definition,
    'if[[:space:]]+not[[:space:]]+public\.is_administrator\(\)[[:space:]]+then[[:space:]]+raise[[:space:]]+exception[[:space:]]+''Administrator access is required to view audit logs'';[[:space:]]*end[[:space:]]+if;',
    'if not public.has_system_permission(''audit.view'') then raise exception ''Forbidden''; end if;',
    'gi'
  );
  if updated_definition = original_definition then
    raise exception 'Expected audit search authorization guard was not found';
  end if;
  execute updated_definition;
end;
$$;

do $$
declare
  original_definition text;
  updated_definition text;
begin
  original_definition := pg_get_functiondef(
    'public.set_employee_permission_overrides_without_notifications(uuid,jsonb)'::regprocedure
  );
  updated_definition := replace(
    original_definition,
    $needle$'devices.delete',$needle$,
    $replacement$'devices.delete', 'devices.archive', 'devices.unarchive', 'devices.delete_permanently',$replacement$
  );
  if updated_definition = original_definition then
    raise exception 'Could not add laptop lifecycle keys to individual permission validation';
  end if;
  execute updated_definition;
end;
$$;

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
  employee_row public.employees%rowtype;
  profile_row public.profiles%rowtype;
begin
  if auth.uid() is null or not public.has_system_permission('employees.edit') then
    raise exception 'Employee editing permission is required';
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
  if not found or profile_row.role <> 'employee' then
    raise exception 'Only employee accounts can be edited here';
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
  profile_found boolean;
begin
  if auth.uid() is null or not public.has_system_permission('employees.create') then
    raise exception 'Employee creation permission is required';
  end if;
  if p_profile_id is null or p_email is null or p_full_name is null
    or p_employee_number is null then
    raise exception 'Employee identity fields are required';
  end if;

  select * into existing_profile
  from public.profiles
  where id = p_profile_id or lower(email) = lower(p_email)
  for update;
  profile_found := found;
  if profile_found and existing_profile.id <> p_profile_id then
    raise exception 'This email is already linked to another profile';
  end if;
  if profile_found and existing_profile.role <> 'employee' then
    raise exception 'Only an existing employee account can be restored by this operation';
  end if;
  if profile_found then
    if lower(existing_profile.email) <> lower(p_email) then
      raise exception 'Employee email changes must use the account email workflow';
    end if;
    select * into existing_employee
    from public.employees
    where profile_id = p_profile_id
    for update;
    if found and existing_employee.status <> 'inactive'
    then
      raise exception 'This employee already exists in the directory';
    end if;
  end if;

  if profile_found then
    update public.profiles
    set email = lower(p_email),
        full_name = p_full_name,
        phone = p_phone,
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
  where profile_id = p_profile_id or employee_number = p_employee_number
  for update;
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
