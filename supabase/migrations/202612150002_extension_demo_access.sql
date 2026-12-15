insert into public.system_settings(key, value)
values ('extension_demo_access', '{"enabled": false}'::jsonb)
on conflict (key) do nothing;

drop policy if exists "extension demo access via audited rpc" on public.system_settings;
create policy "extension demo access via audited rpc" on public.system_settings
  as restrictive for all to public
  using (key <> 'extension_demo_access')
  with check (key <> 'extension_demo_access');

create or replace function public.get_extension_demo_access()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select (value->>'enabled')::boolean
     from public.system_settings
     where key = 'extension_demo_access'),
    false
  );
$$;

create or replace function public.set_extension_demo_access(p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  previous_value boolean;
  actor public.profiles%rowtype;
begin
  if not public.is_administrator() then
    raise exception 'Administrator access is required';
  end if;
  if p_enabled is null then
    raise exception 'Demo access state is required';
  end if;

  select coalesce((value->>'enabled')::boolean, false)
  into previous_value
  from public.system_settings
  where key = 'extension_demo_access'
  for update;
  previous_value := coalesce(previous_value, false);

  if previous_value is distinct from p_enabled then
    insert into public.system_settings(key, value, updated_by, updated_at)
    values ('extension_demo_access', jsonb_build_object('enabled', p_enabled), auth.uid(), now())
    on conflict (key) do update
      set value = excluded.value,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at;

    select * into actor
    from public.profiles
    where id = auth.uid();

    insert into public.audit_logs(
      actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
      module, location_tab, description, old_values, new_values, search_text,
      status, metadata
    ) values (
      auth.uid(),
      coalesce(actor.role::text, 'administrator'),
      coalesce(actor.full_name, actor.email, 'Administrator'),
      'UPDATE',
      'system_settings',
      'extension_demo_access',
      'Settings',
      'Roles & Access',
      case when p_enabled
        then 'Enabled Demo sign-in for the employee extension'
        else 'Disabled Demo sign-in for the employee extension'
      end,
      jsonb_build_object('enabled', previous_value),
      jsonb_build_object('enabled', p_enabled),
      lower(concat_ws(' ', actor.full_name, actor.email, 'extension demo access', p_enabled)),
      'success',
      jsonb_build_object('key', 'extension_demo_access')
    );
  end if;

  return p_enabled;
end;
$$;

revoke all on function public.get_extension_demo_access() from public, anon, authenticated;
revoke all on function public.set_extension_demo_access(boolean) from public, anon, authenticated;
grant execute on function public.get_extension_demo_access() to anon, authenticated;
grant execute on function public.set_extension_demo_access(boolean) to authenticated;
