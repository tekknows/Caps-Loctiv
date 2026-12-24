create or replace function public.describe_system_setting_audit_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  audit_record_id bigint;
  setting_label text;
  tab_name text;
  description_text text;
  days_value text;
  changed_timeout boolean;
  old_setting_value jsonb;
  new_setting_value jsonb;
begin
  if tg_op = 'UPDATE' and old.value is not distinct from new.value then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    old_setting_value := public.audit_safe_values(old.value);
    changed_timeout := old.value->>'timeout_minutes' is distinct from new.value->>'timeout_minutes';
  else
    changed_timeout := new.value ? 'timeout_minutes';
  end if;
  new_setting_value := public.audit_safe_values(new.value);

  tab_name := case
    when new.key in (
      'ticket_retention', 'assignment_history_retention', 'device_assignment_retention',
      'device_registration_request_retention', 'audit_trail_retention'
    ) then 'Retention'
    when new.key = 'schedule_night_policy' then 'Schedule Policy'
    when new.key = 'notification_settings' then 'Notifications'
    when new.key = 'privacy_settings' then 'Privacy & Data'
    when new.key = 'overtime_settings' then 'Overtime'
    when new.key = 'heartbeat_settings' and changed_timeout then 'Overtime'
    else 'General'
  end;

  setting_label := case new.key
    when 'ticket_retention' then 'Closed / Resolved Ticket Retention'
    when 'assignment_history_retention' then 'Assignment History Retention'
    when 'device_assignment_retention' then 'Device Assignment Retention'
    when 'device_registration_request_retention' then 'Device Registration Request Retention'
    when 'audit_trail_retention' then 'Audit Trail Retention'
    when 'idle_detection_threshold' then 'Idle Detection Threshold'
    when 'heartbeat_settings' then 'Device Monitoring Settings'
    when 'system_preferences' then 'System Preferences'
    when 'dashboard_defaults' then 'Dashboard Defaults'
    when 'schedule_night_policy' then 'Night-shift Policy'
    when 'notification_settings' then 'Notification Preferences'
    when 'privacy_settings' then 'Privacy & Browser Settings'
    when 'overtime_settings' then 'Work Session & Overtime Settings'
    else initcap(replace(new.key, '_', ' '))
  end;

  if new.key in (
    'ticket_retention', 'assignment_history_retention', 'device_assignment_retention',
    'device_registration_request_retention', 'audit_trail_retention'
  ) then
    days_value := coalesce(new.value->>'days', '0');
    description_text := format(
      'Updated %s in Settings > %s tab to %s',
      setting_label,
      tab_name,
      case when days_value = '0' then 'disabled (0 days)' else days_value || ' days' end
    );
  elsif new.key = 'idle_detection_threshold' then
    description_text := format(
      'Updated %s in Settings > %s tab to %s minutes',
      setting_label,
      tab_name,
      coalesce(new.value->>'minutes', 'unknown')
    );
  else
    description_text := format('Updated %s in Settings > %s tab', setting_label, tab_name);
  end if;

  select id into audit_record_id
  from public.audit_logs
  where entity_type = 'system_settings'
    and actor_profile_id is not distinct from auth.uid()
    and created_at >= transaction_timestamp()
    and new_values->>'key' = new.key
  order by id desc
  limit 1;

  if audit_record_id is null then
    raise exception 'System setting audit event was not recorded';
  end if;

  update public.audit_logs
  set entity_id = new.key,
      record_id = new.key,
      module = 'Settings',
      location_tab = tab_name,
      description = description_text,
      old_values = old_setting_value,
      new_values = new_setting_value,
      search_text = lower(concat_ws(' ', actor_name, module, tab_name, action,
        description_text, new.key, old_setting_value::text, new_setting_value::text)),
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('setting_key', new.key)
  where id = audit_record_id;

  return new;
end;
$$;

revoke all on function public.describe_system_setting_audit_change() from public, anon, authenticated;

drop trigger if exists describe_idle_threshold_audit_change on public.system_settings;
drop trigger if exists describe_system_setting_audit_change on public.system_settings;
create trigger describe_system_setting_audit_change
  after insert or update of value on public.system_settings
  for each row execute function public.describe_system_setting_audit_change();

update public.audit_logs
set module = 'Settings',
    location_tab = case coalesce(metadata->>'setting_key', new_values->>'key', record_id)
      when 'ticket_retention' then 'Retention'
      when 'assignment_history_retention' then 'Retention'
      when 'device_assignment_retention' then 'Retention'
      when 'device_registration_request_retention' then 'Retention'
      when 'audit_trail_retention' then 'Retention'
      when 'schedule_night_policy' then 'Schedule Policy'
      when 'notification_settings' then 'Notifications'
      when 'privacy_settings' then 'Privacy & Data'
      when 'overtime_settings' then 'Overtime'
      when 'heartbeat_settings' then 'Overtime'
      else 'General'
    end,
    description = case coalesce(metadata->>'setting_key', new_values->>'key', record_id)
      when 'ticket_retention' then format('Updated Closed / Resolved Ticket Retention in Settings > Retention tab to %s', case when coalesce(new_values #>> '{value,days}', new_values->>'days', '0') = '0' then 'disabled (0 days)' else coalesce(new_values #>> '{value,days}', new_values->>'days') || ' days' end)
      when 'assignment_history_retention' then format('Updated Assignment History Retention in Settings > Retention tab to %s', case when coalesce(new_values #>> '{value,days}', new_values->>'days', '0') = '0' then 'disabled (0 days)' else coalesce(new_values #>> '{value,days}', new_values->>'days') || ' days' end)
      when 'device_assignment_retention' then format('Updated Device Assignment Retention in Settings > Retention tab to %s', case when coalesce(new_values #>> '{value,days}', new_values->>'days', '0') = '0' then 'disabled (0 days)' else coalesce(new_values #>> '{value,days}', new_values->>'days') || ' days' end)
      when 'device_registration_request_retention' then format('Updated Device Registration Request Retention in Settings > Retention tab to %s', case when coalesce(new_values #>> '{value,days}', new_values->>'days', '0') = '0' then 'disabled (0 days)' else coalesce(new_values #>> '{value,days}', new_values->>'days') || ' days' end)
      when 'audit_trail_retention' then format('Updated Audit Trail Retention in Settings > Retention tab to %s', case when coalesce(new_values #>> '{value,days}', new_values->>'days', '0') = '0' then 'disabled (0 days)' else coalesce(new_values #>> '{value,days}', new_values->>'days') || ' days' end)
      when 'idle_detection_threshold' then format('Updated Idle Detection Threshold in Settings > General tab to %s minutes', coalesce(new_values->>'threshold_minutes', new_values #>> '{value,minutes}', 'unknown'))
      else format('Updated %s in Settings > %s tab',
        initcap(replace(coalesce(metadata->>'setting_key', new_values->>'key', record_id), '_', ' ')),
        case coalesce(metadata->>'setting_key', new_values->>'key', record_id)
          when 'schedule_night_policy' then 'Schedule Policy'
          when 'notification_settings' then 'Notifications'
          when 'privacy_settings' then 'Privacy & Data'
          when 'overtime_settings' then 'Overtime'
          when 'heartbeat_settings' then 'Overtime'
          else 'General'
        end)
    end
where entity_type = 'system_settings'
  and coalesce(metadata->>'setting_key', new_values->>'key', record_id) in (
    'ticket_retention', 'assignment_history_retention', 'device_assignment_retention',
    'device_registration_request_retention', 'audit_trail_retention',
    'idle_detection_threshold', 'heartbeat_settings', 'system_preferences',
    'dashboard_defaults', 'schedule_night_policy', 'notification_settings',
    'privacy_settings', 'overtime_settings'
  );

update public.audit_logs
set search_text = lower(concat_ws(' ', actor_name, actor_role, module,
  location_tab, action, description, record_id, old_values::text, new_values::text))
where entity_type = 'system_settings'
  and coalesce(metadata->>'setting_key', new_values->>'key', record_id) in (
    'ticket_retention', 'assignment_history_retention', 'device_assignment_retention',
    'device_registration_request_retention', 'audit_trail_retention',
    'idle_detection_threshold', 'heartbeat_settings', 'system_preferences',
    'dashboard_defaults', 'schedule_night_policy', 'notification_settings',
    'privacy_settings', 'overtime_settings'
  );
