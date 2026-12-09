update public.ticket_priorities priority
set display_order = ordered.priority_order
from (
  select id, row_number() over (order by display_order, created_at, id)::integer as priority_order
  from public.ticket_priorities
) ordered
where priority.id = ordered.id
  and (priority.display_order <> ordered.priority_order or priority.display_order < 1);

alter table public.ticket_priorities
  drop constraint if exists ticket_priorities_display_order_check;

alter table public.ticket_priorities
  drop constraint if exists ticket_priorities_display_order_positive_check;
alter table public.ticket_priorities
  add constraint ticket_priorities_display_order_positive_check check (display_order > 0);

create unique index if not exists ticket_priorities_display_order_uidx
  on public.ticket_priorities (display_order);

insert into public.role_permissions(role, permission)
values ('administrator', 'tickets.priorities.delete')
on conflict (role, permission) do nothing;

create or replace function public.has_ticket_configuration_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_admin()
    and p_permission in (
      'tickets.categories.view', 'tickets.categories.create',
      'tickets.categories.edit', 'tickets.categories.deactivate',
      'tickets.priorities.view', 'tickets.priorities.create',
      'tickets.priorities.edit', 'tickets.priorities.deactivate',
      'tickets.priorities.delete'
    )
    and exists (
      select 1
      from public.profiles profile
      join public.role_permissions permission on permission.role = profile.role
      where profile.id = auth.uid()
        and profile.is_active
        and permission.permission = p_permission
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
    'can_manage_tickets', exists (
      select 1 from public.profiles profile
      join public.role_permissions permission on permission.role = profile.role
      where profile.id = auth.uid() and profile.is_active and public.is_admin()
        and permission.permission in ('admin.full', 'tickets.manage')
    ),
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
  if p_role not in ('administrator', 'it_staff') then
    raise exception 'Ticket configuration permissions can only be assigned to administrator roles';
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

create or replace function public.save_ticket_priority(
  p_priority_id uuid,
  p_name text,
  p_description text default null,
  p_display_color text default '#64748B',
  p_display_order integer default 1,
  p_is_active boolean default true
) returns public.ticket_priorities
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved public.ticket_priorities%rowtype;
  previous public.ticket_priorities%rowtype;
  active_priority_count integer;
  permission_name text;
  audit_action text;
begin
  perform pg_advisory_xact_lock(hashtext('ticket-priority-integrity'));

  permission_name := case when p_priority_id is null
    then 'tickets.priorities.create' else 'tickets.priorities.edit' end;
  if not public.has_ticket_configuration_permission(permission_name) then
    raise exception 'Forbidden: % permission is required', permission_name;
  end if;
  if p_name is null or length(trim(p_name)) not between 1 and 40 then
    raise exception 'Priority name must be between 1 and 40 characters';
  end if;
  if p_description is not null and length(p_description) > 500 then
    raise exception 'Priority description must be 500 characters or fewer';
  end if;
  if p_display_color is null or p_display_color !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'Priority color must be a six-digit hex color';
  end if;
  if p_display_order is null or p_display_order < 1 or p_display_order > 999 then
    raise exception 'Priority display order must be between 1 and 999';
  end if;
  if p_is_active is null then
    raise exception 'Priority status is required';
  end if;
  if exists (
    select 1 from public.ticket_priorities priority
    where lower(priority.name) = lower(trim(p_name))
      and priority.id is distinct from p_priority_id
  ) then raise exception 'A priority with this name already exists'; end if;
  if exists (
    select 1 from public.ticket_priorities priority
    where priority.display_order = p_display_order
      and priority.id is distinct from p_priority_id
  ) then raise exception 'This display order is already used by another priority'; end if;

  if p_priority_id is not null then
    select * into previous from public.ticket_priorities where id = p_priority_id for update;
    if not found then raise exception 'Ticket priority not found'; end if;
    if previous.is_active and p_is_active = false then
      if not public.has_ticket_configuration_permission('tickets.priorities.deactivate') then
        raise exception 'Forbidden: tickets.priorities.deactivate permission is required';
      end if;
      select count(*) into active_priority_count
      from public.ticket_priorities where is_active;
      if active_priority_count <= 1 then
        raise exception 'At least one priority must remain active';
      end if;
    end if;
    update public.ticket_priorities
    set name = trim(p_name), description = nullif(trim(p_description), ''),
      display_color = upper(p_display_color), display_order = p_display_order,
      is_active = p_is_active, updated_at = now()
    where id = p_priority_id returning * into saved;
    audit_action := case when previous.is_active and not saved.is_active then 'DEACTIVATE' else 'UPDATE' end;
  else
    if p_is_active is distinct from true then raise exception 'New priorities must start active'; end if;
    insert into public.ticket_priorities(name, description, display_color, display_order, created_by)
    values(trim(p_name), nullif(trim(p_description), ''), upper(p_display_color), p_display_order, auth.uid())
    returning * into saved;
    audit_action := 'CREATE';
  end if;

  perform public.record_ticket_configuration_audit(
    audit_action, 'ticket_priorities', saved.id,
    case audit_action
      when 'CREATE' then 'Priority Created: ' || saved.name
      when 'DEACTIVATE' then 'Priority Deactivated: ' || saved.name
      else 'Priority Updated: ' || saved.name
    end,
    case when p_priority_id is null then null else to_jsonb(previous) end,
    to_jsonb(saved)
  );
  return saved;
end;
$$;

create or replace function public.deactivate_ticket_priority(p_priority_id uuid)
returns public.ticket_priorities
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved public.ticket_priorities%rowtype;
  previous public.ticket_priorities%rowtype;
  active_priority_count integer;
begin
  if not public.has_ticket_configuration_permission('tickets.priorities.deactivate') then
    raise exception 'Forbidden: Priority Deactivate permission is required';
  end if;

  perform pg_advisory_xact_lock(hashtext('ticket-priority-integrity'));
  select * into previous from public.ticket_priorities where id = p_priority_id for update;
  if not found or not previous.is_active then raise exception 'Active ticket priority not found'; end if;
  select count(*) into active_priority_count
  from public.ticket_priorities where is_active;
  if active_priority_count <= 1 then
    raise exception 'At least one priority must remain active';
  end if;

  update public.ticket_priorities set is_active = false, updated_at = now()
  where id = p_priority_id and is_active returning * into saved;
  if not found then raise exception 'Active ticket priority not found'; end if;
  perform public.record_ticket_configuration_audit(
    'DEACTIVATE', 'ticket_priorities', saved.id,
    'Priority Deactivated: ' || saved.name, to_jsonb(previous),
    jsonb_build_object('id', saved.id, 'name', saved.name, 'is_active', false)
  );
  return saved;
end;
$$;

create or replace function public.delete_ticket_priority(p_priority_id uuid)
returns public.ticket_priorities
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  previous public.ticket_priorities%rowtype;
  active_priority_count integer;
begin
  if not public.has_ticket_configuration_permission('tickets.priorities.delete') then
    raise exception 'Forbidden: tickets.priorities.delete permission is required';
  end if;

  perform pg_advisory_xact_lock(hashtext('ticket-priority-integrity'));
  select * into previous from public.ticket_priorities where id = p_priority_id for update;
  if not found then raise exception 'Ticket priority not found'; end if;
  if exists (select 1 from public.tickets where priority_id = previous.id) then
    raise exception 'This priority is assigned to existing tickets and cannot be deleted. Deactivate it to preserve ticket history.';
  end if;
  if exists (select 1 from public.ticket_categories where default_priority_id = previous.id)
    or exists (select 1 from public.ticket_category_priorities where priority_id = previous.id) then
    raise exception 'This priority is assigned to a category. Update the category first, then delete the priority.';
  end if;
  if previous.is_active then
    select count(*) into active_priority_count
    from public.ticket_priorities where is_active;
    if active_priority_count <= 1 then
      raise exception 'At least one priority must remain active';
    end if;
  end if;

  perform public.record_ticket_configuration_audit(
    'DELETE', 'ticket_priorities', previous.id,
    'Priority Deleted: ' || previous.name, to_jsonb(previous), null
  );
  delete from public.ticket_priorities where id = previous.id;
  return previous;
end;
$$;

revoke all on function public.delete_ticket_priority(uuid) from public, anon;
grant execute on function public.delete_ticket_priority(uuid) to authenticated;
