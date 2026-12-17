create or replace function public.get_employee_ticket_category_priorities()
returns table(category_id uuid, priority_id uuid)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select mapping.category_id, mapping.priority_id
  from public.ticket_category_priorities mapping
  join public.ticket_categories category
    on category.id = mapping.category_id and category.is_active
  join public.ticket_priorities priority
    on priority.id = mapping.priority_id and priority.is_active
  where auth.uid() is not null;
$$;

revoke all on function public.get_employee_ticket_category_priorities() from public, anon;
grant execute on function public.get_employee_ticket_category_priorities() to authenticated;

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
    if tg_op = 'INSERT' and new.priority_id is null then
      new.priority_id := category_default_priority_id;
    end if;
  end if;

  if tg_op = 'INSERT'
    or new.category_id is distinct from old.category_id
    or new.priority_id is distinct from old.priority_id then
    select * into priority_option
    from public.ticket_priorities
    where id = new.priority_id and is_active;
    if not found then raise exception 'Select an active ticket priority'; end if;
    if not exists (
      select 1
      from public.ticket_category_priorities mapping
      where mapping.category_id = new.category_id
        and mapping.priority_id = new.priority_id
    ) then
      raise exception 'The selected priority is not available for this ticket category';
    end if;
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
