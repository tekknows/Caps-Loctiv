create sequence if not exists public.ticket_number_seq start with 1;

alter table public.tickets
  add column if not exists ticket_number bigint;

with missing_ticket_numbers as (
  select id, nextval('public.ticket_number_seq') as ticket_number
  from public.tickets
  where ticket_number is null
  order by created_at, id
)
update public.tickets ticket
set ticket_number = missing_ticket_numbers.ticket_number
from missing_ticket_numbers
where ticket.id = missing_ticket_numbers.id;

do $$
declare
  largest_ticket_number bigint;
begin
  select coalesce(max(ticket_number), 0)
  into largest_ticket_number
  from public.tickets;

  if largest_ticket_number = 0 then
    perform setval('public.ticket_number_seq', 1, false);
  else
    perform setval('public.ticket_number_seq', largest_ticket_number, true);
  end if;
end;
$$;

alter table public.tickets
  alter column ticket_number set default nextval('public.ticket_number_seq'),
  alter column ticket_number set not null;

create unique index if not exists tickets_ticket_number_uidx
  on public.tickets(ticket_number);

grant usage, select on sequence public.ticket_number_seq to authenticated;
