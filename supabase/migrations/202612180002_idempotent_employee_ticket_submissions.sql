alter table public.tickets
  add column if not exists submission_id uuid;

create unique index if not exists tickets_employee_submission_uidx
  on public.tickets(employee_id, submission_id);
