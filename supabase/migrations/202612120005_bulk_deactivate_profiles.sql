create or replace function public.bulk_deactivate_profiles(p_profile_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  profile_id_value uuid;
  profile_row public.profiles%rowtype;
  employee_row public.employees%rowtype;
  assignment_row public.employee_device_assignments%rowtype;
  results jsonb := '[]'::jsonb;
  result_item jsonb;
  assignment_failed boolean;
begin
  if auth.uid() is null or not public.is_administrator() then
    raise exception 'Only administrators can delete or deactivate users';
  end if;

  if p_profile_ids is null or array_length(p_profile_ids, 1) is null then
    return '[]'::jsonb;
  end if;

  <<profile_loop>> foreach profile_id_value in array p_profile_ids
  loop
    begin
      if profile_id_value = auth.uid() then
        result_item := jsonb_build_object(
          'profile_id', profile_id_value,
          'result', 'failed',
          'failure_reason', 'The current administrator account cannot be deleted.'
        );
        results := results || result_item;
        continue;
      end if;

      select * into profile_row
      from public.profiles
      where id = profile_id_value
      for update;

      if not found then
        result_item := jsonb_build_object(
          'profile_id', profile_id_value,
          'result', 'failed',
          'failure_reason', 'User profile was not found.'
        );
        results := results || result_item;
        continue;
      end if;

      if profile_row.role = 'administrator' then
        result_item := jsonb_build_object(
          'profile_id', profile_id_value,
          'email', profile_row.email,
          'result', 'failed',
          'failure_reason', 'Administrator accounts are protected.'
        );
        results := results || result_item;
        continue;
      end if;

      select * into employee_row
      from public.employees
      where profile_id = profile_row.id
      for update;

      if found then
        assignment_failed := false;
        for assignment_row in
          select * from public.employee_device_assignments
          where employee_id = employee_row.id and status = 'active'
          for update
        loop
          begin
            perform public.terminate_employee_device_assignment(assignment_row.id);
          exception when others then
            result_item := jsonb_build_object(
              'profile_id', profile_id_value,
              'email', profile_row.email,
              'result', 'failed',
              'failure_reason', 'Unable to revoke active device assignment: ' || sqlerrm
            );
            results := results || result_item;
            assignment_failed := true;
          end;
        end loop;

        if assignment_failed then
          continue profile_loop;
        end if;

        update public.employees
        set status = 'inactive', updated_at = now()
        where id = employee_row.id;

        delete from public.employee_permission_overrides
        where employee_id = employee_row.id;
      end if;

      update public.profiles
      set is_active = false, updated_at = now()
      where id = profile_row.id;

      delete from public.user_roles
      where profile_id = profile_row.id;

      delete from auth.sessions
      where user_id = profile_row.id;

      insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
      values(
        auth.uid(),
        'DEACTIVATE',
        'profiles',
        profile_row.id::text,
        jsonb_build_object(
          'employee_id', employee_row.id,
          'employee_number', employee_row.employee_number,
          'employee_name', profile_row.full_name,
          'employee_email', profile_row.email,
          'profile_id', profile_row.id,
          'deletion_type', 'soft',
          'operation_result', 'success'
        )
      );

      result_item := jsonb_build_object(
        'profile_id', profile_row.id,
        'email', profile_row.email,
        'name', profile_row.full_name,
        'result', 'success'
      );
      results := results || result_item;
    exception when others then
      result_item := jsonb_build_object(
        'profile_id', profile_id_value,
        'result', 'failed',
        'failure_reason', sqlerrm
      );
      results := results || result_item;
    end;
  end loop;

  return results;
end;
$$;

revoke all on function public.bulk_deactivate_profiles(uuid[]) from public, anon;
grant execute on function public.bulk_deactivate_profiles(uuid[]) to authenticated;
