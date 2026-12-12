alter table public.ticket_messages
  alter column author_profile_id drop not null;

alter table public.ticket_messages
  drop constraint if exists ticket_messages_author_profile_id_fkey,
  add constraint ticket_messages_author_profile_id_fkey
    foreign key (author_profile_id) references public.profiles(id) on delete set null;

alter table public.ticket_attachments
  alter column uploaded_by drop not null;

alter table public.ticket_attachments
  drop constraint if exists ticket_attachments_uploaded_by_fkey,
  add constraint ticket_attachments_uploaded_by_fkey
    foreign key (uploaded_by) references public.profiles(id) on delete set null;

create or replace function public.cleanup_employee_data_before_profile_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_employee_id uuid;
begin
  if old.role = 'administrator' then
    raise exception 'Administrator accounts are protected';
  end if;

  select employee.id into target_employee_id
  from public.employees employee
  where employee.profile_id = old.id
  for update;

  delete from public.device_auth_challenges
  where profile_id = old.id
     or employee_id = target_employee_id;

  delete from public.revoked_employee_sessions
  where profile_id = old.id;

  if target_employee_id is not null then
    delete from public.revoked_employee_sessions
    where assignment_id in (
      select assignment.id
      from public.employee_device_assignments assignment
      where assignment.employee_id = target_employee_id
    );

    update public.device_approval_requests
    set employee_id = null, assignment_id = null
    where employee_id = target_employee_id
       or assignment_id in (
         select assignment.id
         from public.employee_device_assignments assignment
         where assignment.employee_id = target_employee_id
       );

    delete from public.device_platform_history
    where employee_id = target_employee_id;

    delete from public.employee_monitoring_events
    where employee_id = target_employee_id;

    delete from public.device_connection_state
    where employee_id = target_employee_id;

    delete from public.heartbeat_logs
    where employee_id = target_employee_id;

    delete from public.work_sessions
    where employee_id = target_employee_id;

    delete from public.website_assignments
    where employee_id = target_employee_id;

    delete from public.website_usage_logs
    where employee_id = target_employee_id;

    delete from public.website_block_events
    where employee_id = target_employee_id;

    delete from public.tickets
    where employee_id = target_employee_id;

    delete from public.employee_device_assignments
    where employee_id = target_employee_id;

    update public.schedules
    set employee_id = null
    where employee_id = target_employee_id;
  end if;

  delete from public.notifications
  where recipient_profile_id = old.id;

  update public.device_approval_requests
  set verified_by = null,
      approved_by = null,
      rejected_by = null
  where verified_by = old.id
     or approved_by = old.id
     or rejected_by = old.id;

  update public.devices set verified_by = null where verified_by = old.id;
  update public.schedules set created_by = null where created_by = old.id;
  update public.website_templates set created_by = null where created_by = old.id;
  update public.website_assignments set assigned_by = null where assigned_by = old.id;
  update public.employee_device_assignments set assigned_by = null where assigned_by = old.id;
  update public.employee_daily_schedule_assignments set assigned_by = null where assigned_by = old.id;
  update public.employee_permission_overrides set assigned_by = null where assigned_by = old.id;
  update public.ticket_categories set created_by = null where created_by = old.id;
  update public.ticket_priorities set created_by = null where created_by = old.id;
  update public.tickets set assigned_to = null where assigned_to = old.id;
  update public.user_roles set granted_by = null where granted_by = old.id;
  update public.system_settings set updated_by = null where updated_by = old.id;
  update public.audit_logs set actor_profile_id = null where actor_profile_id = old.id;

  return old;
end;
$$;

revoke all on function public.cleanup_employee_data_before_profile_delete() from public, anon, authenticated;

drop trigger if exists cleanup_employee_data_before_profile_delete on public.profiles;
create trigger cleanup_employee_data_before_profile_delete
before delete on public.profiles
for each row
execute function public.cleanup_employee_data_before_profile_delete();
