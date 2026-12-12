alter table public.profiles enable row level security;

grant select on table public.profiles to authenticated;

-- Ensure administrators, IT Staff, employees, and inactive accounts can verify
-- their own profile record without requiring an employee table row.
drop policy if exists "profiles authenticated read own" on public.profiles;
create policy "profiles authenticated read own" on public.profiles
  for select
  to authenticated
  using (id = auth.uid());
