create or replace function public.correct_retention_category_audit_status()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  cleanup_details jsonb;
  affected_records jsonb;
  successful_count bigint := 0;
  failed_count bigint := 0;
  category_name text;
  next_status text;
begin
  if new.action <> 'RETENTION CLEANUP'
    or new.entity_type <> 'retention_category' then
    return new;
  end if;

  cleanup_details := coalesce(new.new_values->'retention_cleanup', '{}'::jsonb);
  affected_records := case
    when jsonb_typeof(cleanup_details->'affected_records') = 'array'
      then cleanup_details->'affected_records'
    else '[]'::jsonb
  end;
  if new.status = 'failure' and jsonb_array_length(affected_records) = 0 then
    return new;
  end if;
  category_name := coalesce(
    nullif(cleanup_details->>'category_label', ''),
    nullif(new.metadata->>'retention_category_label', ''),
    'retention category'
  );

  select
    count(*) filter (where item->>'result' = 'success'),
    count(*) filter (where item->>'result' = 'failed')
  into successful_count, failed_count
  from jsonb_array_elements(affected_records) as records(item);

  if jsonb_array_length(affected_records) = 0 then
    successful_count := coalesce((cleanup_details->>'successful_deletions')::bigint, 0);
  end if;

  next_status := case
    when failed_count > 0 and successful_count > 0 then 'partial'
    when failed_count > 0 then 'failure'
    else 'success'
  end;

  new.status := next_status;
  new.new_values := jsonb_set(
    coalesce(new.new_values, '{}'::jsonb),
    '{retention_cleanup}',
    cleanup_details || jsonb_build_object(
      'successful_deletions', successful_count,
      'failed_deletions', failed_count,
      'operation_status', next_status
    ),
    true
  );
  new.metadata := coalesce(new.metadata, '{}'::jsonb) || jsonb_build_object(
    'operation_result', next_status,
    'successful_deletions', successful_count,
    'failed_deletions', failed_count
  );

  new.description := case next_status
    when 'partial' then format(
      'Retention cleanup for %s deleted %s records; %s records in this category could not be deleted.',
      category_name,
      successful_count,
      failed_count
    )
    when 'failure' then format(
      'Retention cleanup failed for %s. %s records could not be deleted.',
      category_name,
      failed_count
    )
    else format(
      'The system automatically deleted %s expired %s records based on the configured retention policy.',
      successful_count,
      category_name
    )
  end;

  new.search_text := lower(concat_ws(
    ' ',
    new.search_text,
    new.actor_name,
    new.actor_role,
    new.module,
    new.action,
    category_name,
    new.description
  ));
  return new;
end;
$$;

revoke all on function public.correct_retention_category_audit_status() from public, anon, authenticated;

drop trigger if exists correct_retention_category_audit_status on public.audit_logs;
create trigger correct_retention_category_audit_status
before insert or update of action, entity_type, status, new_values, metadata
on public.audit_logs
for each row
execute function public.correct_retention_category_audit_status();
