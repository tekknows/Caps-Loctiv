update public.extension_versions release_row
set extension_features = (
      select coalesce(jsonb_agg(feature), '[]'::jsonb)
      from jsonb_array_elements(coalesce(release_row.extension_features, '[]'::jsonb)) as features(feature)
      where coalesce(feature->>'title', '') not in ('Bulk Delete Audit Details', 'Notification Center')
    ) || jsonb_build_array(
      jsonb_build_object(
        'title', 'Notification Center',
        'description', 'View persistent account and system notifications, mark them as read, and receive alerts while the extension is open or in the background.'
      )
    ),
    extension_improvements = (
      select coalesce(jsonb_agg(improvement), '[]'::jsonb)
      from jsonb_array_elements(coalesce(release_row.extension_improvements, '[]'::jsonb)) as improvements(improvement)
      where coalesce(improvement->>'title', '') <> 'Password Visibility'
    ) || jsonb_build_array(
      jsonb_build_object(
        'title', 'Password Visibility',
        'description', 'Show or hide your password on the employee extension sign-in screen before submitting credentials.'
      )
    )
where release_row.version = (
  select latest.version
  from public.extension_versions latest
  where latest.is_published
  order by latest.release_date desc
  limit 1
);
