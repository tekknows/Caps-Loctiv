alter table public.schedules
  add column if not exists effective_from date not null default current_date,
  add column if not exists effective_until date;

alter table public.schedules
  drop constraint if exists schedules_effective_dates_valid;
alter table public.schedules
  add constraint schedules_effective_dates_valid
  check (effective_until is null or effective_until >= effective_from);
