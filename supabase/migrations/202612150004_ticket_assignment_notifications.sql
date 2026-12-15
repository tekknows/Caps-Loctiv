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
  affected_notification_title text;
  affected_notification_body text;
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
    when 'ticket_messages' then 'Ticket Management'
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
  notification_title := case
    when new.entity_type in ('tickets', 'ticket') then 'Ticket updated'
    when notification_type = 'error' then format('%s failed', target_module)
    when notification_type = 'warning' then format('%s needs attention', target_module)
    else format('%s updated', target_module)
  end;
  notification_body := case
    when new.entity_type in ('tickets', 'ticket') then format(
      'Ticket "%s" was updated by %s.',
      coalesce(
        nullif(new.new_values->>'subject', ''),
        nullif(new.old_values->>'subject', ''),
        'a ticket'
      ),
      coalesce(nullif(new.actor_name, ''), 'an administrator')
    )
    else coalesce(nullif(new.description, ''), format('%s %s', target_module, lower(new.action)))
  end;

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
    elsif new.entity_type in ('tickets', 'ticket')
      and new.entity_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select coalesce(
        case
          when (new.new_values->>'assigned_to') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            then (new.new_values->>'assigned_to')::uuid
        end,
        case
          when (new.old_values->>'assigned_to') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            then (new.old_values->>'assigned_to')::uuid
        end,
        ticket.assigned_to
      )
      into affected_profile_id
      from public.tickets ticket
      where ticket.id = new.entity_id::uuid;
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
        'toast_on_delivery', new.status <> 'success' or new.entity_type in ('tickets', 'ticket'),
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
    if new.entity_type in ('tickets', 'ticket') then
      affected_notification_title := 'Ticket updated';
      affected_notification_body := notification_body;
    else
      affected_notification_title := 'Your account or access was updated';
      affected_notification_body := format(
        'The Administrator updated information affecting your account in %s.',
        target_module
      );
    end if;

    insert into public.notifications(
      recipient_profile_id, type, title, body, payload, dedupe_key
    )
    values(
      affected_profile_id,
      'info',
      affected_notification_title,
      affected_notification_body,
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
          else destination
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
