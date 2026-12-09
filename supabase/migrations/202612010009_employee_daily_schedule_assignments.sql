create table if not exists public.employee_daily_schedule_assignments (
  employee_id uuid not null references public.employees(id) on delete cascade,
  schedule_date date not null,
  template_schedule_id uuid references public.schedules(id) on delete set null,
  assigned_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  primary key (employee_id, schedule_date)
);

create index if not exists employee_daily_schedule_date_idx
  on public.employee_daily_schedule_assignments(schedule_date, employee_id);

alter table public.employee_daily_schedule_assignments enable row level security;

drop policy if exists "daily schedule assignments own or admin" on public.employee_daily_schedule_assignments;
create policy "daily schedule assignments own or admin"
  on public.employee_daily_schedule_assignments
  for select using (
    public.is_admin()
    or employee_id = public.current_employee_id()
  );

drop policy if exists "daily schedule assignments admin insert" on public.employee_daily_schedule_assignments;
create policy "daily schedule assignments admin insert"
  on public.employee_daily_schedule_assignments
  for insert with check (public.is_admin());

drop policy if exists "daily schedule assignments admin update" on public.employee_daily_schedule_assignments;
create policy "daily schedule assignments admin update"
  on public.employee_daily_schedule_assignments
  for update using (public.is_admin())
  with check (public.is_admin());

alter table public.employee_daily_schedule_assignments
  add column if not exists remark text not null default '';
alter table public.employee_daily_schedule_assignments
  drop constraint if exists employee_daily_schedule_assignments_remark_length;
alter table public.employee_daily_schedule_assignments
  add constraint employee_daily_schedule_assignments_remark_length
    check (char_length(remark) <= 500);
