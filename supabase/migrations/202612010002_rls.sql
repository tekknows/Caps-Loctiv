alter table public.profiles enable row level security;
alter table public.employees enable row level security;
alter table public.devices enable row level security;
alter table public.device_approval_requests enable row level security;
alter table public.employee_device_assignments enable row level security;
alter table public.schedules enable row level security;
alter table public.daily_schedule_rules enable row level security;
alter table public.work_sessions enable row level security;
alter table public.website_templates enable row level security;
alter table public.website_template_domains enable row level security;
alter table public.website_assignments enable row level security;
alter table public.website_usage_logs enable row level security;
alter table public.website_block_events enable row level security;
alter table public.tickets enable row level security;
alter table public.ticket_messages enable row level security;
alter table public.ticket_attachments enable row level security;
alter table public.notifications enable row level security;
alter table public.system_settings enable row level security;
alter table public.audit_logs enable row level security;
alter table public.retention_logs enable row level security;
alter table public.extension_versions enable row level security;
alter table public.heartbeat_logs enable row level security;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role in ('administrator', 'it_staff')
      and is_active
  );
$$;

create or replace function public.is_administrator()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'administrator' and is_active
  );
$$;

create or replace function public.current_employee_id()
returns uuid language sql stable security definer set search_path = public as $$
  select e.id from public.employees e
  where e.profile_id = auth.uid() and e.status = 'active'
$$;

create policy "profiles own or admin" on public.profiles
  for all using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_administrator());

create policy "employees own or admin" on public.employees
  for select using (profile_id = auth.uid() or public.is_admin());
create policy "employees admin manage" on public.employees
  for all using (public.is_administrator()) with check (public.is_administrator());

create policy "devices admin only" on public.devices
  for all using (public.is_admin()) with check (public.is_admin());

create policy "approval requests admin only" on public.device_approval_requests
  for all using (public.is_admin()) with check (public.is_admin());

create policy "assignments own or admin" on public.employee_device_assignments
  for select using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );
create policy "assignments admin manage" on public.employee_device_assignments
  for all using (public.is_admin()) with check (public.is_admin());

create policy "schedules own or admin" on public.schedules
  for select using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );
create policy "schedules admin manage" on public.schedules
  for all using (public.is_admin()) with check (public.is_admin());

create policy "daily rules own or admin" on public.daily_schedule_rules
  for select using (
    public.is_admin()
    or exists (
      select 1 from public.schedules s
      where s.id = schedule_id and s.employee_id = public.current_employee_id()
    )
  );
create policy "daily rules admin manage" on public.daily_schedule_rules
  for all using (public.is_admin()) with check (public.is_admin());

create policy "sessions own or admin" on public.work_sessions
  for select using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );
create policy "sessions own insert" on public.work_sessions
  for insert with check (employee_id = public.current_employee_id());
create policy "sessions own update" on public.work_sessions
  for update using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  ) with check (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );

create policy "website templates admin" on public.website_templates
  for all using (public.is_admin()) with check (public.is_admin());
create policy "template domains admin" on public.website_template_domains
  for all using (public.is_admin()) with check (public.is_admin());

create policy "website assignments own or admin" on public.website_assignments
  for select using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );
create policy "website assignments admin manage" on public.website_assignments
  for all using (public.is_admin()) with check (public.is_admin());

create policy "usage own or admin" on public.website_usage_logs
  for select using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );
create policy "usage own insert" on public.website_usage_logs
  for insert with check (employee_id = public.current_employee_id());

create policy "block events own or admin" on public.website_block_events
  for select using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );
create policy "block events own insert" on public.website_block_events
  for insert with check (employee_id = public.current_employee_id());

create policy "tickets own or admin" on public.tickets
  for all using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  ) with check (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );

create policy "ticket messages own or admin" on public.ticket_messages
  for all using (
    public.is_admin()
    or exists (
      select 1 from public.tickets t
      where t.id = ticket_id
        and t.employee_id = public.current_employee_id()
    )
  ) with check (
    public.is_admin()
    or exists (
      select 1 from public.tickets t
      where t.id = ticket_id
        and t.employee_id = public.current_employee_id()
    )
  );

create policy "ticket attachments own or admin" on public.ticket_attachments
  for all using (
    public.is_admin()
    or exists (
      select 1 from public.tickets t
      where t.id = ticket_id
        and t.employee_id = public.current_employee_id()
    )
  ) with check (
    public.is_admin()
    or exists (
      select 1 from public.tickets t
      where t.id = ticket_id
        and t.employee_id = public.current_employee_id()
    )
  );

create policy "notifications own or admin" on public.notifications
  for all using (
    public.is_admin()
    or recipient_profile_id = auth.uid()
  ) with check (public.is_admin());

create policy "settings admin" on public.system_settings
  for all using (public.is_administrator())
  with check (public.is_administrator());

create policy "audit admin" on public.audit_logs
  for select using (public.is_admin());
create policy "retention admin" on public.retention_logs
  for select using (public.is_admin());

create policy "published versions readable" on public.extension_versions
  for select using (is_published or public.is_admin());
create policy "extension versions admin manage" on public.extension_versions
  for all using (public.is_admin()) with check (public.is_admin());

create policy "heartbeats own or admin" on public.heartbeat_logs
  for select using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );
create policy "heartbeats own insert" on public.heartbeat_logs
  for insert with check (employee_id = public.current_employee_id());

