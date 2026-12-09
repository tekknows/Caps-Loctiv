create or replace function public.prevent_ticket_message_on_closed_ticket()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ticket_status public.loctiv_ticket_status;
begin
  select status
    into ticket_status
  from public.tickets
  where id = new.ticket_id
  for update;

  if ticket_status in ('resolved', 'closed') then
    raise exception 'This ticket is resolved or closed and cannot receive replies.'
      using errcode = '55000';
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_ticket_message_on_closed_ticket on public.ticket_messages;
create trigger prevent_ticket_message_on_closed_ticket
before insert on public.ticket_messages
for each row
execute function public.prevent_ticket_message_on_closed_ticket();
