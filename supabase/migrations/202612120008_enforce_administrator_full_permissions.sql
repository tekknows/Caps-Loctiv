create or replace function public.has_laptop_lifecycle_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_permission in ('devices.archive', 'devices.unarchive', 'devices.delete_permanently')
    and (
      public.is_administrator()
      or (
        public.is_admin()
        and exists (
          select 1
          from public.profiles profile
          join public.role_permissions permission on permission.role = profile.role
          where profile.id = auth.uid()
            and profile.is_active
            and profile.role = 'it_staff'
            and permission.permission = p_permission
        )
      )
    );
$$;

create or replace function public.set_laptop_lifecycle_permission(
  p_role public.loctiv_role,
  p_permission text,
  p_enabled boolean
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;
  if p_role <> 'it_staff' then
    raise exception 'Administrator permissions are always full; only IT Staff permissions can be configured';
  end if;
  if p_permission not in ('devices.archive', 'devices.unarchive', 'devices.delete_permanently') then
    raise exception 'Unknown laptop lifecycle permission';
  end if;
  if p_enabled is null then raise exception 'Permission state is required'; end if;

  if p_enabled then
    insert into public.role_permissions(role, permission)
    values(p_role, p_permission)
    on conflict (role, permission) do nothing;
  else
    delete from public.role_permissions
    where role = p_role and permission = p_permission;
  end if;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(
    auth.uid(),
    'device.lifecycle_permission_updated',
    'role_permission',
    p_role::text || ':' || p_permission,
    jsonb_build_object('role', p_role, 'permission', p_permission, 'enabled', p_enabled)
  );
end;
$$;

create or replace function public.has_ticket_configuration_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_permission in (
      'tickets.categories.view', 'tickets.categories.create',
      'tickets.categories.edit', 'tickets.categories.deactivate',
      'tickets.priorities.view', 'tickets.priorities.create',
      'tickets.priorities.edit', 'tickets.priorities.deactivate',
      'tickets.priorities.delete'
    )
    and (
      public.is_administrator()
      or (
        public.is_admin()
        and exists (
          select 1
          from public.profiles profile
          join public.role_permissions permission on permission.role = profile.role
          where profile.id = auth.uid()
            and profile.is_active
            and profile.role = 'it_staff'
            and permission.permission = p_permission
        )
      )
    );
$$;

create or replace function public.has_ticket_operations_permission()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_administrator()
    or (
      public.is_admin()
      and exists (
        select 1
        from public.profiles profile
        join public.role_permissions permission on permission.role = profile.role
        where profile.id = auth.uid()
          and profile.is_active
          and profile.role = 'it_staff'
          and permission.permission = 'tickets.manage'
      )
    );
$$;

create or replace function public.get_my_ticket_configuration_permissions()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Sign in is required'; end if;
  return jsonb_build_object(
    'can_configure', public.is_administrator(),
    'can_manage_tickets', public.has_ticket_operations_permission(),
    'categories', jsonb_build_object(
      'view', public.has_ticket_configuration_permission('tickets.categories.view'),
      'create', public.has_ticket_configuration_permission('tickets.categories.create'),
      'edit', public.has_ticket_configuration_permission('tickets.categories.edit'),
      'deactivate', public.has_ticket_configuration_permission('tickets.categories.deactivate')
    ),
    'priorities', jsonb_build_object(
      'view', public.has_ticket_configuration_permission('tickets.priorities.view'),
      'create', public.has_ticket_configuration_permission('tickets.priorities.create'),
      'edit', public.has_ticket_configuration_permission('tickets.priorities.edit'),
      'deactivate', public.has_ticket_configuration_permission('tickets.priorities.deactivate'),
      'delete', public.has_ticket_configuration_permission('tickets.priorities.delete')
    )
  );
end;
$$;

create or replace function public.set_ticket_configuration_permission(
  p_role public.loctiv_role,
  p_permission text,
  p_enabled boolean
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_administrator() then raise exception 'Administrator access is required'; end if;
  if p_role <> 'it_staff' then
    raise exception 'Administrator permissions are always full; only IT Staff permissions can be configured';
  end if;
  if p_permission not in (
    'tickets.categories.view', 'tickets.categories.create',
    'tickets.categories.edit', 'tickets.categories.deactivate',
    'tickets.priorities.view', 'tickets.priorities.create',
    'tickets.priorities.edit', 'tickets.priorities.deactivate',
    'tickets.priorities.delete'
  ) then raise exception 'Unknown ticket configuration permission'; end if;
  if p_enabled is null then raise exception 'Permission state is required'; end if;

  if p_enabled then
    insert into public.role_permissions(role, permission)
    values(p_role, p_permission)
    on conflict (role, permission) do nothing;
  else
    delete from public.role_permissions
    where role = p_role and permission = p_permission;
  end if;

  insert into public.audit_logs(
    actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
    module, description, record_id, new_values, search_text, status
  )
  select auth.uid(), profile.role::text, coalesce(profile.full_name, profile.email),
    'UPDATE', 'role_permission', p_role::text || ':' || p_permission,
    'Settings', 'Updated ticket configuration permission', p_role::text || ':' || p_permission,
    jsonb_build_object('role', p_role, 'permission', p_permission, 'enabled', p_enabled),
    lower(concat_ws(' ', profile.full_name, profile.email, p_role, p_permission, p_enabled)),
    'success'
  from public.profiles profile where profile.id = auth.uid();
end;
$$;

revoke all on function public.has_laptop_lifecycle_permission(text) from public, anon;
revoke all on function public.has_ticket_configuration_permission(text) from public, anon;
revoke all on function public.has_ticket_operations_permission() from public, anon;
revoke all on function public.get_my_ticket_configuration_permissions() from public, anon;
revoke all on function public.set_laptop_lifecycle_permission(public.loctiv_role, text, boolean) from public, anon;
revoke all on function public.set_ticket_configuration_permission(public.loctiv_role, text, boolean) from public, anon;
grant execute on function public.has_laptop_lifecycle_permission(text) to authenticated;
grant execute on function public.has_ticket_configuration_permission(text) to authenticated;
grant execute on function public.has_ticket_operations_permission() to authenticated;
grant execute on function public.get_my_ticket_configuration_permissions() to authenticated;
grant execute on function public.set_laptop_lifecycle_permission(public.loctiv_role, text, boolean) to authenticated;
grant execute on function public.set_ticket_configuration_permission(public.loctiv_role, text, boolean) to authenticated;
