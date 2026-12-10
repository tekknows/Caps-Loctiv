do $$
declare
  primary_admin_id constant uuid := 'f1459adc-f78c-48d3-9df7-0685933ca31d';
  primary_admin_email constant text := 'admin@loctiv.com';
  auth_user auth.users%rowtype;
begin
  select *
  into auth_user
  from auth.users
  where id = primary_admin_id
    and lower(email) = primary_admin_email;

  if not found then
    raise notice 'Primary administrator Auth user is not present; no profile changes were made.';
    return;
  end if;

  insert into public.profiles (id, email, full_name, role)
  values (
    auth_user.id,
    auth_user.email,
    coalesce(
      nullif(auth_user.raw_user_meta_data->>'full_name', ''),
      nullif(auth_user.raw_user_meta_data->>'name', '')
    ),
    'administrator'
  )
  on conflict (id) do update
  set role = 'administrator';
end;
$$;
