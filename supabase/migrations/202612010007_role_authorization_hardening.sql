drop policy if exists "profiles read self or admin" on public.profiles;
drop policy if exists "profiles update administrator only" on public.profiles;
drop policy if exists "profiles own or admin" on public.profiles;
drop policy if exists "employees read self or admin staff" on public.employees;
drop policy if exists "employees administrator manage" on public.employees;
drop policy if exists "devices read admin staff" on public.devices;
drop policy if exists "devices administrator manage" on public.devices;
drop policy if exists "approval requests administrator only" on public.device_approval_requests;
drop policy if exists "assignments read self or admin staff" on public.employee_device_assignments;
drop policy if exists "assignments administrator manage" on public.employee_device_assignments;
drop policy if exists "schedules read self or admin staff" on public.schedules;
drop policy if exists "schedules administrator and IT manage" on public.schedules;
drop policy if exists "daily rules read self or admin staff" on public.daily_schedule_rules;
drop policy if exists "daily rules administrator and IT manage" on public.daily_schedule_rules;
drop policy if exists "sessions read self or administrator" on public.work_sessions;
drop policy if exists "usage read self or administrator" on public.website_usage_logs;
drop policy if exists "block events read self or administrator" on public.website_block_events;
drop policy if exists "website templates administrator manage" on public.website_templates;
drop policy if exists "template domains administrator manage" on public.website_template_domains;
drop policy if exists "website assignments read self or admin staff" on public.website_assignments;
drop policy if exists "website assignments administrator and IT manage" on public.website_assignments;
drop policy if exists "tickets read self or admin staff" on public.tickets;
drop policy if exists "tickets employee create" on public.tickets;
drop policy if exists "tickets admin staff manage" on public.tickets;
drop policy if exists "ticket messages read self or admin staff" on public.ticket_messages;
drop policy if exists "ticket messages employee create" on public.ticket_messages;
drop policy if exists "ticket messages admin staff manage" on public.ticket_messages;
drop policy if exists "ticket attachments read self or admin staff" on public.ticket_attachments;
drop policy if exists "ticket attachments employee create" on public.ticket_attachments;
drop policy if exists "ticket attachments admin staff manage" on public.ticket_attachments;
drop policy if exists "notifications read recipient or admin staff" on public.notifications;
drop policy if exists "notifications mark own read" on public.notifications;
drop policy if exists "notifications administrator manage" on public.notifications;
drop policy if exists "ticket categories administrator manage" on public.ticket_categories;
drop policy if exists "extension versions administrator manage" on public.extension_versions;
drop policy if exists "heartbeats read self or administrator" on public.heartbeat_logs;
drop policy if exists "audit administrator read" on public.audit_logs;
drop policy if exists "retention administrator read" on public.retention_logs;
create policy "profiles read self or admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());
create policy "profiles update administrator only" on public.profiles
  for update using (public.is_administrator())
  with check (public.is_administrator());

drop policy if exists "employees own or admin" on public.employees;
drop policy if exists "employees admin manage" on public.employees;
create policy "employees read self or admin staff" on public.employees
  for select using (profile_id = auth.uid() or public.is_admin());
create policy "employees administrator manage" on public.employees
  for all using (public.is_administrator())
  with check (public.is_administrator());

drop policy if exists "devices admin only" on public.devices;
create policy "devices read admin staff" on public.devices
  for select using (public.is_admin());
create policy "devices administrator manage" on public.devices
  for all using (public.is_administrator())
  with check (public.is_administrator());

drop policy if exists "approval requests admin only" on public.device_approval_requests;
create policy "approval requests administrator only" on public.device_approval_requests
  for all using (public.is_administrator())
  with check (public.is_administrator());

drop policy if exists "assignments own or admin" on public.employee_device_assignments;
drop policy if exists "assignments admin manage" on public.employee_device_assignments;
create policy "assignments read self or admin staff" on public.employee_device_assignments
  for select using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );
create policy "assignments administrator manage" on public.employee_device_assignments
  for all using (public.is_administrator())
  with check (public.is_administrator());

drop policy if exists "schedules own or admin" on public.schedules;
drop policy if exists "schedules admin manage" on public.schedules;
create policy "schedules read self or admin staff" on public.schedules
  for select using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );
create policy "schedules administrator and IT manage" on public.schedules
  for all using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "daily rules own or admin" on public.daily_schedule_rules;
drop policy if exists "daily rules admin manage" on public.daily_schedule_rules;
create policy "daily rules read self or admin staff" on public.daily_schedule_rules
  for select using (
    public.is_admin()
    or exists (
      select 1
      from public.schedules s
      where s.id = schedule_id
        and s.employee_id = public.current_employee_id()
    )
  );
create policy "daily rules administrator and IT manage" on public.daily_schedule_rules
  for all using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "sessions own or admin" on public.work_sessions;
drop policy if exists "sessions own insert" on public.work_sessions;
drop policy if exists "sessions own update" on public.work_sessions;
create policy "sessions read self or administrator" on public.work_sessions
  for select using (
    public.is_administrator()
    or employee_id = public.current_employee_id()
  );

drop policy if exists "usage own or admin" on public.website_usage_logs;
drop policy if exists "usage own insert" on public.website_usage_logs;
create policy "usage read self or administrator" on public.website_usage_logs
  for select using (
    public.is_administrator()
    or employee_id = public.current_employee_id()
  );

drop policy if exists "block events own or admin" on public.website_block_events;
drop policy if exists "block events own insert" on public.website_block_events;
create policy "block events read self or administrator" on public.website_block_events
  for select using (
    public.is_administrator()
    or employee_id = public.current_employee_id()
  );

drop policy if exists "website templates admin" on public.website_templates;
create policy "website templates administrator manage" on public.website_templates
  for all using (public.is_administrator())
  with check (public.is_administrator());

drop policy if exists "template domains admin" on public.website_template_domains;
create policy "template domains administrator manage" on public.website_template_domains
  for all using (public.is_administrator())
  with check (public.is_administrator());

drop policy if exists "website assignments own or admin" on public.website_assignments;
drop policy if exists "website assignments admin manage" on public.website_assignments;
create policy "website assignments read self or admin staff" on public.website_assignments
  for select using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );
create policy "website assignments administrator and IT manage" on public.website_assignments
  for all using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "tickets own or admin" on public.tickets;
create policy "tickets read self or admin staff" on public.tickets
  for select using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );
create policy "tickets employee create" on public.tickets
  for insert with check (
    employee_id = public.current_employee_id()
  );
create policy "tickets admin staff manage" on public.tickets
  for all using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "ticket messages own or admin" on public.ticket_messages;
create policy "ticket messages read self or admin staff" on public.ticket_messages
  for select using (
    public.is_admin()
    or exists (
      select 1
      from public.tickets t
      where t.id = ticket_id
        and t.employee_id = public.current_employee_id()
    )
  );
create policy "ticket messages employee create" on public.ticket_messages
  for insert with check (
    author_profile_id = auth.uid()
    and exists (
      select 1
      from public.tickets t
      where t.id = ticket_id
        and t.employee_id = public.current_employee_id()
    )
  );
create policy "ticket messages admin staff manage" on public.ticket_messages
  for all using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "ticket attachments own or admin" on public.ticket_attachments;
create policy "ticket attachments read self or admin staff" on public.ticket_attachments
  for select using (
    public.is_admin()
    or exists (
      select 1
      from public.tickets t
      where t.id = ticket_id
        and t.employee_id = public.current_employee_id()
    )
  );
create policy "ticket attachments employee create" on public.ticket_attachments
  for insert with check (
    uploaded_by = auth.uid()
    and exists (
      select 1
      from public.tickets t
      where t.id = ticket_id
        and t.employee_id = public.current_employee_id()
    )
  );
create policy "ticket attachments admin staff manage" on public.ticket_attachments
  for all using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "notifications own or admin" on public.notifications;
create policy "notifications read recipient or admin staff" on public.notifications
  for select using (
    public.is_admin()
    or recipient_profile_id = auth.uid()
  );
create policy "notifications mark own read" on public.notifications
  for update using (
    recipient_profile_id = auth.uid()
  )
  with check (
    recipient_profile_id = auth.uid()
  );
create policy "notifications administrator manage" on public.notifications
  for all using (public.is_administrator())
  with check (public.is_administrator());

drop policy if exists "ticket categories admin manage" on public.ticket_categories;
create policy "ticket categories administrator manage" on public.ticket_categories
  for all using (public.is_administrator())
  with check (public.is_administrator());

drop policy if exists "extension versions admin manage" on public.extension_versions;
create policy "extension versions administrator manage" on public.extension_versions
  for all using (public.is_administrator())
  with check (public.is_administrator());

drop policy if exists "heartbeats own or admin" on public.heartbeat_logs;
drop policy if exists "heartbeats own insert" on public.heartbeat_logs;
create policy "heartbeats read self or administrator" on public.heartbeat_logs
  for select using (
    public.is_administrator()
    or employee_id = public.current_employee_id()
  );

drop policy if exists "audit admin" on public.audit_logs;
create policy "audit administrator read" on public.audit_logs
  for select using (public.is_administrator());

drop policy if exists "retention admin" on public.retention_logs;
create policy "retention administrator read" on public.retention_logs
  for select using (public.is_administrator());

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
  where device_id = trim(p_device_id)
    and authorization_status = 'approved';

  if employee_record is null or device_record is null then
    raise exception 'Unauthorized heartbeat';
  end if;

  update public.work_sessions
  set last_heartbeat_at = now(),
      updated_at = now()
  where id = p_session_id
    and employee_id = employee_record
    and device_id = device_record
    and status in ('working', 'lunch', 'overtime', 'extended')
    and clock_out_at is null;

  if not found then
    raise exception 'No active work session for this device';
  end if;

  insert into public.heartbeat_logs(employee_id, device_id, session_id, metadata)
  values(employee_record, device_record, p_session_id, coalesce(p_metadata, '{}'::jsonb));
end;
$$;

revoke execute on function public.record_heartbeat(uuid, text, jsonb) from public;
grant execute on function public.record_heartbeat(uuid, text, jsonb) to authenticated;

create or replace function public.record_usage(
  p_device_id text,
  p_domain text,
  p_duration_seconds integer,
  p_blocked boolean,
  p_idempotency_key text
) returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  validation jsonb;
  employee_record uuid;
  device_record uuid;
  usage_id bigint;
  request_key text := nullif(trim(p_idempotency_key), '');
begin
  validation := public.validate_device_employee(p_device_id);
  if coalesce((validation->>'authorized')::boolean, false) = false then
    raise exception 'Device and employee are not authorized';
  end if;

  employee_record := (validation->>'employee_id')::uuid;
  device_record := (validation->>'device_id')::uuid;
  if p_domain is null or trim(p_domain) = '' then
    raise exception 'Domain is required';
  end if;
  if request_key is null or length(request_key) > 128 then
    raise exception 'Invalid idempotency key';
  end if;
  if p_duration_seconds is null or p_duration_seconds < 0 then
    raise exception 'Invalid duration';
  end if;
  if not exists (
    select 1
    from public.work_sessions
    where employee_id = employee_record
      and device_id = device_record
      and status in ('working', 'lunch', 'overtime', 'extended')
      and clock_out_at is null
  ) then
    raise exception 'No authorized active work session';
  end if;

  insert into public.website_usage_logs(
    employee_id,
    device_id,
    domain,
    normalized_domain,
    duration_seconds,
    blocked,
    idempotency_key
  ) values(
    employee_record,
    device_record,
    trim(p_domain),
    public.normalized_domain(p_domain),
    p_duration_seconds,
    coalesce(p_blocked, false),
    request_key
  )
  on conflict (device_id, idempotency_key) do nothing
  returning id into usage_id;

  if coalesce(p_blocked, false) and usage_id is not null then
    insert into public.website_block_events(
      employee_id,
      device_id,
      domain,
      attempted_at,
      idempotency_key
    ) values (
      employee_record,
      device_record,
      trim(p_domain),
      now(),
      request_key
    )
    on conflict (device_id, idempotency_key) do nothing;
  end if;

  return usage_id;
end;
$$;

revoke execute on function public.record_usage(text, text, integer, boolean, text) from public;
grant execute on function public.record_usage(text, text, integer, boolean, text) to authenticated;

create or replace function public.approve_device(
  p_device_id uuid,
  p_extension_device_id text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_id text := trim(p_extension_device_id);
begin
  if not public.is_administrator() then
    raise exception 'Forbidden';
  end if;
  if normalized_id is null or normalized_id = '' or length(normalized_id) > 128 then
    raise exception 'Invalid device ID';
  end if;
  if not exists (
    select 1
    from public.device_approval_requests r
    where r.device_id = normalized_id
      and r.status = 'pending'
  ) then
    raise exception 'No pending approval request for this device ID';
  end if;

  update public.devices
  set device_id = normalized_id,
      authorization_status = 'approved',
      verified_at = now(),
      verified_by = auth.uid(),
      updated_at = now()
  where id = p_device_id
    and authorization_status in ('pending_verification', 'rejected');

  if not found then
    raise exception 'Registered device is unavailable for approval';
  end if;

  update public.device_approval_requests
  set status = 'approved',
      resolved_at = now()
  where device_id = normalized_id
    and status = 'pending';

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id)
  values(auth.uid(), 'device.approved', 'device', p_device_id::text);
end;
$$;

revoke execute on function public.approve_device(uuid, text) from public;
grant execute on function public.approve_device(uuid, text) to authenticated;

create or replace function public.reject_device(
  p_request_id uuid,
  p_reason text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_device_id text;
  reason_text text := nullif(trim(p_reason), '');
begin
  if not public.is_administrator() then
    raise exception 'Forbidden';
  end if;
  if reason_text is not null and length(reason_text) > 500 then
    raise exception 'Rejection reason is too long';
  end if;

  update public.device_approval_requests
  set status = 'rejected',
      resolved_at = now()
  where id = p_request_id
    and status = 'pending'
  returning device_id into requested_device_id;

  if not found then
    raise exception 'Pending device request not found';
  end if;

  update public.devices
  set authorization_status = 'rejected',
      updated_at = now()
  where device_id = requested_device_id
    and authorization_status = 'pending_verification';

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
  values(
    auth.uid(),
    'device.rejected',
    'device_approval_request',
    p_request_id::text,
    jsonb_build_object('reason', reason_text)
  );
end;
$$;

revoke execute on function public.reject_device(uuid, text) from public;
grant execute on function public.reject_device(uuid, text) to authenticated;
