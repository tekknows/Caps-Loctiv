create table if not exists public.employee_permission_overrides (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  module_key text not null,
  permission_key text not null,
  override_state text not null check (override_state in ('allowed', 'denied')),
  assigned_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(employee_id, permission_key)
);

create index if not exists employee_permission_overrides_employee_idx
  on public.employee_permission_overrides(employee_id, module_key, permission_key);

alter table public.employee_permission_overrides enable row level security;

drop policy if exists "employee permission overrides administrator" on public.employee_permission_overrides;
create policy "employee permission overrides administrator"
  on public.employee_permission_overrides
  for all
  using (public.is_administrator())
  with check (public.is_administrator());

create or replace function public.set_employee_permission_overrides(
  p_employee_id uuid,
  p_overrides jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  target_employee public.employees%rowtype;
  target_profile public.profiles%rowtype;
  override_item record;
  saved_count integer := 0;
  removed_count integer := 0;
begin
  if not public.is_administrator() then
    raise exception 'Forbidden';
  end if;
  if p_employee_id is null or p_overrides is null or jsonb_typeof(p_overrides) <> 'array' then
    raise exception 'Invalid employee permission overrides';
  end if;
  select * into target_employee from public.employees where id = p_employee_id and status = 'active';
  if not found then
    raise exception 'Active employee was not found';
  end if;
  select * into target_profile from public.profiles where id = target_employee.profile_id and is_active;
  if not found then
    raise exception 'Employee account was not found';
  end if;
  if target_profile.id = auth.uid() then
    raise exception 'Administrators cannot change their own individual permission overrides';
  end if;
  if target_profile.role = 'administrator' then
    raise exception 'Administrator accounts use full role permissions and cannot receive individual overrides';
  end if;

  for override_item in
    select *
    from jsonb_array_elements(p_overrides)
  loop
    if coalesce(override_item.value->>'module_key', '') = ''
      or coalesce(override_item.value->>'permission_key', '') = ''
      or coalesce(override_item.value->>'override_state', '') not in ('allowed', 'denied') then
      raise exception 'Invalid employee permission override';
    end if;
  end loop;

  delete from public.employee_permission_overrides
  where employee_id = p_employee_id;
  get diagnostics removed_count = row_count;

  insert into public.employee_permission_overrides(
    employee_id, module_key, permission_key, override_state, assigned_by
  )
  select
    p_employee_id,
    item.value->>'module_key',
    item.value->>'permission_key',
    item.value->>'override_state',
    auth.uid()
  from jsonb_array_elements(p_overrides) item
  where item.value->>'override_state' in ('allowed', 'denied');
  get diagnostics saved_count = row_count;

  insert into public.audit_logs(
    actor_profile_id, action, entity_type, entity_id, metadata
  )
  values(
    auth.uid(),
    'UPDATE',
    'employee_permission_overrides',
    p_employee_id::text,
    jsonb_build_object(
      'employee_id', p_employee_id,
      'module_key', 'all',
      'permission_key', 'bulk',
      'previous_state', 'varies',
      'new_state', 'bulk_update',
      'removed_overrides', removed_count,
      'saved_overrides', saved_count
    )
  );

  return jsonb_build_object(
    'employee_id', p_employee_id,
    'removed_overrides', removed_count,
    'saved_overrides', saved_count
  );
end;
$$;

revoke execute on function public.set_employee_permission_overrides(uuid, jsonb) from public, anon;
grant execute on function public.set_employee_permission_overrides(uuid, jsonb) to authenticated;
