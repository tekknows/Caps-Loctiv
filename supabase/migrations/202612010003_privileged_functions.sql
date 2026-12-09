create or replace function public.normalized_domain(input_domain text)
returns text language plpgsql immutable as $$
declare
  result text;
begin
  result := lower(trim(input_domain));
  result := regexp_replace(result, '^https?://', '');
  result := regexp_replace(result, '^www\.', '');
  result := split_part(result, '/', 1);
  result := regexp_replace(result, ':\d+$', '');
  if result = '' then raise exception 'Domain is required'; end if;
  if length(result) > 253 then raise exception 'Domain is too long'; end if;
  return result;
end;
$$;

create or replace function public.submit_device_approval_request(
  p_device_id text,
  p_idempotency_key text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  normalized_id text;
  request_id uuid;
  should_notify boolean;
begin
  normalized_id := trim(p_device_id);
  if normalized_id = '' or length(normalized_id) > 128 then
    raise exception 'Invalid device ID';
  end if;

  select not notification_created
  into should_notify
  from public.device_approval_requests
  where device_id = normalized_id;

  insert into public.device_approval_requests(device_id)
  values(normalized_id)
  on conflict(device_id) do update set id = public.device_approval_requests.id
  returning id into request_id;

  if coalesce(should_notify, true) then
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

revoke execute on function public.submit_device_approval_request(text, text) from public;
grant execute on function public.submit_device_approval_request(text, text) to anon, authenticated;

create or replace function public.approve_device(
  p_device_id uuid,
  p_extension_device_id text
) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Forbidden'; end if;
  if trim(p_extension_device_id) = '' then raise exception 'Invalid device ID'; end if;

  update public.devices
  set device_id = trim(p_extension_device_id),
      authorization_status = 'approved',
      verified_at = now(),
      verified_by = auth.uid(),
      updated_at = now()
  where id = p_device_id;

  update public.device_approval_requests
  set status = 'approved',
      resolved_at = now()
  where device_id = trim(p_extension_device_id);

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id)
  values(auth.uid(), 'device.approved', 'device', p_device_id::text);
end;
$$;

revoke execute on function public.approve_device(uuid, text) from public;
grant execute on function public.approve_device(uuid, text) to authenticated;

create or replace function public.assign_employee_device(
  p_employee_id uuid,
  p_device_id uuid
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  assignment_id uuid;
begin
  if not public.is_admin() then raise exception 'Forbidden'; end if;
  if not exists (
    select 1 from public.devices
    where id = p_device_id and authorization_status = 'approved'
  ) then raise exception 'Device is not approved'; end if;

  if exists (
    select 1 from public.employee_device_assignments
    where status = 'active'
      and (employee_id = p_employee_id or device_id = p_device_id)
  ) then raise exception 'Employee or device already has an active assignment'; end if;

  insert into public.employee_device_assignments(
    employee_id, device_id, assigned_by
  ) values(p_employee_id, p_device_id, auth.uid())
  returning id into assignment_id;

  insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id)
  values(auth.uid(), 'device.assigned', 'assignment', assignment_id::text);

  return assignment_id;
end;
$$;

revoke execute on function public.assign_employee_device(uuid, uuid) from public;
grant execute on function public.assign_employee_device(uuid, uuid) to authenticated;
