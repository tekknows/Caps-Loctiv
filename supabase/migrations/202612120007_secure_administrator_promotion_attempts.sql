alter table public.admin_password_attempts
  add column if not exists completed_at timestamptz;

update public.admin_password_attempts
set completed_at = attempted_at
where completed_at is null;

create or replace function public.begin_admin_password_attempt(
  p_administrator_profile_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  failed_attempt_count bigint;
  attempt_id uuid;
begin
  if p_administrator_profile_id is null then
    raise exception 'Administrator profile is required';
  end if;

  perform 1
  from public.profiles
  where id = p_administrator_profile_id
    and role = 'administrator'
    and is_active
  for update;
  if not found then
    raise exception 'An active administrator profile is required';
  end if;

  select count(*)
  into failed_attempt_count
  from public.admin_password_attempts
  where administrator_profile_id = p_administrator_profile_id
    and attempted_at >= now() - interval '15 minutes'
    and successful = false;

  if failed_attempt_count >= 5 then
    return null;
  end if;

  insert into public.admin_password_attempts(administrator_profile_id, successful)
  values(p_administrator_profile_id, false)
  returning id into attempt_id;

  return attempt_id;
end;
$$;

create or replace function public.complete_admin_password_attempt(
  p_administrator_profile_id uuid,
  p_attempt_id uuid,
  p_successful boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_administrator_profile_id is null or p_attempt_id is null or p_successful is null then
    raise exception 'Password attempt details are required';
  end if;

  perform 1
  from public.profiles
  where id = p_administrator_profile_id
    and role = 'administrator'
    and is_active
  for update;
  if not found then
    raise exception 'An active administrator profile is required';
  end if;

  update public.admin_password_attempts
  set successful = p_successful,
      completed_at = now()
  where id = p_attempt_id
    and administrator_profile_id = p_administrator_profile_id
    and completed_at is null
    and attempted_at >= now() - interval '15 minutes';

  if not found then
    raise exception 'The password attempt is invalid or expired';
  end if;
end;
$$;

revoke all on function public.begin_admin_password_attempt(uuid)
  from public, anon, authenticated;
revoke all on function public.complete_admin_password_attempt(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.begin_admin_password_attempt(uuid) to service_role;
grant execute on function public.complete_admin_password_attempt(uuid, uuid, boolean) to service_role;
