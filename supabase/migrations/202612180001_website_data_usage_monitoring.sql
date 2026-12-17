create table if not exists public.website_data_usage_logs (
  id bigserial primary key,
  employee_id uuid not null references public.employees(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  domain text not null,
  normalized_domain text not null,
  recorded_at timestamptz not null default now(),
  data_bytes bigint not null check (data_bytes >= 0),
  idempotency_key text not null,
  unique (device_id, idempotency_key)
);

create index if not exists website_data_usage_logs_employee_recorded_idx
  on public.website_data_usage_logs(employee_id, recorded_at desc);

alter table public.website_data_usage_logs enable row level security;

create policy "website data usage read self or permitted staff"
  on public.website_data_usage_logs
  for select using (
    public.has_system_permission('analytics.website_usage.view')
    or employee_id = public.current_employee_id()
  );

grant select on public.website_data_usage_logs to authenticated;

create or replace function public.get_employee_browser_monitoring_enabled()
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  monitoring_enabled boolean;
begin
  if public.current_employee_id() is null and not public.is_admin() then
    raise exception 'Forbidden';
  end if;

  select (value->>'browser_monitoring')::boolean
  into monitoring_enabled
  from public.system_settings
  where key = 'privacy_settings';

  return coalesce(monitoring_enabled, true);
end;
$$;

revoke all on function public.get_employee_browser_monitoring_enabled() from public, anon;
grant execute on function public.get_employee_browser_monitoring_enabled() to authenticated;

create or replace function public.record_website_data_usage(
  p_device_id text,
  p_device_credential text,
  p_domain text,
  p_data_bytes bigint,
  p_idempotency_key text
) returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  validation jsonb;
  employee_record uuid;
  device_record uuid;
  usage_id bigint;
  request_key text := nullif(trim(p_idempotency_key), '');
begin
  validation := public.validate_registered_device(p_device_id, p_device_credential);
  if coalesce((validation->>'authorized')::boolean, false) = false then
    raise exception 'Device and employee are not authorized';
  end if;
  if public.get_employee_browser_monitoring_enabled() is not true then
    raise exception 'Browser monitoring is disabled';
  end if;

  employee_record := (validation->>'employee_id')::uuid;
  device_record := (validation->>'device_id')::uuid;
  if p_domain is null or trim(p_domain) = '' or length(trim(p_domain)) > 253 then
    raise exception 'Invalid website domain';
  end if;
  if p_data_bytes is null or p_data_bytes <= 0 then
    raise exception 'Invalid website data usage';
  end if;
  if request_key is null or length(request_key) > 128 then
    raise exception 'Invalid idempotency key';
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

  insert into public.website_data_usage_logs(
    employee_id,
    device_id,
    domain,
    normalized_domain,
    data_bytes,
    idempotency_key
  ) values (
    employee_record,
    device_record,
    trim(p_domain),
    public.normalized_domain(p_domain),
    p_data_bytes,
    request_key
  )
  on conflict (device_id, idempotency_key) do nothing
  returning id into usage_id;

  return usage_id;
end;
$$;

revoke all on function public.record_website_data_usage(text, text, text, bigint, text) from public, anon;
grant execute on function public.record_website_data_usage(text, text, text, bigint, text) to authenticated;
