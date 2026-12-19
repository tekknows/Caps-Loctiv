create or replace function public.record_website_usage_duration(
  p_device_id text,
  p_device_credential text,
  p_idempotency_key text,
  p_duration_seconds integer
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  validation jsonb;
  employee_record uuid;
  device_record uuid;
  updated_duration integer;
  request_key text := nullif(trim(p_idempotency_key), '');
begin
  validation := public.validate_registered_device(p_device_id, p_device_credential);
  if coalesce((validation->>'authorized')::boolean, false) = false then
    raise exception 'Device and employee are not authorized';
  end if;

  employee_record := (validation->>'employee_id')::uuid;
  device_record := (validation->>'device_id')::uuid;
  if request_key is null or length(request_key) > 128 then
    raise exception 'Invalid website visit key';
  end if;
  if p_duration_seconds is null or p_duration_seconds < 0 or p_duration_seconds > 86400 then
    raise exception 'Invalid website duration';
  end if;
  if public.get_employee_browser_monitoring_enabled() is not true then
    raise exception 'Browser monitoring is disabled';
  end if;
  if not exists (
    select 1
    from public.work_sessions
    where employee_id = employee_record
      and device_id = device_record
      and status in ('working', 'lunch', 'overtime', 'extended')
      and clock_out_at is null
  ) then
    raise exception 'No authorized active work session';
  end if;

  update public.website_usage_logs
  set duration_seconds = greatest(duration_seconds, p_duration_seconds)
  where device_id = device_record
    and employee_id = employee_record
    and idempotency_key = request_key
    and blocked = false
  returning duration_seconds into updated_duration;

  if not found then
    raise exception 'Website usage visit was not found';
  end if;
  return updated_duration;
end;
$$;

revoke all on function public.record_website_usage_duration(text, text, text, integer) from public, anon;
grant execute on function public.record_website_usage_duration(text, text, text, integer) to authenticated;
