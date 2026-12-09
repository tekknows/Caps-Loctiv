alter table public.extension_versions
  add column if not exists title text;

insert into public.extension_versions(
  version,
  release_date,
  title,
  features,
  bug_fixes,
  improvements,
  is_published
)
values(
  '1.1.0',
  '2026-12-09',
  'A clearer, more efficient admin workspace',
  jsonb_build_array(
    jsonb_build_object(
      'title', 'Role Assignments',
      'description', 'Browse user assignments with rows-per-page and pagination controls.',
      'icon', 'assignments'
    ),
    jsonb_build_object(
      'title', 'Employee Search',
      'description', 'Search employee names directly inside searchable dropdown menus.',
      'icon', 'search'
    )
  ),
  '[]'::jsonb,
  jsonb_build_array(
    jsonb_build_object(
      'title', 'Settings Improvements',
      'description', 'Expanded settings layouts, clearer retention guidance, and consistent sliding on/off controls.',
      'icon', 'settings'
    ),
    jsonb_build_object(
      'title', 'Dashboard Layout',
      'description', 'Improved spacing in the Website Usage Trend card.',
      'icon', 'dashboard'
    )
  ),
  true
)
on conflict (version) do nothing;
