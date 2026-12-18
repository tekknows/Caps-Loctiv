create or replace function public.is_active_ticket_employee()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.employees employee
    join public.profiles profile on profile.id = employee.profile_id
    where employee.profile_id = auth.uid()
      and employee.status = 'active'
      and profile.is_active
      and profile.role in ('employee', 'it_staff')
  );
$$;

revoke all on function public.is_active_ticket_employee() from public, anon;
grant execute on function public.is_active_ticket_employee() to authenticated;

drop policy if exists "ticket categories active employee read" on public.ticket_categories;
create policy "ticket categories active employee read"
  on public.ticket_categories
  for select
  to authenticated
  using (
    is_active
    and public.is_active_ticket_employee()
  );

grant select on public.ticket_categories to authenticated;
