alter type public.loctiv_session_status add value if not exists 'idle';

create table if not exists public.employee_monitoring_events (
  id bigserial primary key,
  employee_id uuid not null references public.employees(id),
  device_id uuid not null references public.devices(id),
  session_id uuid references public.work_sessions(id),
  event text not null,
  previous_status text,
  new_status text,
  changed_at timestamptz not null default now()
);

create index if not exists employee_monitoring_events_session_changed_idx
  on public.employee_monitoring_events(session_id, changed_at);
create index if not exists employee_monitoring_events_employee_changed_idx
  on public.employee_monitoring_events(employee_id, changed_at desc);
alter table public.employee_monitoring_events enable row level security;
drop policy if exists "monitoring events employee or admin read" on public.employee_monitoring_events;
create policy "monitoring events employee or admin read" on public.employee_monitoring_events
  for select using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );
revoke insert, update, delete, truncate on public.employee_monitoring_events from public, anon, authenticated;
grant select on public.employee_monitoring_events to authenticated;

create table if not exists public.device_connection_state (
  device_id uuid primary key references public.devices(id) on delete cascade,
  employee_id uuid not null references public.employees(id),
  is_connected boolean not null,
  changed_at timestamptz not null default now()
);
alter table public.device_connection_state enable row level security;
revoke all on public.device_connection_state from public, anon, authenticated;

create or replace function public.log_employee_monitoring_event(
  p_employee_id uuid,
  p_device_id uuid,
  p_session_id uuid,
  p_event text,
  p_previous_status text,
  p_new_status text,
  p_changed_at timestamptz default now()
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  event_id bigint;
  employee_number_value text;
  actor_id uuid := auth.uid();
  actor_name_value text;
  actor_role_value text;
begin
  insert into public.employee_monitoring_events(
    employee_id, device_id, session_id, event, previous_status, new_status, changed_at
  ) values (
    p_employee_id, p_device_id, p_session_id, p_event, p_previous_status, p_new_status, p_changed_at
  ) returning id into event_id;

  select e.employee_number into employee_number_value
  from public.employees e
  where e.id = p_employee_id;
  select p.full_name, p.role::text into actor_name_value, actor_role_value
  from public.profiles p
  where p.id = actor_id;

  insert into public.audit_logs(
    actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
    module, description, record_id, old_values, new_values, search_text, status, metadata
  ) values (
    actor_id,
    coalesce(actor_role_value, 'system'),
    coalesce(actor_name_value, 'System'),
    'UPDATE',
    'employee_monitoring_event',
    event_id::text,
    'Employee Management',
    p_event,
    employee_number_value,
    case when p_previous_status is null then null
      else jsonb_build_object('status', p_previous_status) end,
    jsonb_build_object(
      'employee_id', p_employee_id,
      'device_id', p_device_id,
      'session_id', p_session_id,
      'event', p_event,
      'status', p_new_status,
      'changed_at', p_changed_at
    ),
    lower(concat_ws(' ', employee_number_value, p_event, p_previous_status, p_new_status,
      p_employee_id::text, p_device_id::text)),
    'success',
    jsonb_build_object('employee_id', p_employee_id, 'device_id', p_device_id, 'session_id', p_session_id)
  );
end;
$$;
revoke all on function public.log_employee_monitoring_event(uuid, uuid, uuid, text, text, text, timestamptz)
  from public, anon, authenticated;

create or replace function public.capture_work_session_monitoring_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  previous_status_value text;
  new_status_value text := new.status::text;
  event_value text;
begin
  if tg_op = 'UPDATE' then
    previous_status_value := old.status::text;
    if previous_status_value is not distinct from new_status_value then
      return new;
    end if;
  end if;

  event_value := case
    when tg_op = 'INSERT' and new_status_value = 'working' then 'Employee Clocked In'
    when previous_status_value = 'working' and new_status_value = 'idle' then 'Employee Became Idle'
    when previous_status_value = 'idle' and new_status_value = 'working' then 'Employee Returned to Working'
    when new_status_value = 'lunch' and previous_status_value is distinct from 'lunch' then 'Employee Started Lunch Break'
    when previous_status_value = 'lunch' and new_status_value is distinct from 'lunch' then 'Employee Ended Lunch Break'
    when new_status_value = 'clocked_out' then 'Employee Clocked Out'
    when new_status_value = 'terminated' then 'Work Session Terminated'
    when tg_op = 'INSERT' then 'Work Session Started'
    else 'Work Session Status Changed'
  end;

  perform public.log_employee_monitoring_event(
    new.employee_id, new.device_id, new.id, event_value, previous_status_value,
    new_status_value, coalesce(new.updated_at, now())
  );
  return new;
end;
$$;
revoke all on function public.capture_work_session_monitoring_event() from public, anon, authenticated;
drop trigger if exists work_session_monitoring_event on public.work_sessions;
create trigger work_session_monitoring_event
  after insert or update of status on public.work_sessions
  for each row execute function public.capture_work_session_monitoring_event();

create or replace function public.prevent_duplicate_active_work_session()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.clock_out_at is null
    and new.status::text in ('scheduled', 'working', 'idle', 'lunch', 'overtime', 'extended')
    and exists (
      select 1
      from public.work_sessions active_session
      where active_session.employee_id = new.employee_id
        and active_session.clock_out_at is null
        and active_session.status::text in ('scheduled', 'working', 'idle', 'lunch', 'overtime', 'extended')
    ) then
    raise exception 'An active work session already exists';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_duplicate_active_work_session() from public, anon, authenticated;
drop trigger if exists prevent_duplicate_active_work_session on public.work_sessions;
create trigger prevent_duplicate_active_work_session
  before insert on public.work_sessions
  for each row execute function public.prevent_duplicate_active_work_session();

create or replace function public.terminate_idle_sessions_on_assignment_end()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
    and not (old.status = 'active' and (new.status <> 'active' or new.employee_id <> old.employee_id)) then
    return new;
  end if;
  if tg_op = 'DELETE' and old.status <> 'active' then
    return old;
  end if;

  update public.work_sessions
  set status = 'terminated',
      terminated_at = coalesce(terminated_at, now()),
      clock_out_at = coalesce(clock_out_at, now()),
      updated_at = now()
  where employee_id = old.employee_id
    and device_id = old.device_id
    and clock_out_at is null
    and status::text = 'idle';
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke all on function public.terminate_idle_sessions_on_assignment_end() from public, anon, authenticated;
drop trigger if exists terminate_idle_sessions_on_assignment_end on public.employee_device_assignments;
create trigger terminate_idle_sessions_on_assignment_end
  after update of status, employee_id or delete on public.employee_device_assignments
  for each row
  execute function public.terminate_idle_sessions_on_assignment_end();

create or replace function public.clock_out(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.work_sessions
    where id = p_session_id and employee_id = public.current_employee_id()
  ) then
    raise exception 'Forbidden';
  end if;

  update public.work_sessions
  set status = 'clocked_out', clock_out_at = now(), updated_at = now()
  where id = p_session_id
    and clock_out_at is null
    and status::text in ('working', 'idle', 'lunch', 'overtime', 'extended');

  if not found then
    raise exception 'No active work session was found';
  end if;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id)
  values(auth.uid(), 'session.clock_out', 'work_session', p_session_id::text);
end;
$$;
revoke execute on function public.clock_out(uuid) from public, anon, authenticated;
grant execute on function public.clock_out(uuid) to authenticated;

create or replace function public.terminate_work_session(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Forbidden'; end if;
  update public.work_sessions
  set status = 'terminated',
      terminated_at = now(),
      clock_out_at = coalesce(clock_out_at, now())
  where id = p_session_id
    and clock_out_at is null
    and status::text in ('working', 'idle', 'lunch', 'overtime', 'extended');

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id)
  values(auth.uid(), 'session.admin_terminated', 'work_session', p_session_id::text);
end;
$$;
revoke execute on function public.terminate_work_session(uuid) from public, anon, authenticated;
grant execute on function public.terminate_work_session(uuid) to authenticated;

create or replace function public.record_heartbeat(
  p_session_id uuid,
  p_device_id text,
  p_metadata jsonb default '{}'::jsonb
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  employee_record uuid;
  device_record uuid;
begin
  employee_record := public.current_employee_id();
  select id into device_record
  from public.devices
  where device_id = trim(p_device_id) and authorization_status = 'approved';
  if employee_record is null or device_record is null then
    raise exception 'Unauthorized heartbeat';
  end if;

  update public.work_sessions
  set last_heartbeat_at = now(), updated_at = now()
  where id = p_session_id
    and employee_id = employee_record
    and device_id = device_record
    and status::text in ('working', 'idle', 'lunch', 'overtime', 'extended')
    and clock_out_at is null;
  if not found then raise exception 'No active work session for this device'; end if;

  insert into public.heartbeat_logs(employee_id, device_id, session_id, metadata)
  values(employee_record, device_record, p_session_id, coalesce(p_metadata, '{}'::jsonb));
end;
$$;
revoke all on function public.record_heartbeat(uuid, text, jsonb) from public, anon, authenticated;

create or replace function public.get_idle_detection_settings()
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  threshold_value integer;
begin
  if public.current_employee_id() is null and not public.is_admin() then
    raise exception 'Forbidden';
  end if;
  select (value->>'minutes')::integer into threshold_value
  from public.system_settings
  where key = 'idle_detection_threshold';
  return greatest(1, least(coalesce(threshold_value, 5), 60));
end;
$$;
revoke all on function public.get_idle_detection_settings() from public, anon;
grant execute on function public.get_idle_detection_settings() to authenticated;

create or replace function public.get_active_work_session_for_device(
  p_device_id text,
  p_device_credential text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  validation jsonb;
  session_row public.work_sessions%rowtype;
begin
  validation := public.validate_registered_device(p_device_id, p_device_credential);
  if coalesce((validation->>'authorized')::boolean, false) = false then
    raise exception 'Device and employee are not authorized';
  end if;

  select * into session_row
  from public.work_sessions
  where employee_id = (validation->>'employee_id')::uuid
    and device_id = (validation->>'device_id')::uuid
    and clock_out_at is null
    and status::text in ('working', 'idle', 'lunch', 'overtime', 'extended')
  order by clock_in_at desc nulls last
  limit 1;
  if not found then return null; end if;

  return jsonb_build_object(
    'id', session_row.id,
    'status', session_row.status::text,
    'clock_in_at', session_row.clock_in_at
  );
end;
$$;
revoke all on function public.get_active_work_session_for_device(text, text) from public, anon;
grant execute on function public.get_active_work_session_for_device(text, text) to authenticated;

create or replace function public.set_work_session_idle(
  p_session_id uuid,
  p_device_id text,
  p_device_credential text,
  p_is_idle boolean
) returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  validation jsonb;
  current_status text;
  next_status text;
begin
  validation := public.validate_registered_device(p_device_id, p_device_credential);
  if coalesce((validation->>'authorized')::boolean, false) = false then
    raise exception 'Device and employee are not authorized';
  end if;

  select status::text into current_status
  from public.work_sessions
  where id = p_session_id
    and employee_id = (validation->>'employee_id')::uuid
    and device_id = (validation->>'device_id')::uuid
    and clock_out_at is null
  for update;
  if not found then
    raise exception 'No active work session was found';
  end if;

  if p_is_idle and current_status = 'working' then
    next_status := 'idle';
  elsif not p_is_idle and current_status = 'idle' then
    next_status := 'working';
  else
    return current_status;
  end if;

  update public.work_sessions
  set status = next_status::public.loctiv_session_status, updated_at = now()
  where id = p_session_id
    and status::text = current_status
    and clock_out_at is null;
  return next_status;
end;
$$;
revoke all on function public.set_work_session_idle(uuid, text, text, boolean) from public, anon;
grant execute on function public.set_work_session_idle(uuid, text, text, boolean) to authenticated;

create or replace function public.record_device_heartbeat(
  p_device_id text,
  p_device_credential text,
  p_session_id uuid default null,
  p_activity_state text default 'unknown'
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  validation jsonb;
  employee_record uuid;
  device_record uuid;
  last_state boolean;
  state_found boolean;
  last_seen timestamptz;
  heartbeat_time timestamptz := now();
  safe_activity_state text;
  session_status text;
begin
  validation := public.validate_registered_device(p_device_id, p_device_credential);
  if coalesce((validation->>'authorized')::boolean, false) = false then
    raise exception 'Device and employee are not authorized';
  end if;
  employee_record := (validation->>'employee_id')::uuid;
  device_record := (validation->>'device_id')::uuid;
  safe_activity_state := case p_activity_state
    when 'active' then 'active'
    when 'idle' then 'idle'
    when 'locked' then 'locked'
    else 'unknown'
  end;

  perform 1 from public.devices where id = device_record for update;
  validation := public.validate_registered_device(p_device_id, p_device_credential);
  if coalesce((validation->>'authorized')::boolean, false) = false
    or (validation->>'employee_id')::uuid is distinct from employee_record
    or (validation->>'device_id')::uuid is distinct from device_record then
    raise exception 'Unauthorized heartbeat';
  end if;
  select max(received_at) into last_seen
  from public.heartbeat_logs
  where device_id = device_record;
  select is_connected into last_state
  from public.device_connection_state
  where device_id = device_record
  for update;
  state_found := found;

  if state_found and last_state and last_seen is not null
    and last_seen <= heartbeat_time - interval '2 minutes' then
    update public.device_connection_state
    set employee_id = employee_record, is_connected = false,
        changed_at = last_seen + interval '2 minutes'
    where device_id = device_record;
    perform public.log_employee_monitoring_event(
      employee_record, device_record, p_session_id, 'Connection Lost',
      'Connected', 'Disconnected', last_seen + interval '2 minutes'
    );
    last_state := false;
  end if;

  if p_session_id is not null then
    update public.work_sessions
    set last_heartbeat_at = heartbeat_time, updated_at = heartbeat_time
    where id = p_session_id
      and employee_id = employee_record
      and device_id = device_record
      and clock_out_at is null
      and status::text in ('working', 'idle', 'lunch', 'overtime', 'extended')
    returning status::text into session_status;
    if not found then raise exception 'No active work session for this device'; end if;
  end if;

  insert into public.heartbeat_logs(employee_id, device_id, session_id, received_at, metadata)
  values(employee_record, device_record, p_session_id, heartbeat_time,
    jsonb_build_object('source', 'extension', 'activity_state', safe_activity_state));
  if p_session_id is not null and not exists (
    select 1 from public.employee_monitoring_events
    where session_id = p_session_id
      and new_status in ('scheduled', 'working', 'idle', 'lunch', 'overtime', 'extended', 'clocked_out', 'terminated')
  ) then
    perform public.log_employee_monitoring_event(
      employee_record, device_record, p_session_id, 'Work Session Monitoring Started',
      null, session_status, heartbeat_time
    );
  end if;

  if not state_found then
    insert into public.device_connection_state(device_id, employee_id, is_connected, changed_at)
    values(device_record, employee_record, true, heartbeat_time)
    on conflict (device_id) do nothing;
  elsif not last_state then
    update public.device_connection_state
    set employee_id = employee_record, is_connected = true, changed_at = heartbeat_time
    where device_id = device_record;
    perform public.log_employee_monitoring_event(
      employee_record, device_record, p_session_id, 'Connection Restored',
      'Disconnected', 'Connected', heartbeat_time
    );
  end if;
end;
$$;
revoke all on function public.record_device_heartbeat(text, text, uuid, text) from public, anon;
grant execute on function public.record_device_heartbeat(text, text, uuid, text) to authenticated;

create or replace function public.reconcile_stale_device_connections()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  device_row record;
  last_heartbeat timestamptz;
  state_found boolean;
  was_connected boolean;
  disconnected_at timestamptz;
  changed_count integer := 0;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;

  for device_row in
    select d.id as device_id, a.employee_id
    from public.devices d
    join public.employee_device_assignments a
      on a.device_id = d.id and a.status = 'active'
    where d.authorization_status = 'approved'
    order by d.id
  loop
    perform 1 from public.devices where id = device_row.device_id for update;
    select max(h.received_at) into last_heartbeat
    from public.heartbeat_logs h
    where h.device_id = device_row.device_id;
    if last_heartbeat is not null and last_heartbeat > now() - interval '2 minutes' then
      continue;
    end if;

    select is_connected into was_connected
    from public.device_connection_state
    where device_id = device_row.device_id
    for update;
    state_found := found;
    disconnected_at := coalesce(last_heartbeat + interval '2 minutes', now());

    if not state_found then
      insert into public.device_connection_state(device_id, employee_id, is_connected, changed_at)
      values(device_row.device_id, device_row.employee_id, false, disconnected_at)
      on conflict (device_id) do nothing;
    elsif was_connected then
      update public.device_connection_state
      set employee_id = device_row.employee_id, is_connected = false, changed_at = disconnected_at
      where device_id = device_row.device_id;
      perform public.log_employee_monitoring_event(
        device_row.employee_id, device_row.device_id, null, 'Connection Lost',
        'Connected', 'Disconnected', disconnected_at
      );
      changed_count := changed_count + 1;
    end if;
  end loop;
  return changed_count;
end;
$$;
revoke all on function public.reconcile_stale_device_connections() from public, anon;
grant execute on function public.reconcile_stale_device_connections() to authenticated;

create or replace function public.get_work_session_time_totals(
  p_from timestamptz,
  p_to timestamptz
) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  totals jsonb;
begin
  if not public.is_admin() then raise exception 'Forbidden'; end if;
  if p_from is null or p_to is null or p_to <= p_from then
    raise exception 'Invalid analytics date range';
  end if;

  with ordered_status as (
    select e.session_id, e.new_status, e.changed_at,
      lead(e.changed_at) over (partition by e.session_id order by e.changed_at, e.id) as next_status_at
    from public.employee_monitoring_events e
    where e.session_id is not null
      and e.new_status in ('scheduled', 'working', 'idle', 'lunch', 'overtime', 'extended', 'clocked_out', 'terminated')
      and e.changed_at < p_to
  ),
  session_spans as (
    select ordered_status.session_id,
      ordered_status.new_status,
      ordered_status.changed_at as span_start,
      coalesce(
        ordered_status.next_status_at,
        case when ws.clock_out_at is null
          then least(now(), coalesce(ws.last_heartbeat_at + interval '2 minutes', ordered_status.changed_at))
          else coalesce(ws.clock_out_at, now())
        end
      ) as span_end
    from ordered_status
    join public.work_sessions ws on ws.id = ordered_status.session_id
    where ordered_status.new_status in ('working', 'idle')
  ),
  ordered_heartbeats as (
    select h.session_id, h.received_at,
      lead(h.received_at) over (partition by h.session_id order by h.received_at, h.id) as next_heartbeat_at
    from public.heartbeat_logs h
    where h.session_id is not null
      and h.received_at < p_to
  ),
  heartbeat_spans as (
    select session_id, received_at as span_start,
      least(coalesce(next_heartbeat_at, received_at + interval '2 minutes'), received_at + interval '2 minutes') as span_end
    from ordered_heartbeats
  )
  select jsonb_build_object(
    'working_seconds', coalesce(sum(extract(epoch from (
      least(s.span_end, h.span_end, p_to) - greatest(s.span_start, h.span_start, p_from)
    ))) filter (where s.new_status = 'working'), 0)::bigint,
    'idle_seconds', coalesce(sum(extract(epoch from (
      least(s.span_end, h.span_end, p_to) - greatest(s.span_start, h.span_start, p_from)
    ))) filter (where s.new_status = 'idle'), 0)::bigint
  ) into totals
  from session_spans s
  join heartbeat_spans h on h.session_id = s.session_id
  where s.span_end > greatest(s.span_start, p_from)
    and h.span_end > greatest(h.span_start, p_from)
    and s.span_start < p_to
    and h.span_start < p_to
    and least(s.span_end, h.span_end, p_to) > greatest(s.span_start, h.span_start, p_from);

  return coalesce(totals, '{"working_seconds":0,"idle_seconds":0}'::jsonb);
end;
$$;
revoke all on function public.get_work_session_time_totals(timestamptz, timestamptz) from public, anon;
grant execute on function public.get_work_session_time_totals(timestamptz, timestamptz) to authenticated;

create or replace function public.describe_idle_threshold_audit_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  audit_record_id bigint;
  threshold_value text := new.value->>'minutes';
begin
  if new.key <> 'idle_detection_threshold' then return new; end if;
  if tg_op = 'UPDATE' and old.value is not distinct from new.value then return new; end if;

  select id into audit_record_id
  from public.audit_logs
  where entity_type = 'system_settings'
    and actor_profile_id = auth.uid()
    and created_at >= transaction_timestamp()
  order by id desc
  limit 1;
  if audit_record_id is null then
    raise exception 'Idle threshold audit event was not recorded';
  end if;

  update public.audit_logs
  set entity_id = new.key,
      record_id = new.key,
      description = format('Idle detection threshold set to %s minutes', threshold_value),
      old_values = case when tg_op = 'UPDATE'
        then jsonb_build_object('threshold_minutes', old.value->>'minutes')
        else null end,
      new_values = jsonb_build_object('threshold_minutes', threshold_value),
      search_text = lower(concat_ws(' ', actor_name, module, action,
        format('Idle detection threshold set to %s minutes', threshold_value), new.key)),
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('setting_key', new.key)
  where id = audit_record_id;
  return new;
end;
$$;
revoke all on function public.describe_idle_threshold_audit_change() from public, anon, authenticated;
drop trigger if exists describe_idle_threshold_audit_change on public.system_settings;
create trigger describe_idle_threshold_audit_change
  after insert or update of value on public.system_settings
  for each row execute function public.describe_idle_threshold_audit_change();
