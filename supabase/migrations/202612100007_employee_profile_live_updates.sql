-- Allow active dashboard administrators to update employee profile names.
-- Employee record lifecycle and RLS remain controlled by existing policies.

grant update on table public.profiles to authenticated;
