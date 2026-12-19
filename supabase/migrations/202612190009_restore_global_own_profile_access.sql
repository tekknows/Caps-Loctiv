insert into public.system_settings(key, value)
values ('own_profile_edit_access', '{"enabled": true}'::jsonb)
on conflict (key) do nothing;

drop policy if exists "own profile edit access via audited rpc" on public.system_settings;
create policy "own profile edit access via audited rpc" on public.system_settings
  as restrictive for all to public
  using (key <> 'own_profile_edit_access')
  with check (key <> 'own_profile_edit_access');

create or replace function public.get_own_profile_edit_access()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select (value->>'enabled')::boolean
     from public.system_settings
     where key = 'own_profile_edit_access'),
    true
  );
$$;

create or replace function public.set_own_profile_edit_access(p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  previous_value boolean;
begin
  if not public.is_administrator() then
    raise exception 'Administrator access is required';
  end if;
  if p_enabled is null then
    raise exception 'Own Profile access state is required';
  end if;

  select coalesce((value->>'enabled')::boolean, true)
  into previous_value
  from public.system_settings
  where key = 'own_profile_edit_access'
  for update;
  previous_value := coalesce(previous_value, true);

  if previous_value is distinct from p_enabled then
    insert into public.system_settings(key, value, updated_by, updated_at)
    values ('own_profile_edit_access', jsonb_build_object('enabled', p_enabled), auth.uid(), now())
    on conflict (key) do update
      set value = excluded.value,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at;

    insert into public.audit_logs(
      actor_profile_id, action, entity_type, entity_id, metadata
    ) values (
      auth.uid(),
      'UPDATE',
      'system_settings',
      'own_profile_edit_access',
      jsonb_build_object(
        'old_values', jsonb_build_object('enabled', previous_value),
        'new_values', jsonb_build_object('enabled', p_enabled)
      )
    );
  end if;

  return p_enabled;
end;
$$;

revoke all on function public.get_own_profile_edit_access() from public, anon, authenticated;
revoke all on function public.set_own_profile_edit_access(boolean) from public, anon, authenticated;
grant execute on function public.get_own_profile_edit_access() to authenticated;
grant execute on function public.set_own_profile_edit_access(boolean) to authenticated;

do $$
declare
  target_function regprocedure := 'public.has_system_permission(text)'::regprocedure;
  original_definition text;
  updated_definition text;
begin
  original_definition := replace(pg_get_functiondef(target_function), E'\r\n', E'\n');
  if position('not public.get_own_profile_edit_access()' in original_definition) > 0 then
    return;
  end if;
  updated_definition := regexp_replace(
    original_definition,
    $pattern$if[[:space:]]+v_current_profile\.role[[:space:]]*=[[:space:]]*'administrator'[[:space:]]+then[[:space:]]+return[[:space:]]+true;[[:space:]]+end[[:space:]]+if;$pattern$,
    $replacement$if p_permission = 'employees.profile.edit' and not public.get_own_profile_edit_access() then return false; end if;
  if v_current_profile.role = 'administrator' then return true; end if;$replacement$
  );
  if updated_definition = original_definition then
    raise exception 'Could not add the global Own Profile access check';
  end if;
  execute updated_definition;
end;
$$;

drop policy if exists "profiles update administrator only" on public.profiles;
drop policy if exists "profiles update self or permitted staff" on public.profiles;
create policy "profiles update self or permitted staff" on public.profiles
  for update
  using (
    (
      public.is_administrator()
      and (id <> auth.uid() or public.get_own_profile_edit_access())
    )
    or (
      id = auth.uid()
      and role = 'it_staff'
      and is_active
      and public.has_system_permission('employees.profile.edit')
    )
  )
  with check (
    (
      public.is_administrator()
      and (id <> auth.uid() or public.get_own_profile_edit_access())
    )
    or (
      id = auth.uid()
      and role = 'it_staff'
      and is_active
      and public.has_system_permission('employees.profile.edit')
    )
  );

grant update on table public.profiles to authenticated;

notify pgrst, 'reload schema';
