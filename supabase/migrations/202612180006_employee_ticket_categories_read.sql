drop policy if exists "ticket categories active employee read" on public.ticket_categories;
create policy "ticket categories active employee read"
  on public.ticket_categories
  for select
  to authenticated
  using (
    is_active
    and public.current_employee_id() is not null
  );

grant select on public.ticket_categories to authenticated;
