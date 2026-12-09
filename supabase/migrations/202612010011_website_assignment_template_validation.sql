create or replace function public.prevent_duplicate_website_template_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_active and new.employee_id is not null then
    perform 1
    from public.employees
    where id = new.employee_id
    for update;

    if exists (
      select 1
      from public.website_assignments assignment
      where assignment.employee_id = new.employee_id
        and assignment.template_id = new.template_id
        and assignment.is_active
        and assignment.id is distinct from new.id
    ) then
      raise exception 'This website template is already assigned to the employee.';
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.prevent_duplicate_website_template_assignment() from public, anon, authenticated;

drop trigger if exists website_assignments_prevent_duplicate_template
  on public.website_assignments;
create trigger website_assignments_prevent_duplicate_template
  before insert or update of employee_id, template_id, is_active
  on public.website_assignments
  for each row
  execute function public.prevent_duplicate_website_template_assignment();

create or replace function public.change_website_assignment_template(
  p_assignment_id uuid,
  p_expected_employee_id uuid,
  p_expected_template_id uuid,
  p_new_template_id uuid
) returns public.website_assignments
language plpgsql
security definer
set search_path = public
as $$
declare
  current_assignment public.website_assignments;
begin
  if not public.is_admin() then
    raise exception 'Forbidden';
  end if;

  select *
  into current_assignment
  from public.website_assignments
  where id = p_assignment_id
    and is_active
  for update;

  if not found then
    raise exception 'This website assignment is no longer active. Reload the assignments and try again.';
  end if;

  if current_assignment.template_id is distinct from p_expected_template_id then
    raise exception 'This website assignment changed before it could be saved. Reload the assignments and try again.';
  end if;

  if current_assignment.employee_id is distinct from p_expected_employee_id then
    raise exception 'The employee on this website assignment changed before it could be saved. Reload the assignments and try again.';
  end if;

  if p_new_template_id is null or p_new_template_id = current_assignment.template_id then
    raise exception 'Choose a different website template than the one currently assigned.';
  end if;

  if not exists (
    select 1
    from public.website_templates
    where id = p_new_template_id
      and is_active
  ) then
    raise exception 'The selected website template is no longer available. Choose another template.';
  end if;

  if current_assignment.employee_id is null then
    raise exception 'This website assignment has no employee and cannot be changed.';
  end if;

  perform 1
  from public.employees
  where id = current_assignment.employee_id
  for update;

  if exists (
    select 1
    from public.website_assignments assignment
    where assignment.employee_id = current_assignment.employee_id
      and assignment.template_id = p_new_template_id
      and assignment.is_active
      and assignment.id <> current_assignment.id
  ) then
    raise exception 'This website template is already assigned to the employee.';
  end if;

  update public.website_assignments
  set template_id = p_new_template_id
  where id = current_assignment.id
  returning * into current_assignment;

  return current_assignment;
end;
$$;

revoke execute on function public.change_website_assignment_template(uuid, uuid, uuid, uuid) from public;
grant execute on function public.change_website_assignment_template(uuid, uuid, uuid, uuid) to authenticated;
