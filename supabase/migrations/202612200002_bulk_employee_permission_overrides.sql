create or replace function public.set_employee_permission_overrides_bulk(
  p_employee_ids uuid[],
  p_changes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_employee_id uuid;
  next_overrides jsonb;
  affected_count integer;
  module_keys jsonb;
  bulk_operation_id uuid := gen_random_uuid();
  change_item jsonb;
begin
  if not public.is_administrator() then
    raise exception 'Forbidden';
  end if;
  if p_employee_ids is null or cardinality(p_employee_ids) < 2 then
    raise exception 'Select at least two IT Staff members for a bulk permission update';
  end if;
  if exists (
    select 1
    from unnest(p_employee_ids) as selected(employee_id)
    where selected.employee_id is null
  ) then
    raise exception 'Bulk permission selection contains an invalid employee';
  end if;
  if (
    select count(*) from unnest(p_employee_ids) as selected(employee_id)
  ) <> (
    select count(distinct selected.employee_id)
    from unnest(p_employee_ids) as selected(employee_id)
  ) then
    raise exception 'Bulk permission selection contains duplicate employees';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' then
    raise exception 'Bulk permission changes must be an array';
  end if;
  if jsonb_array_length(p_changes) = 0 then
    raise exception 'Provide at least one permission change';
  end if;

  for change_item in
    select value from jsonb_array_elements(p_changes)
  loop
    if coalesce(change_item->>'module_key', '') not in (
      'dashboard', 'analytics', 'schedule', 'blocking', 'employees',
      'devices', 'assign_device', 'tickets', 'settings', 'audit'
    )
      or coalesce(change_item->>'permission_key', '') = ''
      or coalesce(change_item->>'override_state', '') not in ('inherited', 'allowed', 'denied')
      or not (
        (change_item->>'module_key' = 'dashboard' and (change_item->>'permission_key') like 'dashboard.%')
        or (change_item->>'module_key' = 'analytics' and (change_item->>'permission_key') like 'analytics.%')
        or (change_item->>'module_key' = 'schedule'
          and ((change_item->>'permission_key') like 'schedule.%'
            or (change_item->>'permission_key') like 'schedules.%'))
        or (change_item->>'module_key' = 'blocking' and (change_item->>'permission_key') like 'blocking.%')
        or (change_item->>'module_key' = 'employees' and (change_item->>'permission_key') like 'employees.%')
        or (change_item->>'module_key' = 'devices' and (change_item->>'permission_key') like 'devices.%')
        or (change_item->>'module_key' = 'assign_device'
          and ((change_item->>'permission_key') like 'assignments.%'
            or (change_item->>'permission_key') like 'assign_device.%'
            or change_item->>'permission_key' = 'assignment_history.view'))
        or (change_item->>'module_key' = 'tickets' and (change_item->>'permission_key') like 'tickets.%')
        or (change_item->>'module_key' = 'settings' and (change_item->>'permission_key') like 'settings.%')
        or (change_item->>'module_key' = 'audit' and (change_item->>'permission_key') like 'audit.%')
      ) then
      raise exception 'Invalid bulk IT Staff permission change';
    end if;
  end loop;

  if exists (
    select 1
    from jsonb_array_elements(p_changes) as change(value)
    group by change.value->>'permission_key'
    having count(*) > 1
  ) then
    raise exception 'Bulk permission changes contain duplicate permission keys';
  end if;

  select coalesce(jsonb_agg(module_key order by module_key), '[]'::jsonb)
  into module_keys
  from (
    select distinct change.value->>'module_key' as module_key
    from jsonb_array_elements(p_changes) as change(value)
  ) changed_modules;

  affected_count := cardinality(p_employee_ids);

  for target_employee_id in
    select selected.employee_id
    from unnest(p_employee_ids) as selected(employee_id)
    order by selected.employee_id
  loop
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'module_key', merged.module_key,
          'permission_key', merged.permission_key,
          'override_state', merged.override_state
        )
        order by merged.permission_key
      ),
      '[]'::jsonb
    )
    into next_overrides
    from (
      select current_override.module_key, current_override.permission_key, current_override.override_state
      from public.employee_permission_overrides current_override
      where current_override.employee_id = target_employee_id
        and not exists (
          select 1
          from jsonb_array_elements(p_changes) as change(value)
          where change.value->>'permission_key' = current_override.permission_key
        )
      union all
      select
        change.value->>'module_key',
        change.value->>'permission_key',
        change.value->>'override_state'
      from jsonb_array_elements(p_changes) as change(value)
      where change.value->>'override_state' in ('allowed', 'denied')
    ) merged;

    perform public.set_employee_permission_overrides(target_employee_id, next_overrides);
  end loop;

  insert into public.audit_logs(
    actor_profile_id,
    action,
    entity_type,
    entity_id,
    module,
    description,
    record_id,
    new_values,
    metadata
  )
  values(
    auth.uid(),
    'UPDATE',
    'employee_permission_overrides',
    'bulk:' || bulk_operation_id::text,
    'Roles & Access',
    format('Bulk permission overrides updated for %s IT Staff members', affected_count),
    'bulk:' || bulk_operation_id::text,
    jsonb_build_object(
      'employee_ids', to_jsonb(p_employee_ids),
      'affected_employee_ids', to_jsonb(p_employee_ids),
      'modules', module_keys,
      'changes', p_changes
    ),
    jsonb_build_object(
      'operation', 'bulk_permission_update',
      'bulk_operation_id', bulk_operation_id,
      'employee_ids', to_jsonb(p_employee_ids),
      'affected_employee_ids', to_jsonb(p_employee_ids),
      'affected_employee_count', affected_count,
      'modules', module_keys,
      'changes', p_changes
    )
  );

  return jsonb_build_object(
    'bulk_operation_id', bulk_operation_id,
    'employee_ids', to_jsonb(p_employee_ids),
    'affected_employee_count', affected_count,
    'changed_permission_count', jsonb_array_length(p_changes)
  );
end;
$$;

revoke execute on function public.set_employee_permission_overrides_bulk(uuid[], jsonb)
  from public, anon;
grant execute on function public.set_employee_permission_overrides_bulk(uuid[], jsonb)
  to authenticated;
