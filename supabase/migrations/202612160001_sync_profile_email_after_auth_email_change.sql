create or replace function public.sync_profile_email_from_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.profiles
  set email = lower(new.email)
  where id = new.id
    and email is distinct from lower(new.email);
  return new;
end;
$$;

revoke all on function public.sync_profile_email_from_auth_user() from public, anon, authenticated;

drop trigger if exists sync_profile_email_after_auth_email_change on auth.users;
create trigger sync_profile_email_after_auth_email_change
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.sync_profile_email_from_auth_user();
