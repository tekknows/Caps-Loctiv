-- Restore live administrator/IT Staff dashboard table access.
-- Administrators receive full access through RLS; IT Staff remain constrained by RLS and employee permission overrides.

update public.profiles
set role = 'administrator', is_active = true
where lower(email) = 'admin@loctiv.com';

grant select on table
  public.profiles,
  public.employees,
  public.devices,
  public.device_approval_requests,
  public.employee_device_assignments,
  public.employee_daily_schedule_assignments,
  public.device_platform_history,
  public.schedules,
  public.daily_schedule_rules,
  public.work_sessions,
  public.employee_monitoring_events,
  public.website_templates,
  public.website_template_domains,
  public.website_assignments,
  public.website_usage_logs,
  public.website_block_events,
  public.ticket_categories,
  public.ticket_priorities,
  public.ticket_category_priorities,
  public.tickets,
  public.ticket_messages,
  public.ticket_attachments,
  public.notifications,
  public.user_roles,
  public.role_permissions,
  public.employee_permission_overrides,
  public.system_settings,
  public.audit_logs,
  public.retention_logs,
  public.extension_versions,
  public.heartbeat_logs
  to authenticated;

grant insert, update, delete on table
  public.employees,
  public.devices,
  public.device_approval_requests,
  public.employee_daily_schedule_assignments,
  public.schedules,
  public.daily_schedule_rules,
  public.website_templates,
  public.website_template_domains,
  public.website_assignments,
  public.tickets,
  public.ticket_messages,
  public.ticket_attachments,
  public.notifications,
  public.user_roles,
  public.role_permissions,
  public.employee_permission_overrides,
  public.system_settings,
  public.extension_versions
  to authenticated;
