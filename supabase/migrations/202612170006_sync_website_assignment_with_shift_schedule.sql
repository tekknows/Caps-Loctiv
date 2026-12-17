create or replace function public.sync_website_assignment_with_shift_schedule()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_manila_date date := (now() at time zone 'Asia/Manila')::date;
  employee_id_value uuid;
  schedule_id_value uuid;
begin
  if tg_op = 'DELETE' then
    employee_id_value := old.employee_id;
    if old.schedule_date = current_manila_date then
      update public.website_assignments
      set schedule_id = null
      where employee_id = employee_id_value
        and is_active;
    end if;
    return old;
  end if;

  employee_id_value := new.employee_id;
  schedule_id_value := new.template_schedule_id;

  if new.schedule_date = current_manila_date then
    update public.website_assignments
    set schedule_id = schedule_id_value
    where employee_id = employee_id_value
      and is_active;
  elsif tg_op = 'UPDATE'
    and old.schedule_date = current_manila_date
    and new.schedule_date <> current_manila_date then
    update public.website_assignments
    set schedule_id = null
    where employee_id = employee_id_value
      and is_active;
  end if;

  return new;
end;
$$;

revoke all on function public.sync_website_assignment_with_shift_schedule()
  from public, anon, authenticated;

drop trigger if exists sync_website_assignment_with_shift_schedule
  on public.employee_daily_schedule_assignments;
create trigger sync_website_assignment_with_shift_schedule
after insert or update of schedule_date, template_schedule_id
or delete on public.employee_daily_schedule_assignments
for each row execute function public.sync_website_assignment_with_shift_schedule();

do $$
declare
  original_definition text;
  updated_definition text;
begin
  original_definition := pg_get_functiondef(
    'public.get_live_website_policy(text,text)'::regprocedure
  );
  updated_definition := replace(
    original_definition,
    $old$    if schedule_record is null then
      timezone_name := 'Asia/Manila';
      local_now := now() at time zone timezone_name;
      local_date := local_now::date;
      local_time := local_now::time;
      weekday_value := extract(dow from local_date)::integer;
      prior_weekday := (weekday_value - 1 + 7) % 7;
      return query
        select assignment.id,
               wtd.domain,
               wtd.normalized_domain
        from public.website_template_domains wtd
        where wtd.template_id = assignment.template_id;
      continue;
    end if;$old$,
    $new$    if schedule_record is null then
      continue;
    end if;$new$
  );
  if updated_definition = original_definition then
    raise exception 'Could not prevent website blocking without a current schedule';
  end if;
  execute updated_definition;
end;
$$;
