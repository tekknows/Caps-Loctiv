update public.extension_versions release_row
set extension_features = coalesce(release_row.extension_features, '[]'::jsonb) || jsonb_build_array(
  jsonb_build_object(
    'title', 'Bulk Delete Audit Details',
    'description', 'Administrators can review successful, partial, and failed bulk deletions, including affected records and failure reasons.'
  )
)
where release_row.version = (
  select latest.version
  from public.extension_versions latest
  where latest.is_published
  order by latest.release_date desc
  limit 1
)
and not exists (
  select 1
  from jsonb_array_elements(coalesce(release_row.extension_features, '[]'::jsonb)) feature
  where feature->>'title' = 'Bulk Delete Audit Details'
);
