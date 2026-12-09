create table if not exists public.ticket_category_priorities (
  category_id uuid not null references public.ticket_categories(id) on delete cascade,
  priority_id uuid not null references public.ticket_priorities(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (category_id, priority_id)
);

insert into public.ticket_category_priorities(category_id, priority_id)
select category.id, priority.id
from public.ticket_categories category
cross join public.ticket_priorities priority
on conflict (category_id, priority_id) do nothing;

create or replace function public.add_default_ticket_category_priorities()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.ticket_category_priorities(category_id, priority_id)
  select new.id, priority.id
  from public.ticket_priorities priority
  where priority.is_active
  on conflict (category_id, priority_id) do nothing;
  return new;
end;
$$;

revoke all on function public.add_default_ticket_category_priorities() from public, anon, authenticated;
drop trigger if exists add_default_ticket_category_priorities on public.ticket_categories;
create trigger add_default_ticket_category_priorities
after insert on public.ticket_categories
for each row execute function public.add_default_ticket_category_priorities();

create or replace function public.save_ticket_category_priorities(
  p_category_id uuid,
  p_priority_ids uuid[]
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  previous_priorities jsonb;
  next_priorities jsonb;
  category_name text;
begin
  if not public.has_ticket_configuration_permission('tickets.categories.edit') then
    raise exception 'Forbidden: tickets.categories.edit permission is required';
  end if;
  if not public.has_ticket_configuration_permission('tickets.priorities.view') then
    raise exception 'Forbidden: tickets.priorities.view permission is required to assign priorities';
  end if;

  select name into category_name
  from public.ticket_categories
  where id = p_category_id
  for update;
  if not found then raise exception 'Ticket category not found'; end if;
  if coalesce(cardinality(p_priority_ids), 0) = 0 then
    raise exception 'Select at least one priority for this category';
  end if;
  if exists (
    select 1
    from unnest(p_priority_ids) requested(priority_id)
    left join public.ticket_priorities priority
      on priority.id = requested.priority_id and priority.is_active
    where priority.id is null
  ) then raise exception 'Only active ticket priorities can be assigned'; end if;

  select coalesce(jsonb_agg(priority_id order by priority_id), '[]'::jsonb)
  into previous_priorities
  from public.ticket_category_priorities
  where category_id = p_category_id;

  delete from public.ticket_category_priorities
  where category_id = p_category_id;
  insert into public.ticket_category_priorities(category_id, priority_id)
  select p_category_id, requested.priority_id
  from (select distinct unnest(p_priority_ids) as priority_id) requested;

  select coalesce(jsonb_agg(priority_id order by priority_id), '[]'::jsonb)
  into next_priorities
  from public.ticket_category_priorities
  where category_id = p_category_id;

  if previous_priorities is distinct from next_priorities then
    perform public.record_ticket_configuration_audit(
      'UPDATE',
      'ticket_category_priorities',
      p_category_id,
      'Category priorities updated: ' || category_name,
      jsonb_build_object('priority_ids', previous_priorities),
      jsonb_build_object('priority_ids', next_priorities)
    );
  end if;
end;
$$;

revoke all on function public.save_ticket_category_priorities(uuid, uuid[]) from public, anon;
grant execute on function public.save_ticket_category_priorities(uuid, uuid[]) to authenticated;

alter table public.ticket_category_priorities enable row level security;
drop policy if exists "ticket category priorities readable" on public.ticket_category_priorities;
create policy "ticket category priorities readable"
on public.ticket_category_priorities
for select
using (
  public.has_ticket_configuration_permission('tickets.categories.view')
  or (
    exists (
      select 1 from public.ticket_categories category
      where category.id = category_id and category.is_active
    )
    and exists (
      select 1 from public.ticket_priorities priority
      where priority.id = priority_id and priority.is_active
    )
  )
);
revoke insert, update, delete on public.ticket_category_priorities from anon, authenticated;
grant select on public.ticket_category_priorities to authenticated;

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

  if tg_op = 'INSERT'
    or new.category_id is distinct from old.category_id
    or new.priority_id is distinct from old.priority_id then
    if not exists (
      select 1
      from public.ticket_category_priorities mapping
      where mapping.category_id = new.category_id
        and mapping.priority_id = new.priority_id
    ) then
      raise exception 'The selected priority is not available for this ticket category';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists validate_ticket_configuration_references on public.tickets;
create trigger validate_ticket_configuration_references
before insert or update of category_id, priority_id on public.tickets
for each row execute function public.validate_ticket_configuration_references();
