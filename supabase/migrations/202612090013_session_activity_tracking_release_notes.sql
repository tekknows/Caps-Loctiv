update public.extension_versions
set features = coalesce(features, '[]'::jsonb) || jsonb_build_array(
  jsonb_build_object(
    'title', 'Session Activity Tracking',
    'description', 'Control whether employee activity is monitored on assigned devices.',
    'icon', 'settings'
  ),
  jsonb_build_object(
    'title', 'Activity Status Updates',
    'description', 'Control whether employee activity status is synchronized at regular intervals.',
    'icon', 'settings'
  )
)
where version = '1.1.0'
  and is_published
  and not coalesce(features, '[]'::jsonb) @> '[{"title":"Session Activity Tracking"}]'::jsonb;
