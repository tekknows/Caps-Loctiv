alter table public.admin_password_attempts
  add column if not exists promotion_target_profile_id uuid,
  add column if not exists promotion_authorized_at timestamptz;

create or replace function public.record_admin_promotion_authorization(
  p_profile_id uuid,
  p_attempt_id uuid
)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  actor_name_value text;
  target_profile public.profiles%rowtype;
  audit_event_id bigint;
begin
  if actor_id is null or not public.is_administrator() then
    raise exception 'An active administrator is required to authorize a role promotion';
  end if;
  if p_profile_id is null or p_attempt_id is null or p_profile_id = actor_id then
    raise exception 'A target profile and password attempt are required';
  end if;

  select *
  into target_profile
  from public.profiles
  where id = p_profile_id
    and is_active
    and role <> 'administrator'
  for update;
  if not found then
    raise exception 'The selected account is not an active non-administrator';
  end if;

  perform 1
  from public.admin_password_attempts
  where id = p_attempt_id
    and administrator_profile_id = actor_id
    and successful
    and completed_at >= now() - interval '15 minutes'
    and promotion_target_profile_id is null
  for update;
  if not found then
    raise exception 'The password confirmation is invalid, expired, or already used';
  end if;

  update public.admin_password_attempts
  set promotion_target_profile_id = p_profile_id,
      promotion_authorized_at = now()
  where id = p_attempt_id
    and promotion_target_profile_id is null;
  if not found then
    raise exception 'The password confirmation has already been used';
  end if;

  select coalesce(full_name, email, 'Administrator')
  into actor_name_value
  from public.profiles
  where id = actor_id;

  insert into public.audit_logs(
    actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
    module, location_tab, description, record_id, old_values, new_values,
    search_text, status, metadata
  ) values (
    actor_id,
    'administrator',
    actor_name_value,
    'UPDATE',
    'user_roles',
    target_profile.id::text,
    'Settings',
    'Roles & Access',
    'Password-confirmed authorization to promote an account',
    target_profile.id::text,
    jsonb_build_object('role', target_profile.role),
    jsonb_build_object('role', 'administrator', 'new_role', 'administrator'),
    lower(concat_ws(
      ' ',
      actor_name_value,
      'administrator',
      'Settings',
      'Roles & Access',
      'UPDATE',
      'Password-confirmed authorization to promote an account',
      target_profile.id::text,
      target_profile.role::text,
      'administrator'
    )),
    'success',
    jsonb_build_object(
      'previous_role', target_profile.role,
      'new_role', 'administrator',
      'authorization_result', 'authorized',
      'authorized_by', actor_id
    )
  )
  returning id into audit_event_id;

  return audit_event_id;
end;
$$;

revoke all on function public.record_admin_promotion_authorization(uuid, uuid)
  from public, anon;
grant execute on function public.record_admin_promotion_authorization(uuid, uuid)
  to authenticated;
