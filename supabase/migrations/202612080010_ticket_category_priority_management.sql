alter table public.ticket_categories
  add column if not exists description text,
  add column if not exists created_by uuid references public.profiles(id),
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

create table if not exists public.ticket_priorities (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  display_color text not null default '#64748B'
    check (display_color ~ '^#[0-9A-Fa-f]{6}$'),
  display_order integer not null default 0 check (display_order >= 0),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists ticket_priorities_name_ci_idx
  on public.ticket_priorities (lower(name));

insert into public.ticket_categories(name, description)
select defaults.name, defaults.description
from (values
  ('Technical Issue', 'Technical problems with LOCTIV or a work device.'),
  ('Hardware Problem', 'Problems with a laptop or other company hardware.'),
  ('Software Problem', 'Problems with software or applications.'),
  ('Account Access', 'Sign-in, account, or access requests.'),
  ('Other', 'Other employee support requests.')
) as defaults(name, description)
where not exists (
  select 1 from public.ticket_categories existing
  where lower(existing.name) = lower(defaults.name)
);

insert into public.ticket_priorities(name, description, display_color, display_order, is_active)
select defaults.name, defaults.description, defaults.display_color, defaults.display_order, defaults.is_active
from (values
  ('Low', 'No immediate impact to work.', '#22C55E', 1, true),
  ('Medium', 'Routine impact to work.', '#3B82F6', 2, true),
  ('High', 'Significant impact to work.', '#F59E0B', 3, true),
  ('Urgent', 'Critical issue requiring immediate attention.', '#EF4444', 4, true),
  ('Critical', 'Legacy priority retained for existing tickets.', '#EF4444', 5, false)
) as defaults(name, description, display_color, display_order, is_active)
where not exists (
  select 1 from public.ticket_priorities existing
  where lower(existing.name) = lower(defaults.name)
);

alter table public.tickets
  add column if not exists priority_id uuid references public.ticket_priorities(id),
  add column if not exists category_name_snapshot text,
  add column if not exists priority_name_snapshot text;

update public.tickets ticket
set priority_id = priority_option.id,
    priority_name_snapshot = coalesce(ticket.priority_name_snapshot,
      case ticket.priority::text
        when 'critical' then 'Critical'
        else initcap(ticket.priority::text)
      end),
    category_name_snapshot = coalesce(ticket.category_name_snapshot,
      (select category.name from public.ticket_categories category where category.id = ticket.category_id))
from public.ticket_priorities priority_option
where lower(priority_option.name) = lower(
  case ticket.priority::text when 'critical' then 'Critical' else ticket.priority::text end
)
  and (ticket.priority_id is null or ticket.category_name_snapshot is null
    or ticket.priority_name_snapshot is null);

alter table public.tickets
  alter column priority_id set not null;

insert into public.role_permissions(role, permission)
values
  ('administrator', 'tickets.categories.view'),
  ('administrator', 'tickets.categories.create'),
  ('administrator', 'tickets.categories.edit'),
  ('administrator', 'tickets.categories.deactivate'),
  ('administrator', 'tickets.priorities.view'),
  ('administrator', 'tickets.priorities.create'),
  ('administrator', 'tickets.priorities.edit'),
  ('administrator', 'tickets.priorities.deactivate')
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
      'tickets.priorities.edit', 'tickets.priorities.deactivate'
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

revoke all on function public.has_ticket_configuration_permission(text) from public, anon;
grant execute on function public.has_ticket_configuration_permission(text) to authenticated;

create or replace function public.has_ticket_operations_permission()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_admin()
    and exists (
      select 1
      from public.profiles profile
      join public.role_permissions permission on permission.role = profile.role
      where profile.id = auth.uid()
        and profile.is_active
        and permission.permission in ('admin.full', 'tickets.manage')
    );
$$;

revoke all on function public.has_ticket_operations_permission() from public, anon;
grant execute on function public.has_ticket_operations_permission() to authenticated;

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
      'deactivate', public.has_ticket_configuration_permission('tickets.priorities.deactivate')
    )
  );
end;
$$;

revoke all on function public.get_my_ticket_configuration_permissions() from public, anon;
grant execute on function public.get_my_ticket_configuration_permissions() to authenticated;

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
    'tickets.priorities.edit', 'tickets.priorities.deactivate'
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

revoke all on function public.set_ticket_configuration_permission(public.loctiv_role, text, boolean) from public, anon;
grant execute on function public.set_ticket_configuration_permission(public.loctiv_role, text, boolean) to authenticated;

create or replace function public.record_ticket_configuration_audit(
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_description text,
  p_old_values jsonb default null,
  p_new_values jsonb default null
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor public.profiles%rowtype;
begin
  select * into actor from public.profiles where id = auth.uid();
  insert into public.audit_logs(
    actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
    module, location_tab, description, record_id, old_values, new_values,
    search_text, ip_address, status
  ) values (
    auth.uid(), actor.role::text, coalesce(actor.full_name, actor.email),
    p_action, p_entity_type, p_entity_id::text, 'Settings', 'Ticket Management',
    p_description, p_entity_id::text, p_old_values, p_new_values,
    lower(concat_ws(' ', actor.full_name, actor.email, actor.role, p_action,
      p_description, p_entity_id, p_old_values::text, p_new_values::text)),
    inet_client_addr(), 'success'
  );
end;
$$;

revoke all on function public.record_ticket_configuration_audit(text, text, uuid, text, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.save_ticket_category(
  p_category_id uuid,
  p_name text,
  p_description text default null,
  p_is_active boolean default true
) returns public.ticket_categories
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved public.ticket_categories%rowtype;
  previous public.ticket_categories%rowtype;
  permission_name text;
  audit_action text;
begin
  permission_name := case when p_category_id is null
    then 'tickets.categories.create' else 'tickets.categories.edit' end;
  if not public.has_ticket_configuration_permission(permission_name) then
    raise exception 'Forbidden: % permission is required', permission_name;
  end if;
  if p_name is null or length(trim(p_name)) not between 1 and 80 then
    raise exception 'Category name must be between 1 and 80 characters';
  end if;
  if p_description is not null and length(p_description) > 500 then
    raise exception 'Category description must be 500 characters or fewer';
  end if;
  if exists (
    select 1 from public.ticket_categories category
    where lower(category.name) = lower(trim(p_name))
      and category.id is distinct from p_category_id
  ) then raise exception 'A category with this name already exists'; end if;

  if p_category_id is not null then
    select * into previous from public.ticket_categories where id = p_category_id for update;
    if not found then raise exception 'Ticket category not found'; end if;
    if previous.is_active and p_is_active = false
      and not public.has_ticket_configuration_permission('tickets.categories.deactivate') then
      raise exception 'Forbidden: tickets.categories.deactivate permission is required';
    end if;
    update public.ticket_categories
    set name = trim(p_name), description = nullif(trim(p_description), ''),
      is_active = p_is_active, updated_at = now()
    where id = p_category_id returning * into saved;
    audit_action := case when previous.is_active and not saved.is_active then 'DEACTIVATE' else 'UPDATE' end;
  else
    if p_is_active is distinct from true then raise exception 'New categories must start active'; end if;
    insert into public.ticket_categories(name, description, created_by)
    values(trim(p_name), nullif(trim(p_description), ''), auth.uid())
    returning * into saved;
    audit_action := 'CREATE';
  end if;

  perform public.record_ticket_configuration_audit(
    audit_action, 'ticket_categories', saved.id,
    case audit_action
      when 'CREATE' then 'Category Created: ' || saved.name
      when 'DEACTIVATE' then 'Category Deactivated: ' || saved.name
      else 'Category Updated: ' || saved.name
    end,
    case when p_category_id is null then null else to_jsonb(previous) end,
    to_jsonb(saved)
  );
  return saved;
end;
$$;

create or replace function public.deactivate_ticket_category(p_category_id uuid)
returns public.ticket_categories
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved public.ticket_categories%rowtype;
  previous public.ticket_categories%rowtype;
begin
  if not public.has_ticket_configuration_permission('tickets.categories.deactivate') then
    raise exception 'Forbidden: Category Deactivate permission is required';
  end if;
  select * into previous from public.ticket_categories where id = p_category_id for update;
  if not found or not previous.is_active then raise exception 'Active ticket category not found'; end if;
  update public.ticket_categories set is_active = false, updated_at = now()
  where id = p_category_id and is_active returning * into saved;
  if not found then raise exception 'Active ticket category not found'; end if;
  perform public.record_ticket_configuration_audit(
    'DEACTIVATE', 'ticket_categories', saved.id,
    'Category Deactivated: ' || saved.name, to_jsonb(previous),
    jsonb_build_object('id', saved.id, 'name', saved.name, 'is_active', false)
  );
  return saved;
end;
$$;

create or replace function public.save_ticket_priority(
  p_priority_id uuid,
  p_name text,
  p_description text default null,
  p_display_color text default '#64748B',
  p_display_order integer default 0,
  p_is_active boolean default true
) returns public.ticket_priorities
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved public.ticket_priorities%rowtype;
  previous public.ticket_priorities%rowtype;
  permission_name text;
  audit_action text;
begin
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
  if p_display_order is null or p_display_order < 0 or p_display_order > 999 then
    raise exception 'Priority display order must be between 0 and 999';
  end if;
  if exists (
    select 1 from public.ticket_priorities priority
    where lower(priority.name) = lower(trim(p_name))
      and priority.id is distinct from p_priority_id
  ) then raise exception 'A priority with this name already exists'; end if;

  if p_priority_id is not null then
    select * into previous from public.ticket_priorities where id = p_priority_id for update;
    if not found then raise exception 'Ticket priority not found'; end if;
    if previous.is_active and p_is_active = false
      and not public.has_ticket_configuration_permission('tickets.priorities.deactivate') then
      raise exception 'Forbidden: tickets.priorities.deactivate permission is required';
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
begin
  if not public.has_ticket_configuration_permission('tickets.priorities.deactivate') then
    raise exception 'Forbidden: Priority Deactivate permission is required';
  end if;
  select * into previous from public.ticket_priorities where id = p_priority_id for update;
  if not found or not previous.is_active then raise exception 'Active ticket priority not found'; end if;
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

revoke all on function public.save_ticket_category(uuid, text, text, boolean) from public, anon;
revoke all on function public.deactivate_ticket_category(uuid) from public, anon;
revoke all on function public.save_ticket_priority(uuid, text, text, text, integer, boolean) from public, anon;
revoke all on function public.deactivate_ticket_priority(uuid) from public, anon;
grant execute on function public.save_ticket_category(uuid, text, text, boolean) to authenticated;
grant execute on function public.deactivate_ticket_category(uuid) to authenticated;
grant execute on function public.save_ticket_priority(uuid, text, text, text, integer, boolean) to authenticated;
grant execute on function public.deactivate_ticket_priority(uuid) to authenticated;

create or replace function public.validate_ticket_configuration_references()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  category_name text;
  priority_option public.ticket_priorities%rowtype;
begin
  if tg_op = 'INSERT' or new.category_id is distinct from old.category_id then
    if new.category_id is null then raise exception 'An active ticket category is required'; end if;
    select name into category_name from public.ticket_categories
    where id = new.category_id and is_active;
    if not found then raise exception 'Select an active ticket category'; end if;
    new.category_name_snapshot := category_name;
  end if;

  if tg_op = 'INSERT' or new.priority_id is distinct from old.priority_id then
    if new.priority_id is null and tg_op = 'INSERT' then
      select * into priority_option from public.ticket_priorities
      where lower(name) = 'medium' and is_active;
      new.priority_id := priority_option.id;
    else
      select * into priority_option from public.ticket_priorities
      where id = new.priority_id and is_active;
    end if;
    if not found then raise exception 'Select an active ticket priority'; end if;
    new.priority_name_snapshot := priority_option.name;
    new.priority := case lower(priority_option.name)
      when 'low' then 'low'::public.loctiv_ticket_priority
      when 'medium' then 'medium'::public.loctiv_ticket_priority
      when 'high' then 'high'::public.loctiv_ticket_priority
      when 'critical' then 'critical'::public.loctiv_ticket_priority
      when 'urgent' then 'critical'::public.loctiv_ticket_priority
      else 'medium'::public.loctiv_ticket_priority
    end;
  end if;
  return new;
end;
$$;

revoke all on function public.validate_ticket_configuration_references() from public, anon, authenticated;
drop trigger if exists validate_ticket_configuration_references on public.tickets;
create trigger validate_ticket_configuration_references
before insert or update of category_id, priority_id on public.tickets
for each row execute function public.validate_ticket_configuration_references();

alter table public.ticket_categories enable row level security;
drop policy if exists "ticket categories admin manage" on public.ticket_categories;
drop policy if exists "ticket categories administrator manage" on public.ticket_categories;
drop policy if exists "ticket categories readable" on public.ticket_categories;
drop policy if exists "ticket categories active read" on public.ticket_categories;
create policy "ticket categories active read" on public.ticket_categories
  for select using (is_active or public.has_ticket_configuration_permission('tickets.categories.view'));

drop policy if exists "tickets admin staff manage" on public.tickets;
drop policy if exists "tickets authorized staff manage" on public.tickets;
create policy "tickets authorized staff manage" on public.tickets
  for all using (public.has_ticket_operations_permission())
  with check (public.has_ticket_operations_permission());
drop policy if exists "tickets authorized staff create" on public.tickets;
create policy "tickets authorized staff create" on public.tickets
  for insert with check (public.has_ticket_operations_permission());

alter table public.ticket_priorities enable row level security;
drop policy if exists "ticket priorities active read" on public.ticket_priorities;
create policy "ticket priorities active read" on public.ticket_priorities
  for select using (is_active or public.has_ticket_configuration_permission('tickets.priorities.view'));

drop trigger if exists audit_log_changes on public.ticket_categories;

revoke insert, update, delete on public.ticket_categories from anon, authenticated;
revoke insert, update, delete on public.ticket_priorities from anon, authenticated;
grant select on public.ticket_categories, public.ticket_priorities to authenticated;
