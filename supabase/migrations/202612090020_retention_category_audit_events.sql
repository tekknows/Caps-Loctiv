create or replace function public.execute_retention()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  result jsonb;
  failure_message text;
  total_removed bigint := 0;
  failed_removed bigint := 0;
  event_status text;
  event_type text;
  event_title text;
  event_description text;
  first_event_id bigint;
  category_event_id bigint;
  category_row record;
  removed_tickets bigint := 0;
  removed_assignments bigint := 0;
  removed_requests bigint := 0;
  removed_audit_logs bigint := 0;
begin
  if auth.uid() is not null and not public.is_administrator() then
    raise exception 'Forbidden';
  end if;

  begin
    result := public.execute_retention_without_notifications();
  exception when others then
    failure_message := sqlerrm;
  end;

  if failure_message is null then
    removed_tickets := coalesce((result->>'tickets')::bigint, 0);
    removed_assignments := coalesce((result->>'assignment_history')::bigint, 0);
    removed_requests := coalesce((result->>'device_registration_requests')::bigint, 0);
    removed_audit_logs := coalesce((result->>'audit_logs')::bigint, 0);
    failed_removed := coalesce((result->>'failed')::bigint, 0);
    total_removed := removed_tickets + removed_assignments + removed_requests + removed_audit_logs;
    if total_removed = 0 and failed_removed = 0 then
      return result || jsonb_build_object('status', 'success');
    end if;
    event_status := case when failed_removed > 0 then 'partial' else 'success' end;
  else
    event_status := 'failure';
  end if;

  event_type := case event_status
    when 'failure' then 'error'
    when 'partial' then 'warning'
    else 'info'
  end;
  event_title := case event_status
    when 'failure' then 'Retention cleanup failed'
    when 'partial' then 'Retention cleanup partially completed'
    else 'Retention cleanup completed'
  end;
  event_description := case event_status
    when 'failure' then 'The automatic retention cleanup failed. Please review the system logs.'
    when 'partial' then format(
      'The system retention cleanup deleted %s records; %s records could not be deleted. Per-category failure counts were not reported.',
      total_removed,
      failed_removed
    )
    else format(
      'The system automatically deleted %s expired records based on the configured retention policy.',
      total_removed
    )
  end;

  for category_row in
    select *
    from (values
      ('tickets', 'Tickets', removed_tickets),
      ('assignment_history', 'Assignment History', removed_assignments),
      ('device_registration_requests', 'Device Registration Requests', removed_requests),
      ('audit_records', 'Audit Records', removed_audit_logs)
    ) as categories(category_key, category_label, deleted_count)
    cross join lateral (
      select case category_key
        when 'tickets' then coalesce(result->'ticket_details', '[]'::jsonb)
        when 'assignment_history' then coalesce(result->'assignment_history_details', '[]'::jsonb)
        when 'device_registration_requests' then coalesce(result->'device_registration_request_details', '[]'::jsonb)
        when 'audit_records' then coalesce(result->'audit_record_details', '[]'::jsonb)
        else '[]'::jsonb
      end as affected_records
    ) record_details
  loop
    insert into public.audit_logs(
      actor_profile_id, actor_role, actor_name, action, entity_type, entity_id,
      module, description, record_id, old_values, new_values, search_text,
      status, metadata
    )
    values(
      null,
      'system',
      'System',
      'RETENTION CLEANUP',
      'retention_category',
      null,
      'System Settings',
      case event_status
        when 'failure' then format(
          'Automatic retention cleanup failed for %s. The category deletion count is unavailable.',
          category_row.category_label
        )
        when 'partial' then format(
          'Retention cleanup for %s deleted %s expired records. The overall cleanup was partial; category-specific failures were not reported.',
          category_row.category_label,
          category_row.deleted_count
        )
        else case
          when category_row.deleted_count > 0 then format(
            'The system automatically deleted %s expired %s records based on the configured retention policy.',
            category_row.deleted_count,
            category_row.category_label
          )
          else format(
            'No expired %s records matched the configured retention policy.',
            category_row.category_label
          )
        end
      end,
      null,
      null,
      jsonb_build_object(
        'retention_cleanup', jsonb_build_object(
          'category', category_row.category_key,
          'category_label', category_row.category_label,
          'successful_deletions', case when failure_message is null then category_row.deleted_count else 0 end,
          'failed_deletions', null,
          'affected_records', case when failure_message is null then category_row.affected_records else '[]'::jsonb end,
          'overall_failed_deletions', failed_removed,
          'failure_reason', case when failure_message is not null
            then 'The automatic retention cleanup failed. Review system logs for details.'
            else null
          end
        )
      ),
      lower(concat_ws(
        ' ',
        'System',
        'system',
        'RETENTION CLEANUP',
        category_row.category_label,
        event_description
      )),
      event_status,
      jsonb_build_object(
        'event_source', 'system',
        'operation_result', event_status,
        'retention_category', category_row.category_key,
        'retention_category_label', category_row.category_label,
        'successful_deletions', case when failure_message is null then category_row.deleted_count else 0 end,
        'failed_deletions', null,
        'affected_records', case when failure_message is null then category_row.affected_records else '[]'::jsonb end,
        'overall_failed_deletions', failed_removed
      )
    )
    returning id into category_event_id;
    if first_event_id is null then
      first_event_id := category_event_id;
    end if;
  end loop;

  insert into public.notifications(
    recipient_profile_id, type, title, body, payload, dedupe_key
  )
  select
    profile.id,
    event_type,
    event_title,
    event_description,
    jsonb_build_object(
      'event_source', 'system',
      'actor_profile_id', null,
      'actor_name', 'System',
      'affected_profile_id', null,
      'module', 'System Settings',
      'audit_event_id', first_event_id,
      'operation_result', event_status,
      'href', '#audit-trail'
    ),
    'retention:' || first_event_id::text || ':' || profile.id::text
  from public.profiles profile
  where profile.role = 'administrator'
    and profile.is_active
  on conflict (dedupe_key) do nothing;

  if failure_message is not null then
    return jsonb_build_object(
      'status', 'failure',
      'error', 'The automatic retention cleanup failed.'
    );
  end if;
  return result || jsonb_build_object('status', event_status);
end;
$$;

revoke execute on function public.execute_retention() from public, anon;
grant execute on function public.execute_retention() to authenticated;
