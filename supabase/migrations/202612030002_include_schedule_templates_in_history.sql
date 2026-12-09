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
  p_offset integer default 0
)
returns jsonb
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
  if not public.is_administrator() then
    raise exception 'Administrator access is required to view audit logs';
  end if;
  if p_date_from is not null and p_date_to is not null and p_date_to < p_date_from then
    raise exception 'End date must be on or after start date';
  end if;
  if p_status is not null and p_status not in ('success', 'failure') then
    raise exception 'Unsupported audit status';
  end if;

  select count(*)
  into total_count
  from public.audit_logs a
  where (
      p_module is null
      or a.module = p_module
      or (p_module = 'Shift Schedule' and a.module = 'Schedule Templates')
    )
    and (p_action is null or a.action = p_action)
    and (p_role is null or a.actor_role = p_role)
    and (p_status is null or a.status = p_status)
    and (p_date_from is null or a.created_at >= (p_date_from::timestamp at time zone 'Asia/Manila'))
    and (p_date_to is null or a.created_at < ((p_date_to + 1)::timestamp at time zone 'Asia/Manila'))
    and (
      search_value = ''
      or position(search_value in lower(concat_ws(' ', a.search_text, a.old_values::text, a.new_values::text))) > 0
    );

  if sort_direction = 'asc' then
    select coalesce(jsonb_agg(to_jsonb(page_row) order by page_row.created_at asc, page_row.id asc), '[]'::jsonb)
    into result_records
    from (
      select a.id, a.actor_profile_id, a.actor_name, a.actor_role, a.action, a.module,
        a.entity_type, a.record_id, a.description, a.old_values, a.new_values, a.ip_address,
        a.status, a.created_at, a.metadata
      from public.audit_logs a
      where (
          p_module is null
          or a.module = p_module
          or (p_module = 'Shift Schedule' and a.module = 'Schedule Templates')
        )
        and (p_action is null or a.action = p_action)
        and (p_role is null or a.actor_role = p_role)
        and (p_status is null or a.status = p_status)
        and (p_date_from is null or a.created_at >= (p_date_from::timestamp at time zone 'Asia/Manila'))
        and (p_date_to is null or a.created_at < ((p_date_to + 1)::timestamp at time zone 'Asia/Manila'))
        and (
          search_value = ''
          or position(search_value in lower(concat_ws(' ', a.search_text, a.old_values::text, a.new_values::text))) > 0
        )
      order by a.created_at asc, a.id asc
      limit page_limit offset page_offset
    ) page_row;
  else
    select coalesce(jsonb_agg(to_jsonb(page_row) order by page_row.created_at desc, page_row.id desc), '[]'::jsonb)
    into result_records
    from (
      select a.id, a.actor_profile_id, a.actor_name, a.actor_role, a.action, a.module,
        a.entity_type, a.record_id, a.description, a.old_values, a.new_values, a.ip_address,
        a.status, a.created_at, a.metadata
      from public.audit_logs a
      where (
          p_module is null
          or a.module = p_module
          or (p_module = 'Shift Schedule' and a.module = 'Schedule Templates')
        )
        and (p_action is null or a.action = p_action)
        and (p_role is null or a.actor_role = p_role)
        and (p_status is null or a.status = p_status)
        and (p_date_from is null or a.created_at >= (p_date_from::timestamp at time zone 'Asia/Manila'))
        and (p_date_to is null or a.created_at < ((p_date_to + 1)::timestamp at time zone 'Asia/Manila'))
        and (
          search_value = ''
          or position(search_value in lower(concat_ws(' ', a.search_text, a.old_values::text, a.new_values::text))) > 0
        )
      order by a.created_at desc, a.id desc
      limit page_limit offset page_offset
    ) page_row;
  end if;

  return jsonb_build_object('total', total_count, 'records', result_records);
end;
$$;

revoke all on function public.search_audit_logs(text, text, text, text, text, date, date, text, integer, integer) from public, anon;
grant execute on function public.search_audit_logs(text, text, text, text, text, date, date, text, integer, integer) to authenticated;
