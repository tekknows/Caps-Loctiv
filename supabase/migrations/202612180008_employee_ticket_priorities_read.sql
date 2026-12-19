drop policy if exists "ticket priorities active employee read" on public.ticket_priorities;
create policy "ticket priorities active employee read"
  on public.ticket_priorities
  for select
  to authenticated
  using (
    is_active
    and public.is_active_ticket_employee()
  );

grant select on public.ticket_priorities to authenticated;
