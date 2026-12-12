-- Verified production consistency fixes.
-- No records or tables are deleted. No foreign keys or RLS policies are removed.

create extension if not exists pgcrypto with schema extensions;

alter function public.create_device_registration_request(text, jsonb)
  set search_path = public, extensions, pg_temp;
alter function public.submit_device_registration_request(text)
  set search_path = public, extensions, pg_temp;
alter function public.get_device_registration_status(text)
  set search_path = public, extensions, pg_temp;
alter function public.validate_registered_device(text, text)
  set search_path = public, extensions, pg_temp;
alter function public.generate_device_registration_code()
  set search_path = public, extensions, pg_temp;
alter function public.prepare_employee_device_registration(text, jsonb, text, jsonb)
  set search_path = public, extensions, pg_temp;
alter function public.begin_employee_device_registration(text, jsonb, text, jsonb)
  set search_path = public, extensions, pg_temp;
alter function public.create_employee_device_challenge(text)
  set search_path = public, extensions, pg_temp;

-- Rewrite the obsolete, revoked legacy approval function so it does not rely
-- on an intentionally removed UNIQUE(device_id) constraint.
create or replace function public.submit_device_approval_request(
  p_device_id text,
  p_idempotency_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  normalized_id text;
  request_id uuid;
  should_notify boolean;
begin
  normalized_id := trim(p_device_id);
  if normalized_id = '' or length(normalized_id) > 128 then
    raise exception 'Invalid device ID';
  end if;

  perform pg_advisory_xact_lock(hashtext(normalized_id));

  select id, not notification_created
  into request_id, should_notify
  from public.device_approval_requests
  where device_id = normalized_id
  order by created_at desc
  limit 1
  for update;

  if request_id is null then
    insert into public.device_approval_requests(device_id)
    values(normalized_id)
    returning id into request_id;
    should_notify := true;
  end if;

  if coalesce(should_notify, false) then
    insert into public.notifications(type, title, body, payload)
    values(
      'device_registration_request',
      'Device verification request',
      null,
      jsonb_build_object('device_id', normalized_id)
    );

    update public.device_approval_requests
    set notification_created = true
    where id = request_id;
  end if;

  return request_id;
end;
$$;

revoke execute on function public.submit_device_approval_request(text, text) from public, anon, authenticated;

alter function public.audit_safe_values(jsonb) stable;
