alter table public.notifications
  add column if not exists dedupe_key text;

create unique index if not exists notifications_dedupe_key_idx
  on public.notifications(dedupe_key);

update public.notifications
set payload = coalesce(payload, '{}'::jsonb)
      || jsonb_build_object('notification_category', type),
    type = 'info'
where type not in ('success', 'info', 'warning', 'error');

create or replace function public.normalize_notification_type()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.type not in ('success', 'info', 'warning', 'error') then
    new.payload := coalesce(new.payload, '{}'::jsonb)
      || jsonb_build_object('notification_category', new.type);
    new.type := 'info';
  end if;
  return new;
end;
$$;

drop trigger if exists normalize_notification_type on public.notifications;
create trigger normalize_notification_type
before insert or update of type on public.notifications
for each row execute function public.normalize_notification_type();

revoke all on function public.normalize_notification_type() from public, anon, authenticated;

drop policy if exists "notifications remove own" on public.notifications;
create policy "notifications remove own"
  on public.notifications
  for delete
  using (recipient_profile_id = auth.uid());

revoke update on public.notifications from authenticated;
grant update (is_read) on public.notifications to authenticated;

create or replace function public.notify_audit_actor()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  notification_type text;
  notification_title text;
  notification_body text;
  target_module text;
  destination text;
  affected_profile_id uuid;
  affected_employee_id uuid;
begin
  if new.action not in (
      'CREATE', 'UPDATE', 'DELETE', 'DELETE PERMANENTLY', 'ARCHIVE',
      'ASSIGN', 'UNASSIGN', 'REVOKE', 'APPROVE', 'REJECT', 'RESTORE',
      'BULK_DELETE'
    ) then
    return new;
  end if;

  notification_type := case new.status
    when 'failure' then 'error'
    when 'partial' then 'warning'
    else 'success'
  end;
  target_module := coalesce(new.module, case new.entity_type
    when 'employees' then 'Employee Management'
    when 'profiles' then 'Employee Management'
    when 'devices' then 'Device Management'
    when 'device_approval_request' then 'Device Registration'
    when 'employee_device_assignments' then 'Device Assignment'
    when 'tickets' then 'Ticket Management'
    when 'user_roles' then 'Roles & Access'
    else 'System Activity'
  end);
  destination := case
    when target_module in ('Employee Management', 'Employees') then '#employees'
    when target_module in ('Device Management', 'Devices') then '#devices'
    when target_module in ('Device Assignment', 'Assign Employee') then '#assign-device'
    when target_module in ('Ticket Management', 'Tickets') then '#tickets'
    when target_module in ('System Settings', 'Roles & Access') then '#settings'
    when target_module = 'Audit Trail' then '#audit-trail'
    else '#dashboard'
  end;
  notification_title := case notification_type
    when 'error' then format('%s failed', target_module)
    when 'warning' then format('%s needs attention', target_module)
    else format('%s updated', target_module)
  end;
  notification_body := coalesce(nullif(new.description, ''), format('%s %s', target_module, lower(new.action)));

  if new.status = 'success' and new.actor_profile_id is not null then
    if new.entity_type = 'profiles'
      and new.entity_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      affected_profile_id := new.entity_id::uuid;
    elsif new.entity_type in ('employees', 'employee')
      and new.entity_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select profile_id into affected_profile_id
      from public.employees
      where id = new.entity_id::uuid;
      if affected_profile_id is null
        and coalesce(new.old_values->>'profile_id', new.new_values->>'profile_id')
          ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        affected_profile_id := coalesce(new.old_values->>'profile_id', new.new_values->>'profile_id')::uuid;
      end if;
    elsif new.entity_type in ('employee_device_assignments', 'assignment') then
      affected_employee_id := coalesce(
        new.new_values->>'employee_id',
        new.old_values->>'employee_id',
        new.metadata->>'employee_id'
      );
      if affected_employee_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        select profile_id into affected_profile_id
        from public.employees
        where id = affected_employee_id::uuid;
      end if;
    end if;
  end if;

  if new.actor_profile_id is not null
    and new.entity_type not in ('user_roles', 'employee_permission_overrides') then
    insert into public.notifications(
      recipient_profile_id, type, title, body, payload, dedupe_key
    )
    values(
      new.actor_profile_id,
      notification_type,
      notification_title,
      notification_body,
      jsonb_build_object(
        'event_source', 'administrator',
        'actor_profile_id', new.actor_profile_id,
        'actor_name', new.actor_name,
        'affected_profile_id', affected_profile_id,
        'module', target_module,
        'audit_event_id', new.id,
        'operation_result', new.status,
        'toast_on_delivery', new.status <> 'success',
        'href', destination
      ),
      'audit-action:' || new.id::text || ':' || new.actor_profile_id::text
    )
    on conflict (dedupe_key) do nothing;
  end if;

  if new.status = 'success'
    and affected_profile_id is not null
    and affected_profile_id <> new.actor_profile_id
    and new.entity_type not in ('user_roles', 'employee_permission_overrides') then
    insert into public.notifications(
      recipient_profile_id, type, title, body, payload, dedupe_key
    )
    values(
      affected_profile_id,
      'info',
      'Your account or access was updated',
      format(
        'The Administrator updated information affecting your account in %s.',
        target_module
      ),
      jsonb_build_object(
        'event_source', 'administrator',
        'actor_profile_id', new.actor_profile_id,
        'actor_name', new.actor_name,
        'affected_profile_id', affected_profile_id,
        'module', target_module,
        'audit_event_id', new.id,
        'operation_result', 'success',
        'toast_on_delivery', true,
        'href', case
          when target_module = 'Roles & Access' then '#settings'
          else '#dashboard'
        end
      ),
      'audit-affected:' || new.id::text || ':' || affected_profile_id::text
    )
    on conflict (dedupe_key) do nothing;
  end if;

  return new;
end;
$$;

revoke all on function public.notify_audit_actor() from public, anon, authenticated;

drop trigger if exists notify_audit_actor on public.audit_logs;
create trigger notify_audit_actor
after insert on public.audit_logs
for each row execute function public.notify_audit_actor();

drop function if exists public.set_employee_permission_overrides_without_notifications(uuid, jsonb);
alter function public.set_employee_permission_overrides(uuid, jsonb)
  rename to set_employee_permission_overrides_without_notifications;

revoke all on function public.set_employee_permission_overrides_without_notifications(uuid, jsonb)
  from public, anon, authenticated;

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
  result jsonb;
  target_profile public.profiles%rowtype;
  audit_event_id bigint;
  admin_notification_id uuid;
  actor_name text;
begin
  result := public.set_employee_permission_overrides_without_notifications(
    p_employee_id,
    p_overrides
  );

  select profile.*
  into target_profile
  from public.employees employee
  join public.profiles profile on profile.id = employee.profile_id
  where employee.id = p_employee_id;
  if not found then
    raise exception 'IT Staff account was not found after saving permissions';
  end if;

  select id
  into audit_event_id
  from public.audit_logs
  where actor_profile_id = auth.uid()
    and entity_type = 'employee_permission_overrides'
    and entity_id = p_employee_id::text
    and action = 'UPDATE'
  order by created_at desc, id desc
  limit 1;
  if audit_event_id is null then
    raise exception 'Permission changes could not be linked to an audit event';
  end if;

  select coalesce(full_name, email, 'Administrator')
  into actor_name
  from public.profiles
  where id = auth.uid();

  insert into public.notifications(
    recipient_profile_id, type, title, body, payload, dedupe_key
  )
  values(
    target_profile.id,
    'info',
    'System permissions updated',
    'Your system permissions have been updated by the Administrator. Some of your available features may have changed.',
    jsonb_build_object(
      'event_source', 'administrator',
      'actor_profile_id', auth.uid(),
      'actor_name', actor_name,
      'affected_profile_id', target_profile.id,
      'module', 'Roles & Access',
      'audit_event_id', audit_event_id,
      'href', '#settings'
    ),
    'employee-permission:' || audit_event_id::text
  )
  on conflict (dedupe_key) do nothing;

  insert into public.notifications(
    recipient_profile_id, type, title, body, payload, dedupe_key
  )
  values(
    auth.uid(),
    'success',
    'IT Staff permissions updated',
    'IT Staff permissions have been successfully updated.',
    jsonb_build_object(
      'event_source', 'administrator',
      'actor_profile_id', auth.uid(),
      'actor_name', actor_name,
      'affected_profile_id', target_profile.id,
      'module', 'Roles & Access',
      'audit_event_id', audit_event_id,
      'toast_on_delivery', false,
      'href', '#settings'
    ),
    'employee-permission-admin:' || audit_event_id::text
  )
  on conflict (dedupe_key) do nothing
  returning id into admin_notification_id;

  return result || jsonb_build_object('admin_notification_id', admin_notification_id);
end;
$$;

revoke execute on function public.set_employee_permission_overrides(uuid, jsonb)
  from public, anon;
grant execute on function public.set_employee_permission_overrides(uuid, jsonb)
  to authenticated;

create or replace function public.promote_profile_role(
  p_profile_id uuid,
  p_new_role public.loctiv_role
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_profile public.profiles%rowtype;
  actor_name text;
  audit_event_id bigint;
  admin_notification_id uuid;
begin
  if auth.uid() is null or not public.is_administrator() then
    raise exception 'You are not authorized to perform this action.';
  end if;
  if p_profile_id is null or p_profile_id = auth.uid() then
    raise exception 'Use the administrator account workflow for the requesting account.';
  end if;

  select * into target_profile
  from public.profiles
  where id = p_profile_id
  for update;
  if not found or not target_profile.is_active then
    raise exception 'The selected employee account was not found.';
  end if;
  if p_new_role = 'administrator' and target_profile.role <> 'administrator' then
    raise exception 'Administrator promotions require authenticated password confirmation.';
  end if;
  if target_profile.role = p_new_role then
    return jsonb_build_object(
      'profile_id', p_profile_id,
      'previous_role', target_profile.role,
      'new_role', p_new_role,
      'changed', false
    );
  end if;

  update public.profiles
  set role = p_new_role,
      updated_at = now()
  where id = p_profile_id;

  insert into public.audit_logs(
    actor_profile_id, action, entity_type, entity_id, metadata
  )
  values(
    auth.uid(),
    'UPDATE',
    'user_roles',
    p_profile_id::text,
    jsonb_build_object(
      'previous_role', target_profile.role,
      'new_role', p_new_role,
      'authorization_result', 'authorized',
      'authorized_by', auth.uid()
    )
  )
  returning id into audit_event_id;

  select coalesce(full_name, email, 'Administrator')
  into actor_name
  from public.profiles
  where id = auth.uid();

  insert into public.notifications(
    recipient_profile_id, type, title, body, payload, dedupe_key
  )
  values(
    p_profile_id,
    'info',
    'Your account role changed',
    format(
      'Your account role has been updated from %s to %s by the system administrator. Your available system access and permissions have changed.',
      replace(target_profile.role::text, '_', ' '),
      replace(p_new_role::text, '_', ' ')
    ),
    jsonb_build_object(
      'event_source', 'administrator',
      'actor_profile_id', auth.uid(),
      'actor_name', actor_name,
      'affected_profile_id', p_profile_id,
      'module', 'Roles & Access',
      'audit_event_id', audit_event_id,
      'previous_role', target_profile.role,
      'new_role', p_new_role,
      'href', '#settings'
    ),
    'role-change:' || audit_event_id::text
  )
  on conflict (dedupe_key) do nothing;

  insert into public.notifications(
    recipient_profile_id, type, title, body, payload, dedupe_key
  )
  values(
    auth.uid(),
    'success',
    'User role updated',
    format('User role has been successfully changed to %s.', replace(p_new_role::text, '_', ' ')),
    jsonb_build_object(
      'event_source', 'administrator',
      'actor_profile_id', auth.uid(),
      'actor_name', actor_name,
      'affected_profile_id', p_profile_id,
      'module', 'Roles & Access',
      'audit_event_id', audit_event_id,
      'previous_role', target_profile.role,
      'new_role', p_new_role,
      'toast_on_delivery', false,
      'href', '#settings'
    ),
    'role-change-admin:' || audit_event_id::text
  )
  on conflict (dedupe_key) do nothing
  returning id into admin_notification_id;

  return jsonb_build_object(
    'profile_id', p_profile_id,
    'previous_role', target_profile.role,
    'new_role', p_new_role,
    'changed', true,
    'admin_notification_id', admin_notification_id
  );
end;
$$;

revoke execute on function public.promote_profile_role(uuid, public.loctiv_role)
  from public, anon;
grant execute on function public.promote_profile_role(uuid, public.loctiv_role)
  to authenticated;

drop function if exists public.execute_retention_without_notifications();
alter function public.execute_retention()
  rename to execute_retention_without_notifications;

revoke execute on function public.execute_retention_without_notifications()
  from public, anon, authenticated;

create or replace function public.execute_retention()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  result jsonb;
  failure_message text;
  total_removed bigint := 0;
  event_status text;
  event_type text;
  event_title text;
  event_description text;
  event_id bigint;
  removed_tickets bigint := 0;
  removed_assignments bigint := 0;
  removed_requests bigint := 0;
  removed_audit_logs bigint := 0;
begin
  if auth.uid() is not null and not public.is_administrator() then
    raise exception 'Forbidden';
  end if;

  begin
    result := public.execute_retention_without_notifications();
  exception when others then
    failure_message := sqlerrm;
  end;

  if failure_message is null then
    removed_tickets := coalesce((result->>'tickets')::bigint, 0);
    removed_assignments := coalesce((result->>'assignment_history')::bigint, 0);
    removed_requests := coalesce((result->>'device_registration_requests')::bigint, 0);
    removed_audit_logs := coalesce((result->>'audit_logs')::bigint, 0);
    total_removed := removed_tickets + removed_assignments + removed_requests + removed_audit_logs;
    if total_removed = 0 then
      return result || jsonb_build_object('status', 'success');
    end if;
    event_status := case
      when coalesce((result->>'failed')::bigint, 0) > 0 then 'partial'
      else 'success'
    end;
    event_type := case event_status when 'partial' then 'warning' else 'info' end;
    event_title := case event_status
      when 'partial' then 'Retention cleanup partially completed'
      else 'Retention cleanup completed'
    end;
    event_description := case event_status
      when 'partial' then format(
        'The system deleted %s records, but %s records could not be deleted.',
        total_removed,
        coalesce((result->>'failed')::bigint, 0)
      )
      else format(
        'The system automatically deleted %s expired records based on the configured retention policy.',
        total_removed
      )
    end;
  else
    event_status := 'failure';
    event_type := 'error';
    event_title := 'Retention cleanup failed';
    event_description := 'The automatic retention cleanup failed. Please review the system logs.';
  end if;

  insert into public.audit_logs(
    actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
    module, description, record_id, old_values, new_values, search_text,
    status, metadata
  )
  values(
    null,
    'system',
    'System',
    'RETENTION CLEANUP',
    'retention',
    null,
    'System Settings',
    event_description,
    null,
    null,
    jsonb_build_object(
      'tickets_deleted', removed_tickets,
      'assignment_history_deleted', removed_assignments,
      'device_registration_requests_deleted', removed_requests,
      'audit_records_deleted', removed_audit_logs,
      'total_deleted', total_removed
    ),
    lower(concat_ws(' ', 'System', 'system', 'RETENTION CLEANUP', event_description)),
    event_status,
    jsonb_build_object(
      'event_source', 'system',
      'operation_result', event_status,
      'tickets_deleted', removed_tickets,
      'assignment_history_deleted', removed_assignments,
      'device_registration_requests_deleted', removed_requests,
      'audit_records_deleted', removed_audit_logs,
      'total_deleted', total_removed
    )
  )
  returning id into event_id;

  insert into public.notifications(
    recipient_profile_id, type, title, body, payload, dedupe_key
  )
  select
    profile.id,
    event_type,
    event_title,
    event_description,
    jsonb_build_object(
      'event_source', 'system',
      'actor_profile_id', null,
      'actor_name', 'System',
      'affected_profile_id', null,
      'module', 'System Settings',
      'audit_event_id', event_id,
      'operation_result', event_status,
      'href', '#audit-trail'
    ),
    'retention:' || event_id::text || ':' || profile.id::text
  from public.profiles profile
  where profile.role = 'administrator'
    and profile.is_active
  on conflict (dedupe_key) do nothing;

  if failure_message is not null then
    return jsonb_build_object(
      'status', 'failure',
      'error', 'The automatic retention cleanup failed.'
    );
  end if;
  return result || jsonb_build_object('status', event_status);
end;
$$;

revoke execute on function public.execute_retention() from public, anon;
grant execute on function public.execute_retention() to authenticated;
