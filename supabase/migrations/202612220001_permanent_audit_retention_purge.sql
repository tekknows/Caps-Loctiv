alter function public.execute_retention_without_notifications()
  rename to execute_retention_without_notifications_impl;

revoke all on function public.execute_retention_without_notifications_impl()
  from public, anon, authenticated;

create or replace function public.execute_retention_without_notifications()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cleanup_result jsonb;
  audit_details jsonb := '[]'::jsonb;
begin
  cleanup_result := public.execute_retention_without_notifications_impl();

  if jsonb_typeof(cleanup_result->'audit_record_details') = 'array' then
    audit_details := coalesce(cleanup_result->'audit_record_details', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(
    value || jsonb_build_object(
      'deletion_type', 'permanent',
      'operation_result', 'success'
    )
  ), '[]'::jsonb)
  into audit_details
  from jsonb_array_elements(audit_details) value;

  cleanup_result := cleanup_result
    || jsonb_build_object('audit_record_details', audit_details);

  if jsonb_typeof(cleanup_result->'retention_cleanup') = 'object' then
    cleanup_result := cleanup_result
      || jsonb_build_object(
        'retention_cleanup',
        cleanup_result->'retention_cleanup'
          || jsonb_build_object('deletion_type', 'permanent')
      );
  end if;

  return cleanup_result;
end;
$$;

revoke execute on function public.execute_retention_without_notifications() from public, anon;
grant execute on function public.execute_retention_without_notifications() to authenticated;
