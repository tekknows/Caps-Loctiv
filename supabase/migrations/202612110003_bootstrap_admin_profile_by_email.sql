do $$
declare
  admin_user auth.users%rowtype;
  admin_profile public.profiles%rowtype;
begin
  select *
  into admin_user
  from auth.users
  where lower(email) = 'admin@loctiv.com';

  if not found then
    raise notice 'admin@loctiv.com Auth user was not found; no administrator profile was changed.';
    return;
  end if;

  select *
  into admin_profile
  from public.profiles
  where id = admin_user.id
  for update;

  if not found then
    insert into public.profiles(id, email, full_name, role, is_active)
    values (
      admin_user.id,
      admin_user.email,
      coalesce(
        nullif(admin_user.raw_user_meta_data->>'full_name', ''),
        nullif(admin_user.raw_user_meta_data->>'name', '')
      ),
      'administrator',
      true
    );
    return;
  end if;

  if admin_profile.role <> 'administrator' then
    insert into public.audit_logs(
      actor_profile_id,
      action,
      entity_type,
      entity_id,
      metadata
    )
    values (
      admin_user.id,
      'UPDATE',
      'user_roles',
      admin_user.id::text,
      jsonb_build_object(
        'previous_role', admin_profile.role,
        'new_role', 'administrator',
        'authorization_result', 'authorized',
        'authorized_by', admin_user.id,
        'authorization_method', 'trusted_migration_bootstrap'
      )
    );
  end if;

  update public.profiles
  set email = admin_user.email,
      full_name = coalesce(
        full_name,
        nullif(admin_user.raw_user_meta_data->>'full_name', ''),
        nullif(admin_user.raw_user_meta_data->>'name', '')
      ),
      role = 'administrator',
      is_active = true,
      updated_at = now()
  where id = admin_user.id;
end;
$$;