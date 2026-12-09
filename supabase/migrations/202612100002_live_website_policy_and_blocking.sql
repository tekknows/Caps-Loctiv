create or replace function public.get_live_website_policy(
  p_device_id text,
  p_device_credential text
) returns table(policy_id uuid, domain text, normalized_domain text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  validation jsonb;
  employee_record uuid;
  device_record uuid;
  timezone_name text;
  local_now timestamptz;
  local_date date;
  local_time time;
  weekday_value integer;
  prior_weekday integer;
  assignment record;
  schedule_record uuid;
  daily_schedule_record uuid;
  rule record;
  prior_rule record;
begin
  validation := public.validate_registered_device(p_device_id, p_device_credential);
  if coalesce((validation->>'authorized')::boolean, false) = false then
    raise exception 'Device and employee are not authorized';
  end if;

  employee_record := (validation->>'employee_id')::uuid;
  device_record := (validation->>'device_id')::uuid;

  for assignment in
    select wa.id,
           wa.template_id,
           wa.schedule_id,
           wa.starts_at,
           wa.ends_at
    from public.website_assignments wa
    where wa.employee_id = employee_record
      and wa.is_active
      and (wa.starts_at is null or wa.starts_at <= now())
      and (wa.ends_at is null or wa.ends_at >= now())
  loop
    schedule_record := assignment.schedule_id;
    timezone_name := 'Asia/Manila';

    if schedule_record is not null then
      select s.timezone
      into timezone_name
      from public.schedules s
      where s.id = schedule_record and s.status = 'active';

      if not found then
        schedule_record := null;
        timezone_name := 'Asia/Manila';
      end if;
    end if;

    local_date := (now() at time zone timezone_name)::date;

    select edsa.template_schedule_id
    into daily_schedule_record
    from public.employee_daily_schedule_assignments edsa
    where edsa.employee_id = employee_record
      and edsa.schedule_date = local_date
      and edsa.template_schedule_id is not null
    limit 1;

    if found and daily_schedule_record is not null then
      schedule_record := daily_schedule_record;
    end if;

    if schedule_record is null then
      schedule_record := assignment.schedule_id;
    end if;

    if schedule_record is null then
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
    end if;

    select s.timezone
    into timezone_name
    from public.schedules s
    where s.id = schedule_record and s.status = 'active';

    if not found then
      continue;
    end if;

    local_now := now() at time zone timezone_name;
    local_date := local_now::date;
    local_time := local_now::time;
    weekday_value := extract(dow from local_date)::integer;
    prior_weekday := (weekday_value - 1 + 7) % 7;

    select dsr.* into rule
    from public.daily_schedule_rules dsr
    where dsr.schedule_id = schedule_record
      and dsr.weekday = weekday_value
      and dsr.enabled
    limit 1;

    select dsr.* into prior_rule
    from public.daily_schedule_rules dsr
    where dsr.schedule_id = schedule_record
      and dsr.weekday = prior_weekday
      and dsr.enabled
      and dsr.overnight
    limit 1;

    if (rule.id is not null and (
      (coalesce(rule.overnight, false) and (
        (rule.start_time is null or local_time >= rule.start_time)
        or (rule.end_time is not null and local_time < rule.end_time)
      ))
      or (not coalesce(rule.overnight, false) and (
        (rule.start_time is null or local_time >= rule.start_time)
        and (rule.end_time is null or local_time <= rule.end_time)
      ))
    )) or (
      prior_rule.id is not null
      and prior_rule.end_time is not null
      and local_time < prior_rule.end_time
    ) then
      return query
        select assignment.id,
               wtd.domain,
               wtd.normalized_domain
        from public.website_template_domains wtd
        where wtd.template_id = assignment.template_id;
    end if;
  end loop;

  return;
end;
$$;

revoke all on function public.get_live_website_policy(text, text) from public, anon;
grant execute on function public.get_live_website_policy(text, text) to authenticated;
