do $$
declare
  original_definition text;
  updated_definition text;
begin
  original_definition := pg_get_functiondef(
    'public.get_employee_device_registration_state(text)'::regprocedure
  );
  updated_definition := replace(
    original_definition,
    $old$where id = auth.uid() and is_active and role = 'employee';$old$,
    $new$where id = auth.uid();
  if not found or profile_row.is_active is not true then
    return jsonb_build_object('status', 'account_inactive');
  end if;
  if profile_row.role <> 'employee' then
    return jsonb_build_object('status', 'role_ineligible', 'role', profile_row.role);
  end if;$new$
  );
  if updated_definition = original_definition then
    raise exception 'Could not distinguish an ineligible extension role from an inactive employee account';
  end if;
  execute updated_definition;
end;
$$;
