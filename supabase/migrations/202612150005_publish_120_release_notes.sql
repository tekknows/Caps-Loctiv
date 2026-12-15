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
  '1.2.0',
  '2026-12-15',
  'Clearer updates and actionable notifications',
  jsonb_build_array(
    jsonb_build_object(
      'title', 'Ticket Update Alerts',
      'description', 'Notify assigned IT Staff and the administrator when a ticket changes.',
      'icon', 'feature'
    ),
    jsonb_build_object(
      'title', 'Permission Change Alerts',
      'description', 'Give affected IT Staff an informational notification when their system permissions change.',
      'icon', 'settings'
    ),
    jsonb_build_object(
      'title', 'Dashboard Toast Delivery',
      'description', 'Show new notification toasts while the dashboard is active, and refresh promptly when it becomes visible.',
      'icon', 'feature'
    )
  ),
  jsonb_build_array(
    jsonb_build_object(
      'title', 'IT Staff Sign-In',
      'description', 'Fixed permission evaluation errors that could interrupt access after sign-in.',
      'icon', 'fix'
    )
  ),
  jsonb_build_array(
    jsonb_build_object(
      'title', 'Update History',
      'description', 'Published the 1.2.0 release notes in the dashboard update log.',
      'icon', 'dashboard'
    )
  ),
  true
)
on conflict (version) do nothing;
