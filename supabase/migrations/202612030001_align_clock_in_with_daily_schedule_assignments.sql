create or replace function public.clock_in(
  p_device_id text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  validation jsonb;
  employee_record uuid;
  device_record uuid;
  existing_session uuid;
  schedule_record uuid;
  has_daily_assignments boolean;
begin
  validation := public.validate_device_employee(p_device_id);
  if coalesce((validation->>'authorized')::boolean, false) = false then
    raise exception 'Device and employee are not authorized';
  end if;

  employee_record := (validation->>'employee_id')::uuid;
  device_record := (validation->>'device_id')::uuid;

  select id into existing_session
  from public.work_sessions
  where employee_id = employee_record
    and status in ('working', 'lunch', 'overtime', 'extended', 'scheduled')
  limit 1;
  if existing_session is not null then
    raise exception 'An active work session already exists';
  end if;

  select exists (
    select 1
    from public.employee_daily_schedule_assignments
    where employee_id = employee_record
  ) into has_daily_assignments;

  if has_daily_assignments then
    select s.id into schedule_record
    from public.employee_daily_schedule_assignments assignment
    join public.schedules s
      on s.id = assignment.template_schedule_id
    join public.daily_schedule_rules r
      on r.schedule_id = s.id
     and r.weekday = extract(dow from assignment.schedule_date)::smallint
     and r.enabled
     and r.start_time is not null
     and r.end_time is not null
    cross join lateral (
      select now() at time zone s.timezone as local_now
    ) local_clock
    where assignment.employee_id = employee_record
      and s.status = 'active'
      and assignment.schedule_date in (
        local_clock.local_now::date,
        local_clock.local_now::date - 1
      )
      and s.effective_from <= assignment.schedule_date
      and (s.effective_until is null or s.effective_until >= assignment.schedule_date)
      and (
        (
          assignment.schedule_date = local_clock.local_now::date
          and (
            (r.overnight and local_clock.local_now::time >= r.start_time - interval '15 minutes')
            or (
              not r.overnight
              and local_clock.local_now::time >= r.start_time - interval '15 minutes'
              and local_clock.local_now::time <= r.end_time
            )
          )
        )
        or (
          assignment.schedule_date = local_clock.local_now::date - 1
          and r.overnight
          and local_clock.local_now::time <= r.end_time
        )
      )
    order by assignment.schedule_date desc
    limit 1;
  else
    select s.id into schedule_record
    from public.schedules s
    join public.daily_schedule_rules r
      on r.schedule_id = s.id
     and r.enabled
     and r.start_time is not null
     and r.end_time is not null
    cross join lateral (
      select now() at time zone s.timezone as local_now
    ) local_clock
    where s.employee_id = employee_record
      and s.status = 'active'
      and s.effective_from <= local_clock.local_now::date
      and (s.effective_until is null or s.effective_until >= local_clock.local_now::date)
      and (
        (
          r.weekday = extract(dow from local_clock.local_now)::smallint
          and (
            r.overnight
            or (
              local_clock.local_now::time >= r.start_time - interval '15 minutes'
              and local_clock.local_now::time <= r.end_time
            )
          )
        )
        or (
          r.weekday = extract(dow from local_clock.local_now::date - 1)::smallint
          and r.overnight
          and local_clock.local_now::time <= r.end_time
        )
      )
    order by s.updated_at desc
    limit 1;
  end if;

  if schedule_record is null then
    raise exception 'No active assigned schedule for this date or clock-in is outside the permitted schedule window';
  end if;

  insert into public.work_sessions(
    employee_id, device_id, schedule_id, status, clock_in_at, last_heartbeat_at
  ) values(
    employee_record, device_record, schedule_record, 'working', now(), now()
  ) returning id into existing_session;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id)
  values(auth.uid(), 'session.clock_in', 'work_session', existing_session::text);

  return existing_session;
end;
$$;
