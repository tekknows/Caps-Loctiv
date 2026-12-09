alter table public.extension_versions
  add column if not exists extension_title text not null default '',
  add column if not exists extension_summary text not null default '',
  add column if not exists extension_features jsonb not null default '[]'::jsonb,
  add column if not exists extension_bug_fixes jsonb not null default '[]'::jsonb,
  add column if not exists extension_improvements jsonb not null default '[]'::jsonb;

update public.extension_versions
set extension_title = 'Employee Extension Highlights',
    extension_summary = 'Employee tools for device status, attendance, and support.',
    extension_features = jsonb_build_array(
      jsonb_build_object(
        'title', 'Employee Home',
        'description', 'Review device connection, attendance, website visits, blocked attempts, and open tickets.'
      ),
      jsonb_build_object(
        'title', 'Work Sessions',
        'description', 'Check your assigned shift and clock in or out from the extension.'
      ),
      jsonb_build_object(
        'title', 'Support Tickets',
        'description', 'Submit issue reports and follow up on employee support tickets.'
      )
    )
where version = '1.1.0'
  and extension_features = '[]'::jsonb;
