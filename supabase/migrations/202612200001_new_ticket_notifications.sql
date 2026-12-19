create or replace function public.notify_new_ticket_to_support_staff()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.notifications(
    recipient_profile_id, type, title, body, payload, dedupe_key
  )
  select
    recipient.id,
    'info',
    'New ticket received',
    format(
      'TKT-%s: %s',
      lpad(new.ticket_number::text, 6, '0'),
      new.subject
    ),
    jsonb_build_object(
      'notification_category', 'new_ticket',
      'module', 'Ticket Management',
      'entity_type', 'tickets',
      'entity_id', new.id,
      'ticket_id', new.id,
      'ticket_number', new.ticket_number,
      'toast_on_delivery', true,
      'href', '#tickets'
    ),
    'new-ticket:' || new.id::text || ':' || recipient.id::text
  from public.profiles recipient
  where recipient.is_active
    and (
      recipient.role = 'administrator'
      or (
        recipient.role = 'it_staff'
        and (
          exists (
            select 1
            from public.role_permissions permission
            where permission.role = recipient.role
              and permission.permission in ('admin.full', 'tickets.view', 'tickets.manage')
          )
          or exists (
            select 1
            from public.employees employee
            join public.employee_permission_overrides permission
              on permission.employee_id = employee.id
            where employee.profile_id = recipient.id
              and permission.permission_key = 'tickets.view'
              and permission.override_state = 'allowed'
          )
        )
        and not exists (
          select 1
          from public.employees employee
          join public.employee_permission_overrides permission
            on permission.employee_id = employee.id
          where employee.profile_id = recipient.id
            and permission.permission_key in (
              'tickets.view',
              'tickets.access',
              'tickets.pages.ticket_management.access'
            )
            and permission.override_state = 'denied'
        )
      )
    );

  return new;
end;
$$;

revoke all on function public.notify_new_ticket_to_support_staff() from public, anon, authenticated;

drop trigger if exists notify_new_ticket_to_support_staff on public.tickets;
create trigger notify_new_ticket_to_support_staff
after insert on public.tickets
for each row
when (new.status = 'open')
execute function public.notify_new_ticket_to_support_staff();
