alter table public.audit_logs
  drop constraint if exists audit_logs_status_check;

alter table public.audit_logs
  add constraint audit_logs_status_check
  check (status in ('success', 'failure', 'partial'));

create or replace function public.audit_delete_metadata()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  deletion_type text;
  record_label text;
begin
  deletion_type := case
    when new.action in ('DELETE', 'DELETE PERMANENTLY') then 'permanent'
    when new.action = 'ARCHIVE' then 'soft'
    else null
  end;
  if deletion_type is not null then
    new.metadata := coalesce(new.metadata, '{}'::jsonb)
      || jsonb_build_object(
        'deletion_type', deletion_type,
        'operation_result', case when new.status = 'failure' then 'failed' else 'success' end
      );
    if deletion_type = 'permanent' and new.old_values is not null then
      record_label := coalesce(
        nullif(new.old_values->>'full_name', ''),
        nullif(new.old_values->>'name', ''),
        nullif(new.old_values->>'email', ''),
        nullif(new.old_values->>'employee_number', ''),
        nullif(new.old_values->>'asset_id', ''),
        nullif(new.old_values->>'device_id', ''),
        nullif(new.old_values->>'ticket_number', ''),
        nullif(new.old_values->>'title', ''),
        nullif(new.old_values->>'domain', ''),
        nullif(new.old_values->>'template_name', '')
      );
      if record_label is not null and new.description like 'DELETE % (%)' then
        new.description := format('Deleted %s from %s', record_label, coalesce(new.module, 'the system'));
        new.search_text := lower(concat_ws(' ', new.search_text, record_label));
      end if;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.audit_delete_metadata() from public, anon, authenticated;

drop trigger if exists audit_delete_metadata on public.audit_logs;
create trigger audit_delete_metadata
before insert on public.audit_logs
for each row execute function public.audit_delete_metadata();

create or replace function public.record_admin_bulk_delete_event(
  p_module text,
  p_records jsonb,
  p_tab text default null
) returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_id uuid := auth.uid();
  actor_role_value text;
  actor_name_value text;
  location_row record;
  total_selected integer;
  successful_deletions integer;
  failed_deletions integer;
  operation_status text;
  description_value text;
  new_values_value jsonb;
  inserted_id bigint;
begin
  if not public.is_admin() then
    raise exception 'Active administrator or IT staff access is required to record this audit event';
  end if;
  if p_module is null or p_module not in (
    'Authentication', 'Employee Management', 'Device Management', 'Device Assignment',
    'Device Registration', 'Shift Schedule', 'Schedule Templates', 'Website Blocking',
    'Website Blocking Templates', 'Website Verification', 'Employee Requests',
    'Ticket Management', 'System Settings', 'Report Exports',
    'Dashboard', 'Analytics', 'Schedules', 'Assign Employee', 'Employees', 'Devices', 'Laptops',
    'Tickets', 'Audit Trail', 'Settings'
  ) then raise exception 'Unsupported audit module'; end if;
  if p_tab is not null and length(p_tab) > 100 then
    raise exception 'Audit tab name is too long';
  end if;
  if p_records is null or jsonb_typeof(p_records) <> 'array'
    or jsonb_array_length(p_records) = 0 then
    raise exception 'Bulk delete audit requires at least one affected record';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_records) as record_value(value)
    where jsonb_typeof(value) <> 'object'
      or nullif(value->>'record_id', '') is null
      or coalesce(value->>'result', '') not in ('success', 'failed')
  ) then
    raise exception 'Each affected record requires an ID and a success or failed result';
  end if;

  total_selected := jsonb_array_length(p_records);
  select count(*) filter (where value->>'result' = 'success'),
    count(*) filter (where value->>'result' = 'failed')
  into successful_deletions, failed_deletions
  from jsonb_array_elements(p_records) as record_value(value);
  operation_status := case
    when failed_deletions = 0 then 'success'
    when successful_deletions = 0 then 'failure'
    else 'partial'
  end;

  description_value := format(
    'Bulk delete in %s: %s of %s records deleted; %s failed',
    p_module, successful_deletions, total_selected, failed_deletions
  );
  new_values_value := jsonb_build_object(
    'bulk_operation', jsonb_build_object(
      'total_selected', total_selected,
      'successful_deletions', successful_deletions,
      'failed_deletions', failed_deletions,
      'affected_records', public.audit_safe_values(p_records)
    )
  );

  select * into location_row
  from public.resolve_audit_location(
    p_module, p_tab, 'BULK_DELETE', p_module, new_values_value, '{}'::jsonb
  );
  select profile.role::text, coalesce(profile.full_name, profile.email)
  into actor_role_value, actor_name_value
  from public.profiles profile
  where profile.id = actor_id;

  insert into public.audit_logs(
    actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
    module, location_tab, description, record_id, old_values, new_values,
    search_text, ip_address, status, metadata
  ) values (
    actor_id,
    coalesce(actor_role_value, 'administrator'),
    coalesce(actor_name_value, 'Administrator'),
    'BULK_DELETE',
    'bulk_delete',
    null,
    location_row.module,
    location_row.location_tab,
    description_value,
    null,
    null,
    new_values_value,
    lower(concat_ws(
      ' ', actor_name_value, actor_role_value, location_row.module,
      location_row.location_tab, 'BULK_DELETE', description_value,
      new_values_value::text
    )),
    inet_client_addr(),
    operation_status,
    jsonb_build_object(
      'bulk_operation', true,
      'total_selected', total_selected,
      'successful_deletions', successful_deletions,
      'failed_deletions', failed_deletions
    )
  )
  returning id into inserted_id;
  return inserted_id;
end;
$$;

revoke all on function public.record_admin_bulk_delete_event(text, jsonb, text) from public, anon;
grant execute on function public.record_admin_bulk_delete_event(text, jsonb, text) to authenticated;

create or replace function public.search_audit_logs(
  p_search text default null,
  p_module text default null,
  p_action text default null,
  p_role text default null,
  p_status text default null,
  p_date_from date default null,
  p_date_to date default null,
  p_sort text default 'newest',
  p_limit integer default 25,
  p_offset integer default 0,
  p_tab text default null
) returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  search_value text := lower(trim(coalesce(p_search, '')));
  total_count bigint;
  page_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  page_offset integer := greatest(coalesce(p_offset, 0), 0);
  sort_direction text := case when p_sort = 'oldest' then 'asc' else 'desc' end;
  result_records jsonb;
begin
  if not public.is_administrator() then raise exception 'Administrator access is required to view audit logs'; end if;
  if p_date_from is not null and p_date_to is not null and p_date_to < p_date_from then
    raise exception 'End date must be on or after start date';
  end if;
  if p_status is not null and p_status not in ('success', 'failure', 'partial') then
    raise exception 'Unsupported audit status';
  end if;

  select count(*) into total_count
  from public.audit_logs audit
  where (p_module is null or audit.module = p_module)
    and (p_tab is null or audit.location_tab = p_tab)
    and (p_action is null or audit.action = p_action)
    and (p_role is null or audit.actor_role = p_role)
    and (p_status is null or audit.status = p_status)
    and (p_date_from is null or audit.created_at >= (p_date_from::timestamp at time zone 'Asia/Manila'))
    and (p_date_to is null or audit.created_at < ((p_date_to + 1)::timestamp at time zone 'Asia/Manila'))
    and (search_value = '' or position(search_value in lower(concat_ws(
      ' ', audit.search_text, audit.old_values::text, audit.new_values::text,
      audit.module, audit.location_tab
    ))) > 0);

  if sort_direction = 'asc' then
    select coalesce(jsonb_agg(to_jsonb(page_row) order by page_row.created_at asc, page_row.id asc), '[]'::jsonb)
    into result_records
    from (
      select audit.id, audit.actor_profile_id, audit.actor_name, audit.actor_role,
        audit.action, audit.module, audit.location_tab, audit.entity_type,
        audit.record_id, audit.description, audit.old_values, audit.new_values,
        audit.ip_address, audit.status, audit.created_at, audit.metadata
      from public.audit_logs audit
      where (p_module is null or audit.module = p_module)
        and (p_tab is null or audit.location_tab = p_tab)
        and (p_action is null or audit.action = p_action)
        and (p_role is null or audit.actor_role = p_role)
        and (p_status is null or audit.status = p_status)
        and (p_date_from is null or audit.created_at >= (p_date_from::timestamp at time zone 'Asia/Manila'))
        and (p_date_to is null or audit.created_at < ((p_date_to + 1)::timestamp at time zone 'Asia/Manila'))
        and (search_value = '' or position(search_value in lower(concat_ws(
          ' ', audit.search_text, audit.old_values::text, audit.new_values::text,
          audit.module, audit.location_tab
        ))) > 0)
      order by audit.created_at asc, audit.id asc
      limit page_limit offset page_offset
    ) page_row;
  else
    select coalesce(jsonb_agg(to_jsonb(page_row) order by page_row.created_at desc, page_row.id desc), '[]'::jsonb)
    into result_records
    from (
      select audit.id, audit.actor_profile_id, audit.actor_name, audit.actor_role,
        audit.action, audit.module, audit.location_tab, audit.entity_type,
        audit.record_id, audit.description, audit.old_values, audit.new_values,
        audit.ip_address, audit.status, audit.created_at, audit.metadata
      from public.audit_logs audit
      where (p_module is null or audit.module = p_module)
        and (p_tab is null or audit.location_tab = p_tab)
        and (p_action is null or audit.action = p_action)
        and (p_role is null or audit.actor_role = p_role)
        and (p_status is null or audit.status = p_status)
        and (p_date_from is null or audit.created_at >= (p_date_from::timestamp at time zone 'Asia/Manila'))
        and (p_date_to is null or audit.created_at < ((p_date_to + 1)::timestamp at time zone 'Asia/Manila'))
        and (search_value = '' or position(search_value in lower(concat_ws(
          ' ', audit.search_text, audit.old_values::text, audit.new_values::text,
          audit.module, audit.location_tab
        ))) > 0)
      order by audit.created_at desc, audit.id desc
      limit page_limit offset page_offset
    ) page_row;
  end if;

  return jsonb_build_object('total', total_count, 'records', result_records);
end;
$$;

revoke all on function public.search_audit_logs(text, text, text, text, text, date, date, text, integer, integer, text) from public, anon;
grant execute on function public.search_audit_logs(text, text, text, text, text, date, date, text, integer, integer, text) to authenticated;
