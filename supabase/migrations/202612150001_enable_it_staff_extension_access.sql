do $$
declare
  function_signature text;
  original_definition text;
  updated_definition text;
begin
  foreach function_signature in array array[
    'public.current_employee_id()',
    'public.get_employee_device_registration_state(text)',
    'public.prepare_employee_device_registration(text,jsonb,text,jsonb)',
    'public.submit_employee_device_registration(uuid)',
    'public.create_employee_device_challenge(text)',
    'public.complete_employee_device_challenge(uuid,boolean)'
  ]
  loop
    original_definition := pg_get_functiondef(function_signature::regprocedure);
    updated_definition := replace(
      original_definition,
      'role = ''employee''',
      'role in (''employee'', ''it_staff'')'
    );
    updated_definition := replace(
      updated_definition,
      'role <> ''employee''',
      'role not in (''employee'', ''it_staff'')'
    );
    if updated_definition = original_definition then
      raise exception 'Could not enable assigned IT Staff extension access in %', function_signature;
    end if;
    execute updated_definition;
  end loop;

  original_definition := pg_get_functiondef(
    'public.assign_employee_laptop(uuid,uuid)'::regprocedure
  );
  updated_definition := replace(
    original_definition,
    $old$where profile.id = employee_row.profile_id
    and profile.is_active$old$,
    $new$where profile.id = employee_row.profile_id
    and profile.is_active
    and profile.role in ('employee', 'it_staff')$new$
  );
  if updated_definition = original_definition then
    raise exception 'Could not restrict laptop assignments to active employee and IT Staff accounts';
  end if;
  updated_definition := replace(
    updated_definition,
    'Select an active employee',
    'Select an active Employee or IT Staff account'
  );
  execute updated_definition;
end;
$$;
