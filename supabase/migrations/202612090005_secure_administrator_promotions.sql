create table if not exists public.admin_password_attempts (
  id uuid primary key default gen_random_uuid(),
  administrator_profile_id uuid not null references public.profiles(id) on delete cascade,
  attempted_at timestamptz not null default now(),
  successful boolean not null default false
);

create index if not exists admin_password_attempts_rate_idx
  on public.admin_password_attempts(administrator_profile_id, attempted_at desc);

alter table public.admin_password_attempts enable row level security;
revoke insert, update, delete, select, truncate on public.admin_password_attempts from public, anon, authenticated;

create or replace function public.promote_profile_role(
  p_profile_id uuid,
  p_new_role public.loctiv_role
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  target_profile public.profiles%rowtype;
begin
  if auth.uid() is null or not public.is_administrator() then
    raise exception 'You are not authorized to perform this action.';
  end if;
  if p_profile_id is null or p_profile_id = auth.uid() then
    raise exception 'Use the administrator account workflow for the requesting account.';
  end if;
  select * into target_profile
  from public.profiles
  where id = p_profile_id
  for update;
  if not found or not target_profile.is_active then
    raise exception 'The selected employee account was not found.';
  end if;
  if p_new_role = 'administrator' and target_profile.role <> 'administrator' then
    raise exception 'Administrator promotions require authenticated password confirmation.';
  end if;
  if target_profile.role = p_new_role then
    return jsonb_build_object(
      'profile_id', p_profile_id,
      'previous_role', target_profile.role,
      'new_role', p_new_role,
      'changed', false
    );
  end if;
  update public.profiles
  set role = p_new_role,
      updated_at = now()
  where id = p_profile_id;
  insert into public.audit_logs(
    actor_profile_id, action, entity_type, entity_id, metadata
  )
  values(
    auth.uid(),
    'UPDATE',
    'user_roles',
    p_profile_id::text,
    jsonb_build_object(
      'previous_role', target_profile.role,
      'new_role', p_new_role,
      'authorization_result', 'authorized',
      'authorized_by', auth.uid()
    )
  );
  return jsonb_build_object(
    'profile_id', p_profile_id,
    'previous_role', target_profile.role,
    'new_role', p_new_role,
    'changed', true
  );
end;
$$;

revoke execute on function public.promote_profile_role(uuid, public.loctiv_role) from public, anon;
grant execute on function public.promote_profile_role(uuid, public.loctiv_role) to authenticated;

create or replace function public.enforce_profile_administrator_promotion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  authorized boolean := false;
begin
  if tg_op = 'UPDATE'
    and old.role <> 'administrator'
    and new.role = 'administrator' then
    select exists (
      select 1
      from public.audit_logs
      where entity_type = 'user_roles'
        and entity_id = new.id::text
        and action = 'UPDATE'
        and metadata->>'new_role' = 'administrator'
        and metadata->>'authorization_result' = 'authorized'
        and created_at >= now() - interval '2 minutes'
    ) into authorized;
    if not authorized then
      raise exception 'Administrator promotions require secure password confirmation.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_profile_administrator_promotion on public.profiles;
create trigger enforce_profile_administrator_promotion
  before update of role on public.profiles
  for each row execute function public.enforce_profile_administrator_promotion();
