do $$
declare
  original_definition text;
  updated_definition text;
begin
  original_definition := pg_get_functiondef(
    'public.terminate_employee_device_assignment(uuid)'::regprocedure
  );
  updated_definition := replace(
    original_definition,
    'assignment_id = p_assignment_id',
    'assignment_id::text = p_assignment_id::text'
  );
  if updated_definition = original_definition then
    raise exception 'Could not patch assignment termination UUID comparisons';
  end if;
  execute updated_definition;
end;
$$;

revoke all on function public.terminate_employee_device_assignment(uuid) from public, anon;
grant execute on function public.terminate_employee_device_assignment(uuid) to authenticated;
