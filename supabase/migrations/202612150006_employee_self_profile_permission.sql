do $$
declare
  target_function regprocedure;
  original_definition text;
  updated_definition text;
  permission_functions regprocedure[] := array[
    'public.has_system_permission(text)'::regprocedure,
    'public.get_my_system_permissions()'::regprocedure,
    'public.set_employee_permission_overrides_without_notifications(uuid,jsonb)'::regprocedure
  ];
begin
  foreach target_function in array permission_functions loop
    original_definition := pg_get_functiondef(target_function);
    if position('employees.profile.edit' in original_definition) > 0 then
      continue;
    end if;

    updated_definition := replace(
      original_definition,
      $needle$'employees.view', 'employees.create', 'employees.edit', 'employees.delete', 'employees.export',$needle$,
      $replacement$'employees.view', 'employees.create', 'employees.edit', 'employees.delete', 'employees.export', 'employees.profile.edit',$replacement$
    );
    if updated_definition = original_definition then
      raise exception 'Could not add employees.profile.edit to %', target_function;
    end if;
    execute updated_definition;
  end loop;
end;
$$;

drop policy if exists "profiles update administrator only" on public.profiles;
drop policy if exists "profiles update self or permitted staff" on public.profiles;
create policy "profiles update self or permitted staff" on public.profiles
  for update
  using (
    public.is_administrator()
    or (
      id = auth.uid()
      and role = 'it_staff'
      and is_active
      and public.has_system_permission('employees.profile.edit')
    )
  )
  with check (
    public.is_administrator()
    or (
      id = auth.uid()
      and role = 'it_staff'
      and is_active
      and public.has_system_permission('employees.profile.edit')
    )
  );

grant update on table public.profiles to authenticated;
