update public.website_assignments website_assignment
set schedule_id = daily_assignment.template_schedule_id
from public.employee_daily_schedule_assignments daily_assignment
where website_assignment.is_active
  and website_assignment.employee_id = daily_assignment.employee_id
  and daily_assignment.schedule_date = (now() at time zone 'Asia/Manila')::date;

update public.website_assignments website_assignment
set schedule_id = null
where website_assignment.is_active
  and not exists (
    select 1
    from public.employee_daily_schedule_assignments daily_assignment
    where daily_assignment.employee_id = website_assignment.employee_id
      and daily_assignment.schedule_date = (now() at time zone 'Asia/Manila')::date
  );
