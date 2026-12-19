create or replace function public.protect_primary_administrator_role()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.role is distinct from new.role
    and (
      old.id = 'f1459adc-f78c-48d3-9df7-0685933ca31d'::uuid
      or lower(btrim(old.email)) = 'admin@loctiv.com'
      or lower(btrim(old.full_name)) = 'tiano2'
    )
  then
    raise exception 'The Tiano2 / admin@loctiv.com account role is protected.';
  end if;

  return new;
end;
$$;

revoke all on function public.protect_primary_administrator_role() from public, anon, authenticated;

drop trigger if exists protect_primary_administrator_role on public.profiles;
create trigger protect_primary_administrator_role
before update of role on public.profiles
for each row execute function public.protect_primary_administrator_role();
