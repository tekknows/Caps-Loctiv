create or replace function public.get_employee_session_activity_tracking_enabled()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  tracking_enabled boolean;
begin
  if public.current_employee_id() is null and not public.is_admin() then
    raise exception 'Forbidden';
  end if;

  select (value->>'monitoring_enabled')::boolean into tracking_enabled
  from public.system_settings
  where key = 'heartbeat_settings';

  return coalesce(tracking_enabled, true);
end;
$$;

revoke all on function public.get_employee_session_activity_tracking_enabled() from public, anon;
grant execute on function public.get_employee_session_activity_tracking_enabled() to authenticated;
