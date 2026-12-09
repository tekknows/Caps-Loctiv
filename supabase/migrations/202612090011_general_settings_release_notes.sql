update public.extension_versions
set features = coalesce(features, '[]'::jsonb) || jsonb_build_array(
      jsonb_build_object(
        'title', 'System Preferences and Dashboard Defaults',
        'description', 'Configure supported date and time formats, system time zone, default landing page, table page size, and dashboard usage range.',
        'icon', 'dashboard'
      ),
      jsonb_build_object(
        'title', 'Unified General Settings Save',
        'description', 'Save idle detection, Auto Sync, and supported preferences together, with unsaved-change protection.',
        'icon', 'settings'
      )
    ),
    improvements = coalesce(improvements, '[]'::jsonb) || jsonb_build_array(
      jsonb_build_object(
        'title', 'Settings Theme Consistency',
        'description', 'General Settings cards use the existing light and dark theme palette without decorative icon backgrounds.',
        'icon', 'settings'
      )
    )
where version = '1.1.0'
  and is_published
  and not coalesce(features, '[]'::jsonb) @> '[{"title":"System Preferences and Dashboard Defaults"}]'::jsonb;
