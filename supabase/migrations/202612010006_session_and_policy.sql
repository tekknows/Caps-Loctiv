create or replace function public.updated_at_now()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.updated_at_now();
drop trigger if exists employees_updated_at on public.employees;
create trigger employees_updated_at before update on public.employees
  for each row execute function public.updated_at_now();
drop trigger if exists devices_updated_at on public.devices;
create trigger devices_updated_at before update on public.devices
  for each row execute function public.updated_at_now();
drop trigger if exists schedules_updated_at on public.schedules;
create trigger schedules_updated_at before update on public.schedules
  for each row execute function public.updated_at_now();
drop trigger if exists work_sessions_updated_at on public.work_sessions;
create trigger work_sessions_updated_at before update on public.work_sessions
  for each row execute function public.updated_at_now();
drop trigger if exists website_templates_updated_at on public.website_templates;
create trigger website_templates_updated_at before update on public.website_templates
  for each row execute function public.updated_at_now();
drop trigger if exists tickets_updated_at on public.tickets;
create trigger tickets_updated_at before update on public.tickets
  for each row execute function public.updated_at_now();
drop trigger if exists system_settings_updated_at on public.system_settings;
create trigger system_settings_updated_at before update on public.system_settings
  for each row execute function public.updated_at_now();

create or replace function public.terminate_work_session(
  p_session_id uuid
) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Forbidden'; end if;
  update public.work_sessions
  set status = 'terminated',
      terminated_at = now(),
      clock_out_at = now()
  where id = p_session_id
    and status in ('working', 'lunch', 'overtime', 'extended');

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id)
  values(auth.uid(), 'session.admin_terminated', 'work_session', p_session_id::text);
end;
$$;

revoke execute on function public.terminate_work_session(uuid) from public;
grant execute on function public.terminate_work_session(uuid) to authenticated;

create or replace function public.apply_overtime_status()
returns bigint language plpgsql security definer set search_path = public as $$
declare
  changed_count bigint;
  extended_count bigint;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;

  with updated as (
    update public.work_sessions ws
    set status = 'overtime',
        overtime_at = coalesce(overtime_at, now())
    from public.schedules s
    join public.daily_schedule_rules r
      on r.schedule_id = s.id
     and r.weekday = extract(dow from now())::smallint
     and r.enabled
    where ws.schedule_id = s.id
      and ws.status = 'working'
      and ws.clock_out_at is null
      and r.overnight = false
      and now()::time >= r.end_time
    returning ws.id
  ) select count(*) into changed_count from updated;

  with updated as (
    update public.work_sessions ws
    set status = 'extended',
        extended_at = coalesce(extended_at, now())
    from public.schedules s
    where ws.schedule_id = s.id
      and ws.status = 'overtime'
      and ws.overtime_at + interval '1 minute' * s.overtime_threshold_minutes < now()
    returning ws.id
  ) select count(*) into extended_count from updated;
  changed_count := coalesce(changed_count, 0) + coalesce(extended_count, 0);

  return changed_count;
end;
$$;

revoke execute on function public.apply_overtime_status() from public;
grant execute on function public.apply_overtime_status() to authenticated;

alter table public.ticket_categories enable row level security;
alter table public.role_permissions enable row level security;
alter table public.user_roles enable row level security;

drop policy if exists "ticket categories readable" on public.ticket_categories;
create policy "ticket categories readable" on public.ticket_categories
  for select using (is_active or public.is_admin());
drop policy if exists "ticket categories admin manage" on public.ticket_categories;
create policy "ticket categories admin manage" on public.ticket_categories
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "role permissions admin" on public.role_permissions;
create policy "role permissions admin" on public.role_permissions
  for select using (public.is_admin());
drop policy if exists "user roles own or admin" on public.user_roles;
create policy "user roles own or admin" on public.user_roles
  for select using (profile_id = auth.uid() or public.is_admin());
drop policy if exists "user roles admin manage" on public.user_roles;
create policy "user roles admin manage" on public.user_roles
  for all using (public.is_administrator())
  with check (public.is_administrator());
