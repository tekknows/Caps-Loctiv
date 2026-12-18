create or replace function public.populate_audit_actor_identity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  profile_name text;
  profile_role text;
begin
  if new.actor_profile_id is null then
    return new;
  end if;

  select coalesce(profile.full_name, profile.email), profile.role::text
  into profile_name, profile_role
  from public.profiles profile
  where profile.id = new.actor_profile_id;

  if found then
    if new.actor_name is null or new.actor_name = 'System' then
      new.actor_name := profile_name;
    end if;
    if new.actor_role is null or new.actor_role = 'system' then
      new.actor_role := profile_role;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.populate_audit_actor_identity() from public, anon, authenticated;
drop trigger if exists populate_audit_actor_identity on public.audit_logs;
create trigger populate_audit_actor_identity
before insert or update of actor_profile_id, actor_name, actor_role
on public.audit_logs
for each row execute function public.populate_audit_actor_identity();

update public.audit_logs audit
set actor_name = coalesce(profile.full_name, profile.email),
    actor_role = profile.role::text
from public.profiles profile
where profile.id = audit.actor_profile_id
  and (audit.actor_name is null or audit.actor_name = 'System'
    or audit.actor_role is null or audit.actor_role = 'system');

with automatic_device_updates as (
  select distinct on (automatic.id)
    automatic.id,
    login.actor_profile_id,
    profile.full_name,
    profile.email,
    profile.role
  from public.audit_logs automatic
  join public.audit_logs login
    on login.entity_id = automatic.entity_id
    and login.created_at = automatic.created_at
    and login.action = 'device.login_verified'
    and login.actor_profile_id is not null
  join public.profiles profile on profile.id = login.actor_profile_id
  where automatic.module = 'Device Management'
    and automatic.entity_type = 'devices'
    and automatic.action = 'UPDATE'
    and automatic.actor_profile_id is null
    and automatic.description = 'UPDATE Device Management (devices)'
  order by automatic.id, login.id desc
)
update public.audit_logs audit
set actor_profile_id = device_update.actor_profile_id,
    actor_name = coalesce(device_update.full_name, device_update.email),
    actor_role = device_update.role::text
from automatic_device_updates device_update
where audit.id = device_update.id;

update public.audit_logs
set search_text = lower(concat_ws(
  ' ', actor_name, actor_role, module, action, description, record_id,
  old_values::text, new_values::text
))
where actor_profile_id is not null
  and module = 'Device Management'
  and action = 'UPDATE'
  and entity_type = 'devices';

do $$
declare
  original_definition text;
  updated_definition text;
begin
  original_definition := pg_get_functiondef('public.capture_audit_log()'::regprocedure);
  updated_definition := replace(
    original_definition,
    'actor_id uuid := auth.uid();',
    $replacement$actor_id uuid := coalesce(
    auth.uid(),
    nullif(current_setting('loctiv.audit_actor_profile_id', true), '')::uuid
  );$replacement$
  );
  if updated_definition = original_definition then
    raise exception 'Could not add the explicit actor context to audit capture';
  end if;
  execute updated_definition;
end;
$$;

do $$
declare
  original_definition text;
  updated_definition text;
begin
  original_definition := pg_get_functiondef(
    'public.complete_employee_device_challenge(uuid,boolean)'::regprocedure
  );
  updated_definition := replace(
    original_definition,
    $old$  update public.device_auth_challenges set consumed_at = now() where id = p_challenge_id;
  update public.devices set last_verified_at = now(), updated_at = now()
  where id = challenge_row.device_record_id;
  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(challenge_row.profile_id, 'device.login_verified', 'device', challenge_row.device_record_id::text,
    jsonb_build_object('employee_id', challenge_row.employee_id,
      'assignment_id', challenge_row.assignment_id, 'challenge_id', challenge_row.id));$old$,
    $new$  update public.device_auth_challenges set consumed_at = now() where id = p_challenge_id;
  perform set_config('loctiv.audit_actor_profile_id', challenge_row.profile_id::text, true);
  update public.devices set last_verified_at = now(), updated_at = now()
  where id = challenge_row.device_record_id;
  perform set_config('loctiv.audit_actor_profile_id', '', true);
  insert into public.audit_logs(
    actor_profile_id, actor_role, actor_name, action, entity_type, entity_id, metadata
  )
  select challenge_row.profile_id, profile.role::text, coalesce(profile.full_name, profile.email),
    'device.login_verified', 'device', challenge_row.device_record_id::text,
    jsonb_build_object('employee_id', challenge_row.employee_id,
      'assignment_id', challenge_row.assignment_id, 'challenge_id', challenge_row.id)
  from public.profiles profile
  where profile.id = challenge_row.profile_id;$new$
  );
  if updated_definition = original_definition then
    raise exception 'Could not attach the employee identity to device authentication audit rows';
  end if;
  execute updated_definition;
end;
$$;
