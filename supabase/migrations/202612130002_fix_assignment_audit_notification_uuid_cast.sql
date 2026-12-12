do $$
declare
  original_definition text;
  updated_definition text;
begin
  original_definition := pg_get_functiondef(
    'public.notify_audit_actor()'::regprocedure
  );
  updated_definition := replace(
    original_definition,
    'affected_employee_id uuid;',
    'affected_employee_id text;'
  );
  if updated_definition = original_definition then
    raise exception 'Could not change the audit notification employee ID to text';
  end if;
  execute updated_definition;
end;
$$;
