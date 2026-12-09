alter table public.audit_logs
  add column if not exists actor_role text,
  add column if not exists actor_name text,
  add column if not exists module text,
  add column if not exists description text,
  add column if not exists record_id text,
  add column if not exists old_values jsonb,
  add column if not exists new_values jsonb,
  add column if not exists search_text text,
  add column if not exists ip_address inet,
  add column if not exists status text not null default 'success';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.audit_logs'::regclass
      and conname = 'audit_logs_status_check'
  ) then
    alter table public.audit_logs
      add constraint audit_logs_status_check check (status in ('success', 'failure'));
  end if;
end;
$$;

update public.audit_logs a
set actor_role = coalesce(a.actor_role, p.role::text, 'system'),
    actor_name = coalesce(a.actor_name, p.full_name, p.email, 'System'),
    module = coalesce(a.module, case
      when a.entity_type in ('schedule', 'daily_schedule_rules') then 'Schedule Templates'
      when a.entity_type = 'device_approval_request' then 'Device Registration'
      when a.entity_type = 'device' then 'Device Management'
      when a.entity_type = 'assignment' then 'Device Assignment'
      else 'System Settings'
    end),
    description = coalesce(a.description, replace(a.action, '.', ' ')),
    record_id = coalesce(a.record_id, a.entity_id)
from public.profiles p
where p.id = a.actor_profile_id
  and (a.actor_role is null or a.actor_name is null or a.module is null or a.description is null or a.record_id is null);

update public.audit_logs
set actor_role = coalesce(actor_role, 'system'),
    actor_name = coalesce(actor_name, 'System'),
    module = coalesce(module, 'System Settings'),
    description = coalesce(description, action),
    record_id = coalesce(record_id, entity_id)
where actor_role is null
   or actor_name is null
   or module is null
   or description is null;

update public.audit_logs
set action = case lower(action)
  when 'device.approved' then 'APPROVE'
  when 'device.assigned' then 'ASSIGN'
  when 'device.rejected' then 'REJECT'
  when 'session.clock_in' then 'CREATE'
  when 'session.clock_out' then 'UPDATE'
  when 'session.admin_terminated' then 'UPDATE'
  else upper(action)
end;

update public.audit_logs
set search_text = lower(concat_ws(' ', actor_name, actor_role, module, action, description, record_id, old_values::text, new_values::text))
where search_text is null;

create index if not exists audit_logs_created_at_idx
  on public.audit_logs(created_at desc, id desc);
create index if not exists audit_logs_module_created_idx
  on public.audit_logs(module, created_at desc, id desc);
create index if not exists audit_logs_action_created_idx
  on public.audit_logs(action, created_at desc, id desc);
create index if not exists audit_logs_actor_role_created_idx
  on public.audit_logs(actor_role, created_at desc, id desc);
create index if not exists audit_logs_status_created_idx
  on public.audit_logs(status, created_at desc, id desc);
create index if not exists audit_logs_actor_profile_idx
  on public.audit_logs(actor_profile_id, created_at desc);

revoke insert, update, delete, truncate on public.audit_logs from public, anon, authenticated;
grant select on public.audit_logs to authenticated;

create or replace function public.audit_safe_values(input_value jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  output_value jsonb;
  item record;
begin
  if input_value is null then
    return null;
  elsif jsonb_typeof(input_value) = 'object' then
    output_value := '{}'::jsonb;
    for item in select key, value from jsonb_each(input_value)
    loop
      if item.key !~* '(password|token|secret|credential|authorization|cookie|salt|hash|private|api[_-]?key)' then
        output_value := output_value || jsonb_build_object(item.key, public.audit_safe_values(item.value));
      end if;
    end loop;
    return output_value;
  elsif jsonb_typeof(input_value) = 'array' then
    select coalesce(jsonb_agg(public.audit_safe_values(value) order by ordinal), '[]'::jsonb)
    into output_value
    from jsonb_array_elements(input_value) with ordinality as array_item(value, ordinal);
    return output_value;
  end if;

  return input_value;
end;
$$;

create or replace function public.capture_audit_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_id uuid := auth.uid();
  actor_role_value text;
  actor_name_value text;
  old_record jsonb;
  new_record jsonb;
  affected_record_id text;
  target_employee_id text;
  target_employee_name text;
  target_employee_number text;
  module_value text;
  action_value text;
begin
  if tg_op <> 'INSERT' then
    old_record := to_jsonb(old);
  end if;
  if tg_op <> 'DELETE' then
    new_record := to_jsonb(new);
  end if;

  affected_record_id := coalesce(new_record ->> 'id', old_record ->> 'id');
  if affected_record_id is null and tg_table_name = 'employee_daily_schedule_assignments' then
    affected_record_id := concat_ws(':',
      coalesce(new_record ->> 'employee_id', old_record ->> 'employee_id'),
      coalesce(new_record ->> 'schedule_date', old_record ->> 'schedule_date')
    );
  end if;

  target_employee_id := coalesce(new_record ->> 'employee_id', old_record ->> 'employee_id');
  if tg_table_name = 'employees' then
    target_employee_id := coalesce(new_record ->> 'id', old_record ->> 'id');
  elsif tg_table_name in ('ticket_messages', 'ticket_attachments') then
    select t.employee_id::text into target_employee_id
    from public.tickets t
    where t.id::text = coalesce(new_record ->> 'ticket_id', old_record ->> 'ticket_id');
  end if;
  if target_employee_id is not null then
    select coalesce(p.full_name, p.email), e.employee_number
    into target_employee_name, target_employee_number
    from public.employees e
    join public.profiles p on p.id = e.profile_id
    where e.id::text = target_employee_id;
  elsif tg_table_name = 'profiles' then
    select coalesce(p.full_name, p.email), e.employee_number
    into target_employee_name, target_employee_number
    from public.employees e
    join public.profiles p on p.id = e.profile_id
    where p.id::text = coalesce(new_record ->> 'id', old_record ->> 'id');
  end if;

  module_value := case tg_table_name
    when 'profiles' then 'Employee Management'
    when 'employees' then 'Employee Management'
    when 'devices' then 'Device Management'
    when 'device_approval_requests' then 'Device Registration'
    when 'employee_device_assignments' then 'Device Assignment'
    when 'schedules' then 'Schedule Templates'
    when 'daily_schedule_rules' then 'Schedule Templates'
    when 'employee_daily_schedule_assignments' then 'Shift Schedule'
    when 'website_templates' then 'Website Blocking Templates'
    when 'website_template_domains' then 'Website Blocking Templates'
    when 'website_assignments' then 'Website Blocking'
    when 'tickets' then 'Ticket Management'
    when 'ticket_messages' then 'Ticket Management'
    when 'ticket_attachments' then 'Ticket Management'
    when 'system_settings' then 'System Settings'
    when 'user_roles' then 'System Settings'
    when 'role_permissions' then 'System Settings'
    when 'ticket_categories' then 'Ticket Management'
    else 'System Settings'
  end;

  action_value := case tg_op
    when 'INSERT' then case
      when tg_table_name in ('employee_device_assignments', 'website_assignments', 'employee_daily_schedule_assignments') then 'ASSIGN'
      else 'CREATE'
    end
    when 'DELETE' then case
      when tg_table_name in ('employee_device_assignments', 'website_assignments', 'employee_daily_schedule_assignments') then 'UNASSIGN'
      else 'DELETE'
    end
    else 'UPDATE'
  end;

  if tg_op = 'UPDATE' then
    if coalesce(new_record ->> 'authorization_status', new_record ->> 'status') = 'revoked'
       and coalesce(old_record ->> 'authorization_status', old_record ->> 'status') is distinct from
           coalesce(new_record ->> 'authorization_status', new_record ->> 'status') then
      action_value := 'REVOKE';
    elsif coalesce(new_record ->> 'authorization_status', new_record ->> 'status') = 'approved'
       and coalesce(old_record ->> 'authorization_status', old_record ->> 'status') is distinct from
           coalesce(new_record ->> 'authorization_status', new_record ->> 'status') then
      action_value := 'APPROVE';
    elsif coalesce(new_record ->> 'authorization_status', new_record ->> 'status') = 'rejected'
       and coalesce(old_record ->> 'authorization_status', old_record ->> 'status') is distinct from
           coalesce(new_record ->> 'authorization_status', new_record ->> 'status') then
      action_value := 'REJECT';
    elsif coalesce(new_record ->> 'status', new_record ->> 'is_active') in ('inactive', 'ended', 'false')
       and coalesce(old_record ->> 'status', old_record ->> 'is_active') is distinct from
           coalesce(new_record ->> 'status', new_record ->> 'is_active') then
      action_value := case when new_record ->> 'status' = 'ended' then 'UNASSIGN' else 'DEACTIVATE' end;
    elsif coalesce(new_record ->> 'status', new_record ->> 'is_active') in ('active', 'true')
       and coalesce(old_record ->> 'status', old_record ->> 'is_active') is distinct from
           coalesce(new_record ->> 'status', new_record ->> 'is_active') then
      action_value := 'ACTIVATE';
    end if;
  end if;

  select p.role::text, coalesce(p.full_name, p.email)
  into actor_role_value, actor_name_value
  from public.profiles p
  where p.id = actor_id;

  if actor_id is null then
    actor_role_value := 'system';
    actor_name_value := 'System';
  end if;

  if tg_table_name in ('ticket_messages', 'tickets') then
    old_record := old_record - 'body' - 'description';
    new_record := new_record - 'body' - 'description';
  elsif tg_table_name = 'ticket_attachments' then
    old_record := old_record - 'storage_path';
    new_record := new_record - 'storage_path';
  end if;

  insert into public.audit_logs(
    actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
    module, description, record_id, old_values, new_values, search_text, ip_address, status, metadata
  ) values (
    actor_id,
    coalesce(actor_role_value, 'system'),
    coalesce(actor_name_value, 'System'),
    action_value,
    tg_table_name,
    affected_record_id,
    module_value,
    format('%s %s (%s)', action_value, module_value, tg_table_name),
    affected_record_id,
    public.audit_safe_values(old_record),
    public.audit_safe_values(new_record),
    lower(concat_ws(' ', actor_name_value, actor_role_value, target_employee_name, target_employee_number,
      module_value, action_value, affected_record_id, format('%s %s (%s)', action_value, module_value, tg_table_name),
      public.audit_safe_values(old_record)::text, public.audit_safe_values(new_record)::text)),
    inet_client_addr(),
    'success',
    jsonb_build_object('operation', tg_op)
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.capture_audit_log() from public, anon, authenticated;
revoke all on function public.audit_safe_values(jsonb) from public, anon, authenticated;

do $$
declare
  target_table text;
begin
  foreach target_table in array array[
    'profiles',
    'employees',
    'devices',
    'device_approval_requests',
    'employee_device_assignments',
    'schedules',
    'daily_schedule_rules',
    'employee_daily_schedule_assignments',
    'website_templates',
    'website_template_domains',
    'website_assignments',
    'tickets',
    'ticket_messages',
    'ticket_attachments',
    'system_settings',
    'user_roles',
    'role_permissions',
    'ticket_categories'
  ]
  loop
    execute format('drop trigger if exists audit_log_changes on public.%I', target_table);
    execute format(
      'create trigger audit_log_changes after insert or update or delete on public.%I for each row execute function public.capture_audit_log()',
      target_table
    );
  end loop;
end;
$$;

create or replace function public.record_admin_audit_event(
  p_module text,
  p_action text,
  p_description text,
  p_record_id text default null,
  p_old_values jsonb default null,
  p_new_values jsonb default null,
  p_remark text default null,
  p_status text default 'success'
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_id uuid := auth.uid();
  actor_role_value text;
  actor_name_value text;
  inserted_id bigint;
begin
  if not public.is_admin() then
    raise exception 'Active administrator or IT staff access is required to record this audit event';
  end if;

  if p_module is null or p_module not in (
    'Authentication', 'Employee Management', 'Device Management', 'Device Assignment',
    'Device Registration', 'Shift Schedule', 'Schedule Templates', 'Website Blocking',
    'Website Blocking Templates', 'Website Verification', 'Employee Requests',
    'Ticket Management', 'System Settings', 'Report Exports'
  ) then
    raise exception 'Unsupported audit module';
  end if;
  if p_action is null or p_action not in (
    'CREATE', 'UPDATE', 'DELETE', 'ASSIGN', 'UNASSIGN', 'APPROVE', 'REJECT',
    'ACTIVATE', 'DEACTIVATE', 'LOGIN', 'LOGOUT', 'EXPORT', 'REVOKE'
  ) then
    raise exception 'Unsupported audit action';
  end if;
  if p_description is null or length(trim(p_description)) = 0 or length(p_description) > 1000 then
    raise exception 'Audit description is required and must be 1000 characters or fewer';
  end if;
  if p_status is null or p_status not in ('success', 'failure') then
    raise exception 'Unsupported audit status';
  end if;

  select p.role::text, coalesce(p.full_name, p.email)
  into actor_role_value, actor_name_value
  from public.profiles p
  where p.id = actor_id;

  insert into public.audit_logs(
    actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
    module, description, record_id, old_values, new_values, search_text, ip_address, status, metadata
  ) values (
    actor_id,
    coalesce(actor_role_value, 'administrator'),
    coalesce(actor_name_value, 'Administrator'),
    p_action,
    p_module,
    p_record_id,
    p_module,
    trim(p_description),
    p_record_id,
    public.audit_safe_values(p_old_values),
    public.audit_safe_values(p_new_values),
    lower(concat_ws(' ', actor_name_value, actor_role_value, p_module, p_action,
      trim(p_description), p_record_id, public.audit_safe_values(p_old_values)::text,
      public.audit_safe_values(p_new_values)::text)),
    inet_client_addr(),
    p_status,
    jsonb_strip_nulls(jsonb_build_object('remark', nullif(trim(p_remark), '')))
  )
  returning id into inserted_id;

  return inserted_id;
end;
$$;

revoke all on function public.record_admin_audit_event(text, text, text, text, jsonb, jsonb, text, text) from public, anon;
grant execute on function public.record_admin_audit_event(text, text, text, text, jsonb, jsonb, text, text) to authenticated;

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
  p_offset integer default 0
)
returns jsonb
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
  if not public.is_administrator() then
    raise exception 'Administrator access is required to view audit logs';
  end if;
  if p_date_from is not null and p_date_to is not null and p_date_to < p_date_from then
    raise exception 'End date must be on or after start date';
  end if;
  if p_status is not null and p_status not in ('success', 'failure') then
    raise exception 'Unsupported audit status';
  end if;

  select count(*)
  into total_count
  from public.audit_logs a
  where (p_module is null or a.module = p_module)
    and (p_action is null or a.action = p_action)
    and (p_role is null or a.actor_role = p_role)
    and (p_status is null or a.status = p_status)
    and (p_date_from is null or a.created_at >= (p_date_from::timestamp at time zone 'Asia/Manila'))
    and (p_date_to is null or a.created_at < ((p_date_to + 1)::timestamp at time zone 'Asia/Manila'))
    and (
      search_value = ''
      or position(search_value in lower(concat_ws(' ', a.search_text, a.old_values::text, a.new_values::text))) > 0
    );

  if sort_direction = 'asc' then
    select coalesce(jsonb_agg(to_jsonb(page_row) order by page_row.created_at asc, page_row.id asc), '[]'::jsonb)
    into result_records
    from (
      select a.id, a.actor_profile_id, a.actor_name, a.actor_role, a.action, a.module,
        a.record_id, a.description, a.old_values, a.new_values, a.ip_address,
        a.status, a.created_at, a.metadata
      from public.audit_logs a
      where (p_module is null or a.module = p_module)
        and (p_action is null or a.action = p_action)
        and (p_role is null or a.actor_role = p_role)
        and (p_status is null or a.status = p_status)
        and (p_date_from is null or a.created_at >= (p_date_from::timestamp at time zone 'Asia/Manila'))
        and (p_date_to is null or a.created_at < ((p_date_to + 1)::timestamp at time zone 'Asia/Manila'))
        and (
          search_value = ''
          or position(search_value in lower(concat_ws(' ', a.search_text, a.old_values::text, a.new_values::text))) > 0
        )
      order by a.created_at asc, a.id asc
      limit page_limit offset page_offset
    ) page_row;
  else
    select coalesce(jsonb_agg(to_jsonb(page_row) order by page_row.created_at desc, page_row.id desc), '[]'::jsonb)
    into result_records
    from (
      select a.id, a.actor_profile_id, a.actor_name, a.actor_role, a.action, a.module,
        a.record_id, a.description, a.old_values, a.new_values, a.ip_address,
        a.status, a.created_at, a.metadata
      from public.audit_logs a
      where (p_module is null or a.module = p_module)
        and (p_action is null or a.action = p_action)
        and (p_role is null or a.actor_role = p_role)
        and (p_status is null or a.status = p_status)
        and (p_date_from is null or a.created_at >= (p_date_from::timestamp at time zone 'Asia/Manila'))
        and (p_date_to is null or a.created_at < ((p_date_to + 1)::timestamp at time zone 'Asia/Manila'))
        and (
          search_value = ''
          or position(search_value in lower(concat_ws(' ', a.search_text, a.old_values::text, a.new_values::text))) > 0
        )
      order by a.created_at desc, a.id desc
      limit page_limit offset page_offset
    ) page_row;
  end if;

  return jsonb_build_object('total', total_count, 'records', result_records);
end;
$$;

revoke all on function public.search_audit_logs(text, text, text, text, text, date, date, text, integer, integer) from public, anon;
grant execute on function public.search_audit_logs(text, text, text, text, text, date, date, text, integer, integer) to authenticated;

create or replace function public.approve_device(
  p_device_id uuid,
  p_extension_device_id text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_id text := trim(p_extension_device_id);
begin
  if not public.is_administrator() then
    raise exception 'Forbidden';
  end if;
  if normalized_id is null or normalized_id = '' or length(normalized_id) > 128 then
    raise exception 'Invalid device ID';
  end if;
  if not exists (
    select 1
    from public.device_approval_requests r
    where r.device_id = normalized_id
      and r.status = 'pending'
  ) then
    raise exception 'No pending approval request for this device ID';
  end if;

  update public.devices
  set device_id = normalized_id,
      authorization_status = 'approved',
      verified_at = now(),
      verified_by = auth.uid(),
      updated_at = now()
  where id = p_device_id
    and authorization_status in ('pending_verification', 'rejected');

  if not found then
    raise exception 'Registered device is unavailable for approval';
  end if;

  update public.device_approval_requests
  set status = 'approved',
      resolved_at = now()
  where device_id = normalized_id
    and status = 'pending';
end;
$$;

revoke execute on function public.approve_device(uuid, text) from public;
grant execute on function public.approve_device(uuid, text) to authenticated;

create or replace function public.assign_employee_device(
  p_employee_id uuid,
  p_device_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  assignment_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Forbidden';
  end if;
  if not exists (
    select 1 from public.devices
    where id = p_device_id and authorization_status = 'approved'
  ) then
    raise exception 'Device is not approved';
  end if;
  if exists (
    select 1 from public.employee_device_assignments
    where status = 'active'
      and (employee_id = p_employee_id or device_id = p_device_id)
  ) then
    raise exception 'Employee or device already has an active assignment';
  end if;

  insert into public.employee_device_assignments(employee_id, device_id, assigned_by)
  values(p_employee_id, p_device_id, auth.uid())
  returning id into assignment_id;

  return assignment_id;
end;
$$;

revoke execute on function public.assign_employee_device(uuid, uuid) from public;
grant execute on function public.assign_employee_device(uuid, uuid) to authenticated;

create or replace function public.reject_device(
  p_request_id uuid,
  p_reason text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_device_id text;
  reason_text text := nullif(trim(p_reason), '');
begin
  if not public.is_administrator() then
    raise exception 'Forbidden';
  end if;
  if reason_text is not null and length(reason_text) > 500 then
    raise exception 'Rejection reason is too long';
  end if;

  update public.device_approval_requests
  set status = 'rejected',
      resolved_at = now()
  where id = p_request_id
    and status = 'pending'
  returning device_id into requested_device_id;

  if not found then
    raise exception 'Pending device request not found';
  end if;

  update public.devices
  set authorization_status = 'rejected',
      updated_at = now()
  where device_id = requested_device_id
    and authorization_status = 'pending_verification';
end;
$$;

revoke execute on function public.reject_device(uuid, text) from public;
grant execute on function public.reject_device(uuid, text) to authenticated;
