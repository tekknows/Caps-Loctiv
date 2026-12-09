alter table public.ticket_categories
  add column if not exists default_priority_id uuid references public.ticket_priorities(id);

do $$
begin
  if not exists (
    select 1
    from public.ticket_priorities priority
    where priority.is_active and lower(priority.name) = 'medium'
  ) then
    raise exception 'An active Medium ticket priority is required to initialize category defaults';
  end if;
end;
$$;

update public.ticket_categories category
set default_priority_id = coalesce(
  (
    select priority.id
    from public.ticket_priorities priority
    where priority.is_active and lower(priority.name) = 'medium'
    limit 1
  ),
  (
    select priority.id
    from public.ticket_priorities priority
    where priority.is_active
      and lower(priority.name) in ('low', 'high', 'urgent')
    order by case lower(priority.name) when 'low' then 1 when 'high' then 2 else 3 end
    limit 1
  )
)
where category.default_priority_id is null;

alter table public.ticket_categories
  alter column default_priority_id set not null;

insert into public.ticket_category_priorities(category_id, priority_id)
select category.id, category.default_priority_id
from public.ticket_categories category
on conflict (category_id, priority_id) do nothing;

create or replace function public.guard_ticket_category_default_priority()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  priority_name text;
begin
  if tg_op = 'INSERT' and new.default_priority_id is null then
    select priority.id into new.default_priority_id
    from public.ticket_priorities priority
    where priority.is_active and lower(priority.name) = 'medium'
    limit 1;
  end if;

  select priority.name into priority_name
  from public.ticket_priorities priority
  where priority.id = new.default_priority_id
    and priority.is_active
    and lower(priority.name) in ('low', 'medium', 'high', 'urgent');
  if not found then
    raise exception 'Choose an active Low, Medium, High, or Urgent priority as the category default';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_ticket_category_default_priority() from public, anon, authenticated;
drop trigger if exists guard_ticket_category_default_priority on public.ticket_categories;
create trigger guard_ticket_category_default_priority
before insert or update on public.ticket_categories
for each row execute function public.guard_ticket_category_default_priority();

create or replace function public.guard_ticket_priority_default_references()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1
    from public.ticket_categories category
    where category.default_priority_id = old.id
      and category.is_active
  ) and (
    not new.is_active
    or lower(new.name) not in ('low', 'medium', 'high', 'urgent')
  ) then
    raise exception 'This priority is the default for an active ticket category; change those defaults first';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_ticket_priority_default_references() from public, anon, authenticated;
drop trigger if exists guard_ticket_priority_default_references on public.ticket_priorities;
create trigger guard_ticket_priority_default_references
before update of name, is_active on public.ticket_priorities
for each row execute function public.guard_ticket_priority_default_references();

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
    p_action, p_entity_type, p_entity_id::text, 'Tickets', 'Ticket Categories',
    p_description, p_entity_id::text, p_old_values, p_new_values,
    lower(concat_ws(' ', actor.full_name, actor.email, actor.role, p_action,
      p_description, p_entity_id, p_old_values::text, p_new_values::text)),
    inet_client_addr(), 'success'
  );
end;
$$;

revoke all on function public.record_ticket_configuration_audit(text, text, uuid, text, jsonb, jsonb)
  from public, anon, authenticated;

create or replace function public.save_ticket_category_with_default(
  p_category_id uuid,
  p_name text,
  p_description text,
  p_is_active boolean,
  p_default_priority_id uuid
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
  actor public.profiles%rowtype;
  old_default_priority_name text;
  new_default_priority_name text;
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
  if p_is_active is null then
    raise exception 'Category status is required';
  end if;
  if not exists (
    select 1
    from public.ticket_priorities priority
    where priority.id = p_default_priority_id
      and priority.is_active
      and lower(priority.name) in ('low', 'medium', 'high', 'urgent')
  ) then
    raise exception 'Choose an active Low, Medium, High, or Urgent category default';
  end if;
  if exists (
    select 1 from public.ticket_categories category
    where lower(category.name) = lower(trim(p_name))
      and category.id is distinct from p_category_id
  ) then raise exception 'A category with this name already exists'; end if;

  if p_category_id is not null then
    select * into previous from public.ticket_categories where id = p_category_id for update;
    if not found then raise exception 'Ticket category not found'; end if;
    select priority.name into old_default_priority_name
    from public.ticket_priorities priority
    where priority.id = previous.default_priority_id;
    if previous.is_active and p_is_active = false
      and not public.has_ticket_configuration_permission('tickets.categories.deactivate') then
      raise exception 'Forbidden: tickets.categories.deactivate permission is required';
    end if;
    update public.ticket_categories
    set name = trim(p_name),
      description = nullif(trim(p_description), ''),
      is_active = p_is_active,
      default_priority_id = p_default_priority_id,
      updated_at = now()
    where id = p_category_id
    returning * into saved;
    audit_action := case
      when previous.is_active and not saved.is_active then 'DEACTIVATE'
      else 'UPDATE'
    end;
  else
    if p_is_active is distinct from true then
      raise exception 'New categories must start active';
    end if;
    insert into public.ticket_categories(
      name, description, is_active, default_priority_id, created_by
    ) values (
      trim(p_name), nullif(trim(p_description), ''), true, p_default_priority_id, auth.uid()
    )
    returning * into saved;
    audit_action := 'CREATE';
  end if;

  select priority.name into new_default_priority_name
  from public.ticket_priorities priority
  where priority.id = saved.default_priority_id;

  insert into public.ticket_category_priorities(category_id, priority_id)
  values(saved.id, saved.default_priority_id)
  on conflict (category_id, priority_id) do nothing;

  select * into actor from public.profiles where id = auth.uid();
  insert into public.audit_logs(
    actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
    module, location_tab, description, record_id, old_values, new_values,
    search_text, ip_address, status
  ) values (
    auth.uid(), actor.role::text, coalesce(actor.full_name, actor.email),
    audit_action, 'ticket_categories', saved.id::text, 'Tickets', 'Ticket Categories',
    case audit_action
      when 'CREATE' then 'Category Created: ' || saved.name
      when 'DEACTIVATE' then 'Category Deactivated: ' || saved.name
      else 'Category Updated: ' || saved.name
    end,
    saved.id::text,
    case when p_category_id is null then null else
      to_jsonb(previous) || jsonb_build_object('default_priority_name', old_default_priority_name)
    end,
    to_jsonb(saved) || jsonb_build_object('default_priority_name', new_default_priority_name),
    lower(concat_ws(' ', actor.full_name, actor.email, actor.role, audit_action,
      saved.name, old_default_priority_name, new_default_priority_name)),
    inet_client_addr(), 'success'
  );
  return saved;
end;
$$;

revoke all on function public.save_ticket_category_with_default(uuid, text, text, boolean, uuid)
  from public, anon;
grant execute on function public.save_ticket_category_with_default(uuid, text, text, boolean, uuid)
  to authenticated;

create or replace function public.validate_ticket_configuration_references()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  category_name text;
  category_default_priority_id uuid;
  priority_option public.ticket_priorities%rowtype;
begin
  if tg_op = 'INSERT' or new.category_id is distinct from old.category_id then
    if new.category_id is null then raise exception 'An active ticket category is required'; end if;
    select category.name, category.default_priority_id
    into category_name, category_default_priority_id
    from public.ticket_categories category
    where category.id = new.category_id and category.is_active;
    if not found then raise exception 'Select an active ticket category'; end if;
    new.category_name_snapshot := category_name;
  end if;

  if tg_op = 'INSERT' and public.current_employee_id() is not null then
    new.priority_id := category_default_priority_id;
  elsif tg_op = 'INSERT' and new.priority_id is null then
    new.priority_id := category_default_priority_id;
  end if;

  if tg_op = 'INSERT' or new.priority_id is distinct from old.priority_id then
    select * into priority_option from public.ticket_priorities
    where id = new.priority_id and is_active;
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
