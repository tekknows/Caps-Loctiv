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
    'if affected_employee_id ~*',
    'if affected_employee_id::text ~*'
  );
  if updated_definition = original_definition then
    raise exception 'Could not patch audit notification UUID regex comparison';
  end if;
  execute updated_definition;
end;
$$;

revoke all on function public.notify_audit_actor() from public, anon, authenticated;
