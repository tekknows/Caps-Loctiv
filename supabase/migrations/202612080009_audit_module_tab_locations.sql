alter table public.audit_logs
  add column if not exists location_tab text;

create or replace function public.resolve_audit_location(
  p_module text,
  p_location_tab text,
  p_action text,
  p_entity_type text,
  p_new_values jsonb,
  p_metadata jsonb
) returns table(module text, location_tab text)
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  legacy_module text := coalesce(p_module, '');
  entity_name text := coalesce(p_entity_type, '');
  route_name text;
  tab_name text;
begin
  if legacy_module in ('Dashboard', 'Analytics', 'Schedules', 'Website Blocking',
    'Assign Employee', 'Employees', 'Devices', 'Tickets', 'Audit Trail', 'Settings') then
    module := legacy_module;
  else
    module := case legacy_module
      when 'Employee Management' then 'Employees'
      when 'Device Management' then 'Devices'
      when 'Laptops' then 'Devices'
      when 'Device Assignment' then 'Assign Employee'
      when 'Device Registration' then 'Assign Employee'
      when 'Website Verification' then 'Assign Employee'
      when 'Shift Schedule' then 'Schedules'
      when 'Schedule Templates' then 'Schedules'
      when 'Website Blocking Templates' then 'Website Blocking'
      when 'Website Blocking' then 'Website Blocking'
      when 'Ticket Management' then 'Tickets'
      when 'System Settings' then 'Settings'
      when 'Employee Requests' then 'Employees'
      when 'Authentication' then 'Audit Trail'
      when 'Report Exports' then null
      else null
    end;
  end if;

  if legacy_module = 'Report Exports' then
    route_name := coalesce(p_new_values->>'module', p_metadata->>'module');
    module := case route_name
      when 'dashboard' then 'Dashboard'
      when 'analytics' then 'Analytics'
      when 'schedules' then 'Schedules'
      when 'blocking' then 'Website Blocking'
      when 'assign-device' then 'Assign Employee'
      when 'employees' then 'Employees'
      when 'devices' then 'Devices'
      when 'tickets' then 'Tickets'
      when 'audit-trail' then 'Audit Trail'
      when 'settings' then 'Settings'
      else coalesce(module, 'Audit Trail')
    end;
    if route_name in ('schedules', 'blocking', 'assign-device', 'employees',
      'devices', 'tickets', 'settings', 'analytics') then
      tab_name := coalesce(p_location_tab, p_new_values->>'tab');
      if tab_name is null then
        tab_name := case route_name
          when 'schedules' then 'Shift Schedule'
          when 'blocking' then 'Website Schedule'
          when 'assign-device' then 'Active Assignments'
          when 'employees' then 'Employees'
          when 'devices' then 'Device Inventory'
          when 'tickets' then 'Open Tickets'
          when 'settings' then 'General'
          when 'analytics' then 'Website Usage'
        end;
      end if;
    end if;
  elsif p_location_tab is not null then
    tab_name := p_location_tab;
  else
    tab_name := case
      when entity_name in ('profiles', 'employees') then 'Employees'
      when entity_name = 'devices' then 'Device Inventory'
      when entity_name = 'employee_device_assignments' then
        case when p_action = 'UNASSIGN' then 'Assignment History' else 'Active Assignments' end
      when entity_name = 'device_approval_requests' then 'Device Registration Requests'
      when entity_name in ('schedules', 'daily_schedule_rules') then 'Schedule Templates'
      when entity_name = 'employee_daily_schedule_assignments' then 'Shift Schedule'
      when entity_name in ('website_templates', 'website_template_domains') then 'Blocked Templates'
      when entity_name = 'website_assignments' then 'Website Schedule'
      when entity_name in ('tickets', 'ticket_messages', 'ticket_attachments') then 'All Tickets'
      when entity_name = 'ticket_categories' then 'Categories'
      when entity_name in ('user_roles', 'role_permissions') then 'Roles & Access'
      when entity_name = 'system_settings'
        and coalesce(p_new_values->>'key', p_metadata->>'key') = 'schedule_night_policy' then 'Schedule Policy'
      when entity_name = 'system_settings' then 'General'
      else case legacy_module
        when 'Employee Management' then 'Employees'
        when 'Device Management' then 'Device Inventory'
        when 'Device Assignment' then
          case when p_action = 'UNASSIGN' then 'Assignment History' else 'Active Assignments' end
        when 'Device Registration' then 'Device Registration Requests'
        when 'Website Verification' then 'Device Registration Requests'
        when 'Shift Schedule' then 'Shift Schedule'
        when 'Schedule Templates' then 'Schedule Templates'
        when 'Website Blocking Templates' then 'Blocked Templates'
        when 'Website Blocking' then 'Website Schedule'
        when 'Ticket Management' then 'All Tickets'
        when 'System Settings' then 'General'
        when 'Employee Requests' then 'Employees'
        else null
      end
    end;
  end if;

  if module is null then module := 'Audit Trail'; end if;
  location_tab := tab_name;
  return next;
end;
$$;

revoke all on function public.resolve_audit_location(text, text, text, text, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.normalize_audit_location()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  resolved record;
begin
  select * into resolved
  from public.resolve_audit_location(
    new.module, new.location_tab, new.action, new.entity_type, new.new_values, new.metadata
  );
  new.module := resolved.module;
  new.location_tab := resolved.location_tab;
  return new;
end;
$$;

revoke all on function public.normalize_audit_location() from public, anon, authenticated;
drop trigger if exists normalize_audit_location on public.audit_logs;
create trigger normalize_audit_location
before insert or update of module, location_tab, action, entity_type, new_values, metadata
on public.audit_logs
for each row execute function public.normalize_audit_location();

update public.audit_logs
set module = module;

drop function if exists public.record_admin_audit_event(text, text, text, text, jsonb, jsonb, text, text);

create or replace function public.record_admin_audit_event(
  p_module text,
  p_action text,
  p_description text,
  p_record_id text default null,
  p_old_values jsonb default null,
  p_new_values jsonb default null,
  p_remark text default null,
  p_status text default 'success',
  p_tab text default null
) returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_id uuid := auth.uid();
  actor_role_value text;
  actor_name_value text;
  location_row record;
  inserted_id bigint;
begin
  if not public.is_admin() then
    raise exception 'Active administrator or IT staff access is required to record this audit event';
  end if;
  if p_module is null or p_module not in (
    'Authentication', 'Employee Management', 'Device Management', 'Device Assignment',
    'Device Registration', 'Shift Schedule', 'Schedule Templates', 'Website Blocking',
    'Website Blocking Templates', 'Website Verification', 'Employee Requests',
    'Ticket Management', 'System Settings', 'Report Exports',
    'Dashboard', 'Analytics', 'Schedules', 'Assign Employee', 'Employees', 'Devices', 'Laptops',
    'Tickets', 'Audit Trail', 'Settings'
  ) then raise exception 'Unsupported audit module'; end if;
  if p_action is null or p_action not in (
    'CREATE', 'UPDATE', 'DELETE', 'ASSIGN', 'UNASSIGN', 'APPROVE', 'REJECT',
    'ACTIVATE', 'DEACTIVATE', 'LOGIN', 'LOGOUT', 'EXPORT', 'REVOKE', 'ARCHIVE', 'UNARCHIVE'
  ) then raise exception 'Unsupported audit action'; end if;
  if p_description is null or length(trim(p_description)) = 0 or length(p_description) > 1000 then
    raise exception 'Audit description is required and must be 1000 characters or fewer';
  end if;
  if p_status is null or p_status not in ('success', 'failure') then
    raise exception 'Unsupported audit status';
  end if;
  if p_tab is not null and length(p_tab) > 100 then raise exception 'Audit tab name is too long'; end if;

  select * into location_row
  from public.resolve_audit_location(
    p_module, p_tab, p_action, p_module, p_new_values,
    jsonb_build_object('remark', p_remark)
  );
  select profile.role::text, coalesce(profile.full_name, profile.email)
  into actor_role_value, actor_name_value
  from public.profiles profile
  where profile.id = actor_id;

  insert into public.audit_logs(
    actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
    module, location_tab, description, record_id, old_values, new_values,
    search_text, ip_address, status, metadata
  ) values (
    actor_id,
    coalesce(actor_role_value, 'administrator'),
    coalesce(actor_name_value, 'Administrator'),
    p_action,
    p_module,
    p_record_id,
    location_row.module,
    location_row.location_tab,
    trim(p_description),
    p_record_id,
    public.audit_safe_values(p_old_values),
    public.audit_safe_values(p_new_values),
    lower(concat_ws(' ', actor_name_value, actor_role_value, location_row.module,
      location_row.location_tab, p_action, trim(p_description), p_record_id,
      public.audit_safe_values(p_old_values)::text, public.audit_safe_values(p_new_values)::text)),
    inet_client_addr(),
    p_status,
    jsonb_strip_nulls(jsonb_build_object('remark', nullif(trim(p_remark), '')))
  )
  returning id into inserted_id;
  return inserted_id;
end;
$$;

revoke all on function public.record_admin_audit_event(text, text, text, text, jsonb, jsonb, text, text, text) from public, anon;
grant execute on function public.record_admin_audit_event(text, text, text, text, jsonb, jsonb, text, text, text) to authenticated;

drop function if exists public.search_audit_logs(text, text, text, text, text, date, date, text, integer, integer);

create or replace function public.search_audit_logs(
  p_search text default null,
  p_module text default null,
  p_action text default null,
  p_role text default null,
  p_status text default null,
  p_date_from date default null,
  p_date_to date default null,
  p_sort text default 'newest',
  p_limit integer default 25,
  p_offset integer default 0,
  p_tab text default null
) returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  search_value text := lower(trim(coalesce(p_search, '')));
  total_count bigint;
  page_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  page_offset integer := greatest(coalesce(p_offset, 0), 0);
  sort_direction text := case when p_sort = 'oldest' then 'asc' else 'desc' end;
  result_records jsonb;
begin
  if not public.is_administrator() then raise exception 'Administrator access is required to view audit logs'; end if;
  if p_date_from is not null and p_date_to is not null and p_date_to < p_date_from then
    raise exception 'End date must be on or after start date';
  end if;
  if p_status is not null and p_status not in ('success', 'failure') then
    raise exception 'Unsupported audit status';
  end if;

  select count(*) into total_count
  from public.audit_logs audit
  where (p_module is null or audit.module = p_module)
    and (p_tab is null or audit.location_tab = p_tab)
    and (p_action is null or audit.action = p_action)
    and (p_role is null or audit.actor_role = p_role)
    and (p_status is null or audit.status = p_status)
    and (p_date_from is null or audit.created_at >= (p_date_from::timestamp at time zone 'Asia/Manila'))
    and (p_date_to is null or audit.created_at < ((p_date_to + 1)::timestamp at time zone 'Asia/Manila'))
    and (search_value = '' or position(search_value in lower(concat_ws(
      ' ', audit.search_text, audit.old_values::text, audit.new_values::text,
      audit.module, audit.location_tab
    ))) > 0);

  if sort_direction = 'asc' then
    select coalesce(jsonb_agg(to_jsonb(page_row) order by page_row.created_at asc, page_row.id asc), '[]'::jsonb)
    into result_records
    from (
      select audit.id, audit.actor_profile_id, audit.actor_name, audit.actor_role,
        audit.action, audit.module, audit.location_tab, audit.entity_type,
        audit.record_id, audit.description, audit.old_values, audit.new_values,
        audit.ip_address, audit.status, audit.created_at, audit.metadata
      from public.audit_logs audit
      where (p_module is null or audit.module = p_module)
        and (p_tab is null or audit.location_tab = p_tab)
        and (p_action is null or audit.action = p_action)
        and (p_role is null or audit.actor_role = p_role)
        and (p_status is null or audit.status = p_status)
        and (p_date_from is null or audit.created_at >= (p_date_from::timestamp at time zone 'Asia/Manila'))
        and (p_date_to is null or audit.created_at < ((p_date_to + 1)::timestamp at time zone 'Asia/Manila'))
        and (search_value = '' or position(search_value in lower(concat_ws(
          ' ', audit.search_text, audit.old_values::text, audit.new_values::text,
          audit.module, audit.location_tab
        ))) > 0)
      order by audit.created_at asc, audit.id asc
      limit page_limit offset page_offset
    ) page_row;
  else
    select coalesce(jsonb_agg(to_jsonb(page_row) order by page_row.created_at desc, page_row.id desc), '[]'::jsonb)
    into result_records
    from (
      select audit.id, audit.actor_profile_id, audit.actor_name, audit.actor_role,
        audit.action, audit.module, audit.location_tab, audit.entity_type,
        audit.record_id, audit.description, audit.old_values, audit.new_values,
        audit.ip_address, audit.status, audit.created_at, audit.metadata
      from public.audit_logs audit
      where (p_module is null or audit.module = p_module)
        and (p_tab is null or audit.location_tab = p_tab)
        and (p_action is null or audit.action = p_action)
        and (p_role is null or audit.actor_role = p_role)
        and (p_status is null or audit.status = p_status)
        and (p_date_from is null or audit.created_at >= (p_date_from::timestamp at time zone 'Asia/Manila'))
        and (p_date_to is null or audit.created_at < ((p_date_to + 1)::timestamp at time zone 'Asia/Manila'))
        and (search_value = '' or position(search_value in lower(concat_ws(
          ' ', audit.search_text, audit.old_values::text, audit.new_values::text,
          audit.module, audit.location_tab
        ))) > 0)
      order by audit.created_at desc, audit.id desc
      limit page_limit offset page_offset
    ) page_row;
  end if;

  return jsonb_build_object('total', total_count, 'records', result_records);
end;
$$;

revoke all on function public.search_audit_logs(text, text, text, text, text, date, date, text, integer, integer, text) from public, anon;
grant execute on function public.search_audit_logs(text, text, text, text, text, date, date, text, integer, integer, text) to authenticated;
