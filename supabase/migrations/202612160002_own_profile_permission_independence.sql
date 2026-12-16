do $$
declare
  target_function regprocedure := 'public.has_system_permission(text)'::regprocedure;
  original_definition text;
  updated_definition text;
begin
  original_definition := replace(pg_get_functiondef(target_function), E'\r\n', E'\n');
  updated_definition := replace(
    original_definition,
    $needle$override.permission_key = p_permission
        or override.permission_key = v_module_key || '.access'
        or (v_page_key is not null
          and override.permission_key = v_module_key || '.pages.' || v_page_key || '.access')$needle$,
    $replacement$override.permission_key = p_permission
        or (p_permission <> 'employees.profile.edit'
          and override.permission_key = v_module_key || '.access')
        or (p_permission <> 'employees.profile.edit'
          and v_page_key is not null
          and override.permission_key = v_module_key || '.pages.' || v_page_key || '.access')$replacement$
  );
  if updated_definition = original_definition then
    raise exception 'Could not isolate employees.profile.edit from employee directory overrides';
  end if;
  execute updated_definition;
end;
$$;
