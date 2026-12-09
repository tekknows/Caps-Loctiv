create extension if not exists pgcrypto;

create type loctiv_role as enum ('administrator', 'it_staff', 'employee');
create type loctiv_device_status as enum ('pending_verification', 'approved', 'rejected', 'revoked');
create type loctiv_assignment_status as enum ('active', 'ended');
create type loctiv_schedule_status as enum ('active', 'inactive', 'archived');
create type loctiv_session_status as enum ('scheduled', 'working', 'lunch', 'overtime', 'extended', 'clocked_out', 'terminated');
create type loctiv_ticket_priority as enum ('low', 'medium', 'high', 'critical');
create type loctiv_ticket_status as enum ('open', 'in_progress', 'waiting', 'resolved', 'closed');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text,
  role loctiv_role not null default 'employee',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.employees (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles(id) on delete cascade,
  employee_number text not null unique,
  department text,
  position text,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  model text,
  device_type text,
  serial_number text unique,
  device_id text unique,
  authorization_status loctiv_device_status not null default 'pending_verification',
  online_status text not null default 'offline',
  last_heartbeat_at timestamptz,
  verified_at timestamptz,
  verified_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.device_approval_requests (
  id uuid primary key default gen_random_uuid(),
  device_id text not null unique,
  notification_created boolean not null default false,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table public.employee_device_assignments (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  device_id uuid not null references public.devices(id),
  status loctiv_assignment_status not null default 'active',
  assigned_at timestamptz not null default now(),
  ended_at timestamptz,
  assigned_by uuid references public.profiles(id)
);
create unique index employee_one_active_assignment_idx
  on public.employee_device_assignments(employee_id)
  where status = 'active';
create unique index device_one_active_assignment_idx
  on public.employee_device_assignments(device_id)
  where status = 'active';

create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  employee_id uuid references public.employees(id),
  status loctiv_schedule_status not null default 'active',
  timezone text not null default 'UTC',
  grace_minutes integer not null default 0,
  overtime_threshold_minutes integer not null default 30,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.daily_schedule_rules (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.schedules(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  enabled boolean not null default true,
  start_time time,
  end_time time,
  overnight boolean not null default false,
  lunch_start time,
  lunch_end time,
  unique (schedule_id, weekday)
);

create table public.work_sessions (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  device_id uuid not null references public.devices(id),
  schedule_id uuid references public.schedules(id),
  status loctiv_session_status not null default 'scheduled',
  clock_in_at timestamptz,
  clock_out_at timestamptz,
  terminated_at timestamptz,
  overtime_at timestamptz,
  extended_at timestamptz,
  last_heartbeat_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index work_sessions_employee_created_idx on public.work_sessions(employee_id, created_at desc);

create table public.website_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.website_template_domains (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.website_templates(id) on delete cascade,
  domain text not null,
  normalized_domain text not null,
  unique (template_id, normalized_domain)
);

create table public.website_assignments (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.website_templates(id),
  employee_id uuid references public.employees(id),
  schedule_id uuid references public.schedules(id),
  assigned_by uuid references public.profiles(id),
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.website_usage_logs (
  id bigserial primary key,
  employee_id uuid not null references public.employees(id),
  device_id uuid not null references public.devices(id),
  domain text not null,
  normalized_domain text not null,
  visited_at timestamptz not null default now(),
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  blocked boolean not null default false,
  idempotency_key text,
  unique (device_id, idempotency_key)
);
create index website_usage_logs_employee_visit_idx on public.website_usage_logs(employee_id, visited_at desc);

create table public.website_block_events (
  id bigserial primary key,
  employee_id uuid references public.employees(id),
  device_id uuid references public.devices(id),
  domain text not null,
  attempted_at timestamptz not null default now(),
  policy_id uuid references public.website_assignments(id),
  idempotency_key text,
  unique (device_id, idempotency_key)
);

create table public.ticket_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_active boolean not null default true
);

create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  category_id uuid references public.ticket_categories(id),
  subject text not null,
  description text not null,
  priority loctiv_ticket_priority not null default 'medium',
  status loctiv_ticket_status not null default 'open',
  assigned_to uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  author_profile_id uuid not null references public.profiles(id),
  body text not null,
  created_at timestamptz not null default now()
);

create table public.ticket_attachments (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  uploaded_by uuid not null references public.profiles(id),
  file_name text not null,
  mime_type text not null,
  file_size bigint not null,
  storage_path text not null,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_profile_id uuid references public.profiles(id),
  type text not null,
  title text not null,
  body text,
  payload jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.user_roles (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role loctiv_role not null,
  granted_by uuid references public.profiles(id),
  granted_at timestamptz not null default now(),
  primary key (profile_id, role)
);

create table public.role_permissions (
  role loctiv_role not null,
  permission text not null,
  primary key (role, permission)
);

create table public.system_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

create table public.audit_logs (
  id bigserial primary key,
  actor_profile_id uuid references public.profiles(id),
  action text not null,
  entity_type text,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.retention_logs (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null,
  records_removed bigint not null default 0,
  executed_at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb
);

create table public.extension_versions (
  id uuid primary key default gen_random_uuid(),
  version text not null unique,
  release_date date not null,
  features jsonb not null default '[]'::jsonb,
  bug_fixes jsonb not null default '[]'::jsonb,
  improvements jsonb not null default '[]'::jsonb,
  is_published boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.heartbeat_logs (
  id bigserial primary key,
  employee_id uuid references public.employees(id),
  device_id uuid not null references public.devices(id),
  session_id uuid references public.work_sessions(id),
  received_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);
create index heartbeat_logs_device_received_idx on public.heartbeat_logs(device_id, received_at desc);

insert into public.role_permissions(role, permission) values
  ('administrator', 'admin.full'),
  ('it_staff', 'admin.view'),
  ('it_staff', 'devices.manage'),
  ('it_staff', 'tickets.manage'),
  ('employee', 'employee.own');
