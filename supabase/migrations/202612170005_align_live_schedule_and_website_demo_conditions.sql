do $$
declare
  day_shift_id uuid;
  night_shift_id uuid;
  social_template_id uuid;
  entertainment_template_id uuid;
  alex_employee_id uuid;
begin
  select id into day_shift_id
  from public.schedules
  where employee_id is null and lower(name) = 'day shift'
  order by created_at desc
  limit 1;
  if day_shift_id is null then
    insert into public.schedules(name, employee_id, status, timezone)
    values('Day Shift', null, 'active', 'Asia/Manila')
    returning id into day_shift_id;
  else
    update public.schedules
    set name = 'Day Shift', status = 'active', timezone = 'Asia/Manila', updated_at = now()
    where id = day_shift_id;
  end if;

  select id into night_shift_id
  from public.schedules
  where employee_id is null and lower(name) in ('night shift', 'nyt')
  order by created_at desc
  limit 1;
  if night_shift_id is null then
    insert into public.schedules(name, employee_id, status, timezone)
    values('Night Shift', null, 'active', 'Asia/Manila')
    returning id into night_shift_id;
  else
    update public.schedules
    set name = 'Night Shift', status = 'active', timezone = 'Asia/Manila', updated_at = now()
    where id = night_shift_id;
  end if;

  insert into public.daily_schedule_rules(
    schedule_id, weekday, enabled, start_time, end_time, overnight, lunch_start, lunch_end
  )
  select day_shift_id, weekday, weekday between 1 and 5,
    case when weekday between 1 and 5 then '08:00:00'::time end,
    case when weekday between 1 and 5 then '17:00:00'::time end,
    false,
    case when weekday between 1 and 5 then '12:00:00'::time end,
    case when weekday between 1 and 5 then '13:00:00'::time end
  from generate_series(0, 6) weekday
  on conflict (schedule_id, weekday) do update
  set enabled = excluded.enabled,
      start_time = excluded.start_time,
      end_time = excluded.end_time,
      overnight = excluded.overnight,
      lunch_start = excluded.lunch_start,
      lunch_end = excluded.lunch_end;

  insert into public.daily_schedule_rules(
    schedule_id, weekday, enabled, start_time, end_time, overnight, lunch_start, lunch_end
  )
  select night_shift_id, weekday, weekday between 1 and 5,
    case when weekday between 1 and 5 then '22:00:00'::time end,
    case when weekday between 1 and 5 then '06:00:00'::time end,
    weekday between 1 and 5,
    case when weekday between 1 and 5 then '01:00:00'::time end,
    case when weekday between 1 and 5 then '02:00:00'::time end
  from generate_series(0, 6) weekday
  on conflict (schedule_id, weekday) do update
  set enabled = excluded.enabled,
      start_time = excluded.start_time,
      end_time = excluded.end_time,
      overnight = excluded.overnight,
      lunch_start = excluded.lunch_start,
      lunch_end = excluded.lunch_end;

  select id into social_template_id
  from public.website_templates
  where lower(name) = 'social media'
  order by created_at desc
  limit 1;
  if social_template_id is null then
    insert into public.website_templates(name, description, is_active)
    values('Social Media', 'Block social media websites during scheduled shifts.', true)
    returning id into social_template_id;
  else
    update public.website_templates
    set description = 'Block social media websites during scheduled shifts.',
        is_active = true,
        updated_at = now()
    where id = social_template_id;
  end if;

  select id into entertainment_template_id
  from public.website_templates
  where lower(name) = 'entertainment'
  order by created_at desc
  limit 1;
  if entertainment_template_id is null then
    insert into public.website_templates(name, description, is_active)
    values('Entertainment', 'Block entertainment websites during scheduled shifts.', true)
    returning id into entertainment_template_id;
  else
    update public.website_templates
    set description = 'Block entertainment websites during scheduled shifts.',
        is_active = true,
        updated_at = now()
    where id = entertainment_template_id;
  end if;

  delete from public.website_template_domains
  where template_id in (social_template_id, entertainment_template_id);

  insert into public.website_template_domains(template_id, domain, normalized_domain)
  values
    (social_template_id, 'facebook.com', 'facebook.com'),
    (social_template_id, 'instagram.com', 'instagram.com'),
    (social_template_id, 'tiktok.com', 'tiktok.com'),
    (social_template_id, 'x.com', 'x.com'),
    (entertainment_template_id, 'youtube.com', 'youtube.com'),
    (entertainment_template_id, 'twitch.tv', 'twitch.tv'),
    (entertainment_template_id, 'netflix.com', 'netflix.com')
  on conflict (template_id, normalized_domain) do update
  set domain = excluded.domain;

  select employee.id into alex_employee_id
  from public.employees employee
  join public.profiles profile on profile.id = employee.profile_id
  where employee.status = 'active'
    and lower(profile.full_name) = 'alex morgan'
  order by employee.created_at desc
  limit 1;

  if alex_employee_id is not null then
    update public.website_assignments
    set template_id = social_template_id,
        schedule_id = day_shift_id,
        is_active = true,
        starts_at = coalesce(starts_at, now())
    where employee_id = alex_employee_id
      and is_active;

    if not found then
      insert into public.website_assignments(
        employee_id, template_id, schedule_id, is_active, starts_at
      )
      values(alex_employee_id, social_template_id, day_shift_id, true, now());
    end if;
  end if;
end;
$$;
