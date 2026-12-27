const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const requiredFiles = [
  "package.json",
  "README.md",
  "login.html",
  "privacy.html",
  "terms.html",
  "admin/assets/css/base.css",
  "admin/assets/css/storage-consent.css",
  "admin/layout.html",
  "admin/assets/js/page-bootstrap.js",
  "admin/assets/js/navigation.js",
  "admin/assets/js/storage-consent.js",
  "admin/assets/js/supabase-client.js",
  "extension/manifest.json",
  "extension/background.js",
  "extension/config.js",
  "extension/demo-admin-bridge.js",
  "extension/popup.html",
  "extension/popup.js",
  "extension/legal-content.js",
  "extension/legal-page.js",
  "extension/privacy.html",
  "extension/terms.html",
  "extension/styles/legal.css",
  "shared/constants/brand.json",
  "admin/assets/images/loctiv-logo.png",
  "admin/assets/images/login-background.gif",
  "admin/assets/images/login-background-light.gif",
  "shared/utilities/create-login-background.js",
  "shared/utilities/test-storage-consent.js",
  "shared/utilities/test-extension-demo-access.js",
  "extension/assets/loctiv-logo.png",
  "dashboard.html",
  "analytics.html",
  "schedule.html",
  "website-blocking.html",
  "website-assignment.html",
  "employee.html",
  "device.html",
  "ticket.html",
  "audit-trail.html",
  "settings.html",
  "admin/assets/css/app.css",
  "admin/assets/js/app.js",
  "admin/assets/js/activity-log.js",
  "supabase/config.toml",
  "supabase/functions/device-auth/index.ts",
  "supabase/functions/delete-user/index.ts",
  "supabase/functions/create-employee/index.ts",
  "supabase/functions/update-account-email/index.ts",
  "supabase/migrations/202612010001_initial_schema.sql",
  "supabase/migrations/202612010002_rls.sql",
  "supabase/migrations/202612010003_privileged_functions.sql",
  "supabase/migrations/202612010004_backend_workflows.sql",
  "supabase/migrations/202612010005_retention_storage.sql",
  "supabase/migrations/202612010006_session_and_policy.sql",
  "supabase/migrations/202612010007_role_authorization_hardening.sql",
  "supabase/migrations/202612120007_secure_administrator_promotion_attempts.sql",
  "supabase/migrations/202612030001_align_clock_in_with_daily_schedule_assignments.sql",
  "supabase/migrations/202612030002_include_schedule_templates_in_history.sql",
  "supabase/migrations/202612070001_device_registration_lifecycle.sql",
  "supabase/migrations/202612080001_employee_device_authentication.sql",
  "supabase/migrations/202612080002_registration_code_entropy.sql",
  "supabase/migrations/202612080003_assignment_bound_device_reregistration.sql",
  "supabase/migrations/202612080004_archive_available_devices.sql",
  "supabase/migrations/202612080005_device_lifecycle_hardening.sql",
  "supabase/migrations/202612080006_laptop_lifecycle_permissions.sql",
  "supabase/migrations/202612080007_audit_laptop_lifecycle_actions.sql",
  "supabase/migrations/202612080008_use_delete_action_for_permanent_laptop_deletion.sql",
  "supabase/migrations/202612080009_audit_module_tab_locations.sql",
  "supabase/migrations/202612080010_ticket_category_priority_management.sql",
  "supabase/migrations/202612080011_sequential_ticket_numbers.sql",
  "supabase/migrations/202612080012_prevent_replies_to_closed_tickets.sql",
  "supabase/migrations/202612080013_authorized_ticket_replies.sql",
  "supabase/migrations/202612080014_ticket_category_priorities.sql",
  "supabase/migrations/202612080015_ticket_attachment_constraints.sql",
  "supabase/migrations/202612080016_ticket_category_default_priorities.sql",
  "supabase/migrations/202612080017_ticket_priority_integrity.sql",
  "supabase/migrations/202612090001_idle_detection_and_monitoring.sql",
  "supabase/migrations/202612090002_audit_assignment_access_revocation.sql",
  "supabase/migrations/202612090006_it_staff_permission_targets.sql",
  "supabase/migrations/202612090007_publish_admin_update_announcement.sql",
  "supabase/migrations/202612090008_employee_permission_tab_keys.sql",
  "supabase/migrations/202612090009_extension_release_notes.sql",
  "supabase/migrations/202612090010_employee_monitoring_auto_sync.sql",
  "supabase/migrations/202612090011_general_settings_release_notes.sql",
  "supabase/migrations/202612090012_employee_session_activity_tracking.sql",
  "supabase/migrations/202612090013_session_activity_tracking_release_notes.sql",
  "supabase/migrations/202612090014_audit_assignment_retention_deletions.sql",
  "supabase/migrations/202612090015_device_registration_request_retention.sql",
  "supabase/migrations/202612090016_grouped_delete_audit_events.sql",
  "supabase/migrations/202612090017_unified_notifications.sql",
  "supabase/migrations/202612090018_bulk_delete_extension_release_notes.sql",
  "supabase/migrations/202612090019_employee_extension_release_notes.sql",
  "supabase/migrations/202612090020_retention_category_audit_events.sql",
  "supabase/migrations/202612090021_retention_deleted_record_details.sql",
  "supabase/migrations/202612090022_correct_retention_category_status.sql",
  "supabase/migrations/202612090023_retention_category_module_tabs.sql",
  "supabase/migrations/202612120006_permanent_employee_deletion.sql",
  "supabase/migrations/202612120009_enforce_individual_staff_permissions.sql",
  "supabase/migrations/202612130003_grant_employee_verification_reads_to_service_role.sql",
  "supabase/migrations/202612130004_report_extension_role_ineligibility.sql",
  "supabase/migrations/202612150001_enable_it_staff_extension_access.sql",
  "supabase/migrations/202612150002_extension_demo_access.sql",
  "supabase/migrations/202612150003_fix_it_staff_permission_variable_ambiguity.sql",
  "supabase/migrations/202612150004_ticket_assignment_notifications.sql",
  "supabase/migrations/202612150005_publish_120_release_notes.sql",
  "supabase/migrations/202612150006_employee_self_profile_permission.sql",
  "supabase/migrations/202612170002_fix_assignment_termination_uuid_comparison.sql",
  "supabase/migrations/202612170003_fix_audit_notification_uuid_regex.sql",
  "supabase/migrations/202612170004_allow_password_confirmed_role_promotion.sql",
  "supabase/migrations/202612170005_align_live_schedule_and_website_demo_conditions.sql",
  "supabase/migrations/202612170006_sync_website_assignment_with_shift_schedule.sql",
  "supabase/migrations/202612170007_use_daily_shift_as_live_policy_source.sql",
  "supabase/migrations/202612170008_backfill_active_website_assignment_schedule.sql",
  "supabase/migrations/202612180003_employee_ticket_priority_choices.sql",
  "supabase/migrations/202612180004_clocked_in_website_policy.sql",
  "supabase/migrations/202612180005_attribute_device_audit_to_employee.sql",
  "supabase/migrations/202612180006_employee_ticket_categories_read.sql",
  "supabase/migrations/202612180007_employee_ticket_categories_stable_read.sql",
  "supabase/migrations/202612180008_employee_ticket_priorities_read.sql",
  "supabase/migrations/202612180009_record_active_website_duration.sql",
  "supabase/migrations/202612190002_suppress_extension_telemetry_audit.sql",
  "supabase/migrations/202612190003_protect_primary_admin_role.sql",
  "supabase/migrations/202612190004_admin_dashboard_audit_only.sql",
  "supabase/migrations/202612190005_own_profile_permission_global.sql",
  "supabase/migrations/202612190006_global_own_profile_access_control.sql",
  "supabase/migrations/202612190008_employee_directory_role_edit_rules.sql",
  "supabase/migrations/202612200001_new_ticket_notifications.sql",
  "supabase/migrations/202612200002_bulk_employee_permission_overrides.sql",
  "supabase/migrations/202612160001_sync_profile_email_after_auth_email_change.sql",
  "supabase/migrations/202612160002_own_profile_permission_independence.sql",
  "supabase/migrations/202612160003_reconcile_profile_email_with_auth.sql",
  "supabase/migrations/202612170001_secure_role_promotion_audit.sql",
  "admin/assets/js/config.js",
  "shared/utilities/package-extension.js",
  "docs/deployment-preparation.md",
  "vercel.json",
  "shared/validation/domain.js",
  "shared/validation/device.js"
];

const missing = requiredFiles.filter((file) =>
  !fs.existsSync(path.join(root, file))
);

if (missing.length) {
  console.error("Missing foundation files:");
  for (const file of missing) console.error(`- ${file}`);
  process.exit(1);
}

const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "extension/manifest.json"), "utf8")
);
const packageJson = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8")
);

if (manifest.manifest_version !== 3) {
  console.error("Extension manifest must use Manifest V3.");
  process.exit(1);
}

if (manifest.version !== "1.2.6" || packageJson.version !== manifest.version) {
  console.error("Project package and extension versions must both be 1.2.6.");
  process.exit(1);
}

JSON.parse(
  fs.readFileSync(path.join(root, "shared/constants/brand.json"), "utf8")
);

const authorizationMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612010007_role_authorization_hardening.sql"),
  "utf8"
);
const authorizationChecks = [
  ["self-service profile role updates are removed", /drop policy if exists "profiles own or admin"/i],
  ["profile updates require administrator role", /create policy "profiles update administrator only"[\s\S]*?for update using \(public\.is_administrator\(\)\)/i],
  ["work-session writes are removed from direct RLS access", /drop policy if exists "sessions own insert"[\s\S]*?create policy "sessions read self or administrator"/i],
  ["usage recording requires an authorized active session", /No authorized active work session/],
  ["device approval is administrator-only", /create or replace function public\.approve_device[\s\S]*?if not public\.is_administrator\(\) then/i],
  ["device rejection is implemented", /create or replace function public\.reject_device/i]
];
const failedAuthorizationChecks = authorizationChecks
  .filter(([, pattern]) => !pattern.test(authorizationMigration))
  .map(([description]) => description);

if (failedAuthorizationChecks.length) {
  console.error("Authorization migration checks failed:");
  for (const check of failedAuthorizationChecks) console.error(`- ${check}`);
  process.exit(1);
}

const clockInMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612030001_align_clock_in_with_daily_schedule_assignments.sql"),
  "utf8"
);
const clockInChecks = [
  ["clock-in resolves the employee's dated schedule assignment", /from public\.employee_daily_schedule_assignments assignment[\s\S]*?assignment\.employee_id = employee_record/i],
  ["clock-in stores the resolved schedule in the work session", /employee_id, device_id, schedule_id, status, clock_in_at, last_heartbeat_at[\s\S]*?employee_record, device_record, schedule_record/i],
  ["legacy schedules remain available when no daily assignments exist", /if has_daily_assignments then[\s\S]*?else[\s\S]*?where s\.employee_id = employee_record/i]
];
const failedClockInChecks = clockInChecks
  .filter(([, pattern]) => !pattern.test(clockInMigration))
  .map(([description]) => description);

if (failedClockInChecks.length) {
  console.error("Clock-in relationship checks failed:");
  for (const check of failedClockInChecks) console.error(`- ${check}`);
  process.exit(1);
}

const scheduleHistoryMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612030002_include_schedule_templates_in_history.sql"),
  "utf8"
);
const scheduleHistoryChecks = [
  ["schedule history includes reusable schedule template audit records", /p_module = 'Shift Schedule' and a\.module = 'Schedule Templates'/i],
  ["template audit records remain searchable with module and date filters", /p_date_from[\s\S]*?p_date_to[\s\S]*?search_value/i]
];
const failedScheduleHistoryChecks = scheduleHistoryChecks
  .filter(([, pattern]) => !pattern.test(scheduleHistoryMigration))
  .map(([description]) => description);

if (failedScheduleHistoryChecks.length) {
  console.error("Schedule history migration checks failed:");
  for (const check of failedScheduleHistoryChecks) console.error(`- ${check}`);
  process.exit(1);
}

const deviceRegistrationMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612070001_device_registration_lifecycle.sql"),
  "utf8"
);
const deviceAuthenticationMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080001_employee_device_authentication.sql"),
  "utf8"
);
const registrationCodeEntropyMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080002_registration_code_entropy.sql"),
  "utf8"
);
const assignmentRegistrationMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080003_assignment_bound_device_reregistration.sql"),
  "utf8"
);
const deviceArchiveMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080004_archive_available_devices.sql"),
  "utf8"
);
const deviceLifecycleMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080005_device_lifecycle_hardening.sql"),
  "utf8"
);
const laptopLifecyclePermissionsMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080006_laptop_lifecycle_permissions.sql"),
  "utf8"
);
const laptopLifecycleAuditMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080007_audit_laptop_lifecycle_actions.sql"),
  "utf8"
);
const laptopDeleteAuditLabelMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080008_use_delete_action_for_permanent_laptop_deletion.sql"),
  "utf8"
);
const deviceLifecycleFunction = (name) => {
  const start = deviceLifecycleMigration.indexOf(`create or replace function public.${name}(`);
  if (start < 0) return "";
  const end = deviceLifecycleMigration.indexOf("\n$$;", start);
  return deviceLifecycleMigration.slice(start, end < 0 ? undefined : end);
};
const laptopLifecyclePermissionFunction = (name) => {
  const start = laptopLifecyclePermissionsMigration.indexOf(`create or replace function public.${name}(`);
  if (start < 0) return "";
  const end = laptopLifecyclePermissionsMigration.indexOf("\n$$;", start);
  return laptopLifecyclePermissionsMigration.slice(start, end < 0 ? undefined : end);
};
const deviceRegistrationChecks = [
  ["registration codes have a unique database constraint", /registration_code text unique/i],
  ["registration codes contain 256 bits of server-generated entropy", /gen_random_bytes\(32\)/i.test(deviceAuthenticationMigration) && /new\.registration_code := 'REG-'[\s\S]*gen_random_bytes\(32\)/i.test(registrationCodeEntropyMigration)],
  ["future registration inserts receive a server-generated code", /before insert on public\.device_approval_requests[\s\S]*execute function public\.generate_device_registration_code\(\)/i.test(registrationCodeEntropyMigration)],
  ["device credentials are stored as a server-side digest", /digest\(decode\(p_device_credential, 'base64'\), 'sha256'\)/i],
  ["pending registrations have no expiration field", !/expires_at|expired/i.test(deviceRegistrationMigration)],
  ["approval requires administrator verification and an available laptop", /approve_device_registration_request[\s\S]*?if not public\.is_administrator\(\)[\s\S]*?request_row\.verified_at is null[\s\S]*?availability = 'available'/i],
  ["termination ends assignments and revokes device credentials", /status = 'ended', ended_at = now\(\)[\s\S]*?authorization_status = 'revoked', device_credential_hash = null[\s\S]*?status = 'terminated'/i],
  ["device login validation checks the current employee assignment", /validate_registered_device[\s\S]*?a\.status = 'active'[\s\S]*?device_credential_hash = credential_digest[\s\S]*?assigned_employee is distinct from employee_record/i],
  ["employee clock and usage operations require the device credential", /create or replace function public\.clock_in\([\s\S]*?validate_registered_device\(p_device_id, p_device_credential\)[\s\S]*?create or replace function public\.record_usage\([\s\S]*?validate_registered_device\(p_device_id, p_device_credential\)/i],
  ["registration requests are bound to an assignment with one open request at a time", /assignment_id uuid references public\.employee_device_assignments\(id\)[\s\S]*?create unique index device_registration_open_assignment_idx[\s\S]*?on public\.device_approval_requests\(assignment_id\)[\s\S]*?status in \('generated', 'pending_verification'\)/i.test(assignmentRegistrationMigration)],
  ["termination revokes credentials and registration approval for only the ended assignment", /create or replace function public\.terminate_employee_device_assignment[\s\S]*?status = 'ended', ended_at = now\(\)[\s\S]*?authorization_status = 'revoked'[\s\S]*?device_credential_hash = null[\s\S]*?set status = 'terminated'[\s\S]*?assignment_id = p_assignment_id[\s\S]*?delete from auth\.sessions/i.test(assignmentRegistrationMigration)],
  ["terminated access tokens stay revoked after the employee is assigned again", /create table if not exists public\.revoked_employee_sessions[\s\S]*?session_id text primary key[\s\S]*?employee_session_is_valid[\s\S]*?revoked\.session_id = auth\.jwt\(\)->>'session_id'[\s\S]*?insert into public\.revoked_employee_sessions[\s\S]*?delete from auth\.sessions/i.test(assignmentRegistrationMigration) && /and public\.employee_session_is_valid\(\)/i.test(assignmentRegistrationMigration)],
  ["registration ID generation and submission are separate authenticated RPCs", /create or replace function public\.prepare_employee_device_registration[\s\S]*?status,[\s\S]*?'generated'[\s\S]*?create or replace function public\.submit_employee_device_registration[\s\S]*?status = 'pending_verification'/i.test(assignmentRegistrationMigration)],
  ["approval revalidates the current assignment ID", /create or replace function public\.approve_employee_device_registration_request[\s\S]*?where id = request_row\.assignment_id[\s\S]*?device_id = request_row\.device_record_id[\s\S]*?status = 'active'/i.test(assignmentRegistrationMigration)],
  ["reassign RPC is removed after migration", /drop function if exists public\.reassign_employee_laptop\(uuid, uuid\)/i.test(assignmentRegistrationMigration)]
];
const failedDeviceRegistrationChecks = deviceRegistrationChecks
  .filter(([, check]) => check instanceof RegExp ? !check.test(deviceRegistrationMigration) : !check)
  .map(([description]) => description);

if (failedDeviceRegistrationChecks.length) {
  console.error("Device registration workflow checks failed:");
  for (const check of failedDeviceRegistrationChecks) console.error(`- ${check}`);
  process.exit(1);
}

const adminApplication = fs.readFileSync(path.join(root, "admin/assets/js/app.js"), "utf8");
const adminStyles = fs.readFileSync(path.join(root, "admin/assets/css/app.css"), "utf8");
const adminLayout = fs.readFileSync(path.join(root, "admin/layout.html"), "utf8");
const adminPageBootstrap = fs.readFileSync(path.join(root, "admin/assets/js/page-bootstrap.js"), "utf8");
const adminDashboard = [
  fs.readFileSync(path.join(root, "dashboard.html"), "utf8"),
  adminLayout,
  adminPageBootstrap
].join("\n");
const adminNavigation = fs.readFileSync(path.join(root, "admin/assets/js/navigation.js"), "utf8");
const adminPageRoutes = [
  ["dashboard.html", "dashboard", "dashboard"],
  ["analytics.html", "analytics", "analytics"],
  ["schedule.html", "schedules", "schedules"],
  ["website-blocking.html", "blocking", "blocking"],
  ["website-assignment.html", "assign-device", "assign-device"],
  ["employee.html", "employees", "employees"],
  ["device.html", "devices", "devices"],
  ["ticket.html", "tickets", "tickets"],
  ["audit-trail.html", "audit-trail", "audit-trail"],
  ["settings.html", "settings", "settings"]
];
const failedAdminPageChecks = adminPageRoutes.flatMap(([file, route, navigationKey]) => {
  const page = fs.readFileSync(path.join(root, file), "utf8");
  const checks = [
    [`${file} declares its module route`, new RegExp(`<body data-route="${route}">`).test(page)],
    [`${file} loads shared styles and page bootstrap`, page.includes("/admin/assets/css/app.css") && page.includes("/admin/assets/js/page-bootstrap.js")],
    [`${file} delegates common UI and scripts to the reusable layout`, page.includes("id=\"admin-layout-root\"") && !page.includes("id=\"main-navigation\"") && !page.includes("supabase-client.js")]
  ];
  if (!adminNavigation.includes(`${navigationKey}: "/${file}"`)
    && !adminNavigation.includes(`${JSON.stringify(navigationKey)}: "/${file}"`)) {
    checks.push([`${file} is mapped to its route`, false]);
  }
  return checks.filter(([, passed]) => !passed).map(([description]) => description);
});
if (!adminApplication.includes("window.LOCTIV_NAVIGATION.hrefForRoute(key)")
  || !adminApplication.includes("document.body.dataset.route")
  || !["id=\"main-navigation\"", "id=\"notification-button\"", "id=\"theme-toggle\"", "id=\"sign-out\""].every((id) => adminLayout.includes(id))
  || (adminPageBootstrap.match(/supabase-client\.js/g) || []).length !== 1
  || !adminPageBootstrap.includes("/admin/layout.html")
  || !adminPageBootstrap.includes("/admin/assets/js/navigation.js")
  || !adminPageBootstrap.includes("/admin/assets/js/app.js")) {
  failedAdminPageChecks.push("page routes use the common layout, navigation, and single shared app runtime");
}
if (failedAdminPageChecks.length) {
  console.error("Admin multi-page checks failed:");
  for (const check of failedAdminPageChecks) console.error(`- ${check}`);
  process.exit(1);
}
const loginApplication = fs.readFileSync(path.join(root, "admin/assets/js/login.js"), "utf8");
const loginPage = fs.readFileSync(path.join(root, "login.html"), "utf8");
const activityLog = fs.readFileSync(path.join(root, "admin/assets/js/activity-log.js"), "utf8");
const supabaseClient = fs.readFileSync(path.join(root, "admin/assets/js/supabase-client.js"), "utf8");
const individualPermissionMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612090006_it_staff_permission_targets.sql"),
  "utf8"
);
const individualPermissionTabMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612090008_employee_permission_tab_keys.sql"),
  "utf8"
);
const bulkEmployeePermissionMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612200002_bulk_employee_permission_overrides.sql"),
  "utf8"
);
const updateAnnouncementMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612090007_publish_admin_update_announcement.sql"),
  "utf8"
);
const generalSettingsReleaseMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612090011_general_settings_release_notes.sql"),
  "utf8"
);
const employeeSessionActivityTrackingMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612090012_employee_session_activity_tracking.sql"),
  "utf8"
);
const sessionActivityTrackingReleaseMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612090013_session_activity_tracking_release_notes.sql"),
  "utf8"
);
const registrationDialogSource = adminApplication.slice(
  adminApplication.indexOf('id="device-registration-detail-dialog"'),
  adminApplication.indexOf("function deviceAssignmentsView")
);
const registrationDialogFooter = registrationDialogSource.match(/<footer>([\s\S]*?)<\/footer>/)?.[1] || "";
const tablePaginationStart = adminApplication.indexOf("function createTablePagination");
const tablePaginationEnd = adminApplication.indexOf("\n  function ", tablePaginationStart + 10);
const tablePaginationSource = adminApplication.slice(tablePaginationStart, tablePaginationEnd);
const auditLocationMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080009_audit_module_tab_locations.sql"),
  "utf8"
);
const ticketConfigurationMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080010_ticket_category_priority_management.sql"),
  "utf8"
);
const sequentialTicketNumberMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080011_sequential_ticket_numbers.sql"),
  "utf8"
);
const closedTicketReplyMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080012_prevent_replies_to_closed_tickets.sql"),
  "utf8"
);
const authorizedTicketRepliesMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080013_authorized_ticket_replies.sql"),
  "utf8"
);
const ticketCategoryPrioritiesMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080014_ticket_category_priorities.sql"),
  "utf8"
);
const ticketAttachmentConstraintsMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080015_ticket_attachment_constraints.sql"),
  "utf8"
);
const ticketCategoryDefaultPrioritiesMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080016_ticket_category_default_priorities.sql"),
  "utf8"
);
const employeeTicketPriorityChoicesMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612180003_employee_ticket_priority_choices.sql"),
  "utf8"
);
const clockedInWebsitePolicyMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612180004_clocked_in_website_policy.sql"),
  "utf8"
);
const deviceAuditAttributionMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612180005_attribute_device_audit_to_employee.sql"),
  "utf8"
);
const extensionAuditNoiseMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612190002_suppress_extension_telemetry_audit.sql"),
  "utf8"
);
const protectedPrimaryAdminRoleMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612190003_protect_primary_admin_role.sql"),
  "utf8"
);
const adminDashboardAuditMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612190004_admin_dashboard_audit_only.sql"),
  "utf8"
);
const ownProfilePermissionGlobalMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612190005_own_profile_permission_global.sql"),
  "utf8"
);
const ownProfileAccessControlMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612190006_global_own_profile_access_control.sql"),
  "utf8"
);
const employeeTicketCategoriesReadMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612180006_employee_ticket_categories_read.sql"),
  "utf8"
);
const ticketPriorityIntegrityMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612080017_ticket_priority_integrity.sql"),
  "utf8"
);
const newTicketNotificationsMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612200001_new_ticket_notifications.sql"),
  "utf8"
);
const idleDetectionMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612090001_idle_detection_and_monitoring.sql"),
  "utf8"
);
const employeeMonitoringAutoSyncMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612090010_employee_monitoring_auto_sync.sql"),
  "utf8"
);
const ticketExtensionBackground = fs.readFileSync(path.join(root, "extension/background.js"), "utf8");
const ticketExtensionPopup = fs.readFileSync(path.join(root, "extension/popup.js"), "utf8");
const ticketExtensionPopupHtml = fs.readFileSync(path.join(root, "extension/popup.html"), "utf8");
const ticketExtensionPopupStyles = fs.readFileSync(path.join(root, "extension/styles/popup.css"), "utf8");
const ticketExtensionDemoSeed = ticketExtensionBackground.slice(
  ticketExtensionBackground.indexOf("function demoTicketSeed"),
  ticketExtensionBackground.indexOf("async function getDemoTickets")
);
const ticketOperationsViewSource = adminApplication.slice(
  adminApplication.indexOf("function ticketOperationsView"),
  adminApplication.indexOf("const ticketConfigurationPermissionDefinitions")
);
const ticketOperationsInitializerSource = adminApplication.slice(
  adminApplication.indexOf("function initializeTicketOperations"),
  adminApplication.indexOf("function configurationView")
);
const ticketDemoSeedSource = adminApplication.slice(
  adminApplication.indexOf("function demoAdminTicketSeed"),
  adminApplication.indexOf("async function initializeTicketDetails")
);
const auditLocationChecks = [
  ["sidebar navigation labels the laptop inventory module as Devices", /\["devices", "Devices"/.test(adminApplication)],
  ["audit Module options use sidebar navigation without a separate Device Registration Requests option", adminApplication.includes('const modules = navigation.filter(([key]) => key !== "dashboard")') && !adminApplication.includes('["device-registration-requests", "Device Registration Requests"]') && !adminApplication.includes("selectedModule === \"Device Registration Requests\"") && adminApplication.includes("const route = navigation.find")],
  ["audit search filters on the selected Module and Tab and resets Tab when Module changes", /p_module: controls\.module\.value \|\| null,[\s\S]*?p_tab: controls\.tab\.value \|\| null/.test(adminApplication) && /controls\.module\.addEventListener\("change", \(\) => \{\s*refreshAuditTabs\(\);/.test(adminApplication)],
  ["audit table displays Tab beneath Module while exports keep separate Module and Tab fields", /<th>Module<\/th><th>Action<\/th>/.test(adminApplication) && /class="audit-module-cell"><span>[\s\S]*?class="audit-module-tab"/.test(adminApplication) && !/<th>Tab<\/th>/.test(adminApplication) && /\["module", "Module"\][\s\S]*?\["location_tab", "Tab"\]/.test(adminApplication) && !/\["location", "Location"\]/.test(adminApplication)],
  ["audit Module search uses Devices while preserving legacy Laptops values", /when 'Laptops' then 'Devices'/.test(auditLocationMigration) && /when 'devices' then 'Devices'/.test(auditLocationMigration) && /'Devices', 'Laptops'/.test(auditLocationMigration)],
  ["extension login telemetry is excluded from audit while real device mutations remain auditable", /new\.action = 'device\.login_verified'[\s\S]*?return null/.test(extensionAuditNoiseMigration) && /new\.entity_type = 'devices'[\s\S]*?new\.action = 'UPDATE'/.test(extensionAuditNoiseMigration) && /old_values\s*-\s*'last_verified_at'\s*-\s*'updated_at'[\s\S]*?new_values\s*-\s*'last_verified_at'\s*-\s*'updated_at'/.test(extensionAuditNoiseMigration) && /before insert on public\.audit_logs[\s\S]*?execute function public\.suppress_extension_activity_audit\(\)/i.test(extensionAuditNoiseMigration) && /return new;/.test(extensionAuditNoiseMigration)],
  ["Audit Trail removes employee/extension events and keeps admin-dashboard audit activity", /function isExtensionAuditEntry\(record\)[\s\S]*?actorRole === "employee"[\s\S]*?device\.login_verified[\s\S]*?device\.registration_submitted/.test(activityLog) && /if \(isExtensionAuditEntry\(item\)\) return false/.test(activityLog) && /new\.actor_role[\s\S]*?employee/.test(adminDashboardAuditMigration) && /new\.action[\s\S]*?device\.registration_submitted/.test(adminDashboardAuditMigration) && /before insert on public\.audit_logs[\s\S]*?execute function public\.suppress_extension_activity_audit\(\)/i.test(adminDashboardAuditMigration) && /delete from public\.audit_logs audit[\s\S]*?profile\.role::text = 'employee'/.test(adminDashboardAuditMigration) && /return new;/.test(adminDashboardAuditMigration)],
  ["audit search field has a leading search icon and export button uses the shared Export Logs style", /class="filter-field audit-search-field"[\s\S]*?class="audit-search-input-wrap"><svg[\s\S]*?id="audit-search"/.test(adminApplication) && /id="audit-export-xlsx" class="button secondary-button export-logs-button"[\s\S]*?<svg class="button-icon"[\s\S]*?<\/svg>Export Logs/.test(adminApplication)],
  ["audit search icon and Export Logs button receive matching control styling", /\.audit-search-input-wrap\s*\{[^}]*display:\s*flex/.test(adminStyles) && /\.audit-export-actions \.export-logs-button\s*\{[^}]*min-height:\s*38px/.test(adminStyles)],
  ["audit filter search field remains medium width and begins at the left of the filter grid", /\.audit-filters\s*\{[^}]*grid-template-columns:\s*minmax\(240px,\s*1\.35fr\)/.test(adminStyles) && /\.audit-search-field\s*\{\s*grid-column:\s*span 2/.test(adminStyles)]
];
const failedAuditLocationChecks = auditLocationChecks
  .filter(([, passed]) => !passed)
  .map(([description]) => description);

if (failedAuditLocationChecks.length) {
  console.error("Audit location checks failed:");
  for (const check of failedAuditLocationChecks) console.error(`- ${check}`);
  process.exit(1);
}

const rolePromotionFunction = fs.readFileSync(
  path.join(root, "supabase/functions/role-promotion/index.ts"),
  "utf8"
);
const profileIdentityChecks = [
  ["shared profile header uses the authenticated username or profile name instead of email or a static System Admin label", /const profileName = isLiveMode\s*\?\s*liveMetadata\.username \|\| liveProfile\?\.full_name \|\|/.test(adminApplication) && /<strong>Loading account\.\.\.<\/strong>[\s\S]*?<small>Loading\.\.\.<\/small>/.test(adminLayout) && !/<strong>System Admin<\/strong>/.test(adminLayout)],
  ["profile current and new password fields have independently delegated accessible visibility toggles", /name="currentPassword" type="password"[\s\S]*?data-profile-password-toggle="currentPassword"/.test(adminApplication) && /name="newPassword" type="password"[\s\S]*?data-profile-password-toggle="newPassword"/.test(adminApplication) && /document\.addEventListener\("click", \(event\) => \{[\s\S]*?event\.target\.closest\("\[data-profile-password-toggle\]"\)[\s\S]*?input\.type = reveal \? "text" : "password"/.test(adminApplication) && /\.profile-password-toggle\[aria-pressed="true"\] \.profile-password-eye-closed\s*\{\s*display:\s*block;/.test(adminStyles) && /app\.js\?v=20261228-profile-password-visibility/.test(adminPageBootstrap)],
  ["profile password reuse is explained inline without a blocking alert, and module pages hide the LOCTIV loading text and refresh the bootstrap script", /newPassword === currentPassword[\s\S]*?Choose a new password that is different from your current password/.test(adminApplication) && /profile-password-message[\s\S]*?setPasswordMessage\("Choose a new password that is different from your current password\."\)/.test(adminApplication) && adminPageRoutes.every(([file]) => {
    const page = fs.readFileSync(path.join(root, file), "utf8");
    return !page.includes("Loading LOCTIV Admin")
      && page.includes("page-bootstrap.js?v=20261228-profile-password-visibility");
  })]
];
const failedProfileIdentityChecks = profileIdentityChecks
  .filter(([, passed]) => !passed)
  .map(([description]) => description);

if (failedProfileIdentityChecks.length) {
  console.error("Profile identity checks failed:");
  for (const check of failedProfileIdentityChecks) console.error(`- ${check}`);
  process.exit(1);
}

const protectedPrimaryAdminRoleChecks = [
  ["the Tiano2/admin@loctiv.com role row is read-only in the UI and protected by the Edge Function and database", /const isProtectedRoleAssignmentProfile = \(profile\) => \([\s\S]*?admin@loctiv\.com[\s\S]*?tiano2/.test(adminApplication) && /if \(isProtectedRoleAssignmentProfile\(profile\)\) \{[\s\S]*?role is protected/.test(adminApplication) && /protectedProfile \|\| currentAccount[\s\S]*?role-assignment-select/.test(adminApplication) && /currentAccount \|\| protectedProfile \|\| !roleAssignmentManage[\s\S]*?role-assignment-select/.test(adminApplication) && /role-access-readonly">Protected account<\/span>/.test(adminApplication) && /String\(target\.email \|\| ""\)\.trim\(\)\.toLowerCase\(\) === "admin@loctiv\.com"[\s\S]*?String\(target\.full_name \|\| ""\)\.trim\(\)\.toLowerCase\(\) === "tiano2"/.test(rolePromotionFunction) && /old\.id = 'f1459adc-f78c-48d3-9df7-0685933ca31d'::uuid[\s\S]*?lower\(btrim\(old\.email\)\) = 'admin@loctiv\.com'[\s\S]*?lower\(btrim\(old\.full_name\)\) = 'tiano2'/.test(protectedPrimaryAdminRoleMigration) && /before update of role on public\.profiles[\s\S]*?execute function public\.protect_primary_administrator_role\(\)/i.test(protectedPrimaryAdminRoleMigration)]
];
const failedProtectedPrimaryAdminRoleChecks = protectedPrimaryAdminRoleChecks
  .filter(([, passed]) => !passed)
  .map(([description]) => description);

if (failedProtectedPrimaryAdminRoleChecks.length) {
  console.error("Protected administrator role checks failed:");
  for (const check of failedProtectedPrimaryAdminRoleChecks) console.error(`- ${check}`);
  process.exit(1);
}

const ticketConfigurationChecks = [
  ["Tickets module exposes Open Tickets, Ticket Records, Categories, and Priority as top-level tabs", /tickets:\s*\[\s*\["open", "Open Tickets"[\s\S]*?\["all", "Ticket Records"[\s\S]*?\["categories", "Categories"[\s\S]*?\["priorities", "Priority"/.test(adminApplication) && /key === "tickets" && id === "categories" \? ticketConfigurationView\(\)/.test(adminApplication) && !/role="tablist" aria-label="Ticket configuration"/.test(adminApplication) && /if \(key === "tickets"\)[\s\S]*?initializeTicketConfiguration\(\)/.test(adminApplication)],
  ["Ticket Records and configuration headings use the requested labels", /showOpen \? "Open Tickets" : "Ticket Records"/.test(adminApplication) && /<h2>Ticket Categories<\/h2>/.test(adminApplication) && /<h2>Priority Types<\/h2>/.test(adminApplication)],
  ["Ticket configuration remains under Tickets and category role permissions remain available", !/\["ticket-management",\s*"Ticket Management"/.test(adminApplication) && !/key === "settings" && id === "ticket-management"/.test(adminApplication) && /key === "tickets" && id === "categories" \? ticketConfigurationView\(\)/.test(adminApplication) && ["tickets.categories.view", "tickets.categories.create", "tickets.categories.edit", "tickets.categories.deactivate"].every((key) => adminApplication.includes(key))],
  ["Ticket operations provide search, status/category/priority/date filters, details, editing, and assignment", ["data-ticket-search", "data-ticket-status", "data-ticket-category-filter", "data-ticket-priority-filter", "data-ticket-date-from", "data-ticket-date-to"].every((selector) => ticketOperationsViewSource.includes(selector)) && ["data-ticket-view", 'LOCTIV_SUPABASE.update("tickets"', "assigned_to: values.assigned_to"].every((selector) => ticketOperationsInitializerSource.includes(selector)) && /const form = document\.querySelector\("\[data-ticket-form\]"\)/.test(ticketOperationsInitializerSource) && /const dialog = document\.querySelector\("\[data-ticket-dialog\]"\)/.test(ticketOperationsInitializerSource)],
  ["Ticket filters combine From and To into a persistent, validated date-range picker using system palette colors", /<details class="ticket-date-range-field">[\s\S]*?Date Range[\s\S]*?<svg viewBox="0 0 24 24"[\s\S]*?data-ticket-date-range-label[\s\S]*?Start Date \(From\)[\s\S]*?data-ticket-date-from[\s\S]*?End Date \(To\)[\s\S]*?data-ticket-date-to[\s\S]*?data-ticket-date-clear/.test(ticketOperationsViewSource) && /const from = dateFromFilter\.value;[\s\S]*?const to = dateToFilter\.value;[\s\S]*?if \(from && to && from > to\) return \[\];/.test(ticketOperationsInitializerSource) && /dateFromFilter\.setCustomValidity\(invalid \? "Start date cannot be later than end date\."/i.test(ticketOperationsInitializerSource) && /dateRangePicker\.open = false/.test(ticketOperationsInitializerSource) && /data-ticket-date-from/.test(ticketOperationsInitializerSource) && /data-ticket-date-to/.test(ticketOperationsInitializerSource) && /\.ticket-date-range-field\s*\{[^}]*position:\s*relative/.test(adminStyles) && /\.ticket-date-range-popover\s*\{[^}]*position:\s*absolute/.test(adminStyles) && /\.ticket-date-range-trigger\s*\{[^}]*background:\s*var\(--card\)/.test(adminStyles) && /\.ticket-date-range-inputs input\s*\{[^}]*background:\s*var\(--card\)[^}]*color:\s*var\(--text\)/.test(adminStyles) && /\.ticket-date-range-inputs input:focus\s*\{[^}]*border-color:\s*var\(--primary\)/.test(adminStyles)],
  ["Ticket filter labels are visually hidden but remain accessible", /<span class="sr-only">Search<\/span>[\s\S]*?data-ticket-search/.test(ticketOperationsViewSource) && /<span class="sr-only">Status<\/span>[\s\S]*?data-ticket-status/.test(ticketOperationsViewSource) && /<span class="sr-only">Category<\/span>[\s\S]*?data-ticket-category-filter/.test(ticketOperationsViewSource) && /<span class="sr-only">Priority<\/span>[\s\S]*?data-ticket-priority-filter/.test(ticketOperationsViewSource) && /ticket-date-range-label sr-only">Date Range/.test(ticketOperationsViewSource)],
  ["Ticket table and detail status badges use distinct colors for each status", /ticket-status-pill is-\$\{escapeHtml\(String\(item\.status \|\| "open"\)\.replaceAll\("_", "-"\)\)\}/.test(ticketOperationsInitializerSource) && ["open", "in-progress", "waiting", "resolved", "closed"].every((status) => new RegExp(`\\.ticket-config-status\\.ticket-status-pill\\.is-${status}`).test(adminStyles))],
  ["New ticket badges use the dashboard's red open-ticket accent in admin and extension views", /\.ticket-status-open\s*\{\s*--ticket-status-color:\s*#EF4444/.test(adminStyles) && /\[data-theme="dark"\]\s+\.ticket-config-status\.ticket-status-pill\.is-open\s*\{[^}]*#ef4444[^}]*#f87171/.test(adminStyles) && /\[data-theme="light"\]\s+\.ticket-config-status\.ticket-status-pill\.is-open\s*\{[^}]*#ef4444[^}]*#dc2626/.test(adminStyles) && /ticket\.status \|\| "open"\)\.toLowerCase\(\) === "open"[\s\S]*?status\.classList\.add\("is-open"\)/.test(ticketExtensionPopup) && /\.ticket-list-status\.is-open\s*\{[^}]*#ef4444[^}]*#dc2626/.test(ticketExtensionPopupStyles)],
  ["Ticket open status is labeled New in filters, forms, lists, details, and overview while retaining its open value", (adminApplication.match(/<option value="open">New<\/option>/g) || []).length === 3 && /item\.status === "open" \? "New"/.test(ticketOperationsInitializerSource) && /ticket\.status === "open"\s*\? "New"/.test(ticketOperationsInitializerSource) && /\["New", "open"\]/.test(adminApplication)],
  ["Assigned IT Staff can be changed only by users with the tickets.assign permission", /<select class="ticket-management-assignee" name="assigned_to" data-ticket-management-assignee>/.test(ticketOperationsViewSource) && /rpc\("has_system_permission",\s*\{\s*p_permission:\s*"tickets\.assign"/.test(ticketOperationsInitializerSource) && /assigneeSelect\.disabled = !canAssign/.test(ticketOperationsInitializerSource) && /if \(canAssign\) changes\.assigned_to = selectedAssignee \|\| null/.test(ticketOperationsInitializerSource) && /\.ticket-management-assignee\s*\{[^}]*min-height:\s*42px[^}]*background:\s*var\(--card\)/.test(adminStyles)],
  ["Ticket IDs navigate to the Ticket page using the database ID and Back restores the selected ticket tab and filters", /href="\/ticket\.html#tickets\?ticketId=\$\{encodeURIComponent\(item\.id\)\}"/.test(ticketOperationsInitializerSource) && /data-ticket-detail-page/.test(ticketOperationsViewSource) && /location\.hash = "tickets"/.test(ticketOperationsInitializerSource) && /loctiv-ticket-scope/.test(adminApplication) && /loctiv-ticket-filters-\$\{scope\}/.test(ticketOperationsInitializerSource) && /new URLSearchParams\(routeQuery\)\.get\("ticketId"\)/.test(adminApplication)],
  ["Ticket details render only as a standalone page, not as hidden content alongside the ticket list", /innerHTML = key === "tickets" && ticketId\s*\?\s*ticketDetailsPageView\(\)\s*:/.test(adminApplication) && !/class="ticket-operations panel"/.test(ticketOperationsViewSource) && !/\$\{key === "tickets" \? ticketDetailsPageView\(\) : ""\}/.test(adminApplication) && /\.ticket-details-page\[hidden\]\s*\{\s*display:\s*none;\s*\}/.test(adminStyles)],
  ["Ticket detail page shows employee/device and ticket information with conversation-focused responsive layout", ["Employee Information", "Assigned Laptop", "Device Registration Status", "Ticket Information", "Ticket Management", "Conversation", "Date Created", "Last Updated"].every((label) => ticketOperationsViewSource.includes(label)) && /grid-template-columns:\s*minmax\(270px,\s*\.82fr\)\s+minmax\(0,\s*1\.65fr\)/.test(adminStyles) && /@media \(max-width: 760px\)[\s\S]*?\.ticket-detail-layout\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\)/.test(adminStyles)],
  ["Ticket details record the assigned staff member and open tickets move to In Progress when authorized staff open them", /data-ticket-info-assigned/.test(ticketOperationsViewSource) && /setText\("\[data-ticket-info-assigned\]", ticket\.assignedName \|\| ticket\.assigned_name \|\| "Unassigned"\)/.test(ticketOperationsInitializerSource) && /if \(canManage && ticket\.status === "open"\)[\s\S]*?status: "eq\.open"[\s\S]*?\{ status: "in_progress" \}/.test(ticketOperationsInitializerSource) && /if \(isLocalAdministratorDemo\(\) && demoTicket\.status === "open"\)[\s\S]*?demoTicket\.status = "in_progress"/.test(ticketOperationsInitializerSource)],
  ["Ticket pagination has a visible table outline and horizontal separators between rows", /createTablePagination\(body, "ticket", 9\)/.test(ticketOperationsInitializerSource) && /pagination\.setRows\(filtered\.map/.test(ticketOperationsInitializerSource) && /\[10,\s*25,\s*50\]/.test(tablePaginationSource) && /pageSize = selectedPageSize;[\s\S]*?render\(\);/.test(tablePaginationSource) && !/ticket\.category_id === category\.id/.test(tablePaginationSource) && /\.ticket-operations-table-wrap\s*\{[^}]*border:\s*1px solid var\(--border\);[^}]*border-radius:\s*9px/.test(adminStyles) && /\.ticket-operations-table th,\s*\.ticket-operations-table td\s*\{[^}]*border:\s*0/.test(adminStyles) && /\.ticket-operations-table tbody td\s*\{\s*border-bottom:\s*1px solid var\(--border\)/.test(adminStyles) && /\.ticket-operations-table tbody tr:last-child td\s*\{\s*border-bottom:\s*0/.test(adminStyles) && /\.ticket-reply-attachment-control label,\s*\.ticket-reply-composer-footer > button\s*\{[^}]*display:\s*inline-flex/.test(adminStyles) && /\.ticket-reply-attachment-control label\s*\{[^}]*border:\s*1px solid var\(--border\)/.test(adminStyles)],
  ["Ticket gear menu shows only status-appropriate actions, gates changes by permission, and uses active categories", /const actionItems = canManage/.test(ticketOperationsInitializerSource) && /aria-label="Manage Ticket"/.test(ticketOperationsInitializerSource) && /const closed = \["resolved", "closed"\]/.test(ticketOperationsInitializerSource) && /data-ticket-action="change-category"/.test(ticketOperationsInitializerSource) && /closed \? "reopen" : "close"/.test(ticketOperationsInitializerSource) && /is_active: "eq\.true"/.test(ticketOperationsInitializerSource) && /category_name_snapshot: category\.name/.test(ticketOperationsInitializerSource) && /showAppConfirm\([\s\S]*?Reopen \$\{ticket\.ticket_number\} as New/.test(ticketOperationsInitializerSource)],
  ["Successful ticket reopen actions show a toast from both the ticket list and details page", /if \(action === "reopen"\)\s*\{\s*showActionFeedback\(`Ticket \$\{ticket\.ticket_number\} reopened as New\.`\)/.test(ticketOperationsInitializerSource) && /const isReopening = \["resolved", "closed"\][\s\S]*?values\.get\("status"\) === "open"[\s\S]*?if \(isReopening\) showActionFeedback/.test(adminApplication)],
  ["Terminating an employee device assignment records a searchable REVOKE audit row with employee and device context", /'REVOKE'[\s\S]*?'assignment'[\s\S]*?'Device Assignment'[\s\S]*?employee_number[\s\S]*?device_record_id[\s\S]*?asset_id/.test(fs.readFileSync(path.join(root, "supabase/migrations/202612090002_audit_assignment_access_revocation.sql"), "utf8")) && /recordDemoAction\("REVOKE"[\s\S]*?assignment_status: "ended"[\s\S]*?device_authorization_status: "revoked"[\s\S]*?employee_name/.test(adminApplication)],
  ["Ticket action gear reuses the existing device-inventory gear icon and button dimensions", ticketOperationsInitializerSource.includes('viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 8.25a3.75 3.75 0 1 0 0 7.5') && /\.ticket-actions-trigger\s*\{[^}]*width:\s*34px;[^}]*height:\s*34px;[^}]*border:\s*1px solid var\(--border\)/.test(adminStyles)],
  ["Ticket category and status updates modify existing ticket rows and rely on the existing audit trigger", /LOCTIV_SUPABASE\.update\([\s\S]*?"tickets"[\s\S]*?id: `eq\.\$\{ticket\.id\}`[\s\S]*?changes/.test(ticketOperationsInitializerSource) && /recordDemoAction\("UPDATE", description, "Ticket Management"/.test(ticketOperationsInitializerSource) && /'tickets'/.test(fs.readFileSync(path.join(root, "supabase/migrations/202612010010_audit_trail.sql"), "utf8"))],
  ["Ticket category-priority mappings and ticket-level priority choices remain preserved", /data-category-priorities/.test(adminApplication) && /save_ticket_category_priorities/.test(adminApplication) && /categoryPriorityMap/.test(ticketOperationsInitializerSource) && /ticket\.priorityOptions = priorityRows\.filter\(\(item\) =>\s*item\.is_active && categoryPriorityIds\.includes\(item\.id\)/.test(adminApplication) && /selected priority is not available for this ticket category/.test(ticketCategoryPrioritiesMigration) && /create table if not exists public\.ticket_category_priorities/.test(ticketCategoryPrioritiesMigration) && !/drop table.*ticket_category_priorities/i.test(ticketCategoryDefaultPrioritiesMigration)],
  ["Categories configure available priorities, employees can choose mapped priorities, and ticket records retain the selected priority", /name="default_priority_id" data-category-default-priority/.test(adminApplication) && /save_ticket_category_with_default/.test(adminApplication) && /default_priority_id,created_at/.test(adminApplication) && /available_priority_ids/.test(ticketExtensionPopup) && /priority_id: selectedPriority\?\.id \|\| ""/.test(ticketExtensionPopup) && /The selected priority is not available for this ticket category/.test(employeeTicketPriorityChoicesMigration) && !/public\.current_employee_id\(\)/.test(employeeTicketPriorityChoicesMigration) && /category\.default_priority_id/.test(ticketCategoryDefaultPrioritiesMigration) && /module, location_tab, description[\s\S]*?'Tickets', 'Ticket Categories'/.test(ticketCategoryDefaultPrioritiesMigration)],
  ["Change Category modal shows the ticket ID and subject, disables unchanged saves, and preserves a valid category priority", /<h2>Change Category<\/h2>[\s\S]*?data-ticket-category-subtitle/.test(ticketOperationsViewSource) && /Save Changes<\/button>/.test(ticketOperationsViewSource) && /Ticket ID: \$\{ticket\.ticket_number\} · \$\{ticket\.subject\}/.test(ticketOperationsInitializerSource) && /categorySaveButton\.disabled = !ticket \|\| ticket\.category_id === categorySelect\.value \|\| available\.length === 0/.test(ticketOperationsInitializerSource) && /categoryPriorityMap\.get\(category\.id\)/.test(ticketOperationsInitializerSource) && /old_values: oldValues,[\s\S]*?new_values: newValues/.test(ticketOperationsInitializerSource)],
  ["Employee ticket form matches the compact attachment reference and supports multi-file upload with a 5 MB client limit", /class="report-upload-heading"[^>]*><strong>Attachments<\/strong><span>Optional/.test(ticketExtensionPopupHtml) && /Drag and drop your files here/.test(ticketExtensionPopupHtml) && /Up to 5 MB per file/.test(ticketExtensionPopupHtml) && /id="issue-attachment"[^>]*multiple/.test(ticketExtensionPopupHtml) && /Browse Files/.test(ticketExtensionPopupHtml) && /<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7\.5 18\.5/.test(ticketExtensionPopupHtml) && /ticketAttachmentLimit = 5 \* 1024 \* 1024/.test(ticketExtensionPopup) && /dragEvent === "drop"/.test(ticketExtensionPopup) && /selectedReportFiles\.splice\(index, 1\)/.test(ticketExtensionPopup) && /request\.upload\.addEventListener\("progress"/.test(ticketExtensionPopup) && /reportAttachmentMimeTypes = \["image\/jpeg", "image\/png", "application\/pdf"\]/.test(ticketExtensionPopup) && /file\.size > ticketAttachmentLimit/.test(ticketExtensionPopup) && /\.report-upload-progress/.test(ticketExtensionPopupStyles) && /ticket-reply-attachment-picker svg/.test(ticketExtensionPopupStyles)],
  ["Local admin demo seeds persistent ticket categories and priority settings", ["demo-category-account", "demo-category-extension", "demo-category-website", "demo-category-hardware", "demo-category-other"].every((id) => adminApplication.includes(`id: "${id}"`)) && /loctiv-demo-ticket-categories/.test(adminApplication) && /loctiv-demo-ticket-category-priorities/.test(adminApplication) && /Categories loaded\./.test(adminApplication) && /if \(isLocalAdministratorDemo\(\)\) \{[\s\S]*?if \(kind === "category"\)[\s\S]*?\$\{kind === "category" \? "Category" : "Priority"\} deactivated\./.test(adminApplication)],
  ["Ticket attachment metadata and private Storage enforce server-side size and MIME limits", /Attachments must be a supported image or PDF no larger than 10 MB/.test(ticketExtensionBackground) && /expectedPathPrefix/.test(ticketExtensionBackground) && /file_size_limit = excluded\.file_size_limit/.test(fs.readFileSync(path.join(root, "supabase/migrations/202612010005_retention_storage.sql"), "utf8")) && /allowed_mime_types = excluded\.allowed_mime_types/.test(fs.readFileSync(path.join(root, "supabase/migrations/202612010005_retention_storage.sql"), "utf8")) && /file_size between 0 and 10485760/.test(ticketAttachmentConstraintsMigration) && /mime_type in \('image\/jpeg', 'image\/png', 'image\/webp', 'application\/pdf'\)/.test(ticketAttachmentConstraintsMigration)],
  ["Ticket conversation loads messages and private attachments chronologically and auto-refreshes without claiming an unestablished realtime connection", /query\("ticket_messages"[\s\S]*?order: "created_at\.asc"/.test(ticketOperationsInitializerSource) && /query\("ticket_attachments"[\s\S]*?order: "created_at\.asc"/.test(ticketOperationsInitializerSource) && /createStorageSignedUrl\("ticket-attachments"/.test(ticketOperationsInitializerSource) && /loctivTicketRefreshInterval[\s\S]*?10000/.test(ticketOperationsInitializerSource) && /Updates automatically/.test(ticketOperationsViewSource)],
  ["Ticket detail management updates status, priority, and authorized assignments without changing the requester", /employee_id:\s*`eq\.\$\{previousEmployeeId\}`/.test(ticketOperationsInitializerSource) && /const changes = \{\s*status: values\.get\("status"\),\s*priority_id: values\.get\("priority_id"\)\s*\};\s*if \(canAssign\) changes\.assigned_to = selectedAssignee \|\| null;/.test(ticketOperationsInitializerSource) && !/employee_id:\s*values\.get/.test(ticketOperationsInitializerSource)],
  ["Admin replies and attachment access are restricted to users with ticket-management permission", /has_ticket_operations_permission\(\)\s*and author_profile_id = auth\.uid\(\)/.test(authorizedTicketRepliesMigration) && /has_ticket_operations_permission\(\)\s*and uploaded_by = auth\.uid\(\)/.test(authorizedTicketRepliesMigration) && /ticket attachments owner or authorized staff read/.test(authorizedTicketRepliesMigration) && /ticket attachments authorized staff delete/.test(authorizedTicketRepliesMigration)],
  ["Admin and employee ticket views use the existing private attachment table and signed storage URLs", /createStorageSignedUrl/.test(fs.readFileSync(path.join(root, "admin/assets/js/supabase-client.js"), "utf8")) && /getTicketAttachmentSignedUrl/.test(ticketExtensionBackground) && /attachments: attachmentsWithUrls/.test(ticketExtensionBackground) && /ticket\.attachments/.test(fs.readFileSync(path.join(root, "extension/popup.js"), "utf8"))],
  ["Employee directory captures, displays, and searches phone numbers", adminApplication.includes('id="employee-edit-phone"') && /<th scope="col">Phone<\/th>/.test(adminApplication) && /phone: phoneInput\.value\.trim\(\)/.test(adminApplication) && /employee\.phone/.test(adminApplication)],
  ["Admin and employee extension use matching demo ticket records, category/priority IDs, timestamps, and messages", ["TKT-000001", "TKT-000002", "Extension is not syncing", "Unable to access work account", "The extension status has not refreshed since signing in.", "Please help me verify my account access.", "demo-category-extension", "demo-category-account", "demo-priority-medium", "demo-priority-high", "Browser Extension Issue", "Account and Login", "in_progress", "2026-12-08T05:30:00.000Z", "2026-12-07T08:15:00.000Z"].every((value) => ticketDemoSeedSource.includes(value) && ticketExtensionDemoSeed.includes(value)) && /messages:\s*\[\]/.test(ticketDemoSeedSource) && /messages:\s*\[\]/.test(ticketExtensionDemoSeed) && ["demo-priority-low", "demo-priority-medium", "demo-priority-high", "demo-priority-urgent"].every((id) => ticketExtensionBackground.includes(`id: "${id}"`)) && /\|\|\s*demoAdminTicketSeed\(\)\.find\(\(ticket\)\s*=>\s*ticket\.id === ticketId\)/.test(ticketOperationsInitializerSource) && /message\.body !== ticket\.description/.test(ticketExtensionBackground) && /legacy-cleanup-v3/.test(ticketExtensionBackground)],
  ["Extension demo categories and priorities mirror dashboard IDs, labels, descriptions, colors, and ordering", ["Sign-in, password, and employee account access.", "Extension installation, syncing, or functionality.", "#22C55E", "#3B82F6", "#F59E0B", "#EF4444", "display_order: 1", "display_order: 2", "display_order: 3", "display_order: 4"].every((value) => ticketExtensionBackground.includes(value) && adminApplication.includes(value)) && ["demo-category-account", "demo-category-extension", "demo-category-website", "demo-category-hardware", "demo-category-other"].every((id) => ticketExtensionBackground.includes(`id: "${id}"`) && adminApplication.includes(`id: "${id}"`))],
  ["Live tickets receive sequential identifiers and both clients display them", /ticket_number bigint/.test(sequentialTicketNumberMigration) && /nextval\('public\.ticket_number_seq'\)/.test(sequentialTicketNumberMigration) && /tickets_ticket_number_uidx/.test(sequentialTicketNumberMigration) && /id,ticket_number,employee_id/.test(adminApplication) && /select: "id,ticket_number,subject/.test(ticketExtensionBackground) && /String\(ticket\.ticket_number\)\.padStart\(6, "0"\)/.test(ticketExtensionBackground)],
  ["Admin and IT staff can reply to active tickets and closed/resolved tickets reject replies", ticketOperationsInitializerSource.includes('form.querySelector("[data-ticket-reply-send]")') && ticketOperationsInitializerSource.includes('insert("ticket_messages"') && /create policy "ticket messages admin staff manage"[\s\S]*?for all using \(public\.is_admin\(\)\)/.test(authorizationMigration) && /ticket_messages[\s\S]*?order: "created_at\.asc"/.test(ticketExtensionBackground) && /This ticket is closed and cannot receive replies\./.test(ticketExtensionBackground) && /ticketStatusLabel\(ticket\.status\)\}\. Replies are disabled\./.test(fs.readFileSync(path.join(root, "extension/popup.js"), "utf8")) && /prevent_ticket_message_on_closed_ticket[\s\S]*?for update[\s\S]*?ticket_status in \('resolved', 'closed'\)[\s\S]*?before insert on public\.ticket_messages/.test(closedTicketReplyMigration)],
  ["Ticket category and priority tabs avoid duplicate generic Apply panels and category creation is permission-gated", /key === "tickets" && id === "categories" \? ticketConfigurationView\(\)/.test(adminApplication) && /key === "tickets" && \["open", "all", "categories", "priorities"\]\.includes\(id\)/.test(adminApplication) && /data-category-open-create hidden>Create Category/.test(adminApplication) && /data-category-dialog/.test(adminApplication) && /openCategoryCreate\.addEventListener\("click"[\s\S]*?categoryDialog\.showModal\(\)/.test(adminApplication) && /categoryDialog\.showModal\(\)[\s\S]*?categoryForm\.elements\.namedItem\("name"\)\.focus\(\)/.test(adminApplication)],
  ["Ticket configuration separates Ticket Categories and Priority Types with status, color, ordering, and edit dialog", /function ticketConfigurationView\(\)[\s\S]*?Ticket Categories[\s\S]*?Priority Types<\/h2>[\s\S]*?name="display_color"[\s\S]*?name="display_order"[\s\S]*?data-category-rows[\s\S]*?data-priority-rows/.test(adminApplication) && /categoryDialogTitle\.textContent = "Edit Category"/.test(adminApplication) && /\.ticket-category-create-dialog\s*\{[^}]*max-height:\s*min\(90vh, 760px\)/.test(adminStyles)],
  ["Create Category modal groups fields, uses a resizable description, colored priority chips without dots, and aligned actions", /<header class="ticket-category-form-header">[\s\S]*?Organize employee support requests[\s\S]*?Category Details[\s\S]*?Priority Configuration[\s\S]*?Available Priorities[\s\S]*?data-category-form-message[\s\S]*?data-category-cancel[\s\S]*?data-category-save/.test(adminApplication) && /name="description" rows="2" maxlength="500"[^>]*>/.test(adminApplication) && /label\.style\.setProperty\("--priority-color", priority\.display_color/.test(adminApplication) && !/ticket-category-priority-dot/.test(adminApplication) && /\.ticket-category-priority-chip\.is-default/.test(adminStyles) && /\.ticket-category-description-field textarea\s*\{[^}]*resize:\s*vertical/.test(adminStyles) && /\.ticket-category-dialog-actions\s*\{[^}]*justify-content:\s*flex-end/.test(adminStyles)],
  ["Category priority selector offers all active priorities and requires the selected default to be checked", /priorities\.filter\(\(priority\) => priority\.is_active\)\.forEach\(\(priority\) => \{\s*categoryDefaultPriority\.add/.test(adminApplication) && /if \(selectedDefault\) selectedDefault\.checked = true/.test(adminApplication) && /if \(!selectedPriorityIds\.includes\(defaultPriorityId\)\) \{\s*throw new Error\("Select the default priority/.test(adminApplication) && /Existing ticket priorities will not change\./.test(adminApplication)],
  ["Priority row gear controls are centered in a consistent Actions column", /<td class="ticket-config-actions ticket-priority-actions">[\s\S]*?ticket-priority-actions-menu[\s\S]*?data-edit-priority[\s\S]*?data-deactivate-priority[\s\S]*?data-delete-priority/.test(adminApplication) && /\.ticket-priority-table th:nth-child\(6\)\s*\{\s*width:\s*14%/.test(adminStyles) && /\.ticket-priority-table td\.ticket-priority-actions\s*\{[^}]*vertical-align:\s*middle/.test(adminStyles) && /\.ticket-priority-actions-menu\s*\{[^}]*display:\s*grid[^}]*place-items:\s*center[^}]*margin:\s*0 auto/.test(adminStyles) && /\.ticket-priority-actions-menu > summary\s*\{[^}]*width:\s*42px[^}]*height:\s*42px/.test(adminStyles) && /\.ticket-priority-actions-menu > summary svg\s*\{[^}]*width:\s*19px[^}]*height:\s*19px/.test(adminStyles) && /data-edit-priority/.test(adminApplication)],
  ["Add Priority button is sized and aligned with its icon and label", /class="button module-primary ticket-priority-add-button"/.test(adminApplication) && /\.ticket-priority-heading \.button\s*\{[^}]*width:\s*132px[^}]*min-height:\s*42px[^}]*align-items:\s*center[^}]*justify-content:\s*center/.test(adminStyles) && /\.ticket-priority-heading \.ticket-priority-add-button \.button-icon\s*\{[^}]*width:\s*16px[^}]*height:\s*16px/.test(adminStyles)],
  ["Demo priority management shows Add Priority and saves changes locally", /priorities:\s*\{\s*view:\s*true,\s*create:\s*true,\s*edit:\s*true,\s*deactivate:\s*true\s*\}/.test(adminApplication) && /data-priority-open-create/.test(adminApplication) && /if \(isLocalAdministratorDemo\(\)\) \{\s*const savedPriority =/.test(adminApplication) && /saveDemoTicketConfig\(\);[\s\S]*?Priority created\./.test(adminApplication) && /isLocalAdministratorDemo\(\) && kind === "priority"/.test(adminApplication)],
  ["Priority create and edit use a compact modal with a header action, cancel behavior, and responsive layout", /data-priority-open-create[\s\S]*?Add Priority[\s\S]*?<dialog[^>]*data-priority-dialog[\s\S]*?<form[^>]*data-priority-form[\s\S]*?<\/form>\s*<\/dialog>/.test(adminApplication) && /priorityDialog\.showModal\(\)/.test(adminApplication) && /priorityDialog\.addEventListener\("close", resetPriority\)/.test(adminApplication) && /data-priority-cancel/.test(adminApplication) && /\.ticket-priority-dialog\s*\{[^}]*width:\s*min\(520px/.test(adminStyles) && /\.ticket-priority-dialog \.ticket-priority-create-form\s*\{[^}]*grid-template-columns:\s*1fr/.test(adminStyles)],
  ["Priority validation and save errors appear in an accessible boxed message with a shared-path remove icon", /<dialog[^>]*data-priority-dialog[\s\S]*?data-priority-form-message[\s\S]*?\$\{appRemoveIconUrl\}[\s\S]*?data-error-text/.test(adminApplication) && /const appRemoveIconUrl = new URL\("remove\.png", appAssetsUrl\)\.href/.test(adminApplication) && /setPriorityFormError\("Priority name must be between 1 and 40 characters\."\)/.test(adminApplication) && /setPriorityFormError\(error\.message \|\| "Unable to save priority\."\)/.test(adminApplication) && /\.ticket-priority-dialog \.ticket-priority-form-message\s*\{[^}]*grid-column:\s*1 \/ -1/.test(adminStyles) && /\.ticket-priority-dialog \.ticket-priority-form-message\s*\{[^}]*border:\s*1px solid/.test(adminStyles)],
  ["Category errors use an accessible boxed message with shared-path remove icon and action controls are enlarged", /data-category-form-message[^>]*aria-live="assertive"[^>]*role="alert"[^>]*hidden><img src="\$\{appRemoveIconUrl\}"[\s\S]*?data-error-text/.test(adminApplication) && /setFormError[\s\S]*?element\.hidden = !text/.test(adminApplication) && /\.ticket-category-form-message\s*\{[^}]*border:\s*1px solid/.test(adminStyles) && /\.ticket-category-actions > summary\s*\{[^}]*width:\s*40px[^}]*height:\s*40px/.test(adminStyles) && /\.ticket-priority-heading \.button\s*\{[^}]*width:\s*132px[^}]*min-height:\s*42px/.test(adminStyles)],
  ["Priority management form shows a live HEX color preview and validates unique names, positive unique order, and active minimum", /data-priority-color-value/.test(adminApplication) && /display_order" type="number" min="1" max="999" step="1"/.test(adminApplication) && />Add Priority<\/button>/.test(adminApplication) && /syncPriorityColorValue/.test(adminApplication) && /priority\.name\.trim\(\)\.toLowerCase\(\) === priorityName\.toLowerCase\(\)/.test(adminApplication) && /Number\(priority\.display_order\) === priorityOrder/.test(adminApplication) && /At least one priority must remain active/.test(adminApplication) && /\.ticket-priority-color-control/.test(adminStyles)],
  ["Priority table has no dot beside the priority label and keeps configured color, HEX, status, actions, and row separators", /<td><span class="ticket-priority-name">\$\{escapeHtml\(item\.name\)\}<\/span><\/td>/.test(adminApplication) && !/ticket-priority-name > i/.test(adminStyles) && /ticket-priority-color[\s\S]*?display_order[\s\S]*?ticket-priority-status[\s\S]*?data-delete-priority/.test(adminApplication) && /No priorities configured yet\. Add a priority to get started\./.test(adminApplication) && /data-edit-priority/.test(adminApplication) && /\.ticket-priority-table tbody tr\s*\{[^}]*background-image:\s*linear-gradient\(to right,\s*var\(--border\),\s*var\(--border\)\)[^}]*background-size:\s*100% 1px/.test(adminStyles) && /\.ticket-priority-table tbody tr:hover/.test(adminStyles)],
  ["Priority create, update and deletion preserve ticket/category references and enforce integrity in the database", /ticket_priorities_display_order_positive_check/.test(ticketPriorityIntegrityMigration) && /ticket_priorities_display_order_uidx/.test(ticketPriorityIntegrityMigration) && /This display order is already used by another priority/.test(ticketPriorityIntegrityMigration) && /At least one priority must remain active/.test(ticketPriorityIntegrityMigration) && /create or replace function public\.delete_ticket_priority/.test(ticketPriorityIntegrityMigration) && /from public\.tickets where priority_id = previous\.id/.test(ticketPriorityIntegrityMigration) && /from public\.ticket_categories where default_priority_id = previous\.id/.test(ticketPriorityIntegrityMigration) && /from public\.ticket_category_priorities where priority_id = previous\.id/.test(ticketPriorityIntegrityMigration) && /'tickets\.priorities\.delete'/.test(ticketPriorityIntegrityMigration)],
  ["Priority delete permission is assigned and enforced separately from deactivation", /tickets\.priorities\.delete/.test(adminApplication) && /tickets\.priorities\.delete/.test(ticketPriorityIntegrityMigration) && /permissions\.priorities\.delete \?[\s\S]*?data-delete-priority/.test(adminApplication) && /has_ticket_configuration_permission\('tickets\.priorities\.delete'\)/.test(ticketPriorityIntegrityMigration)],
  ["Inactive priorities remain excluded from new-ticket options and existing ticket references are protected", /priorityRows\.filter\(\(item\) =>\s*item\.is_active/.test(adminApplication) && /item\.is_active && categoryPriorityIds\.includes\(item\.id\)/.test(adminApplication) && /from public\.tickets where priority_id = previous\.id/.test(ticketPriorityIntegrityMigration) && /priority_id uuid references public\.ticket_priorities\(id\)/.test(ticketConfigurationMigration)],
  ["Category manager uses colored priority badges, a gear action dropdown, and removes category/sort icons", /<th>Category<\/th>/.test(adminApplication) && !/ticket-category-sort-indicator/.test(adminApplication) && /categoryTable\.setRows\(categories\.map\(\(item\) => \{[\s\S]*?--priority-color:\$\{escapeHtml\(defaultPriority\.display_color/.test(adminApplication) && /ticket-category-priority-badges[\s\S]*?--priority-color:\$\{escapeHtml\(priority\.display_color/.test(adminApplication) && /ticket-config-status ticket-category-status[\s\S]*?device-inventory-actions ticket-category-actions[\s\S]*?data-edit-category[\s\S]*?data-deactivate-category/.test(adminApplication) && !/ticket-category-icon/.test(adminApplication) && /createTablePagination\(categoryRows, "category", 6\)/.test(adminApplication) && /\.ticket-category-table\s*\{[^}]*min-width:\s*860px/.test(adminStyles) && /\.ticket-category-status\.is-active i\s*\{[^}]*background:\s*#10b981/.test(adminStyles) && /\.ticket-category-table \.ticket-priority-badge[\s\S]*?\.ticket-priority-badge\s*\{[^}]*background:\s*color-mix\(in srgb, var\(--priority-color\)/.test(adminStyles)],
  ["Ticket module export button uses the existing dark secondary color", /\.module-tabs-row > \.export-logs-button\s*\{[^}]*background:\s*var\(--card\)[^}]*color:\s*var\(--text\)/.test(adminStyles) && /\.module-tabs-row > \.export-logs-button:hover\s*\{[^}]*background:\s*var\(--background\)/.test(adminStyles)],
  ["Ticket category/priority tabs remain exclusive after navigation and config listeners bind only to current tabs", /const isActivePanel = ticketConfigurationTab[\s\S]*?\(savedTicketTab === "categories" \|\| savedTicketTab === "priorities"\) && id === "categories"/.test(adminApplication) && /const currentScope = sessionStorage\.getItem\("loctiv-ticket-scope"\);[\s\S]*?const isConfigScope = currentScope === "categories" \|\| currentScope === "priorities";[\s\S]*?isConfigScope && selected && allowed[\s\S]*?hasViewPermission && isConfigScope/.test(adminApplication) && /configTabs\.forEach\(\(tab\) => tab\.addEventListener\("click", \(\) => \{\s*activeConfigTab = tab\.dataset\.tab;\s*sessionStorage\.setItem\("loctiv-ticket-scope", activeConfigTab\);\s*syncConfigTabs\(\);\s*\}\)\)/.test(adminApplication) && !/document\.addEventListener\("loctiv-ticket-module-tab-change"/.test(adminApplication) && /\.module-tab\[data-tab="categories"\], \.module-tab\[data-tab="priorities"\]/.test(adminApplication) && !/\.ticket-config-tab\.active/.test(adminStyles)],
  ["Ticket statuses display New, In Progress, Pending, Resolved, and Closed in admin and employee extension", ["<option value=\"open\">New</option>", "<option value=\"in_progress\">In Progress</option>", "<option value=\"waiting\">Pending</option>", "<option value=\"resolved\">Resolved</option>", "<option value=\"closed\">Closed</option>"].every((option) => adminApplication.includes(option)) && ["<option value=\"open\">New</option>", "<option value=\"in_progress\">In progress</option>", "<option value=\"waiting\">Pending</option>", "<option value=\"resolved\">Resolved</option>", "<option value=\"closed\">Closed</option>"].every((option) => fs.readFileSync(path.join(root, "extension/popup.html"), "utf8").includes(option)) && /waiting: "Pending"/.test(fs.readFileSync(path.join(root, "extension/popup.js"), "utf8"))],
  ["New tickets notify authorized admin and IT staff, and opening them is recorded in Audit Trail", /new-ticket:\s*' \|\| new\.id::text \|\| ':' \|\| recipient\.id::text/.test(newTicketNotificationsMigration) && /recipient\.role = 'administrator'/.test(newTicketNotificationsMigration) && /permission\.permission in \('admin\.full', 'tickets\.view', 'tickets\.manage'\)/.test(newTicketNotificationsMigration) && /'toast_on_delivery', true/.test(newTicketNotificationsMigration) && /after insert on public\.tickets[\s\S]*?new\.status = 'open'/.test(newTicketNotificationsMigration) && /const recordTicketOpened = async \(ticket, openedStatus, actorId\)[\s\S]*?Opened new ticket[\s\S]*?recordTicketOpened\(ticket, openedStatus, session\.user\.id\)/.test(adminApplication) && /recordTicketOpened\(demoTicket, openedStatus, profiles\[0\]\.id\)/.test(adminApplication)],
  ["Backend provides idempotent categories and default priorities without deleting ticket history", /where lower\(existing\.name\) = lower\(defaults\.name\)/.test(ticketConfigurationMigration) && ["Low", "Medium", "High", "Urgent"].every((priority) => ticketConfigurationMigration.includes(`('${priority}'`)) && /ticket categories active read/.test(ticketConfigurationMigration) && /ticket priorities active read/.test(ticketConfigurationMigration) && /revoke insert, update, delete on public\.ticket_categories/.test(ticketConfigurationMigration) && /priority_id uuid references public\.ticket_priorities\(id\)/.test(ticketConfigurationMigration)],
  ["Active ticket categories are readable by authenticated extension users with an active employee assignment", /create policy "ticket categories active employee read"[\s\S]*?for select\s+to authenticated\s+using\s*\(\s*is_active\s+and public\.current_employee_id\(\) is not null/.test(employeeTicketCategoriesReadMigration) && /grant select on public\.ticket_categories to authenticated/.test(employeeTicketCategoriesReadMigration)],
  ["Ticket category/priority permissions are enforced in backend RPCs and table reads", /public\.has_ticket_configuration_permission\(permission_name\)/.test(ticketConfigurationMigration) && /public\.has_ticket_configuration_permission\('tickets\.categories\.deactivate'\)/.test(ticketConfigurationMigration) && /public\.has_ticket_configuration_permission\('tickets\.priorities\.deactivate'\)/.test(ticketConfigurationMigration) && /public\.has_ticket_configuration_permission\('tickets\.priorities\.delete'\)/.test(ticketPriorityIntegrityMigration) && /public\.has_ticket_operations_permission\(\)/.test(ticketConfigurationMigration)],
  ["Ticket options retain saved snapshots after configuration changes and configuration audit events capture actor and location", /category_name_snapshot = coalesce\(ticket\.category_name_snapshot/.test(ticketConfigurationMigration) && /priority_name_snapshot = coalesce\(ticket\.priority_name_snapshot/.test(ticketConfigurationMigration) && /'Settings', 'Ticket Management'/.test(ticketConfigurationMigration) && /actor_profile_id, actor_role, actor_name, action/.test(ticketConfigurationMigration)],
  ["Employee ticket form syncs configured category priorities and submits the employee's selected priority", /get-ticket-categories/.test(ticketExtensionBackground) && /get_employee_ticket_category_priorities/.test(ticketExtensionBackground) && /available_priority_ids/.test(ticketExtensionPopup) && /id="issue-priority"/.test(ticketExtensionPopupHtml) && /selectedCategoryRecord\?\.available_priority_ids\?\.includes\(item\.id\)/.test(ticketExtensionPopup) && /priority_id: selectedPriority\?\.id \|\| ""/.test(ticketExtensionPopup)],
  ["Website policies are refreshed every 30 seconds and only returned for employees with an active clock-in", /employeeWebsitePolicyAlarm/.test(ticketExtensionBackground) && /periodInMinutes: 0\.5/.test(ticketExtensionBackground) && /active_session\.clock_in_at is not null/.test(clockedInWebsitePolicyMigration) && /active_session\.clock_out_at is null/.test(clockedInWebsitePolicyMigration)]
];
const failedTicketConfigurationChecks = ticketConfigurationChecks
  .filter(([, passed]) => !passed)
  .map(([description]) => description);

if (failedTicketConfigurationChecks.length) {
  console.error("Ticket configuration checks failed:");
  for (const check of failedTicketConfigurationChecks) console.error(`- ${check}`);
  process.exit(1);
}

const extensionBackground = fs.readFileSync(path.join(root, "extension/background.js"), "utf8");
const extensionPackaging = fs.readFileSync(path.join(root, "shared/utilities/package-extension.js"), "utf8");
const demoAdminBridge = fs.readFileSync(path.join(root, "extension/demo-admin-bridge.js"), "utf8");
const extensionManifest = JSON.parse(fs.readFileSync(path.join(root, "extension/manifest.json"), "utf8"));
const extensionPopupHtml = fs.readFileSync(path.join(root, "extension/popup.html"), "utf8");
const extensionConfig = fs.readFileSync(path.join(root, "extension/config.js"), "utf8");
const adminConfig = fs.readFileSync(path.join(root, "admin/assets/js/config.js"), "utf8");
const extensionReleaseMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612090009_extension_release_notes.sql"),
  "utf8"
);
const extensionDemoAccessMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612150002_extension_demo_access.sql"),
  "utf8"
);
const permissionVariableFixMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612150003_fix_it_staff_permission_variable_ambiguity.sql"),
  "utf8"
);
const demoDeviceChecks = [
  ["admin demo device has a permanent demo Device ID", /device_id: "DEMO-DEVICE-001"/.test(adminApplication)],
  ["local demo bridge matches the admin demo device", /id: "demo-device-inventory-001"[\s\S]*?asset_id: "DEMO-LAP-001"/.test(demoAdminBridge)],
  ["employee extension popup loads Supabase configuration before ticket attachment code", /globalThis\.LOCTIV_CONFIG \|\|= Object\.freeze\(\{[\s\S]*?supabaseUrl:[\s\S]*?supabaseAnonKey:/.test(extensionConfig) && /<script src="\.\/config\.js"><\/script>[\s\S]*?<script src="\.\/popup\.js"><\/script>/.test(extensionPopupHtml) && /const config = globalThis\.LOCTIV_CONFIG;[\s\S]*?config\.supabaseUrl/.test(ticketExtensionPopup)],
  ["employee extension uses generated environment configuration without exposing settings controls", /globalThis\.LOCTIV_CONFIG \|\|= Object\.freeze/.test(extensionBackground) && /const \{ supabaseUrl, supabaseAnonKey \} = globalThis\.LOCTIV_CONFIG/.test(extensionBackground) && /<script src="\.\/config\.js"><\/script>[\s\S]*?<script src="\.\/popup\.js"><\/script>/.test(extensionPopupHtml) && !("options_page" in extensionManifest) && !/options\.html|options\.js|Connection Settings|Supabase Project URL|Anon Key/.test(extensionPopupHtml)],
  ["production extension packaging requires environment configuration and rejects service-role keys", /LOCTIV_SUPABASE_URL/.test(extensionPackaging) && /LOCTIV_SUPABASE_ANON_KEY/.test(extensionPackaging) && /key\.startsWith\("sb_secret_"\)/.test(extensionPackaging) && /claims\.role === "anon"/.test(extensionPackaging) && /stagedBackground\.replace\(sourceConfigAssignment, configAssignment\.trimEnd\(\)\)/.test(extensionPackaging)],
  ["production extension omits the development dashboard bridge while demo remains globally gated", /localDemoMode: environment === "development" && process\.env\.LOCTIV_LOCAL_DEMO_MODE === "true"/.test(extensionPackaging) && /delete manifest\.content_scripts/.test(extensionPackaging) && /environment === "production" && entry\.name === "demo-admin-bridge\.js"/.test(extensionPackaging) && /defaultDemoRegistration/.test(extensionBackground) && /rpc\("get_extension_demo_access", \{\}\)/.test(extensionBackground)],
  ["extension Demo access is globally readable, administrator-controlled, default-disabled, and audited", /values \('extension_demo_access', '\{"enabled": false\}'::jsonb\)/.test(extensionDemoAccessMigration) && /create or replace function public\.get_extension_demo_access\(\)[\s\S]*?security definer[\s\S]*?key = 'extension_demo_access'/.test(extensionDemoAccessMigration) && /create or replace function public\.set_extension_demo_access\(p_enabled boolean\)[\s\S]*?if not public\.is_administrator\(\)[\s\S]*?insert into public\.audit_logs[\s\S]*?'Roles & Access'/.test(extensionDemoAccessMigration) && /grant execute on function public\.get_extension_demo_access\(\) to anon, authenticated/.test(extensionDemoAccessMigration) && /grant execute on function public\.set_extension_demo_access\(boolean\) to authenticated/.test(extensionDemoAccessMigration)],
  ["Demo login requires the global permission, accepts only demo credentials, and cannot use them in Live", /value="live"/.test(ticketExtensionPopupHtml) && /value="demo"/.test(ticketExtensionPopupHtml) && /environment,\s*email: document\.querySelector\("#email"\)\.value\.trim\(\)/.test(ticketExtensionPopup) && /if \(environment === "demo"\)[\s\S]*?isExtensionDemoEnabled\(\)[\s\S]*?Object\.prototype\.hasOwnProperty\.call\(localDemoEmployees, email\)/.test(extensionBackground) && /Demo accounts can only sign in when Demo is selected/.test(extensionBackground)],
  ["extension Demo availability is fetched from the central setting and stale sessions are revoked when disabled", /message\.type === "get-extension-demo-availability"[\s\S]*?ok: true, demo_enabled: await isExtensionDemoEnabled\(\)/.test(extensionBackground) && /async function ensureDemoAccess\(\)[\s\S]*?isExtensionDemoEnabled\(\)[\s\S]*?if \(!enabled\)[\s\S]*?clearDemoSession\(\)/.test(extensionBackground) && /if \(state\.registration\.demo_mode\) await ensureDemoAccess\(\)/.test(extensionBackground) && /response\?\.ok === true && response\.demo_enabled === true/.test(ticketExtensionPopup) && /extension_demo_access/.test(adminApplication)],
  ["legacy profile configuration is cleared and cannot override deployment settings", /chrome\.storage\.local\.remove\(\[\s*"loctivSupabaseUrl",\s*"loctivSupabaseAnonKey",\s*"loctivLocalDemoMode"/.test(extensionBackground) && !/chrome\.storage\.local\.get\(\[[^\]]*loctivSupabaseUrl/.test(extensionBackground)],
  ["extension Demo uses a locally isolated sample employee and assigned laptop without opening the admin dashboard", /function defaultDemoRegistration\(email\)[\s\S]*?status: "active"[\s\S]*?assignment_id: `demo-device-assignment-\$\{number\}`[\s\S]*?demo_mode: true/.test(extensionBackground) && /employee@loctiv\.demo/.test(extensionBackground) && /Demo sample data stays separate from Live/.test(ticketExtensionPopupHtml)],
  ["local demo registration ID is generated once and submitted to the admin dashboard", /demoRegistrationDraftKey[\s\S]*?crypto\.getRandomValues\(new Uint8Array\(32\)\)[\s\S]*?loctiv-demo-submit-registration/.test(extensionBackground) && /registration_code: payload\.registration_code/.test(demoAdminBridge) && /status: "pending_verification"/.test(demoAdminBridge)],
  ["local demo dashboard refreshes its request list after employee submission", /loctiv-demo-registration-updated/.test(demoAdminBridge) && /loctiv-demo-registration-updated[\s\S]*?loadRequests\(\)/.test(adminApplication)],
  ["local demo bridge is injected only into localhost admin pages", extensionManifest.content_scripts?.some((script) => script.js.includes("demo-admin-bridge.js") && script.matches.includes("http://localhost/*") && script.matches.includes("http://127.0.0.1/*"))],
  ["employee extension demo state resolves the signed-in demo employee identity", /session\?\.user\?\.email\?\.toLowerCase\(\)/.test(extensionBackground) && /employee: dashboard\.employee/.test(extensionBackground)],
  ["demo registration IDs use 256 bits of extension-generated randomness", /crypto\.getRandomValues\(new Uint8Array\(32\)\)/.test(extensionBackground)],
  ["demo employee endpoint waits for the extension to submit an assignment-bound registration", /function getDemoEmployeeRegistration\(employee\)[\s\S]*?status: "unregistered"[\s\S]*?assignment_id: assignment\.id/.test(adminApplication) && !/startDemoDeviceRegistration|getOrCreateDemoEmployeeRegistration/.test(adminApplication)],
  ["admin assignment does not fabricate an employee registration request", /assignments\.push\(newAssignment\);[\s\S]*?writeDemoDeviceAssignments\(assignments\);[\s\S]*?showActionFeedback/.test(adminApplication)],
  ["demo termination preserves assignment-bound registration history and revokes access", /endDemoDeviceRegistration\(registrationRequests, device, assignment\.employee_id, "terminated", null, assignment\.id\)/.test(adminApplication)],
  ["live employee endpoint invokes backend registration after sign-in", /const registration = await getEmployeeDeviceRegistration\(session\)/.test(extensionBackground)],
  ["assignment form options can be refreshed after assignment changes", /let refreshDeviceAssignmentChoices = null;[\s\S]*?refreshDeviceAssignmentChoices = populateLiveChoices;[\s\S]*?await refreshDeviceAssignmentChoices\?\.\(\)/.test(adminApplication)],
  ["admin assignment actions provide termination but no direct reassignment", /data-assignment-action="terminate"/.test(adminApplication) && !/data-assignment-action="reassign"|reassign_employee_laptop/.test(adminApplication)],
  ["assignment history refreshes after termination", /await loadAssignments\(historyBody, document\.querySelector\("#device-assignment-history-message"\), false\);/.test(adminApplication)],
  ["demo registration IDs are not fixed or shared with the extension", !/REG-DEMO-0001/.test(adminApplication) && !/REG-DEMO-0001/.test(extensionBackground)]
];
const failedDemoDeviceChecks = demoDeviceChecks
  .filter(([, passed]) => !passed)
  .map(([description]) => description);

if (failedDemoDeviceChecks.length) {
  console.error("Demo device consistency checks failed:");
  for (const check of failedDemoDeviceChecks) console.error(`- ${check}`);
  process.exit(1);
}

const extensionPopup = fs.readFileSync(path.join(root, "extension/popup.html"), "utf8");
const extensionPopupScript = fs.readFileSync(path.join(root, "extension/popup.js"), "utf8");
const extensionPopupStyles = fs.readFileSync(path.join(root, "extension/styles/popup.css"), "utf8");
const extensionReportFormChecks = [
  ["Issue report category and default priority use full-width stacked controls", /\.report-form-row\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/.test(extensionPopupStyles) && /\.report-form-row > div\s*\{[^}]*min-width:\s*0/.test(extensionPopupStyles)]
];
const failedExtensionReportFormChecks = extensionReportFormChecks
  .filter(([, passed]) => !passed)
  .map(([description]) => description);

if (failedExtensionReportFormChecks.length) {
  console.error("Extension report form checks failed:");
  for (const check of failedExtensionReportFormChecks) console.error(`- ${check}`);
  process.exit(1);
}

const idleDetectionChecks = [
  ["Manifest V3 idle monitoring uses coarse browser idle state only", extensionManifest.permissions.includes("idle") && /chrome\.idle\.onStateChanged/.test(extensionBackground) && /chrome\.idle\.queryState\(thresholdSeconds\)/.test(extensionBackground) && !/keydown|keyup|KeyboardEvent|keypress/i.test(extensionBackground)],
  ["Employee monitoring polls heartbeats and recovers active sessions after service-worker restarts", /chrome\.alarms\.create\(employeeHeartbeatAlarm[\s\S]*?periodInMinutes:\s*1/.test(extensionBackground) && /chrome\.runtime\.onStartup/.test(extensionBackground) && /get_active_work_session_for_device/.test(extensionBackground) && /record_device_heartbeat/.test(extensionBackground)],
  ["Idle threshold is configurable, bounded, and shared with the extension", /idle-threshold-minutes[\s\S]*?min="1" max="60"[\s\S]*?value="5"/.test(adminApplication) && /Number\.isInteger\(minutes\).*?minutes < 1 \|\| minutes > 60/.test(adminApplication) && /key: "idle_detection_threshold"[\s\S]*?value: \{ minutes \}[\s\S]*?upsert\("system_settings", updates/.test(adminApplication) && /get_idle_detection_settings/.test(idleDetectionMigration) && /get_idle_detection_settings/.test(extensionBackground)],
  ["Idle transitions cannot overwrite lunch, overtime, extended, or clocked-out sessions", /if p_is_idle and current_status = 'working' then[\s\S]*?elsif not p_is_idle and current_status = 'idle' then[\s\S]*?else\s*return current_status/.test(idleDetectionMigration) && /status::text in \('working', 'idle', 'lunch', 'overtime', 'extended'\)/.test(idleDetectionMigration)],
  ["Session and connection transitions are audited once with employee/device context", /create table (?:if not exists )?public\.employee_monitoring_events[\s\S]*?employee_id uuid not null[\s\S]*?device_id uuid not null[\s\S]*?previous_status text[\s\S]*?new_status text[\s\S]*?changed_at timestamptz/.test(idleDetectionMigration) && ["Employee Clocked In", "Employee Became Idle", "Employee Returned to Working", "Employee Started Lunch Break", "Employee Ended Lunch Break", "Employee Clocked Out", "Connection Lost", "Connection Restored"].every((event) => idleDetectionMigration.includes(event)) && /after insert or update of status on public\.work_sessions/.test(idleDetectionMigration)],
  ["Connection status uses the two-minute heartbeat cutoff independently of work-session state", /now\(\) - interval '2 minutes'/.test(idleDetectionMigration) && /last_seen <= heartbeat_time - interval '2 minutes'/.test(idleDetectionMigration) && /reconcile_stale_device_connections/.test(adminApplication) && /now\(\) - 2 \* 60 \* 1000/.test(adminApplication)],
  ["Analytics separates working and idle time and limits intervals to received heartbeats", /get_work_session_time_totals/.test(idleDetectionMigration) && /working_seconds/.test(idleDetectionMigration) && /idle_seconds/.test(idleDetectionMigration) && /heartbeat_spans/.test(idleDetectionMigration) && /analytics-working-time/.test(adminApplication) && /analytics-idle-time/.test(adminApplication)],
  ["Employee and dashboard views show idle work status separately from connection", /"Idle"/.test(adminApplication) && /analytics-employee-connection-chart/.test(adminApplication) && /dashboard-employee-connection-chart/.test(adminApplication) && /loadDashboardMonitoringStatuses\(\)[\s\S]*?loadEmployeeMonitoringStatusRows\(\)/.test(adminApplication) && /analytics-employee-status-legend[\s\S]*?status-idle[\s\S]*?Idle[\s\S]*?status-lunch-break/.test(adminApplication) && /data-dashboard-status-count="idle"/.test(adminApplication) && /status-lunch-break/.test(adminApplication) && /is-session-idle/.test(adminStyles) && /idle: "Idle"/.test(adminApplication) && /idle: "Idle"/.test(extensionPopupScript) && /is-session-idle/.test(extensionPopupStyles)],
  ["heartbeat authorization is revalidated after acquiring the device lock", /perform 1 from public\.devices where id = device_record for update;[\s\S]*?validation := public\.validate_registered_device\(p_device_id, p_device_credential\);[\s\S]*?employee_id'\)::uuid is distinct from employee_record/.test(idleDetectionMigration)]
];
const failedIdleDetectionChecks = idleDetectionChecks
  .filter(([, passed]) => !passed)
  .map(([description]) => description);

if (failedIdleDetectionChecks.length) {
  console.error("Idle detection checks failed:");
  for (const check of failedIdleDetectionChecks) console.error(`- ${check}`);
  process.exit(1);
}

const extensionHomeChecks = [
  ["extension popup provides an authenticated Home and What's new section", /id="home-section"[\s\S]*?What’s new/i.test(extensionPopup)],
  ["extension Home follows the compact header navigation, status, work session, metric, and endpoint layout", ["id=\"home-navigation\"", "data-page=\"home\"", "id=\"profile-menu\"", "home-status-strip", "Device Connection", "Attendance Status", "work-session-details", "details class=\"home-card endpoint-card\""].every((part) => extensionPopup.includes(part)) && ["body.is-authenticated .brand", "body.is-authenticated .home-navigation", ".profile-menu-actions", ".home-status-strip", ".work-session-details", ".endpoint-card > summary"].every((selector) => extensionPopupStyles.includes(selector)) && /#home-navigation"\)\.addEventListener/.test(extensionPopupScript)],
  ["extension Home retains existing dark and light theme palette values", /--background:\s*#0B1424/.test(extensionPopupStyles) && /--primary:\s*#3B82F6/.test(extensionPopupStyles) && /:root\[data-theme="light"\]/.test(extensionPopupStyles)],
  ["Work Session shows the assigned template with the shift and weekdays inline", /schedule_name:\s*assignedSchedule\.schedule_name/.test(extensionBackground) && /schedule_name:\s*schedule\?\.name/.test(extensionBackground) && /#work-session-schedule-badge"\)\.textContent\s*=\s*data\.dashboard\.schedule_name/.test(extensionPopupScript) && /visibleDays\.map\(\(weekday\) => dayNames\[weekday\]\)\.join\(", "\)/.test(extensionBackground) && /schedule_days:\s*scheduleDays/.test(extensionBackground) && /schedule_days:\s*assignedSchedule\.schedule_days/.test(extensionBackground) && /const daysText = assignedDays\.length \? ` · \$\{assignedDays\.join\(", "\)\}`/.test(demoAdminBridge) && !extensionPopup.includes('id="assigned-schedule-days"') && /\.work-session-detail strong\s*\{[^}]*font-size:\s*9px/.test(extensionPopupStyles)],
  ["Clock In modal shows assigned schedule details and confirms through the existing attendance action", /id="clock-in-dialog"[\s\S]*?id="clock-in-schedule-name"[\s\S]*?id="clock-in-schedule-time"[\s\S]*?id="clock-in-working-days"[\s\S]*?id="clock-in-total-duration"[\s\S]*?id="clock-in-status"[\s\S]*?id="clock-in-confirm"/.test(extensionPopup) && /#clock-in-button"\)\.addEventListener\("click", \(\) => \{[\s\S]*?dialog\.showModal\(\)/.test(extensionPopupScript) && /#clock-in-confirm"\)\.addEventListener\("click", async[\s\S]*?sendMessage\(\{ type: "clock-in" \}\)/.test(extensionPopupScript) && /#clock-in-schedule-name"\)\.textContent\s*=[\s\S]*?schedule\.schedule_name/.test(extensionPopupScript) && /function getScheduledDuration[\s\S]*?schedule_start_time[\s\S]*?schedule_end_time/.test(extensionPopupScript) && /clockInSubmitting/.test(extensionPopupScript) && /\.clock-in-dialog::backdrop/.test(extensionPopupStyles)],
  ["Clock Out confirmation uses the active session timestamp, guards duplicate actions, and refreshes Home after success", /id="clock-out-dialog"[\s\S]*?id="clock-out-clock-in-time"[\s\S]*?id="clock-out-scheduled-end"[\s\S]*?id="clock-out-working-duration"[\s\S]*?id="clock-out-status"[\s\S]*?id="clock-out-confirm"/.test(extensionPopup) && /#clock-out-button"\)\.addEventListener\("click", \(\) => \{[\s\S]*?dialog\.showModal\(\)/.test(extensionPopupScript) && /function formatWorkedDuration\(clockInAt\)[\s\S]*?Date\.now\(\)\s*-\s*start\.getTime\(\)/.test(extensionPopupScript) && /sendMessage\(\{ type: "clock-out", session_id: session\.id \}\)[\s\S]*?await loadHome\(\)/.test(extensionPopupScript) && /clockOutSubmitting/.test(extensionPopupScript) && /No active work session was found/.test(extensionPopupScript) && /id="clock-out-cancel" class="secondary" type="submit"/.test(extensionPopup)],
  ["Endpoint Details contains only Employee, Asset ID, Model, and Device ID", (() => {
    const endpoint = extensionPopup.match(/<details class="home-card endpoint-card"[\s\S]*?<\/details>/)?.[0] || "";
    return ["Employee", "Asset ID", "Model", "Device ID"].every((label) => endpoint.includes(`<dt>${label}</dt>`))
      && !["Brand", "Serial Number", "Browser", "Browser Version", "Operating System", "OS Version", "Extension Version"].some((label) => endpoint.includes(`<dt>${label}</dt>`))
      && (endpoint.match(/<dt>/g) || []).length === 4;
  })()],
  ["Profile avatar has no dropdown arrow", !/profile-menu-chevron|<span[^>]*>⌄<\/span>/.test(extensionPopup) && !/\.profile-menu-chevron/.test(extensionPopupStyles)],
  ["extension hides root and body scrollbars without removing scrolling", /overflow-y:\s*auto/.test(extensionPopupStyles) && /scrollbar-width:\s*none/.test(extensionPopupStyles) && /html,\s*body\s*\{[^}]*scrollbar-width:\s*none/s.test(extensionPopupStyles) && /html::\-webkit-scrollbar,\s*body::\-webkit-scrollbar/.test(extensionPopupStyles)],
  ["Work Session preserves compact text sizing in the narrow popup", /\.work-session-card\s*\{[^}]*padding:\s*10px/s.test(extensionPopupStyles) && /\.work-session-card \.home-status-badge\s*\{[^}]*text-overflow:\s*ellipsis/s.test(extensionPopupStyles) && /\.work-session-detail strong\s*\{[^}]*white-space:\s*nowrap/s.test(extensionPopupStyles)],
  ["ticket list supports status tabs, search, and exact-status filtering", /class="ticket-filter/.test(extensionPopup) && ["ticket-search", "ticket-status-filter"].every((id) => extensionPopup.includes(`id="${id}"`)) && /ticketTabFilter/.test(extensionPopupScript) && /updateTicketCounts/.test(extensionPopupScript)],
  ["report issue form retains dynamic fields and presents optional detail controls", /report-form-row/.test(extensionPopup) && /report-extra-fields/.test(extensionPopup) && /issue-category/.test(extensionPopupScript) && /issue-priority/.test(extensionPopupScript)],
  ["Settings continues to display authenticated account and available device information", ["settings-employee-name", "settings-device-id", "settings-serial-number", "settings-browser-version", "settings-os-version"].every((id) => extensionPopup.includes(`id="${id}"`)) && /#settings-section/.test(extensionPopupStyles)],
  ["extension What's New uses extension-only release fields, a version-triggered modal, live version badge, and compact local demo badge", /id="extension-release-dialog"[\s\S]*?id="extension-release-date"[\s\S]*?id="extension-release-items"/.test(extensionPopup) && /id="release-version"[^>]*aria-haspopup="dialog"/.test(extensionPopup) && /release\?\.extension_features[\s\S]*?release\?\.extension_improvements[\s\S]*?release\?\.extension_bug_fixes/.test(extensionPopupScript) && !/release\?\.(features|improvements|bug_fixes)/.test(extensionPopupScript) && /url\.searchParams\.set\("select", "version,release_date,extension_title,extension_summary,extension_features,extension_bug_fixes,extension_improvements"\)/.test(extensionBackground) && /version: chrome\.runtime\.getManifest\(\)\.version/.test(extensionBackground) && /version\.textContent = data\.demo_mode \? "Local demo" : releaseVersion/.test(extensionPopupScript) && /version\.classList\.toggle\("is-demo", data\.demo_mode === true\)/.test(extensionPopupScript) && /add column if not exists extension_features jsonb/i.test(extensionReleaseMigration) && /extension_features = jsonb_build_array[\s\S]*?Employee Home[\s\S]*?Work Sessions[\s\S]*?Support Tickets[\s\S]*?where version = '1\.1\.0'/i.test(extensionReleaseMigration) && /#release-version"\)\.addEventListener\("click"[\s\S]*?extensionReleaseDialog\.showModal\(\)/.test(extensionPopupScript) && /\.extension-release-dialog::backdrop/.test(extensionPopupStyles) && /\.extension-release-item\s*\{[^}]*var\(--border\)/s.test(extensionPopupStyles) && /\.whats-new-card \.release-version-button\s*\{[^}]*width:\s*fit-content;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*margin:\s*0/s.test(extensionPopupStyles) && /\.whats-new-card \.release-version-button\.is-demo\s*\{[^}]*font-size:\s*8px/s.test(extensionPopupStyles)],
  ["Admin password field suppresses the browser's duplicate reveal control and extension sign-in has an accessible password visibility toggle", (() => {
    const adminLogin = fs.readFileSync(path.join(root, "login.html"), "utf8");
    const adminLoginStyles = fs.readFileSync(path.join(root, "admin/assets/css/login.css"), "utf8");
    return /id="password-toggle"[^>]*aria-label="Show password"/.test(adminLogin)
      && /::-ms-reveal[\s\S]*?display:\s*none/.test(adminLoginStyles)
      && /::-webkit-password-reveal-button[\s\S]*?display:\s*none/.test(adminLoginStyles)
      && /id="password-toggle"[^>]*aria-label="Show password"/.test(extensionPopup)
      && /extension-password-field/.test(extensionPopup)
      && /extensionPasswordInput\.type = reveal \? "text" : "password"/.test(extensionPopupScript)
      && /password-eye-slash"\)\.hidden = !reveal/.test(extensionPopupScript)
      && /\.extension-password-toggle/.test(extensionPopupStyles);
  })()],
  ["password visibility remains included in extension release notes for demo and published installations", /title:\s*"Password Visibility"[\s\S]*?Show or hide your password/.test(extensionBackground) && (() => {
    const migration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612090019_employee_extension_release_notes.sql"),
      "utf8"
    );
    return /extension_improvements[\s\S]*?Password Visibility[\s\S]*?Show or hide your password/.test(migration)
      && /Bulk Delete Audit Details/.test(migration);
  })()],
  ["the extension no longer displays, fetches, or pushes employee notifications", !/employee-notification-center|employee-notification-toast/.test(extensionPopup) && !/loadEmployeeNotifications|employee-notification|employeeNotification/.test(extensionPopupScript) && !/pollEmployeeNotifications|markEmployeeNotificationRead|employeeNotificationsAlarm|chrome\.notifications|supabaseRest\("notifications"/.test(extensionBackground) && !extensionManifest.permissions.includes("notifications")],
];
const failedExtensionHomeChecks = extensionHomeChecks
  .filter(([, passed]) => !passed)
  .map(([description]) => description);

if (failedExtensionHomeChecks.length) {
  console.error("Extension Home checks failed:");
  for (const check of failedExtensionHomeChecks) console.error(`- ${check}`);
  process.exit(1);
}

const employeePortalChecks = [
  ["local demo login includes employee accounts and an IT Staff account", /employee2@loctiv\.demo/.test(fs.readFileSync(path.join(root, "login.html"), "utf8")) && /itstaff@loctiv\.demo/.test(fs.readFileSync(path.join(root, "login.html"), "utf8")) && /\["employee@loctiv\.demo", "employee2@loctiv\.demo", "itstaff@loctiv\.demo"\]/.test(fs.readFileSync(path.join(root, "admin/assets/js/login.js"), "utf8"))],
  ["employee demo workspace displays the signed-in demo employee", /sessionStorage\.getItem\("loctiv-demo-email"\)[\s\S]*?readDemoEmployees\(\)\.find[\s\S]*?employee\.id && item\.schedule_date/.test(adminApplication)],
  ["employee Home includes session, metrics, and endpoint panels", /id="work-session-card"|id="work-session-state/.test(extensionPopup) && /id="website-visits-count"/.test(extensionPopup) && /id="home-device-asset-id"/.test(extensionPopup)],
  ["employee ticket list, detail, closed-status reply notice, and report screens exist", /id="tickets-page"/.test(extensionPopup) && /id="ticket-detail-page"/.test(extensionPopup) && /id="ticket-reply-form"/.test(extensionPopup) && /id="ticket-closed-message"/.test(extensionPopup) && /id="report-issue-form"/.test(extensionPopup)],
  ["extension worker supports employee-scoped ticket and clock actions", ["get-employee-tickets", "get-employee-ticket", "create-employee-ticket", "reply-employee-ticket", "clock-in", "clock-out"].every((action) => extensionBackground.includes(`message.type === "${action}"`))],
  ["ticket attachments enforce supported formats and private bucket upload", /ticket-attachments/.test(extensionPopupScript) && /image\/jpeg,\s*image\/png,\s*image\/webp,\s*application\/pdf/.test(extensionPopup) && /file\.size > ticketAttachmentLimit/.test(extensionPopupScript)],
  ["employee ticket replies accept attachment-only uploads, show the selected filename, and upload before sending the reply", /id="ticket-reply-attachment-name"/.test(extensionPopup) && !/id="ticket-reply"[^>]*required/.test(extensionPopup) && /if \(!body && !file\)/.test(extensionPopupScript) && /await uploadTicketAttachment\(file, currentTicket\.id[\s\S]*?if \(body\)[\s\S]*?type: "reply-employee-ticket"/.test(extensionPopupScript) && /\.ticket-reply-attachment-name\s*\{[^}]*text-overflow:\s*ellipsis/.test(ticketExtensionPopupStyles)],
  ["employees can read only schedules linked to their assignments", /schedules read self assigned or admin staff[\s\S]*?employee_daily_schedule_assignments assignment[\s\S]*?assignment\.employee_id = public\.current_employee_id\(\)/i.test(deviceRegistrationMigration)]
];
const failedEmployeePortalChecks = employeePortalChecks
  .filter(([, passed]) => !passed)
  .map(([description]) => description);

if (failedEmployeePortalChecks.length) {
  console.error("Employee extension portal checks failed:");
  for (const check of failedEmployeePortalChecks) console.error(`- ${check}`);
  process.exit(1);
}

const dashboardChecks = [
  ["Audit Trail supports individual deletion type, partial results, and grouped bulk delete records", (() => {
    const groupedDeleteAuditMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612090016_grouped_delete_audit_events.sql"),
      "utf8"
    );
    return /metadata[\s\S]*deletion_type/.test(groupedDeleteAuditMigration)
      && /'permanent'/.test(groupedDeleteAuditMigration)
      && /'soft'/.test(groupedDeleteAuditMigration)
      && /check \(status in \('success', 'failure', 'partial'\)\)/.test(groupedDeleteAuditMigration)
      && /record_admin_bulk_delete_event/.test(groupedDeleteAuditMigration)
      && /'BULK_DELETE'/.test(groupedDeleteAuditMigration)
      && /'total_selected'/.test(groupedDeleteAuditMigration)
      && /'successful_deletions'/.test(groupedDeleteAuditMigration)
      && /'failed_deletions'/.test(groupedDeleteAuditMigration)
      && /'affected_records'/.test(groupedDeleteAuditMigration)
      && /p_status not in \('success', 'failure', 'partial'\)/.test(groupedDeleteAuditMigration)
      && /recordBulkDelete/.test(activityLog)
      && /recordDeleteFailure/.test(activityLog)
      && /audit-bulk-record-table/.test(adminApplication)
      && /data-bulk-record-search/.test(adminApplication)
      && /data-bulk-record-page/.test(adminApplication)
      && /BULK_DELETE/.test(adminApplication)
      && /ensureDemoRetentionAuditSamples/.test(activityLog)
      && /RETENTION CLEANUP/.test(activityLog)
      && /device-registration-requests/.test(activityLog)
      && /demo_retention_sample_key/.test(activityLog)
      && /retention-category-\$\{category\.key\}/.test(activityLog)
      && /category_label:\s*category\.label/.test(activityLog)
      && /actor_name:\s*"System"[\s\S]*?actor_role:\s*"system"[\s\S]*?module:\s*category\.module[\s\S]*?location_tab:\s*category\.tab/.test(activityLog)
      && /key:\s*"tickets"[\s\S]*?module:\s*"Tickets"[\s\S]*?tab:\s*"Ticket Records"/.test(activityLog)
      && /key:\s*"assignment-history"[\s\S]*?module:\s*"Assign Employee"[\s\S]*?tab:\s*"Assignment History"/.test(activityLog)
      && /key:\s*"device-registration-requests"[\s\S]*?module:\s*"Assign Employee"[\s\S]*?tab:\s*"Device Registration Requests"/.test(activityLog)
      && /key:\s*"audit-records"[\s\S]*?module:\s*"Audit Trail"[\s\S]*?tab:\s*"Audit Records"/.test(activityLog)
      && /affected_records:\s*category\.records/.test(activityLog)
      && /record_id:\s*"DEMO-TICKET-1042"/.test(activityLog)
      && /record_id:\s*"DEMO-ASG-2101"/.test(activityLog)
      && /key:\s*"assignment-history"[\s\S]*?failed:\s*1[\s\S]*?status:\s*"partial"[\s\S]*?result:\s*"failed"/.test(activityLog)
      && /record_id:\s*"DEMO-AUDIT-7001"/.test(activityLog)
      && /Demo sample: Bulk delete in Devices/.test(activityLog)
      && /new_values\?\.bulk_operation\?\.demo_sample_key\?\.startsWith\("bulk-delete-"\)/.test(activityLog)
      && /ensureDemoRetentionAuditSamples/.test(adminApplication)
      && /renderRetentionAuditDetails/.test(adminApplication)
      && /"Retention Category"[\s\S]*?"Successful Deletions"[\s\S]*?"Failed Deletions"[\s\S]*?"Failure Reason"[\s\S]*?"Operation Status"/.test(adminApplication)
      && /Deleted Records[\s\S]*?Search deleted records[\s\S]*?data-retention-record-page-label/.test(adminApplication)
      && /renderRetentionRecordRows/.test(adminApplication)
      && /item\.employee_name[\s\S]*?item\.device_name[\s\S]*?item\.record_id/.test(adminApplication)
      && !/Retention Categories/.test(adminApplication)
      && /action === "BULK_DELETE" \? "BULK DELETE" : action/.test(adminApplication)
      && /item\.action === "BULK_DELETE" \? "BULK DELETE"/.test(adminApplication)
      && /if \(bulkOperation && Array\.isArray\(bulkOperation\.affected_records\)\)/.test(adminApplication)
      && /if \(record\.action === "RETENTION CLEANUP"\)/.test(adminApplication)
      && /\["Action Type", "BULK DELETE"\]/.test(adminApplication)
      && /app\.js\?v=(?:20261209-retention-module-stack|20261212-unified-login|20261212-password-toggle-reset|20261212-inactive-employee-id-allocation|20261212-permanent-employee-delete|20261212-delete-backend-fix|20261215-extension-management|20261215-individual-permission-card|20261215-demo-access-individual-tab|20261215-admin-auth-redirect-fix|20261215-notification-read-layout|20261215-demo-access-group|20261215-itstaff-permission-init|20261215-global-demo-access-group|20261216-employee-success-only|20261217-website-schedule-source|20261217-latest-schedule-range|20261217-linked-schedule-range|20261219-primary-admin-role-protection|20261219-own-profile-global|20261219-role-access-save|20261219-global-profile-access|20261219-view-tabs-fix|20261219-unified-access-save|20261219-retention-protection|20261219-employee-edit-permissions|20261219-own-profile-rpc-message|20261228-profile-password-visibility)/.test(adminDashboard)
      && /activity-log\.js\?v=(?:20261209-retention-module-stack|20261212-unified-login|20261219-admin-audit-scope)/.test(adminDashboard);
  })()],
  ["Audit Trail module filter omits Device Registration Requests while retention details show one category per event", (() => {
    const auditViewStart = adminApplication.indexOf("  function auditTrailView() {");
    const auditViewEnd = adminApplication.indexOf("\n  function ", auditViewStart + 10);
    const auditView = adminApplication.slice(auditViewStart, auditViewEnd);
    return !/device-registration-requests|Device Registration Requests/.test(auditView)
      && /const modules = navigation\.filter\(\(\[key\]\) => key !== "dashboard"\)/.test(auditView)
      && /retention_cleanup/.test(adminApplication)
      && /category_label/.test(adminApplication)
      && !/Retention Categories/.test(adminApplication);
  })()],
  ["Retention cleanup writes a separate System audit event for each category", (() => {
    const categoryRetentionMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612090020_retention_category_audit_events.sql"),
      "utf8"
    );
    return /create or replace function public\.execute_retention\(\)/i.test(categoryRetentionMigration)
      && /execute_retention_without_notifications/.test(categoryRetentionMigration)
      && /for category_row in[\s\S]*?tickets[\s\S]*?assignment_history[\s\S]*?device_registration_requests[\s\S]*?audit_records/.test(categoryRetentionMigration)
      && /insert into public\.audit_logs[\s\S]*?'retention_category'[\s\S]*?category_row\.category_key[\s\S]*?category_row\.category_label/.test(categoryRetentionMigration)
      && /'actor_name', 'System'/.test(categoryRetentionMigration)
      && /'failed_deletions', null/.test(categoryRetentionMigration)
      && /Per-category failure counts were not reported/.test(categoryRetentionMigration)
      && /insert into public\.notifications/.test(categoryRetentionMigration);
  })()],
  ["retention cleanup honors positive day settings, zero-day disable, and a two-hour recent-record guard", (() => {
    const recentProtectionMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612190007_retention_recent_record_protection.sql"),
      "utf8"
    );
    const scheduledRetentionMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612090003_configurable_data_retention.sql"),
      "utf8"
    );
    return /create or replace function public\.execute_retention_without_notifications\(\)/i.test(recentProtectionMigration)
      && /where ticket\.status in \('resolved', 'closed'\)[\s\S]*?ticket\.created_at < now\(\) - interval '2 hours'[\s\S]*?ticket\.updated_at < now\(\) - interval '2 hours'[\s\S]*?final_status_at[\s\S]*?make_interval\(days => ticket_days\)/.test(recentProtectionMigration)
      && /from public\.ticket_attachments[\s\S]*?ticket\.updated_at < now\(\) - interval '2 hours'/.test(recentProtectionMigration)
      && /where assignment\.status::text in \('ended', 'terminated', 'rejected'\)[\s\S]*?assignment\.updated_at < now\(\) - interval '2 hours'[\s\S]*?make_interval\(days => assignment_days\)/.test(recentProtectionMigration)
      && /if ticket_days > 0 then[\s\S]*?if assignment_days > 0 then[\s\S]*?if audit_days > 0 then/.test(recentProtectionMigration)
      && /where created_at < now\(\) - interval '2 hours'[\s\S]*?make_interval\(days => audit_days\)/.test(recentProtectionMigration)
      && /new\.updated_at := now\(\)/.test(recentProtectionMigration)
      && /new\.ended_at := now\(\)/.test(recentProtectionMigration)
      && /new\.key not in \([\s\S]*?'ticket_retention'[\s\S]*?'assignment_history_retention'[\s\S]*?'audit_trail_retention'/.test(recentProtectionMigration)
      && /days_value !~ '\^\[0-9\]\+\$'[\s\S]*?2000000/.test(recentProtectionMigration)
      && /Number\.isSafeInteger\(days\) && days >= 0 && days <= 2000000/.test(adminApplication)
      && /rawValue && Number\.isSafeInteger/.test(adminApplication)
      && /select coalesce\([\s\S]*?where key = 'assignment_history_retention'[\s\S]*?where key = 'device_assignment_retention'[\s\S]*?\),\s*0\)/.test(recentProtectionMigration)
      && /cron\.schedule\([\s\S]*?'loctiv-data-retention'[\s\S]*?'\*\/30 \* \* \* \*'[\s\S]*?public\.execute_retention\(\)/.test(scheduledRetentionMigration);
  })()],
  ["Audit Trail displays each Tab beneath Module and maps retention categories to their data modules", (() => {
    const categoryModuleTabsMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612090023_retention_category_module_tabs.sql"),
      "utf8"
    );
    return /<th>Module<\/th><th>Action<\/th>/.test(adminApplication)
      && !/<th>Location<\/th>/.test(adminApplication)
      && /class="audit-module-cell"><span>[\s\S]*?class="audit-module-tab"/.test(adminApplication)
      && !/<th>Tab<\/th>/.test(adminApplication)
      && /data-audit-id="\$\{escapeHtml\(item\.id\)\}">View<\/button>/.test(adminApplication)
      && !/\? "View Details" : "View"/.test(adminApplication)
      && /\["module", "Module"\][\s\S]*?\["location_tab", "Tab"\]/.test(adminApplication)
      && /category\.module[\s\S]*?category\.tab/.test(activityLog)
      && /retention_category_audit_location/.test(categoryModuleTabsMigration)
      && /'tickets' then[\s\S]*?'Tickets'[\s\S]*?'Ticket Records'/.test(categoryModuleTabsMigration)
      && /'assignment_history' then[\s\S]*?'Assign Employee'[\s\S]*?'Assignment History'/.test(categoryModuleTabsMigration)
      && /'device_registration_requests' then[\s\S]*?'Assign Employee'[\s\S]*?'Device Registration Requests'/.test(categoryModuleTabsMigration)
      && /'audit_records' then[\s\S]*?'Audit Trail'[\s\S]*?'Audit Records'/.test(categoryModuleTabsMigration);
  })()],
  ["Settings audit entries identify their tab and retention duration", (() => {
    const descriptiveSettingsAuditMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612240001_descriptive_settings_audit_entries.sql"),
      "utf8"
    );
    return /when new\.key in \([\s\S]*?'audit_trail_retention'[\s\S]*?\) then 'Retention'/.test(descriptiveSettingsAuditMigration)
      && /Updated %s in Settings > %s tab to %s/.test(descriptiveSettingsAuditMigration)
      && /location_tab = tab_name/.test(descriptiveSettingsAuditMigration)
      && /Updated retention settings in Settings > Retention tab/.test(adminApplication)
      && /tab: "Retention", old_values: previousRetention, new_values: currentRetention/.test(adminApplication);
  })()],
  ["retention cleanup preserves every deleted record identifier and employee/device display name for category details", (() => {
    const recordDetailsMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612090021_retention_deleted_record_details.sql"),
      "utf8"
    );
    const categoryEventsMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612090020_retention_category_audit_events.sql"),
      "utf8"
    );
    return /ticket_details jsonb := '\[\]'::jsonb/.test(recordDetailsMigration)
      && /assignment_details jsonb := '\[\]'::jsonb/.test(recordDetailsMigration)
      && /registration_details jsonb := '\[\]'::jsonb/.test(recordDetailsMigration)
      && /audit_details jsonb := '\[\]'::jsonb/.test(recordDetailsMigration)
      && /'record_id', candidates\.id/.test(recordDetailsMigration)
      && /'employee_name', candidates\.full_name/.test(recordDetailsMigration)
      && /'record_name'/.test(recordDetailsMigration)
      && /'result', 'success'/.test(recordDetailsMigration)
      && /'ticket_details', ticket_details/.test(recordDetailsMigration)
      && /'assignment_history_details', assignment_details/.test(recordDetailsMigration)
      && /'device_registration_request_details', registration_details/.test(recordDetailsMigration)
      && /'audit_record_details', audit_details/.test(recordDetailsMigration)
      && /'affected_records', case when failure_message is null then category_row\.affected_records/.test(categoryEventsMigration);
  })()],
  ["retention category status is calculated from that category's individual results", (() => {
    const categoryStatusMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612090022_correct_retention_category_status.sql"),
      "utf8"
    );
    return /new\.entity_type <> 'retention_category'/.test(categoryStatusMigration)
      && /count\(\*\) filter \(where item->>'result' = 'success'\)/.test(categoryStatusMigration)
      && /count\(\*\) filter \(where item->>'result' = 'failed'\)/.test(categoryStatusMigration)
      && /when failed_count > 0 and successful_count > 0 then 'partial'/.test(categoryStatusMigration)
      && /when failed_count > 0 then 'failure'/.test(categoryStatusMigration)
      && /else 'success'/.test(categoryStatusMigration)
      && /before insert or update of action, entity_type, status, new_values, metadata/i.test(categoryStatusMigration);
  })()],
  ["device registration request retention is configurable and audited as System", (() => {
    const registrationRetentionMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612090015_device_registration_request_retention.sql"),
      "utf8"
    );
    return /id="device-registration-retention-days"/.test(adminApplication)
      && /device_registration_request_retention/.test(adminApplication)
      && /Device Registration Requests/.test(adminApplication)
      && /actor_role,\s*actor_name,\s*action,\s*entity_type/.test(registrationRetentionMigration)
      && /null,\s*'system',\s*'System',\s*'DELETE',\s*'device_approval_request'/.test(registrationRetentionMigration)
      && /status in \('rejected', 'terminated', 'revoked'\)/.test(registrationRetentionMigration)
      && /coalesce\(resolved_at, rejected_at, created_at\)/.test(registrationRetentionMigration)
      && /removed_registration_requests/.test(registrationRetentionMigration)
      && /Device Registration Requests/.test(registrationRetentionMigration)
      && /update public\.device_approval_requests request[\s\S]*?set assignment_id = null/.test(registrationRetentionMigration)
      && /update public\.device_platform_history history[\s\S]*?set assignment_id = null/.test(registrationRetentionMigration)
      && /update public\.device_auth_challenges challenge[\s\S]*?set assignment_id = null/.test(registrationRetentionMigration)
      && /drop constraint %I/.test(registrationRetentionMigration)
      && /app\.js\?v=(?:20261209-retention-module-stack|20261212-unified-login|20261212-password-toggle-reset|20261212-inactive-employee-id-allocation|20261212-permanent-employee-delete|20261212-delete-backend-fix|20261215-extension-management|20261215-individual-permission-card|20261215-demo-access-individual-tab|20261215-admin-auth-redirect-fix|20261215-notification-read-layout|20261215-demo-access-group|20261215-itstaff-permission-init|20261215-global-demo-access-group|20261216-employee-success-only|20261217-website-schedule-source|20261217-latest-schedule-range|20261217-linked-schedule-range|20261219-primary-admin-role-protection|20261219-own-profile-global|20261219-role-access-save|20261219-global-profile-access|20261219-view-tabs-fix|20261219-unified-access-save|20261219-retention-protection|20261219-employee-edit-permissions|20261219-own-profile-rpc-message|20261228-profile-password-visibility)/.test(adminDashboard);
  })()],
  ["expired assignment history cleanup records each deleted assignment in the audit trail as System", (() => {
    const assignmentRetentionMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612090014_audit_assignment_retention_deletions.sql"),
      "utf8"
    );
    return /cron\.schedule\([\s\S]*?select public\.execute_retention\(\)/i.test(fs.readFileSync(
      path.join(root, "supabase/migrations/202612090003_configurable_data_retention.sql"),
      "utf8"
    ))
      && /coalesce\(ended_at, assigned_at\) < now\(\) - make_interval\(days => assignment_days\)/.test(assignmentRetentionMigration)
      && /returning id, status::text as assignment_status, employee_id, device_id, assigned_at, ended_at/.test(assignmentRetentionMigration)
      && /null,\s*'system',\s*'System',\s*'DELETE',\s*'assignment'/.test(assignmentRetentionMigration)
      && /'Device Assignment'/.test(assignmentRetentionMigration)
      && /'assignment_history_retention'/.test(assignmentRetentionMigration)
      && /get diagnostics removed_assignments = row_count/i.test(assignmentRetentionMigration);
  })()],
  ["General Settings exposes the requested activity switches and both are persisted and enforced for employee extensions", /Session Activity Tracking[\s\S]*?Monitor employee activity on assigned devices\.[\s\S]*?Activity Status Updates[\s\S]*?Sync activity status at regular intervals\./.test(adminApplication) && /trackingEnabled: trackingToggle\.checked/.test(adminApplication) && /monitoring_enabled: values\.trackingEnabled/.test(adminApplication) && /sync_enabled: values\.syncEnabled/.test(adminApplication) && /get_employee_session_activity_tracking_enabled/.test(extensionBackground) && /sessionActivityTrackingEnabled[\s\S]*?set_work_session_idle/.test(extensionBackground) && /create or replace function public\.get_employee_session_activity_tracking_enabled\(\)/i.test(employeeSessionActivityTrackingMigration) && /current_employee_id\(\) is null and not public\.is_admin\(\)/.test(employeeSessionActivityTrackingMigration) && /Session Activity Tracking/.test(sessionActivityTrackingReleaseMigration) && /Activity Status Updates/.test(sessionActivityTrackingReleaseMigration)],
  ["Demo and published update history includes General Settings features, and active admins or IT Staff see the update dialog after sign-in", /const demoReleases = \[\{[\s\S]*?version: "1\.1\.0"[\s\S]*?System Preferences[\s\S]*?Dashboard Defaults/.test(adminApplication) && /publishedReleases = demoReleases[\s\S]*?renderUpdateHistory\(\)/.test(adminApplication) && /System Preferences and Dashboard Defaults/.test(generalSettingsReleaseMigration) && /Unified General Settings Save/.test(generalSettingsReleaseMigration) && /loctiv-show-update-log[\s\S]*?\["administrator", "it_staff"\]\.includes\(profiles\[0\]\.role\)/.test(adminApplication) && /update-log-pending/.test(adminApplication + adminStyles) && /!\["administrator", "it_staff"\]\.includes\(identity\.profile\.role\)/.test(supabaseClient)],
  ["General Settings preferences are saved through the shared action and applied to dates, times, tables, page routing, and the dashboard chart", ["general-time-zone", "general-date-format", "general-time-format", "general-language", "general-landing-page", "general-rows-per-page", "general-dashboard-date-range"].every((id) => adminApplication.includes(`id="${id}"`)) && adminApplication.includes('key: "in.(heartbeat_settings,system_preferences,dashboard_defaults)"') && adminApplication.includes('key: "system_preferences"') && adminApplication.includes('key: "dashboard_defaults"') && /applyGeneralSettingsCache\(values\.systemPreferences, values\.dashboardDefaults\)/.test(adminApplication) && /createTablePagination[\s\S]*?let pageSize = activeDashboardDefaults\.rows_per_page/.test(adminApplication) && /const landingRoute = initialRoute === "dashboard"[\s\S]*?hrefForRoute\(landingRoute\)/.test(adminApplication) && /trendDays = activeDashboardDefaults\.date_range_days/.test(adminApplication) && /localDateTimeToUtc\(start, timeZone\)/.test(adminApplication) && /formatSystemDate\(date\)/.test(adminApplication) && /\.general-settings-controls\s*\{[^}]*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/s.test(adminStyles)],
  ["Update History is the only release dialog view and loads published history with version-aware dismissal", /query\("extension_versions"[\s\S]*?is_published: "eq\.true"[\s\S]*?renderUpdateHistory\(\)/.test(adminApplication) && /id="update-log-history-title">Update History/.test(adminDashboard) && !/data-update-log-current|data-update-log-history-view|update-log-card/.test(adminDashboard) && /data-update-log-session-dismiss/.test(adminDashboard) && /dismissedReleaseKey, releaseDismissalVersion\(\)/.test(adminApplication) && /color:\s*var\(--text\)/.test(adminStyles.slice(adminStyles.indexOf(".update-log-dialog {"), adminStyles.indexOf(".update-log-dialog::backdrop"))) && /add column if not exists title text/i.test(updateAnnouncementMigration) && /on conflict \(version\) do nothing/i.test(updateAnnouncementMigration)],
  ["individual IT Staff permissions expose parent restriction, mixed status, and safe unsaved-change controls", /This module is restricted\.[\s\S]*?Allow module access/.test(adminApplication) && /effectiveState\(`\$\{moduleKey\}\.access`, workingOverridesFor\(employeeId\)\) === "denied"/.test(adminApplication) && /status\.textContent = mixed \? "Mixed" : restricted \? "Restricted" : overrideCount \? "Customized" : "Inherited"/.test(adminApplication) && /const confirmationDetails = bulk[\s\S]*?selectedNames\[0\]/.test(adminApplication) && adminApplication.includes("Discard ${changedPermissionCount()} unsaved permission change") && /showAppConfirm\(confirmationDetails, bulk \? "Apply Changes" : "Save Changes"\)/.test(adminApplication) && /data-module-action="reset"/.test(adminApplication) && /data-permission-level="\$\{level\}"/.test(adminApplication) && adminApplication.includes('Page Access`, "page")') && adminApplication.includes('permissionStateMarkup(permissionKey, label, "action")')],
  ["individual employee Settings assignments include available non-admin tabs and inherit empty-action pages from Settings view access", (() => {
    const settingsPagesStart = adminApplication.indexOf("  const individualPermissionPages = {");
    const settingsPagesEnd = adminApplication.indexOf("\n  };", settingsPagesStart);
    const settingsPages = adminApplication.slice(settingsPagesStart, settingsPagesEnd);
    return ["schedule_policy", "notifications", "theme", "privacy", "retention", "overtime"]
      .every((page) => settingsPages.includes(`["${page}"`))
      && settingsPages.includes('"Appearance"')
      && settingsPages.includes('"Privacy & Data"')
      && !settingsPages.includes('["roles"')
      && !settingsPages.includes('["account_security"')
      && !settingsPages.includes("settings.credentials.manage")
      && /return pageActions\.length[\s\S]*?permissions\.some\(\(\[key\]\) => key\.endsWith\("\.view"\)/.test(adminApplication)
      && /app\.js\?v=(?:20261209-retention-module-stack|20261212-unified-login|20261212-password-toggle-reset|20261212-inactive-employee-id-allocation|20261212-permanent-employee-delete|20261212-delete-backend-fix|20261215-extension-management|20261215-individual-permission-card|20261215-demo-access-individual-tab|20261215-admin-auth-redirect-fix|20261215-notification-read-layout|20261215-demo-access-group|20261215-itstaff-permission-init|20261215-global-demo-access-group|20261216-employee-success-only|20261217-website-schedule-source|20261217-latest-schedule-range|20261217-linked-schedule-range|20261219-primary-admin-role-protection|20261219-own-profile-global|20261219-role-access-save|20261219-global-profile-access|20261219-view-tabs-fix|20261219-unified-access-save|20261219-retention-protection|20261219-employee-edit-permissions|20261219-own-profile-rpc-message|20261220-bulk-permission-assignments|20261228-profile-password-visibility)/.test(adminDashboard)
  })()],
  ["IT Staff permission assignments support multi-select, mixed states, confirmed changes, and atomic audit logging", (() => {
    const initStart = adminApplication.indexOf("  function initializeIndividualEmployeePermissions()");
    const initEnd = adminApplication.indexOf("\n  function initializeRoleAccessOverview()", initStart);
    const permissionEditor = adminApplication.slice(initStart, initEnd);
    return /data-employee-select-all/.test(adminApplication)
      && /data-employee-clear-selection/.test(adminApplication)
      && /type="checkbox" data-employee-select/.test(adminApplication)
      && /const getVisibleEmployees = \(\) =>[\s\S]*?const renderEmployeeList = \(\) =>/.test(permissionEditor)
      && /selectedPermissionState = \(permissionKey\) =>[\s\S]*?mixed: states\.some/.test(permissionEditor)
      && /bulkChanges\.set\(permissionKey, state\)/.test(permissionEditor)
      && /Discard \$\{changedPermissionCount\(\)\} unsaved permission change/.test(permissionEditor)
      && /set_employee_permission_overrides_bulk/.test(permissionEditor)
      && /Only the states you changed will be updated; other mixed settings will remain unchanged/.test(permissionEditor)
      && /create or replace function public\.set_employee_permission_overrides_bulk/i.test(bulkEmployeePermissionMigration)
      && /perform public\.set_employee_permission_overrides\(target_employee_id, next_overrides\)/i.test(bulkEmployeePermissionMigration)
      && /insert into public\.audit_logs[\s\S]*?'bulk_permission_update'[\s\S]*?'employee_ids'[\s\S]*?'modules'[\s\S]*?'changes'/i.test(bulkEmployeePermissionMigration)
      && /revoke execute on function public\.set_employee_permission_overrides_bulk\(uuid\[\], jsonb\)[\s\S]*?from public, anon/i.test(bulkEmployeePermissionMigration)
      && /grant execute on function public\.set_employee_permission_overrides_bulk\(uuid\[\], jsonb\)[\s\S]*?to authenticated/i.test(bulkEmployeePermissionMigration);
  })()],
  ["individual employee assignments cover every non-admin module tab and allow the new tab keys through the save RPC", (() => {
    const requiredTabs = [
      '"Website Usage"', '"Shift Schedule"', '"Schedule Templates"', '"Create Schedule"',
      '"Schedule History / Logs"', '"Website Schedule"', '"Blocked Templates"', '"Employees"',
      '"Device Inventory"', '"Active Assignments"', '"Assignment History"',
      '"Device Registration Requests"', '"Open Tickets"', '"Ticket Records"', '"Categories"',
      '"Priority"', '"General"', '"Schedule Policy"', '"Notifications"',
      '"Appearance"', '"Privacy & Data"', '"Retention"', '"Overtime"'
    ];
    const newPermissionKeys = [
      "schedule.pages.templates.access", "schedule.pages.create.access", "schedule.pages.history.access",
      "blocking.pages.templates.access", "assign_device.pages.registration_requests.access",
      "tickets.pages.all.access", "tickets.pages.categories.access", "tickets.pages.priorities.access",
      "settings.pages.schedule_policy.access", "settings.pages.notifications.access",
      "settings.pages.privacy.access", "settings.pages.overtime.access"
    ];
    const permissionAllowlistStart = individualPermissionTabMigration.indexOf("or coalesce(override_item.value->>'permission_key'");
    const permissionAllowlistEnd = individualPermissionTabMigration.indexOf("or not (", permissionAllowlistStart);
    const permissionAllowlist = individualPermissionTabMigration.slice(permissionAllowlistStart, permissionAllowlistEnd);
    return requiredTabs.every((tab) => adminApplication.includes(tab))
      && newPermissionKeys.every((key) => individualPermissionTabMigration.includes(`'${key}'`))
      && /pagePermissions\.length \? `[\s\S]*?Action Permissions/.test(adminApplication)
      && !permissionAllowlist.includes("'settings.pages.roles.access'")
      && !permissionAllowlist.includes("'settings.credentials.manage'")
      && !permissionAllowlist.includes("'settings.pages.account_security.access'")
      && /delete from public\.employee_permission_overrides[\s\S]*?settings\.credentials\.manage[\s\S]*?settings\.pages\.account_security\.access/s.test(individualPermissionTabMigration)
      && /create or replace function public\.set_employee_permission_overrides/i.test(individualPermissionTabMigration);
  })()],
  ["individual IT Staff assignment tab uses the shared card style and responsive permission controls", /<article class="role-access-card individual-permissions-card"[\s\S]*?Set individual permission overrides for active IT Staff accounts/.test(adminApplication) && /\.individual-permissions-card > \.panel-heading/.test(adminStyles) && /\.role-access-inner-tabs\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s.test(adminStyles) && /\.role-access-tab\.active\s*\{[^}]*border-bottom-color:\s*var\(--primary\);[^}]*color:\s*var\(--primary\)/s.test(adminStyles) && /\.employee-module-card summary\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+100px\s+100px\s+18px/s.test(adminStyles) && /\.employee-permission-row\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+216px/s.test(adminStyles) && /\.employee-permission-states\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)/s.test(adminStyles) && /@media \(max-width: 480px\)/.test(adminStyles) && !/\.role-access-global-setting-actions\s*\{/.test(adminStyles) && /app\.css\?v=(?:20261215-individual-permission-card|20261215-notification-read-layout|20261215-demo-access-group|20261215-itstaff-permission-init|20261215-global-demo-access-group|20261216-employee-success-only|20261217-success-modal-large|20261217-success-modal-vertical|20261217-success-modal-employee-size|20261219-role-access-save|20261219-demo-access-footer|20261219-global-profile-access|20261219-unified-access-save|20261219-retention-protection|20261220-bulk-permission-assignments|20261222-ticket-overview-module)/.test(adminDashboard)],
  ["view tabs bind immediately after route content renders", (() => {
    const binderStart = adminApplication.indexOf("  function bindRenderedTabs() {");
    const renderStart = adminApplication.indexOf("  function render() {", binderStart);
    const bindCall = adminApplication.indexOf("    bindRenderedTabs();", renderStart);
    const notificationLoad = adminApplication.indexOf("    loadDashboardNotifications();", bindCall);
    const tabBinder = adminApplication.slice(binderStart, renderStart);
    return binderStart >= 0
      && renderStart > binderStart
      && bindCall > renderStart
      && notificationLoad > bindCall
      && /document\.querySelectorAll\("\.module-tab"\)[\s\S]*?button\.addEventListener\("click"/.test(tabBinder)
      && /document\.querySelectorAll\("\[data-role-access-tab\]"\)[\s\S]*?workspace\.querySelectorAll\("\[data-role-access-panel\]"\)[\s\S]*?initializeIndividualEmployeePermissions\(\)/s.test(tabBinder);
  })()],
  ["Demo Access and Own Profile are saved independently as global settings", (() => {
    const viewStart = adminApplication.indexOf("  function roleAccessOverviewView() {");
    const viewEnd = adminApplication.indexOf("\n  const defaultScheduleNightPolicy", viewStart);
    const individualViewStart = adminApplication.indexOf("  function individualEmployeePermissionsView() {");
    const globalViewStart = adminApplication.indexOf("  function globalAccessSettingsView() {");
    const globalViewEnd = adminApplication.indexOf("\n  function roleAccessOverviewView()", globalViewStart);
    const employeeInitStart = adminApplication.indexOf("  function initializeIndividualEmployeePermissions()");
    const individualViewEnd = globalViewStart;
    if (viewStart < 0 || viewEnd < 0 || individualViewStart < 0 || globalViewStart < 0 || globalViewEnd < 0 || employeeInitStart < 0) return false;
    const roleAccessView = adminApplication.slice(viewStart, viewEnd);
    const globalView = adminApplication.slice(globalViewStart, globalViewEnd);
    const individualView = adminApplication.slice(individualViewStart, individualViewEnd);
    const employeeSaveFooter = individualView.slice(individualView.indexOf("employee-permission-footer"));
    const employeeSaveHandler = adminApplication.slice(
      adminApplication.indexOf('saveButton.addEventListener("click"', employeeInitStart),
      adminApplication.indexOf("\n    searchInput.addEventListener", employeeInitStart)
    );
    const globalSaveHandler = adminApplication.slice(
      adminApplication.indexOf('globalAccessSaveButton.addEventListener("click"'),
      adminApplication.indexOf("\n    loadExtensionDemoAccess();")
    );
    return /data-role-access-panel="role-permissions"[\s\S]*?\$\{globalAccessSettingsView\(\)\}/.test(roleAccessView)
      && /<h2 id="global-access-settings-heading">Global Access Settings/.test(globalView)
      && /These settings apply system-wide and are saved separately from individual employee permissions/.test(globalView)
      && /id="extension-demo-access-select"[\s\S]*?<option value="enabled">Enable<\/option>[\s\S]*?<option value="disabled">Disable<\/option>/.test(globalView)
      && /id="own-profile-access-select"[\s\S]*?<option value="enabled">Enable<\/option>[\s\S]*?<option value="disabled">Disable<\/option>/.test(globalView)
      && /id="global-access-settings-save"[^>]*>Save Global Settings<\/button>/.test(globalView)
      && !individualView.includes("extension-demo-access-select")
      && !individualView.includes("own-profile-access-select")
      && /extensionDemoAccessSelect\.addEventListener\("change"/.test(adminApplication)
      && /ownProfileAccessSelect\.addEventListener\("change"/.test(adminApplication)
      && /id="employee-permission-save"[^>]*>Save Changes<\/button>/.test(employeeSaveFooter)
      && !/getPendingGlobalAccessSettings|savePendingGlobalAccessSettings/.test(employeeSaveHandler)
      && /savePendingGlobalAccessSettings\(\)/.test(globalSaveHandler)
      && /settings\[setting\.settingKey\] = setting\.select\.value === "enabled"/.test(adminApplication)
      && /rpcName:\s*"set_extension_demo_access"/.test(adminApplication)
      && /rpcName:\s*"set_own_profile_edit_access"/.test(adminApplication)
      && /Unsaved global changes/.test(adminApplication)
      && !/<option value="" selected disabled>Loading…<\/option>/.test(globalView)
      && /extensionDemoAccessSelect\.selectedIndex = -1/.test(adminApplication)
      && /ownProfileAccessSelect\.selectedIndex = -1/.test(adminApplication)
      && /formatGlobalAccessRpcError/.test(adminApplication)
      && /Apply migration 202612190009_restore_global_own_profile_access\.sql to the live database/.test(adminApplication)
      && /readDemoSettings\(\)\.own_profile_edit_access !== false/.test(adminApplication)
      && /<strong id="extension-demo-access-heading">Demo Access<\/strong><small>Global<\/small>/.test(globalView);
  })()],
  ["read and unread notification items share the same content and dismiss columns", /\.dashboard-notification-link\s*\{[^}]*grid-column:\s*2/s.test(adminStyles) && /\.notification-panel-list \.notification-dismiss\s*\{[^}]*grid-column:\s*3/s.test(adminStyles)],
  ["opening a notification marks it read and changes its text to muted grey", /notification\.is_read \? " is-read" : ""/.test(adminApplication) && /link\.closest\("\.dashboard-notification-item"\)\?\.classList\.add\("is-read"\)/.test(adminApplication) && /querySelectorAll\("\.dashboard-notification-item"\)\.forEach\(\(item\) => item\.classList\.add\("is-read"\)\)/.test(adminApplication) && /\.dashboard-notification-item\.is-read \.dashboard-notification-copy strong[\s\S]*?color:\s*var\(--secondary-text\)/.test(adminStyles)],
  ["sidebar version link centers the label, shows its indicator circle, and omits the date", /class="version-indicator"><\/span>/.test(adminDashboard) && /class="version-long">Version 1\.2\.0<\/span>/.test(adminDashboard) && /class="version-short">v1\.2\.0<\/span>/.test(adminDashboard) && !/version-date|<time class="version-date"/.test(adminDashboard + adminApplication + adminStyles) && /versionLink\.setAttribute\("aria-label", `Version \$\{versionNumber\}\. View update log`\)/.test(adminApplication) && /versionLink\.addEventListener\("click"/.test(adminApplication) && /\.version-link\s*\{[^}]*justify-content:\s*center;[^}]*text-align:\s*center/s.test(adminStyles) && /\.version-indicator\s*\{[^}]*background:\s*var\(--primary\)/s.test(adminStyles) && /body\.sidebar-collapsed \.version-link\s*\{[^}]*gap:\s*6px/.test(adminStyles) && !/body\.sidebar-collapsed \.sidebar \.brand > span,\s*body\.sidebar-collapsed \.nav-link > span:last-child,\s*body\.sidebar-collapsed \.version-indicator/.test(adminStyles)],
  ["General Settings cards use the existing theme palette without decorative icons and retain the shared save action", /general-settings-sections/.test(adminApplication) && /id="general-work-heading">Work Session &amp; Activity/.test(adminApplication) && /id="general-preferences-heading">System Preferences/.test(adminApplication) && /id="general-dashboard-heading">Dashboard Defaults/.test(adminApplication) && /id="general-system-heading">System Information/.test(adminApplication) && /id="general-settings-save"/.test(adminApplication) && !/id="idle-threshold-save"|id="general-auto-sync-save"/.test(adminApplication) && !/general-settings-icon/.test(adminApplication + adminStyles) && /background:\s*var\(--card\)/.test(adminStyles.slice(adminStyles.indexOf(".general-settings-section {"), adminStyles.indexOf(".general-settings-section-heading"))) && /general-system-name/.test(adminApplication) && /document\.title\.replace\(.*Admin/.test(adminApplication) && /latestRelease\?\.version \|\| "Unavailable"/.test(adminApplication) && /latestRelease\?\.release_date[\s\S]*?releaseDateLabel\(latestRelease\.release_date\)/.test(adminApplication) && /general-system-info-list/.test(adminStyles) && /\.general-settings-sections\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s.test(adminStyles)           && /app\.js\?v=(?:20261222-ticket-overview-module|20261209-retention-module-stack|20261212-unified-login|20261212-password-toggle-reset|20261212-inactive-employee-id-allocation|20261212-permanent-employee-delete|20261212-delete-backend-fix|20261215-extension-management|20261215-individual-permission-card|20261215-demo-access-individual-tab|20261215-admin-auth-redirect-fix|20261215-notification-read-layout|20261215-demo-access-group|20261215-itstaff-permission-init|20261215-global-demo-access-group|20261216-security-privacy|20261215-v1\.2\.0-notification-toasts|20261216-employee-success-only|20261217-website-schedule-source|20261217-latest-schedule-range|20261217-linked-schedule-range|20261218-website-data-analytics|20261219-primary-admin-role-protection|20261219-own-profile-global|20261219-role-access-save|20261219-global-profile-access|20261219-view-tabs-fix|20261219-unified-access-save|20261219-retention-protection|20261219-employee-edit-permissions|20261219-own-profile-rpc-message|20261228-profile-password-visibility)/.test(adminDashboard)],
  ["individual permissions are limited to active IT Staff and the save RPC validates role and permission keys", /<h2>IT Staff<\/h2>/.test(adminApplication) && /employee\.role === "it_staff"/.test(adminApplication) && /roleAssignments\[employee\.profile_id \|\| employee\.id\] \|\| employee\.role \|\| \(index === 1 \? "it_staff" : "employee"\)/.test(adminApplication) && /target_profile\.role <> 'it_staff'/.test(individualPermissionMigration) && /permission_key', ''\) not in \(/.test(individualPermissionMigration) && /previous_overrides[\s\S]*?new_overrides/.test(individualPermissionMigration)],
  ["assignment termination compares assignment UUIDs safely", (() => {
    const terminationMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612170002_fix_assignment_termination_uuid_comparison.sql"),
      "utf8"
    );
    return /assignment_id::text = p_assignment_id::text/.test(terminationMigration)
      && /terminate_employee_device_assignment\(uuid\)/.test(terminationMigration);
  })()],
  ["assignment audit notifications cast UUID values before regex checks", (() => {
    const notificationMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612170003_fix_audit_notification_uuid_regex.sql"),
      "utf8"
    );
    return /affected_employee_id::text ~\*/.test(notificationMigration)
      && /notify_audit_actor\(\)/.test(notificationMigration);
  })()],
  ["the shift schedule displays the IT Staff role with its readable label", /it_staff:\s*"IT Staff"/.test(adminApplication) && /role:\s*\(\{\s*administrator:\s*"Administrator"/.test(adminApplication)],
  ["employee action menus escape the scroll container and stay within the viewport", /details\.matches\("\.assignment-actions, \.device-inventory-actions, \.employee-directory-actions"\)/.test(adminApplication) && /menu\.style\.position = "fixed"/.test(adminApplication) && /\.employee-directory-actions \.schedule-template-menu\s*\{[^}]*max-height:\s*calc\(100vh - 16px\);[^}]*overflow-y:\s*auto/s.test(adminStyles)],
  ["the own-profile permission is globally controlled for IT Staff and Administrators without individual overrides", (() => {
    const selfProfilePermissionMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612150006_employee_self_profile_permission.sql"),
      "utf8"
    );
    const employeePermissions = adminApplication.slice(
      adminApplication.indexOf('["employees", "Employee"'),
      adminApplication.indexOf('["devices", "Device"')
    );
    const individualViewStart = adminApplication.indexOf("  function individualEmployeePermissionsView() {");
    const roleAccessViewStart = adminApplication.indexOf("  function roleAccessOverviewView() {");
    const ownProfileGlobalCardStart = adminApplication.indexOf(
      'class="employee-module-card employee-profile-global-card"',
      individualViewStart
    );
    return !employeePermissions.includes("employees.profile.edit")
      && /employee-profile-global-card[\s\S]*?Own Profile[\s\S]*?System-wide[\s\S]*?every active IT Staff member and Administrator/.test(adminApplication)
      && ownProfileGlobalCardStart > individualViewStart
      && ownProfileGlobalCardStart < roleAccessViewStart
      && !/employee-profile-permission-card/.test(adminApplication)
      && !/permissionStateMarkup\("employees\.profile\.edit"/.test(adminApplication)
      && /canEditOwnProfile\(\)/.test(adminApplication)
      && /readonly-message/.test(adminApplication)
      && adminApplication.includes("Own Profile editing is disabled. Ask an administrator to enable it in Roles & Access.")
      && /canEditProfile \? `[\s\S]*?<div class="form-actions">[\s\S]*?Reset[\s\S]*?Save changes[\s\S]*?` : ""/.test(adminApplication)
      && /set_employee_permission_overrides_without_notifications/.test(selfProfilePermissionMigration)
      && /profiles update self or permitted staff/.test(selfProfilePermissionMigration)
      && /public\.has_system_permission\('employees\.profile\.edit'\)/.test(selfProfilePermissionMigration)
      && /insert into public\.role_permissions\(role, permission\)[\s\S]*?\('administrator', 'employees\.profile\.edit'\)[\s\S]*?\('it_staff', 'employees\.profile\.edit'\)/.test(ownProfilePermissionGlobalMigration)
      && /delete from public\.employee_permission_overrides[\s\S]*?permission_key = 'employees\.profile\.edit'/.test(ownProfilePermissionGlobalMigration)
      && /check \(permission_key <> 'employees\.profile\.edit'\)/.test(ownProfilePermissionGlobalMigration)
      && /get_own_profile_edit_access/.test(ownProfileAccessControlMigration)
      && /set_own_profile_edit_access/.test(ownProfileAccessControlMigration)
      && /insert into public\.system_settings\(key, value\)[\s\S]*?own_profile_edit_access[\s\S]*?true/.test(ownProfileAccessControlMigration)
      && /if not public\.is_administrator\(\)[\s\S]*?Administrator access is required/.test(ownProfileAccessControlMigration)
      && /p_permission = 'employees\.profile\.edit'[\s\S]*?return false/.test(ownProfileAccessControlMigration)
      && /profiles update self or permitted staff[\s\S]*?get_own_profile_edit_access/.test(ownProfileAccessControlMigration)
      && /ownProfileEditAccessEnabled/.test(adminApplication)
      && /permission_key !== "employees\.profile\.edit"/.test(adminApplication)
      && /p_permission <> 'employees\.profile\.edit'/.test(fs.readFileSync(
        path.join(root, "supabase/migrations/202612160002_own_profile_permission_independence.sql"),
        "utf8"
      ));
  })()],
  ["confirmed Supabase email changes sync profiles and pending changes do not replace the current profile email", (() => {
    const profileEmailMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612160001_sync_profile_email_after_auth_email_change.sql"),
      "utf8"
    );
    const profileEmailReconciliationMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612160003_reconcile_profile_email_with_auth.sql"),
      "utf8"
    );
    return /after update of email on auth\.users/i.test(profileEmailMigration)
      && /set email = lower\(new\.email\)/i.test(profileEmailMigration)
      && /update public\.profiles as profile[\s\S]*from auth\.users as auth_user[\s\S]*profile\.email is distinct from lower\(auth_user\.email\)/i.test(profileEmailReconciliationMigration)
      && /updateAuthUser\(authUpdates, session\)[\s\S]*?confirmedEmail[\s\S]*?emailChangePending/.test(adminApplication)
      && /const email = isLiveMode \? liveUser\?\.email \|\| liveProfile\?\.email/.test(adminApplication)
      && /Confirm the email change using the link sent to your new address/.test(adminApplication)
      && /confirm the change using the link sent to your new address[\s\S]*?sign in with your previous email/i.test(loginApplication)
      && /update\("profiles"[\s\S]*?full_name: name,\s*phone/.test(adminApplication);
  })()],
  ["audit role labels display IT Staff instead of the internal role key", /roleDisplayNames\.get\(item\.actor_role\)[\s\S]*?IT Staff/.test(adminApplication)],
  ["profile update limits use a clear message, a valid alert icon, and avoid redundant authentication updates", /script\[src\*="\/assets\/js\/app\.js"\]/.test(adminApplication) && /new URL\("delete\.png", appAssetsUrl\)/.test(adminApplication) && /only request this after\\s\+\(\\d\+\)/.test(adminApplication) && /metadataChanged[\s\S]*?if \(Object\.keys\(authUpdates\)\.length\)/.test(adminApplication)],
  ["live employee number generation reserves inactive records excluded from the directory", /const allEmployeeNumbers = \[[\s\S]*?reservedEmployeeNumbers[\s\S]*?employees\.map\(\(employee\) => employee\.employee_number\)/.test(adminApplication) && /reservedEmployeeNumbers = new Set\(employeeRecords[\s\S]*?const activeEmployeeRecords = employeeRecords\.filter\(\(employee\) => employee\.status !== "inactive"\)/.test(adminApplication)],
  ["employee password toggles reset their visible state and accessible labels when the editor reopens", /passwordInput\.type = "password";\s*employeeConfirmPasswordInput\.type = "password";[\s\S]*?passwordToggle\.setAttribute\("aria-label", "Show password"\)[\s\S]*?confirmPasswordToggle\.setAttribute\("aria-label", "Show confirm password"\)/.test(adminApplication) && adminApplication.includes('const label = `${show ? "Hide" : "Show"} ${input === passwordInput ? "password" : "confirm password"}`;')],
  ["Auto Sync status reflects real heartbeats and the setting pauses employee monitoring sync", /id="monitoring-sync-status"/.test(adminDashboard) && /id="general-auto-sync"/.test(adminApplication) && /id="general-settings-save"/.test(adminApplication) && /sync_enabled: values\.syncEnabled/.test(adminApplication) && /heartbeat_logs[\s\S]*?order: "received_at\.desc"[\s\S]*?Date\.now\(\) - Date\.parse\(lastHeartbeat\) <= 120000/.test(adminApplication) && /get_employee_monitoring_sync_enabled/.test(extensionBackground) && /syncEnabled !== true[\s\S]*?setDetectionInterval\(24 \* 60 \* 60\)/.test(extensionBackground) && /create or replace function public\.get_employee_monitoring_sync_enabled\(\)/i.test(employeeMonitoringAutoSyncMigration) && /current_employee_id\(\) is null and not public\.is_admin\(\)/.test(employeeMonitoringAutoSyncMigration) && /revoke all on function public\.get_employee_monitoring_sync_enabled\(\) from public, anon/i.test(employeeMonitoringAutoSyncMigration) && /grant execute on function public\.get_employee_monitoring_sync_enabled\(\) to authenticated/i.test(employeeMonitoringAutoSyncMigration) && /sync_enabled: values\.syncEnabled/.test(adminApplication) && /dirty \? "Unsaved changes"/.test(adminApplication)],
  ["Settings module omits the generic Export Logs action", /key !== "devices" && key !== "settings" \? `<button id="export-logs"/.test(adminApplication)],
  ["sidebar toggle is on the top boundary of the navigation", /<\/aside>\s*<button id="sidebar-minimize"/.test(adminDashboard) && /\.sidebar-minimize\s*\{[^}]*position:\s*fixed;[^}]*top:\s*46px;[^}]*left:\s*232px/.test(adminStyles) && /body\.sidebar-collapsed \.sidebar-minimize\s*\{\s*left:\s*62px/.test(adminStyles) && /@media \(max-width: 760px\) \{\s*\.sidebar-minimize\s*\{\s*display:\s*none/.test(adminStyles)],
  ["sidebar collapse and expand no longer show a toast", /minimizeButton\.addEventListener\("click", \(\) => \{[\s\S]*?minimizeButton\.title = collapsed \? "Expand sidebar" : "Minimize sidebar";\s*\}\);/.test(adminApplication) && !/showActionFeedback\(collapsed \? "Sidebar minimized\."/.test(adminApplication)],
  ["dashboard ticket overview uses live ticket records and the same local demo ticket store as Ticket Management", /function renderDashboardTicketOverview\(tickets, isDemo = false\)/.test(adminApplication) && /function loadDashboardTicketOverview\(\)/.test(adminApplication) && /loctiv-demo-admin-tickets/.test(adminApplication) && /query\("tickets", \{\s*select: "id,status"/.test(adminApplication) && /data-dashboard-ticket-note/.test(adminApplication) && /href="\/ticket\.html" class="dashboard-panel-badge">View Tickets/.test(adminApplication) && /loadDashboardTicketOverview\(\);/.test(adminApplication) && !/Illustrative demo ticket counts/.test(adminApplication)],
  ["notification records link to payload-derived modules and render complete messages with individual dismiss controls", /function notificationTarget\(notification\)[\s\S]*?const requestId = payload\.request_id \|\| payload\.device_approval_request_id[\s\S]*?recordId: requestId \|\| entityId[\s\S]*?function renderNotificationList\(list, notifications\)[\s\S]*?dashboard-notification-link" href="\$\{notificationHref\(notification\)\}[\s\S]*?escapeHtml\(notification\.body \|\| notification\.type[\s\S]*?class="notification-dismiss"/.test(adminApplication) && /notification-panel-list/.test(adminDashboard)],
  ["unified notifications remain available in the Admin dashboard while the extension notification feature is removed", (() => {
    const unifiedNotificationMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612090017_unified_notifications.sql"),
      "utf8"
    );
    const rolePromotionFunction = fs.readFileSync(
      path.join(root, "supabase/functions/role-promotion/index.ts"),
      "utf8"
    );
    return /notifications_dedupe_key_idx/.test(unifiedNotificationMigration)
      && /normalize_notification_type/.test(unifiedNotificationMigration)
      && /notify_audit_actor[\s\S]*?after insert on public\.audit_logs/i.test(unifiedNotificationMigration)
      && /if new\.status = 'success'[\s\S]*?affected_profile_id := new\.entity_id::uuid[\s\S]*?'affected_profile_id', affected_profile_id/.test(unifiedNotificationMigration)
      && /'BULK_DELETE'/.test(unifiedNotificationMigration)
      && /set_employee_permission_overrides_without_notifications[\s\S]*?recipient_profile_id[\s\S]*?System permissions updated/.test(unifiedNotificationMigration)
      && /execute_retention_without_notifications/.test(unifiedNotificationMigration)
      && /actor_role,\s*actor_name[\s\S]*?'system',\s*'System'/.test(unifiedNotificationMigration)
      && /Retention cleanup failed/.test(unifiedNotificationMigration)
      && /Your account role changed[\s\S]*?role-change:' \|\| audit_event_id::text/.test(unifiedNotificationMigration)
      && /userClient\.rpc\("promote_profile_role"/.test(rolePromotionFunction)
      && /loadDashboardNotifications\(\);/.test(adminApplication)
      && /startDashboardNotificationPolling[\s\S]*?if \(!document\.hidden\) loadDashboardNotifications\(\);[\s\S]*?visibilitychange/.test(adminApplication)
      && !/class="home-card employee-notification-center"/.test(extensionPopup)
      && !/loadEmployeeNotifications|employee-notification|employeeNotification/.test(extensionPopupScript)
      && !/pollEmployeeNotifications|markEmployeeNotificationRead|employeeNotificationsAlarm|chrome\.notifications|supabaseRest\("notifications"/.test(extensionBackground)
      && !/employee-notification/.test(extensionPopupStyles)
      && !extensionManifest.permissions.includes("notifications");
  })()],
  ["version 1.2.0 release notes and ticket notifications reach the assigned profile and active dashboard", (() => {
    const ticketNotificationMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612150004_ticket_assignment_notifications.sql"),
      "utf8"
    );
    const releaseMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612150005_publish_120_release_notes.sql"),
      "utf8"
    );
    return /version: "1\.2\.0"[\s\S]*?release_date: "2026-12-15"[\s\S]*?Ticket Update Alerts/.test(adminApplication)
      && /version-link[^>]*Version 1\.2\.0/.test(adminDashboard)
      && /v1\.2\.0/.test(loginPage)
      && /'1\.2\.0'[\s\S]*?'2026-12-15'[\s\S]*?Ticket Update Alerts/.test(releaseMigration)
      && /new\.entity_type in \('tickets', 'ticket'\)[\s\S]*?new\.new_values->>'assigned_to'[\s\S]*?affected_profile_id[\s\S]*?'toast_on_delivery', true/s.test(ticketNotificationMigration)
      && /'toast_on_delivery', new\.status <> 'success' or new\.entity_type in \('tickets', 'ticket'\)/.test(ticketNotificationMigration)
      && /payload\.module !== "Ticket Management"/.test(adminApplication)
      && /sessionStorage\.setItem\(notificationToastRestoreKey/.test(adminApplication)
      && /restorePendingNotificationToast[\s\S]*?showActionFeedback\(toast\.message, toast\.severity\)/.test(adminApplication);
  })()],
  ["notification opening marks the recipient's record read and carries its unique payload ID into navigation", /async function markNotificationRead\(notification\)[\s\S]*?LOCTIV_SUPABASE\.update\("notifications"[\s\S]*?\{ is_read: true \}/.test(adminApplication) && /async function openNotification\(notification\)[\s\S]*?sessionStorage\.setItem\(notificationNavigationStorageKey, JSON\.stringify\(target\)\)/.test(adminApplication)],
  ["smart notification navigation activates the requested tab and reveals matching rows after clearing filters", /function readPendingNotificationNavigation\(\)[\s\S]*?function completeNotificationNavigation\(moduleKey, revealRecord\)[\s\S]*?revealRecord\(target\.recordId\)/.test(adminApplication) && /document\.querySelectorAll\("\.module-tab"\)\.forEach\(\(button\) => \{\s*const active = button\.dataset\.tab === pendingTarget\.tab;[\s\S]*?panel\.classList\.toggle\("active", panel\.dataset\.tabPanel === pendingTarget\.tab\)/.test(adminApplication) && /searchInput\.value = "";\s*departmentFilter\.value = "";\s*positionFilter\.value = "";\s*connectionFilter\.value = "";\s*workSessionFilter\.value = "";\s*render\(\);\s*return employeePagination\.revealRecord\(recordId\)/.test(adminApplication) && /search\.value = "";\s*typeFilter\.value = "";\s*availabilityFilter\.value = "";\s*renderLaptopInventoryRows\(\);\s*return laptopInventoryPagination\.revealRecord\(recordId\)/.test(adminApplication) && /searchInput\.value = "";\s*statusFilter\.value = "";\s*renderRequests\(\);\s*return pagination\.revealRecord\(recordId\)/.test(adminApplication) && /search\.value = "";\s*status\.value = "";\s*if \(platform\) platform\.value = "";\s*if \(dateRange\) dateRange\.value = "";\s*render\(\);\s*return pagination\.revealRecord\(recordId\)/.test(adminApplication)],
  ["notification row targets are identified by record IDs and highlighted with a fading, theme-aware animation", /<tr data-record-id="\$\{escapeHtml\(employee\.id\)\}">/.test(adminApplication) && /<tr data-record-id="\$\{escapeHtml\(request\.id\)\}">/.test(adminApplication) && /data-record-id="\$\{escapeHtml\(assignment\.id\)\}"/.test(adminApplication) && /data-record-id="\$\{escapeHtml\(device\.id\)\}"/.test(adminApplication) && /\.view table tbody tr\.notification-record-highlight > td\s*\{[^}]*animation:\s*notification-record-highlight-fade 4\.5s/.test(adminStyles) && /@keyframes notification-record-highlight-fade[\s\S]*?100%\s*\{[^}]*background-color:\s*var\(--card\)/.test(adminStyles) && !/notification-record-highlight > \*[^}]*!important/.test(adminStyles)],
  ["notification dismissal persists demo removals and scopes live deletes to the signed-in recipient without success alerts", /async function dismissNotification\(notificationId, button\)[\s\S]*?localStorage\.setItem\(demoDismissedNotificationsKey[\s\S]*?LOCTIV_SUPABASE\.delete\("notifications"[\s\S]*?recipient_profile_id:[^\n]+session\.user\.id[\s\S]*?await loadDashboardNotifications\(\);/.test(adminApplication) && !/showActionFeedback\(/.test(adminApplication.slice(adminApplication.indexOf("async function dismissNotification"), adminApplication.indexOf('notificationButton.addEventListener("click"')))],
  ["notification failures are reported inline and the bell list is compact and scrollable", /id="notification-status"[^>]*hidden/.test(adminDashboard) && /notificationStatus\.hidden = false/.test(adminApplication) && /\.notification-panel-list\s*\{[^}]*max-height:[^}]*overflow-y:\s*auto/.test(adminStyles)],
  ["sidebar boundary toggle is slightly enlarged", /\.sidebar-minimize\s*\{[^}]*width:\s*36px;[^}]*min-height:\s*36px;/.test(adminStyles)],
  ["dashboard metric cards align their headings and values consistently", /\.dashboard-summary-grid \.metric-card\s*\{[^}]*min-height:\s*126px;[^}]*padding:\s*14px/.test(adminStyles) && /\.metric-card-heading\s*\{[^}]*min-height:\s*40px/.test(adminStyles) && /\.metric-card > \.dashboard-demo-value\s*\{[^}]*font-size:\s*32px/.test(adminStyles)],
  ["notification badge reflects unread records and demo dismissals persist", /\.notification-dot\s*\{[^}]*min-width:\s*20px;[^}]*height:\s*20px;/.test(adminStyles) && /setUnreadNotificationCount\(notifications\.filter\(\(notification\) => !notification\.is_read\)\.length\)/.test(adminApplication) && /loctiv-demo-dismissed-notifications/.test(adminApplication) && /dismissedIds\.includes\(notification\.id\)/.test(adminApplication)],
  ["employee delete confirms permanent removal, surfaces audit warnings, and refreshes after server errors", /Permanently delete \$\{employee\.name\}[\s\S]*?Audit history is retained for accountability[\s\S]*?This action cannot be undone/.test(adminApplication) && /invokeFunction\("delete-user",\s*\{\s*profile_id: employee\.profile_id/.test(adminApplication) && /result\.audit_warning \|\| `Employee \$\{employee\.employee_number\} permanently deleted\.`/.test(adminApplication) && /showActionFeedback\(error\.message \|\| "Unable to permanently delete this employee\.", "error"\);[\s\S]*?loadLiveEmployeeDirectory\(\)/.test(adminApplication)],
  ["permanent profile deletion cleans employee-linked records transactionally and protects administrators", (() => {
    const employeeDeleteMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612120006_permanent_employee_deletion.sql"),
      "utf8"
    );
    const deleteUserFunction = fs.readFileSync(
      path.join(root, "supabase/functions/delete-user/index.ts"),
      "utf8"
    );
    return /before delete on public\.profiles[\s\S]*?execute function public\.cleanup_employee_data_before_profile_delete\(\)/i.test(employeeDeleteMigration)
      && /old\.role = 'administrator'[\s\S]*?Administrator accounts are protected/i.test(employeeDeleteMigration)
      && ["employee_device_assignments", "work_sessions", "website_assignments", "website_usage_logs", "website_block_events", "employee_monitoring_events", "device_connection_state", "heartbeat_logs", "tickets"].every((table) => employeeDeleteMigration.includes(`public.${table}`))
      && /on delete set null/.test(employeeDeleteMigration)
      && /auth\.admin\.deleteUser\(targetProfileId\)/.test(deleteUserFunction)
      && /Permanently deleted employee/.test(deleteUserFunction)
      && !/terminate_employee_device_assignment/.test(deleteUserFunction)
      && /withSupabase\(\{ auth: "user" \}/.test(deleteUserFunction)
      && /context\.supabase\.auth\.getUser\(\)/.test(deleteUserFunction)
      && /const adminClient = context\.supabaseAdmin/.test(deleteUserFunction)
      && /const \{ data: requester, error: requesterError \} = await userClient[\s\S]*?from\("profiles"\)/.test(deleteUserFunction)
      && /const \{ data: target, error: targetError \} = await adminClient[\s\S]*?from\("profiles"\)/.test(deleteUserFunction)
      && /const \{ data: employeeRows, error: employeeLookupError \} = await adminClient[\s\S]*?from\("employees"\)/.test(deleteUserFunction)
      && /if \(!requester\?\.is_active\)[\s\S]*?if \(canDeleteEmployee !== true\)/.test(deleteUserFunction)
      && /adminClient\.auth\.admin\.deleteUser\(targetProfileId\)[\s\S]*?from\("audit_logs"\)\.insert/.test(deleteUserFunction)
      && /audit_warning:/.test(deleteUserFunction)
      && !/SUPABASE_SERVICE_ROLE_KEY|createClient\(/.test(deleteUserFunction);
  })()],
  ["employee password reset is handled before create-employee fields are validated and restricted to active non-admin employee accounts", (() => {
    const createEmployeeFunction = fs.readFileSync(
      path.join(root, "supabase/functions/create-employee/index.ts"),
      "utf8"
    );
    return createEmployeeFunction.indexOf('if (payload.action === "reset_password")')
        < createEmployeeFunction.indexOf('if (!name || !email || !employeeNumber)')
      && /profileId === requester\.data\.id/.test(createEmployeeFunction)
      && /adminClient[\s\S]*?from\("profiles"\)[\s\S]*?\.eq\("id", profileId\)/.test(createEmployeeFunction)
      && /target\.role === "administrator"/.test(createEmployeeFunction)
      && /adminClient[\s\S]*?from\("employees"\)[\s\S]*?\.eq\("profile_id", profileId\)[\s\S]*?\.neq\("status", "inactive"\)/.test(createEmployeeFunction)
      && /auth\.admin\.updateUserById\(profileId, \{ password: newPassword \}\)/.test(createEmployeeFunction);
  })()],
  ["role promotion verifies the active administrator and delegates audited role changes to the admin-only database RPC", (() => {
    const rolePromotionFunction = fs.readFileSync(
      path.join(root, "supabase/functions/role-promotion/index.ts"),
      "utf8"
    );
    const promotionAttemptsMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612120007_secure_administrator_promotion_attempts.sql"),
      "utf8"
    );
    const promotionAuditMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612170001_secure_role_promotion_audit.sql"),
      "utf8"
    );
    return /withSupabase\(\{ auth: "user" \}/.test(rolePromotionFunction)
      && /context\.supabase\.auth\.getUser\(\)/.test(rolePromotionFunction)
      && /const userClient = context\.supabase/.test(rolePromotionFunction)
      && /const serviceClient = context\.supabaseAdmin/.test(rolePromotionFunction)
      && /const \{ data: requester, error: requesterError \} = await userClient[\s\S]*?from\("profiles"\)/.test(rolePromotionFunction)
      && /const \{ data: target, error: targetError \} = await userClient[\s\S]*?from\("profiles"\)[\s\S]*?\.eq\("id", payload\.profile_id\)/.test(rolePromotionFunction)
      && /if \(targetError\) \{[\s\S]*?Unable to load the selected employee account[\s\S]*?if \(!target \|\| !target\.is_active\)/.test(rolePromotionFunction)
      && /requester\.role !== "administrator"/.test(rolePromotionFunction)
      && /begin_admin_password_attempt/.test(rolePromotionFunction)
      && /complete_admin_password_attempt/.test(rolePromotionFunction)
      && /begin_admin_password_attempt[\s\S]*?for update[\s\S]*?failed_attempt_count >= 5/.test(promotionAttemptsMigration)
      && /complete_admin_password_attempt[\s\S]*?p_successful[\s\S]*?completed_at = now\(\)[\s\S]*?completed_at is null/.test(promotionAttemptsMigration)
      && /grant execute on function public\.begin_admin_password_attempt\(uuid\) to service_role/i.test(promotionAttemptsMigration)
      && /grant execute on function public\.complete_admin_password_attempt\(uuid, uuid, boolean\) to service_role/i.test(promotionAttemptsMigration)
      && /userClient\.rpc\(\s*"record_admin_promotion_authorization"[\s\S]*?p_attempt_id: passwordAttemptId/.test(rolePromotionFunction)
      && /promotion_target_profile_id is null[\s\S]*?for update[\s\S]*?set promotion_target_profile_id = p_profile_id/.test(promotionAuditMigration)
      && /authorization_result', 'authorized'/.test(promotionAuditMigration)
      && /grant execute on function public\.record_admin_promotion_authorization\(uuid, uuid\)\s+to authenticated/i.test(promotionAuditMigration)
      && /userClient\.rpc\("promote_profile_role",\s*\{\s*p_profile_id: target\.id,\s*p_new_role: payload\.new_role/.test(rolePromotionFunction)
      && /roleChangeError[\s\S]*?Unable to update the selected user's role/.test(rolePromotionFunction)
      && !/serviceClient[\s\S]*?from\("profiles"\)[\s\S]*?\.update\(\{ role: payload\.new_role/.test(rolePromotionFunction)
      && !/SUPABASE_SERVICE_ROLE_KEY|createClient\(/.test(rolePromotionFunction);
  })()],
  ["password-confirmed Administrator promotion accepts the authorization attempt", (() => {
    const rolePromotionMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612170004_allow_password_confirmed_role_promotion.sql"),
      "utf8"
    );
    return /promotion_target_profile_id = p_profile_id/.test(rolePromotionMigration)
      && /promotion_authorized_at >= now\(\) - interval '15 minutes'/.test(rolePromotionMigration)
      && /Administrator promotions require authenticated password confirmation/.test(rolePromotionMigration);
  })()],
  ["live schedule and website blocking conditions match the demo setup", (() => {
    const liveDemoConditionsMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612170005_align_live_schedule_and_website_demo_conditions.sql"),
      "utf8"
    );
    return /'Day Shift'/.test(liveDemoConditionsMigration)
      && /'Night Shift'/.test(liveDemoConditionsMigration)
      && /'Social Media'/.test(liveDemoConditionsMigration)
      && /'Entertainment'/.test(liveDemoConditionsMigration)
      && /facebook\.com/.test(liveDemoConditionsMigration)
      && /netflix\.com/.test(liveDemoConditionsMigration)
      && /lower\(profile\.full_name\) = 'alex morgan'/.test(liveDemoConditionsMigration);
  })()],
  ["shift schedule changes synchronize active website assignments and remove policy without a schedule", (() => {
    const synchronizationMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612170006_sync_website_assignment_with_shift_schedule.sql"),
      "utf8"
    );
    return /sync_website_assignment_with_shift_schedule/.test(synchronizationMigration)
      && /after insert or update of schedule_date, template_schedule_id/.test(synchronizationMigration)
      && /set schedule_id = schedule_id_value/.test(synchronizationMigration)
      && /set schedule_id = null/.test(synchronizationMigration)
      && /if schedule_record is null then[\s\S]*?continue;/i.test(synchronizationMigration);
  })()],
  ["live website policy uses only the current Employee Shift Schedule assignment", (() => {
    const livePolicyMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612170007_use_daily_shift_as_live_policy_source.sql"),
      "utf8"
    );
    return /schedule_record := null;/.test(livePolicyMigration)
      && /if schedule_record is null then[\s\S]*?continue;/i.test(livePolicyMigration);
  })()],
  ["active website assignments are backfilled from the current Employee Shift Schedule", (() => {
    const backfillMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612170008_backfill_active_website_assignment_schedule.sql"),
      "utf8"
    );
    return /set schedule_id = daily_assignment\.template_schedule_id/.test(backfillMigration)
      && /daily_assignment\.schedule_date = \(now\(\) at time zone 'Asia\/Manila'\)::date/.test(backfillMigration);
  })()],
  ["dashboard metric waves vary by card with moderate motion and respect reduced-motion preferences", /--metric-wave-back-animation:\s*metric-wave-back-motion 3\.2s/.test(adminStyles) && /\.dashboard-summary-grid > \.metric-card:nth-of-type\(1\)[\s\S]*?--metric-wave-front-animation:[^;]+2\.2s/.test(adminStyles) && /\.dashboard-summary-grid > \.metric-card:nth-of-type\(5\)[\s\S]*?--metric-wave-front-animation:[^;]+2\.3s/.test(adminStyles) && /animation:\s*var\(--metric-wave-back-animation\)/.test(adminStyles) && /@keyframes metric-wave-back-motion/.test(adminStyles) && /@keyframes metric-wave-front-motion/.test(adminStyles) && /@media \(prefers-reduced-motion: reduce\) \{\s*\.metric-card,\s*\.metric-wave-back,\s*\.metric-wave-front\s*\{[^}]*animation:\s*none/.test(adminStyles)]
];
const failedDashboardChecks = dashboardChecks
  .filter(([, passed]) => !passed)
  .map(([description]) => description);

if (failedDashboardChecks.length) {
  console.error("Dashboard checks failed:");
  for (const check of failedDashboardChecks) console.error(`- ${check}`);
  process.exit(1);
}

const administratorPermissionMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612120008_enforce_administrator_full_permissions.sql"),
  "utf8"
);
const individualPermissionsMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612120009_enforce_individual_staff_permissions.sql"),
  "utf8"
);
const employeeLaptopAssignmentMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612130001_repair_employee_laptop_assignment.sql"),
  "utf8"
);
const assignmentAuditFixMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612130002_fix_assignment_audit_notification_uuid_cast.sql"),
  "utf8"
);
const employeeVerificationGrantsMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612130003_grant_employee_verification_reads_to_service_role.sql"),
  "utf8"
);
const extensionRoleEligibilityMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612130004_report_extension_role_ineligibility.sql"),
  "utf8"
);
const extensionRoleAccessMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612150001_enable_it_staff_extension_access.sql"),
  "utf8"
);
const createEmployeeFunction = fs.readFileSync(
  path.join(root, "supabase/functions/create-employee/index.ts"),
  "utf8"
);
const updateAccountEmailFunction = fs.readFileSync(
  path.join(root, "supabase/functions/update-account-email/index.ts"),
  "utf8"
);
const deleteUserFunction = fs.readFileSync(
  path.join(root, "supabase/functions/delete-user/index.ts"),
  "utf8"
);
const systemAuthorizationChecks = [
  ["the shared permission evaluator requires an active profile and grants administrators full access", /where id = auth\.uid\(\)\s+and is_active[\s\S]*?current_profile\.role = 'administrator'[\s\S]*?return true/i.test(individualPermissionsMigration)],
  ["IT Staff must have a role grant or exact allowed override and explicit module/page denials take precedence", /override\.override_state = 'denied'[\s\S]*?override\.permission_key = module_key \|\| '\.access'[\s\S]*?override\.override_state = 'allowed'[\s\S]*?public\.role_permissions/i.test(individualPermissionsMigration)],
  ["the permissions evaluator avoids ambiguous table and PL/pgSQL variable names", /v_current_profile public\.profiles%rowtype;[\s\S]*?v_current_employee uuid;[\s\S]*?v_module_key text;[\s\S]*?v_page_key text;/.test(permissionVariableFixMigration) && /override\.permission_key = v_module_key \|\| '\.access'/.test(permissionVariableFixMigration) && /override\.permission_key = v_module_key \|\| '\.pages\.' \|\| v_page_key/.test(permissionVariableFixMigration) && !/override\.permission_key = module_key\b/.test(permissionVariableFixMigration) && /grant execute on function public\.has_system_permission\(text\) to authenticated/.test(permissionVariableFixMigration)],
  ["older permissive RLS policies are removed before permission-scoped policies are recreated", /from pg_policies[\s\S]*?tablename = any\(scoped_tables\)[\s\S]*?drop policy/i.test(individualPermissionsMigration) && /create policy "employees read self or permitted staff"/.test(individualPermissionsMigration)],
  ["IT Staff no longer inherit broad device and ticket role grants by default", /delete from public\.role_permissions[\s\S]*?permission in \('devices\.manage', 'tickets\.manage'\)/i.test(individualPermissionsMigration)],
  ["employee creation, editing, and deletion APIs enforce their respective server permissions", /has_system_permission\('employees\.create'\)/i.test(individualPermissionsMigration) && /has_system_permission\('employees\.edit'\)/i.test(individualPermissionsMigration) && /rpc\(\s*"has_system_permission"[\s\S]*?p_permission:\s*"employees\.create"/i.test(createEmployeeFunction) && /rpc\(\s*"has_system_permission"[\s\S]*?p_permission:\s*"employees\.delete"/i.test(deleteUserFunction)],
  ["employee login-email changes enforce role permissions and update both Supabase Auth and profiles", /canUpdateEmployeeLoginEmail/.test(adminApplication) && /invokeFunction\("update-account-email"/.test(adminApplication) && /requester\.role === "it_staff"[\s\S]*?employees\.edit/.test(updateAccountEmailFunction) && /target\.role === "it_staff" && requester\.role !== "administrator"/.test(updateAccountEmailFunction) && /auth\.admin\.updateUserById\(profileId, \{ email \}\)/.test(updateAccountEmailFunction) && /\.from\("profiles"\)[\s\S]*?\.update\(\{ email \}\)/.test(updateAccountEmailFunction) && /record_admin_audit_event/.test(updateAccountEmailFunction)],
  ["successful dashboard actions show the two-second GIF modal and success toast", /function showActionFeedback\(message, result\)[\s\S]*?if \(resultType === "success"\) \{\s*showEmployeeCreationSuccess\(\);\s*\}/.test(adminApplication) && /function showEmployeeCreationSuccess\(\)[\s\S]*?app-success-dialog[\s\S]*?successAnimationUrl[\s\S]*?successAnimationTimer = window\.setTimeout\([\s\S]*?\}, 2000\)/.test(adminApplication) && /feedback\.classList\.add\("is-visible"\)/.test(adminApplication) && /showEmployeeCreationSuccess\(\)/.test(adminApplication) && !/showModalSuccessCheck|is-check-success|is-save-success/.test(adminApplication) && /\.app-success-dialog\s*\{[^}]*width:\s*min\(560px,[^}]*height:\s*min\(760px,[^}]*background:\s*var\(--card\)[^}]*padding:\s*24px/s.test(adminStyles) && adminApplication.includes("warning: {") && adminApplication.includes("error: {")],
  ["adding an employee closes the form and displays only the GIF instead of a temporary-password success alert", /dialog\.close\(\);\s*render\(\);\s*showEmployeeCreationSuccess\(\)/.test(adminApplication) && !/showAppAlert\(`Employee account created\. Temporary password:/.test(adminApplication)],
  ["the email Edge Function is configured and network failures explain the required deployment", /\[functions\.update-account-email\]\s+verify_jwt = true/.test(fs.readFileSync(path.join(root, "supabase/config.toml"), "utf8")) && /Could not reach the "\$\{functionName\}" Edge Function/.test(supabaseClient) && /supabase functions deploy update-account-email/.test(fs.readFileSync(path.join(root, "docs/deployment-preparation.md"), "utf8"))],
  ["employee self-service data remains bound to a verified device, and account deletion protects elevated roles", /role <> 'employee' or public\.current_employee_id\(\) is not null/i.test(individualPermissionsMigration) && /IT Staff can only permanently delete employee accounts/.test(deleteUserFunction)],
  ["the Admin app skips the permission-list RPC for full-access administrators while limiting IT Staff routes", /if \(profile\.role !== "administrator"\) \{[\s\S]*?get_my_system_permissions/.test(adminApplication) && /activeNavigation = navigation\.filter\(\(\[key\]\) => canAccessRoute\(key\)\)/.test(adminApplication) && /if \(authenticatedPermissions && !canAccessRoute\(key\)\)/.test(adminApplication)],
  ["device verification accepts the empty success response returned by its void RPC", /if \(response\.status === 204\) return null;/.test(supabaseClient) && /verify_device_registration_request\([\s\S]*?returns void/i.test(deviceAuthenticationMigration) && /rpc\("verify_device_registration_request"/.test(adminApplication)],
  ["IT Staff permission initialization failures show an actionable migration message on login", /if \(authenticatedProfile\?\.role === "it_staff"\)[\s\S]*?migration 202612150003/.test(adminApplication) && /loctiv-login-guard-message[\s\S]*?message\.textContent = loginGuardMessage/.test(loginApplication) && /app\.js\?v=(?:20261215-global-demo-access-group|20261216-employee-success-only|20261217-website-schedule-source|20261217-latest-schedule-range|20261217-linked-schedule-range|20261219-primary-admin-role-protection|20261219-own-profile-global|20261219-role-access-save|20261219-global-profile-access|20261219-view-tabs-fix|20261219-unified-access-save|20261219-retention-protection|20261219-employee-edit-permissions|20261219-own-profile-rpc-message|20261228-profile-password-visibility)/.test(adminDashboard) && /overflow-wrap:\s*anywhere/.test(fs.readFileSync(path.join(root, "admin/assets/css/login.css"), "utf8"))],
  ["the local demo IT Staff session is treated as demo rather than a configured Supabase session", /\["administrator", "it_staff", "employee"\]\.includes\([\s\S]*?loctiv-demo-session/.test(fs.readFileSync(path.join(root, "admin/assets/js/supabase-client.js"), "utf8"))],
  ["sidebar legal and privacy links are centered", /\.sidebar nav\.sidebar-legal-links\s*\{[^}]*justify-content:\s*center;/s.test(fs.readFileSync(path.join(root, "admin/assets/css/storage-consent.css"), "utf8"))],
  ["employee edits are performed through the permission-checked RPC instead of direct profile writes", /rpc\("update_employee_details"/.test(adminApplication) && /create or replace function public\.update_employee_details[\s\S]*?has_system_permission\('employees\.edit'\)/i.test(individualPermissionsMigration)],
  ["employee-directory edits allow only an Administrator's own admin record and enforce role targets in UI and RPC", (() => {
    const employeeEditMigration = fs.readFileSync(
      path.join(root, "supabase/migrations/202612190008_employee_directory_role_edit_rules.sql"),
      "utf8"
    );
    return /const isEmployeeDirectorySelf = \(employee\) =>[\s\S]*?authenticatedProfile\?\.id && employee\?\.profile_id === authenticatedProfile\.id/.test(adminApplication)
      && /!isLiveSupabase[\s\S]*?loctiv-demo-email[\s\S]*?employee\?\.email/.test(adminApplication)
      && /readDemoEmployees\(\)\.map\(\(employee, index\)[\s\S]*?role: demoEmployeeRole\(employee, index\)/.test(adminApplication)
      && /const employeeDirectoryActorRole = authenticatedProfile\?\.role[\s\S]*?sessionStorage\.getItem\("loctiv-demo-session"\)/.test(adminApplication)
      && /const canEditEmployeeRecord = \(employee\) => \{[\s\S]*?employeeDirectoryActorRole === "administrator"[\s\S]*?if \(isEmployeeDirectorySelf\(employee\)\)[\s\S]*?employee\?\.role === "administrator" && canEditOwnProfile\(\)[\s\S]*?\["employee", "it_staff"\]\.includes\(employee\?\.role\)[\s\S]*?employeeDirectoryActorRole === "it_staff"[\s\S]*?!isEmployeeDirectorySelf\(employee\)[\s\S]*?employee\?\.role === "employee"/.test(adminApplication)
      && /if \(employee && !canEditEmployeeRecord\(employee\)\)/.test(adminApplication)
      && !/emailOnlyEdit/.test(adminApplication)
      && /if profile_row\.id = auth\.uid\(\) then[\s\S]*?profile_row\.role <> 'administrator'[\s\S]*?get_own_profile_edit_access\(\)[\s\S]*?elsif profile_row\.role not in \('employee', 'it_staff'\)/i.test(employeeEditMigration)
      && /actor_profile\.role = 'it_staff' then[\s\S]*?profile_row\.id = auth\.uid\(\) or profile_row\.role <> 'employee'/i.test(employeeEditMigration)
      && /public\.has_system_permission\('employees\.edit'\)/i.test(employeeEditMigration);
  })()],
  ["laptop lifecycle permissions are validated by the individual override RPC", /set_employee_permission_overrides_without_notifications\(uuid,jsonb\)/.test(individualPermissionsMigration) && /'devices\.delete', 'devices\.archive', 'devices\.unarchive', 'devices\.delete_permanently'/.test(individualPermissionsMigration)],
  ["laptop assignment validates active employee or IT Staff accounts and available devices before creating an assignment", /has_system_permission\('assignments\.create'\)/.test(employeeLaptopAssignmentMigration) && /employee\.status = 'active'[\s\S]*?for update/.test(employeeLaptopAssignmentMigration) && /profile\.is_active[\s\S]*?for update/.test(employeeLaptopAssignmentMigration) && /profile\.role in \('employee', 'it_staff'\)/.test(extensionRoleAccessMigration) && /device_row\.availability <> 'available'[\s\S]*?device_row\.archived_at is not null/.test(employeeLaptopAssignmentMigration) && /insert into public\.employee_device_assignments[\s\S]*?returning id into assignment_id/.test(employeeLaptopAssignmentMigration)],
  ["assignment audit notifications validate employee IDs as text before casting to UUID", /affected_employee_id uuid;/.test(fs.readFileSync(path.join(root, "supabase/migrations/202612090017_unified_notifications.sql"), "utf8")) && /'affected_employee_id uuid;'[\s\S]*?'affected_employee_id text;'/.test(assignmentAuditFixMigration)],
  ["employee password reset verification has service-role read access to profiles and employees without broadening client grants", /grant select on table public\.profiles, public\.employees to service_role;/i.test(employeeVerificationGrantsMigration) && /from\("profiles"\)[\s\S]*?targetError/.test(createEmployeeFunction) && /from\("employees"\)[\s\S]*?employeeError/.test(createEmployeeFunction)],
  ["employee and IT Staff extension access requires an eligible role and assigned, verified laptop", /status', 'role_ineligible'/.test(extensionRoleEligibilityMigration) && /profile_row\.role <> 'employee'/.test(extensionRoleEligibilityMigration) && /status', 'account_inactive'/.test(extensionRoleEligibilityMigration) && ["public.current_employee_id()", "public.get_employee_device_registration_state(text)", "public.prepare_employee_device_registration(text,jsonb,text,jsonb)", "public.submit_employee_device_registration(uuid)", "public.create_employee_device_challenge(text)", "public.complete_employee_device_challenge(uuid,boolean)"].every((signature) => extensionRoleAccessMigration.includes(`'${signature}'`)) && /role in \(''employee'', ''it_staff''\)/.test(extensionRoleAccessMigration) && /role not in \(''employee'', ''it_staff''\)/.test(extensionRoleAccessMigration) && /profile\.role in \('employee', 'it_staff'\)/.test(extensionRoleAccessMigration) && /\["employee", "it_staff"\]\.includes\(profiles\[0\]\?\.role\)/.test(extensionBackground) && /async function getExtensionHomeData\(extensionState\)[\s\S]*?getEmployeeDashboard\(state\)/.test(extensionBackground) && /select: "id,full_name,email,role"[\s\S]*?\["employee", "it_staff"\]\.includes\(profile\?\.role\)/.test(adminApplication)],
  ["legacy device assignment RPC checks the assignment permission, session termination remains administrator-only, and legacy attachment reads are removed", /public\.assign_employee_device\(uuid,uuid\)[\s\S]*?assignments\.create/.test(individualPermissionsMigration) && /terminate_work_session[\s\S]*?is_administrator\(\) then raise exception ''Forbidden''/i.test(individualPermissionsMigration) && /drop policy if exists "ticket attachments owner or authorized staff read" on storage\.objects/i.test(individualPermissionsMigration)]
];
const failedSystemAuthorizationChecks = systemAuthorizationChecks
  .filter(([, passed]) => !passed)
  .map(([description]) => description);

if (failedSystemAuthorizationChecks.length) {
  console.error("System authorization checks failed:");
  for (const check of failedSystemAuthorizationChecks) console.error(`- ${check}`);
  process.exit(1);
}

const laptopInventoryChecks = [
  ["registration requests use a gear-styled outlined View Request button with the eye icon and retain pending actions in the detail dialog", /function deviceRegistrationRequestsView\(\)[\s\S]*?class="device-registration-admin device-registration-requests"[\s\S]*?<option value="">All Statuses<\/option>[\s\S]*?id="device-registration-verify"[\s\S]*?id="device-registration-reject"[\s\S]*?id="device-registration-approve"[\s\S]*?function deviceAssignmentsView/.test(adminApplication) && /const actions = `<button class="button device-registration-view-button"[\s\S]*?View Request/.test(adminApplication) && /openRequest\(request, request\.status === "pending_verification"\)/.test(adminApplication) && /\.device-registration-view-button\s*\{[^}]*border:\s*1px solid var\(--border\)[^}]*background:\s*transparent[^}]*color:\s*var\(--secondary-text\)/.test(adminStyles) && /\.device-registration-view-button:hover\s*\{[^}]*border-color:\s*var\(--primary\)[^}]*background:\s*transparent[^}]*color:\s*var\(--primary\)/.test(adminStyles) && /\.device-registration-requests \.device-registration-table th:last-child/.test(adminStyles)],
  ["registration request dialog omits the registration code/date subtitle", !/id="device-registration-dialog-summary"/.test(adminApplication) && !/device-registration-dialog-summary/.test(adminApplication)],
  ["registration request modal is compact and uses text-only verification and rejection buttons", /id="device-registration-verify" class="button device-registration-verify-button"[^>]*>Verify Device<\/button>/.test(registrationDialogFooter) && /id="device-registration-reject" class="button danger-button device-registration-reject-button"[^>]*>Reject Request<\/button>/.test(registrationDialogFooter) && /id="device-registration-approve" class="button module-primary"[^>]*>Approve and Assign<\/button>/.test(registrationDialogFooter) && !registrationDialogFooter.includes("<svg") && /\.device-registration-dialog\s*\{[^}]*width:\s*min\(580px, calc\(100vw - 28px\)\)[^}]*max-height:\s*min\(86vh, 700px\)[^}]*padding:\s*16px/.test(adminStyles) && /\.device-registration-detail-grid\s*\{[^}]*gap:\s*7px[^}]*margin:\s*12px 0/.test(adminStyles) && /\.device-registration-dialog #device-registration-dialog-message:not\(:empty\)\s*\{[^}]*background:\s*color-mix/.test(adminStyles)],
  ["administrator retains full laptop and ticket configuration permissions regardless of role grant toggles", /public\.is_administrator\(\)\s+or\s+\(/.test(administratorPermissionMigration) && /public\.is_administrator\(\)\s+or\s+\(/.test(administratorPermissionMigration.slice(administratorPermissionMigration.indexOf("create or replace function public.has_ticket_configuration_permission"))) && /public\.is_administrator\(\)\s+or\s*\(/.test(administratorPermissionMigration.slice(administratorPermissionMigration.indexOf("create or replace function public.has_ticket_operations_permission"))) && /p_role <> 'it_staff'[\s\S]*?Administrator permissions are always full/.test(administratorPermissionMigration) && /id="laptop-permission-role"><option value="it_staff">IT Staff<\/option>/.test(adminApplication) && /id="ticket-config-permission-role"><option value="it_staff">IT Staff<\/option>/.test(adminApplication) && /role === "administrator" \? '<span class="role-access-readonly">Full access<\/span>'/.test(adminApplication)],
  ["inventory has search, type, and availability filters", ["device-inventory-search", "device-inventory-type", "device-inventory-availability"].every((id) => adminApplication.includes(`id="${id}"`))],
  ["device availability is system-managed in the editor and new devices default to available", !/<label class="filter-field"><span>Availability<\/span><select name="availability"/.test(adminApplication) && /device_type: values\.device_type\s*\n\s*\};/.test(adminApplication) && /availability: "available", id: `demo-device-\$\{Date\.now\(\)\}`/.test(adminApplication) && /devices[\s\S]*?add column if not exists availability text not null default 'available'/i.test(deviceRegistrationMigration)],
  ["device inventory search is medium-width and left-aligned, and employee/device tab bars are hidden", /\.device-inventory-toolbar:not\(\.assignment-filter-toolbar\):not\(\.assignment-secondary-toolbar\):not\(\.active-assignment-toolbar\) > \.device-inventory-search\s*\{[^}]*width:\s*min\(420px, 42vw\)[^}]*margin-right:\s*auto/.test(adminStyles) && /module-tabs-row\$\{key === "employees" \|\| key === "devices" \? " is-single-page-module" : ""\}/.test(adminApplication) && /\.module-tabs-row\.is-single-page-module\s*\{\s*display:\s*none/.test(adminStyles)],
  ["Device Inventory search field keeps its shared icon while filters stay grouped on the right", /<div class="device-inventory-filter-group">[\s\S]*?device-inventory-type[\s\S]*?device-inventory-availability[\s\S]*?<\/div>/.test(adminApplication) && /<label class="device-inventory-search" aria-label="Search devices">\s*<svg/.test(adminApplication) && /\.device-inventory-filter-group\s*\{[^}]*margin-left:\s*auto/.test(adminStyles)],
  ["local demo laptops appear in inventory display and exports", !/isHiddenDemoInventoryDevice/.test(adminApplication) && /return readDemoDevices\(\)\.filter\(\(device\) => !device\.archived_at\)\.map\(\(device\) => \(\{/.test(adminApplication) && /laptopInventoryRows = devices\.map\(\(device\) => \{/.test(adminApplication)],
  ["inventory supports view, conditional edit, permission-aware lifecycle actions, and shared per-page pagination", /data-device-action="view"[\s\S]*?data-device-action="edit"/.test(adminApplication) && /const lifecycleButton = hasActionPermission[\s\S]*?data-device-action="\$\{deviceAction\}"/.test(adminApplication) && ["createTablePagination(body, \"device\", 9)", "laptopInventoryPagination.setRows"].every((control) => adminApplication.includes(control))],
  ["laptop Asset ID is editable during creation and readonly during edits while permanent Device ID stays readonly", /const assetIdInput = form\.elements\.namedItem\("asset_id"\)/.test(adminApplication) && /assetIdInput\.readOnly = Boolean\(device\)/.test(adminApplication) && /id="laptop-register-device-id" type="text" readonly/.test(adminApplication) && /\.laptop-register-form input\[readonly\]\s*\{[^}]*cursor:\s*default/.test(adminStyles)],
  ["all export and create buttons include consistent accessible download or plus icons", (adminApplication.match(/class="button[^"]*export-logs-button[^"]*"[^>]*>[\s\S]*?<svg class="button-icon"/g) || []).length >= 5 && ["add-device-button", "employee-add-button", "add-schedule-template", "schedule-add-open"].every((id) => new RegExp(`id="${id}"[^>]*><svg class="button-icon"`).test(adminApplication)) && /\.button-icon\s*\{[^}]*width:\s*15px;[^}]*height:\s*15px;[^}]*stroke:\s*currentColor/.test(adminStyles)],
  ["inventory view, edit, and lifecycle actions are text-only inside a gear menu", /<details class="device-inventory-actions">[\s\S]*?<summary aria-label="Actions for[\s\S]*?settingsIcon[\s\S]*?device-inventory-action-menu[\s\S]*?data-device-action="view"[\s\S]*?data-device-action="edit"/.test(adminApplication) && /const lifecycleButton = hasActionPermission[\s\S]*?data-device-action="\$\{deviceAction\}"/.test(adminApplication) && !/data-device-action="(?:view|edit|delete|archive)"[^>]*>\$\{actionIcon\./.test(adminApplication) && /document\.addEventListener\("toggle",[\s\S]*?menu\.style\.position = "fixed"/.test(adminApplication)],
  ["blocked website domains use an accessible badge picker while saved templates table remains unchanged", /blocked-template-domain-picker[\s\S]*?blocked-template-domain-chips[\s\S]*?blocked-template-domain-entry[\s\S]*?id="blocked-template-domains" hidden/.test(adminApplication) && /domainEntry\.addEventListener\("keydown"[\s\S]*?addTemplateDomains\(domainEntry\.value\)[\s\S]*?domainChips\.addEventListener\("click"[\s\S]*?selectedDomains\.splice/.test(adminApplication) && /\.blocked-template-domain-picker\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;[^}]*border:\s*1px solid var\(--border\)/.test(adminStyles) && /\.blocked-template-domain-chip\s*\{[^}]*border-radius:\s*7px/.test(adminStyles) && /<div class="blocked-template-table-wrap">[\s\S]*?<table class="blocked-template-table">/.test(adminApplication)],
  ["inventory heading aligns Add Device and outlined Export Logs to the right without a duplicate top export button", /<div class="panel-heading device-inventory-heading">[\s\S]*?<div class="device-inventory-heading-actions">[\s\S]*?class="button secondary-button export-logs-button device-inventory-export"[\s\S]*?id="add-device-button"[\s\S]*?<\/div>/.test(adminApplication) && /key !== "devices" && key !== "settings" \?/.test(adminApplication) && /\.device-inventory-heading-actions\s*\{\s*display:\s*flex;/.test(adminStyles) && /\.device-inventory-toolbar \.device-inventory-filter::after/.test(adminStyles) && /\.device-inventory-table-wrap\s*\{\s*overflow:\s*visible/.test(adminStyles) && /\.device-inventory-table\s*\{\s*min-width:\s*0;\s*table-layout:\s*fixed/.test(adminStyles)],
  ["maintenance is a supported inventory availability state", /availability in \('available', 'assigned', 'maintenance'\)/i.test(deviceRegistrationMigration)],
  ["inventory lifecycle actions are permission-gated, render archived devices only on request, and use exact confirmations", /const deviceAction = isArchived \? "unarchive" : hasHistory \? "archive" : "delete"/.test(adminApplication) && /laptopLifecyclePermissions\.unarchive/.test(adminApplication) && /laptopLifecyclePermissions\.archive/.test(adminApplication) && /laptopLifecyclePermissions\.delete_permanently/.test(adminApplication) && /availabilityFilter\.value === "archived"[\s\S]*?!device\.archived_at/.test(adminApplication) && ["Are you sure you want to archive this laptop?", "Are you sure you want to restore this laptop to Available status?", "This action is permanent. Are you sure you want to delete this laptop?"].every((message) => adminApplication.includes(message))],
  ["permanent deletion checks exact role permission and lifecycle constraints while preserving FK error handling and an audit record", /has_laptop_lifecycle_permission\('devices\.delete_permanently'\)/.test(laptopLifecyclePermissionFunction("delete_device_from_inventory")) && /Only available devices can be permanently deleted/.test(laptopLifecyclePermissionFunction("delete_device_from_inventory")) && /actionability\.has_active_assignment/.test(laptopLifecyclePermissionFunction("delete_device_from_inventory")) && /actionability\.has_assignment_history[\s\S]*?actionability\.has_registration_history[\s\S]*?actionability\.has_dependent_records/.test(laptopLifecyclePermissionFunction("delete_device_from_inventory")) && /delete from public\.devices[\s\S]*?exception when foreign_key_violation[\s\S]*?archive it instead of permanently deleting it/i.test(laptopLifecyclePermissionFunction("delete_device_from_inventory")) && /device\.permanently_deleted[\s\S]*?device_id/.test(laptopLifecyclePermissionFunction("delete_device_from_inventory"))],
  ["archive requires its independent permission, historical records, and no active assignment while preserving dependent rows", /has_laptop_lifecycle_permission\('devices\.archive'\)/.test(laptopLifecyclePermissionFunction("archive_device_from_inventory")) && /Only available devices can be archived/.test(laptopLifecyclePermissionFunction("archive_device_from_inventory")) && /End the active employee assignment before changing this device/.test(laptopLifecyclePermissionFunction("archive_device_from_inventory")) && /This laptop has no historical records; permanently delete it instead/.test(laptopLifecyclePermissionFunction("archive_device_from_inventory")) && /set archived_at = now\(\)[\s\S]*?authorization_status = 'revoked'[\s\S]*?device_credential_hash = null[\s\S]*?installation_id = null[\s\S]*?public_key = null/.test(laptopLifecyclePermissionFunction("archive_device_from_inventory")) && /log\.metadata->>'device_id' = device_row\.device_id/.test(laptopLifecyclePermissionsMigration) && !/delete from public\./i.test(laptopLifecyclePermissionFunction("archive_device_from_inventory"))],
  ["unarchive requires its independent permission, only restores archived unassigned laptops, and retains the Device ID without credentials", /has_laptop_lifecycle_permission\('devices\.unarchive'\)/.test(laptopLifecyclePermissionFunction("unarchive_device_from_inventory")) && /Only archived laptops can be restored/.test(laptopLifecyclePermissionFunction("unarchive_device_from_inventory")) && /status = 'active'/.test(laptopLifecyclePermissionFunction("unarchive_device_from_inventory")) && /set archived_at = null,[\s\S]*?availability = 'available'[\s\S]*?authorization_status = 'revoked'[\s\S]*?device_credential_hash = null[\s\S]*?installation_id = null[\s\S]*?public_key = null/.test(laptopLifecyclePermissionFunction("unarchive_device_from_inventory")) && !/set[^;]*device_id\s*=/.test(laptopLifecyclePermissionFunction("unarchive_device_from_inventory")) && /device\.unarchived[\s\S]*?device_id/.test(laptopLifecyclePermissionFunction("unarchive_device_from_inventory"))],
  ["Role & Access exposes independent Laptop Management switches and persists permission changes through an administrator-only RPC", /\["roles", "Roles & Access"[\s\S]*?laptopLifecyclePermissionSettingsView\(\)/.test(adminApplication) && ["Archive Laptop", "Unarchive Laptop", "Permanently Delete Laptop"].every((label) => adminApplication.includes(label)) && /set_laptop_lifecycle_permission/.test(adminApplication) && /if not public\.is_administrator\(\) then raise exception 'Forbidden'/.test(laptopLifecyclePermissionFunction("set_laptop_lifecycle_permission")) && /devices\.archive[\s\S]*?devices\.unarchive[\s\S]*?devices\.delete_permanently/.test(laptopLifecyclePermissionsMigration)],
  ["Audit Trail filters lifecycle actions under Devices and records actor, device identifiers, action, and timestamp", /"ARCHIVE", "UNARCHIVE"/.test(adminApplication.slice(adminApplication.indexOf("function auditTrailView"), adminApplication.indexOf("function initializeAuditTrail"))) && /const modules = navigation\.filter\(\(\[key\]\) => key !== "dashboard"\)/.test(adminApplication.slice(adminApplication.indexOf("function auditTrailView"), adminApplication.indexOf("function initializeAuditTrail"))) && /'Device Management' then 'Devices'/.test(auditLocationMigration) && /p_action not in \('ARCHIVE', 'UNARCHIVE', 'DELETE', 'DELETE PERMANENTLY'\)/.test(laptopDeleteAuditLabelMigration) && /action_value := case p_action[\s\S]*?when 'DELETE PERMANENTLY' then 'DELETE'/.test(laptopDeleteAuditLabelMigration) && /'Device Management'[\s\S]*?action_description[\s\S]*?inet_client_addr\(\)[\s\S]*?'success'/.test(laptopDeleteAuditLabelMigration) && /device\.archived[\s\S]*?ARCHIVE[\s\S]*?device\.unarchived[\s\S]*?UNARCHIVE[\s\S]*?device\.permanently_deleted[\s\S]*?DELETE/.test(laptopLifecycleAuditMigration + laptopDeleteAuditLabelMigration) && !/"DELETE PERMANENTLY"/.test(adminApplication.slice(adminApplication.indexOf("function auditTrailView"), adminApplication.indexOf("function initializeAuditTrail")))],
  ["Device verification audit rows identify the employee and backfill the automated device update actor", /populate_audit_actor_identity/.test(deviceAuditAttributionMigration) && /automatic\.description = 'UPDATE Device Management \(devices\)'/.test(deviceAuditAttributionMigration) && /loctiv\.audit_actor_profile_id/.test(deviceAuditAttributionMigration) && /profile\.role::text, coalesce\(profile\.full_name, profile\.email\)/.test(deviceAuditAttributionMigration)],
  ["termination preserves Device ID and history while revoking credentials, assignment, challenges, and sessions and restoring availability", /set status = 'ended', ended_at = now\(\)/.test(deviceLifecycleFunction("terminate_employee_device_assignment")) && /set consumed_at = coalesce\(consumed_at, now\(\)\)[\s\S]*?insert into public\.revoked_employee_sessions[\s\S]*?delete from auth\.sessions/.test(deviceLifecycleFunction("terminate_employee_device_assignment")) && /set authorization_status = 'revoked'[\s\S]*?device_credential_hash = null[\s\S]*?installation_id = null[\s\S]*?public_key = null[\s\S]*?availability = 'available'/.test(deviceLifecycleFunction("terminate_employee_device_assignment")) && /set status = 'terminated'[\s\S]*?insert into public\.audit_logs[\s\S]*?'device\.assignment_terminated'/.test(deviceLifecycleFunction("terminate_employee_device_assignment")) && !/update public\.devices\s+set[^;]*\bdevice_id\s*=/.test(deviceLifecycleFunction("terminate_employee_device_assignment"))],
  ["local demo termination preserves the permanent Device ID and ends current registration IDs", /function endDemoDeviceRegistration[\s\S]*?device\.device_credential_hash = null[\s\S]*?device\.installation_id = null[\s\S]*?device\.public_key = null[\s\S]*?\["active", "generated", "pending_verification"\]/.test(adminApplication) && /assignment\.status = "ended"[\s\S]*?device\.availability = "available"[\s\S]*?endDemoDeviceRegistration/.test(adminApplication) && !/device\.device_id\s*=/.test(adminApplication.slice(adminApplication.indexOf("function endDemoDeviceRegistration"), adminApplication.indexOf("function getDemoEmployeeRegistration")))],
  ["reassignment excludes archived laptops and requires a fresh assignment-bound Registration ID and approval without changing permanent Device ID", /where id = p_device_id[\s\S]*?and availability = 'available'[\s\S]*?and archived_at is null/.test(deviceLifecycleFunction("assign_employee_laptop")) && /authorization_status = 'pending_verification'[\s\S]*?device_credential_hash = null[\s\S]*?installation_id = null[\s\S]*?public_key = null/.test(deviceLifecycleFunction("assign_employee_laptop")) && /insert into public\.employee_device_assignments\(employee_id, device_id, assigned_by\)/.test(deviceLifecycleFunction("assign_employee_laptop")) && /where assignment_id = assignment_row\.id[\s\S]*?status in \('generated', 'pending_verification'\)[\s\S]*?insert into public\.device_approval_requests\([\s\S]*?assignment_id[\s\S]*?'generated'/.test(assignmentRegistrationMigration) && /if not public\.is_administrator\(\) then raise exception 'Forbidden'/.test(assignmentRegistrationMigration) && /set status = 'active', approved_at = now\(\), approved_by = auth\.uid\(\)/.test(assignmentRegistrationMigration) && !/set[^;]*device_id\s*=/.test(deviceLifecycleFunction("assign_employee_laptop"))],
  ["archived laptops are excluded from normal inventory and assignment choices", /archived_at: "is\.null"/.test(adminApplication) && /readDemoDevices\(\)\.filter\(\(device\) => !device\.archived_at\)/.test(adminApplication) && /availability = 'available'[\s\S]*?archived_at is null/.test(deviceLifecycleMigration)],
  ["direct device mutations cannot bypass registration approval, assignment, deletion, or archive safeguards", /revoke insert, update, delete on public\.devices from public, anon, authenticated/i.test(deviceLifecycleMigration) && /grant insert \(name, model, device_type, serial_number, asset_id, brand, specifications, availability\)/i.test(deviceLifecycleMigration) && /New inventory devices must start as available/.test(deviceLifecycleMigration) && /guard_device_inventory_mutations[\s\S]*?Use the device archive action[\s\S]*?Use the assignment workflow[\s\S]*?End the active employee assignment/i.test(deviceLifecycleMigration) && /perform set_config\('loctiv\.device_lifecycle_action', 'archive', true\)/.test(deviceLifecycleMigration) && /perform set_config\('loctiv\.device_lifecycle_action', 'assign', true\)/.test(deviceLifecycleMigration)]
];
const failedLaptopInventoryChecks = laptopInventoryChecks
  .filter(([, passed]) => !passed)
  .map(([description]) => description);

if (failedLaptopInventoryChecks.length) {
  console.error("Laptop inventory checks failed:");
  for (const check of failedLaptopInventoryChecks) console.error(`- ${check}`);
  process.exit(1);
}

const assignmentModuleChecks = [
  ["Assign Employee module no longer has a separate Assign Employee tab", /"assign-device": \[\s*\["assignments", "Active Assignments"/.test(adminApplication) && !/"assign-device": \[[\s\S]*?\["assign", "Assign Employee"/.test(adminApplication)],
  ["active assignments provide a button and dialog for assigning employees", /id="open-device-assignment-dialog"[\s\S]*?id="device-assignment-create-dialog"[\s\S]*?deviceAssignmentFormView\(\)/.test(adminApplication) && /open-device-assignment-dialog[\s\S]*?dialog\?\.showModal\(\)/.test(adminApplication)],
  ["live assignment sends selected employee and device UUIDs to the matching database RPC", /new Option\(label, employee\.id, false, false\)/.test(adminApplication) && /<option value="\$\{escapeHtml\(device\.id\)\}">/.test(adminApplication) && /rpc\("assign_employee_laptop", \{\s*p_employee_id: employeeSelect\.value,\s*p_device_id: deviceSelect\.value\s*\}\)/.test(adminApplication) && /create or replace function public\.assign_employee_laptop\(\s*p_employee_id uuid,\s*p_device_id uuid/i.test(deviceLifecycleMigration)],
  ["Assign Employee Export Logs uses the outlined secondary button color", !/assign-device-export-logs/.test(adminApplication + adminStyles) && /key === "blocking" \|\| key === "assign-device" \? " secondary-button" : ""/.test(adminApplication)],
  ["active assignment actions use a concise Terminate label and confirmation", /<details class="assignment-actions">[\s\S]*?aria-label="Assignment actions"[\s\S]*?data-assignment-action="terminate"[\s\S]*?<span>Terminate<\/span>/.test(adminApplication) && /showAppConfirm\("Terminate this assignment and immediately revoke this device’s access\?", "Terminate"\)/.test(adminApplication)],
  ["assignment lists put active rows first, show browser-only platform, provide icon-only reload, and hide demo notice", /Number\(right\.status === "active"\) - Number\(left\.status === "active"\)/.test(adminApplication) && /installedBrowserLabel\(platformInfo\)/.test(adminApplication) && /id="refresh-active-assignments"[\s\S]*?<\/svg><\/button>/.test(adminApplication) && !/refresh-active-assignments[^>]*>[\s\S]*?<span>Reload<\/span>/.test(adminApplication) && /message\.textContent = assignments\.length \? ""/.test(adminApplication)],
  ["active and history assignment filters support search, status, browser, date range, and responsive layouts", /<select id="\$\{history \? "assignment-history-platform" : "active-assignment-platform"\}"><option value="">All browsers<\/option><option value="chrome">Chrome<\/option><option value="edge">Microsoft Edge<\/option><\/select>/.test(adminApplication) && /<select id="assignment-history-date-range"><option value="">Any date<\/option><option value="30">Last 30 days<\/option><option value="90">Last 90 days<\/option><option value="365">Last 12 months<\/option><\/select>/.test(adminApplication) && /dateCutoff[\s\S]*?row\.assignedAt >= dateCutoff/.test(adminApplication) && /platform\.addEventListener\("change", render\)/.test(adminApplication) && /dateRange\?\.addEventListener\("change", render\)/.test(adminApplication) && /active-assignment-filters[\s\S]*?statusFilter[\s\S]*?platformFilter/.test(adminApplication) && /assignment-history-filters[\s\S]*?statusFilter[\s\S]*?platformFilter[\s\S]*?dateRangeFilter/.test(adminApplication) && /<option value="">All statuses<\/option>/.test(adminApplication) && !/All registration statuses|Filter by registration status/.test(adminApplication) && /class="active-assignment-search-controls"[\s\S]*?refresh-active-assignments/.test(adminApplication) && /\.device-inventory-toolbar\.active-assignment-toolbar\s*\{\s*display:\s*flex;\s*justify-content:\s*space-between/.test(adminStyles) && /\.active-assignment-search-controls\s*\{[^}]*width:\s*min\(420px, 42vw\);[^}]*min-width:\s*260px;[^}]*flex:\s*0 0 min\(420px, 42vw\)/.test(adminStyles) && /\.active-assignment-toolbar \.active-assignment-filters\s*\{[^}]*margin-left:\s*auto;[^}]*justify-content:\s*flex-end/.test(adminStyles) && /\.assignment-secondary-toolbar > \.device-inventory-search\s*\{[^}]*width:\s*min\(420px, 42vw\)/.test(adminStyles) && /@media \(max-width: 640px\)[\s\S]*?\.active-assignment-toolbar \.active-assignment-filters\s*\{[^}]*flex-basis:\s*100%/.test(adminStyles)],
  ["active assignment reload button is compact and icon-only", /id="refresh-active-assignments"[^>]*aria-label="Reload active assignments"[^>]*>[\s\S]*?<\/svg><\/button>/.test(adminApplication) && /\.assignment-reload\s*\{[^}]*width:\s*32px;[^}]*min-width:\s*32px;[^}]*height:\s*32px;[^}]*min-height:\s*32px/.test(adminStyles) && !/refresh-active-assignments[^>]*>[\s\S]*?<span>Reload<\/span>/.test(adminApplication)],
  ["active assignment search stays beside reload while status and browser filters align right", adminApplication.indexOf('<label class="device-inventory-search"><svg', adminApplication.indexOf("function deviceAssignmentsView")) < adminApplication.indexOf('<button id="refresh-active-assignments"', adminApplication.indexOf("function deviceAssignmentsView")) && /class="active-assignment-search-controls"[\s\S]*?id="\$\{searchId\}"[\s\S]*?refresh-active-assignments/.test(adminApplication) && /class="active-assignment-filters"[\s\S]*?statusFilter[\s\S]*?platformFilter/.test(adminApplication) && /class="device-inventory-toolbar assignment-filter-toolbar assignment-secondary-toolbar"/.test(adminApplication) && /assignment-secondary-toolbar assignment-history-toolbar/.test(adminApplication) && /\.assignment-secondary-toolbar > \.device-inventory-search\s*\{[^}]*width:\s*min\(420px, 42vw\)[^}]*margin-right:\s*auto;[^}]*margin-left:\s*0/.test(adminStyles) && /<label class="device-inventory-search"><svg[\s\S]*?<\/svg><span class="sr-only">Search registration requests<\/span><input id="registration-request-search"/.test(adminApplication) && /\.active-assignment-toolbar \.active-assignment-filters\s*\{[^}]*margin-left:\s*auto/.test(adminStyles)],
  ["active assignment filter names remain visible and fit narrow screens", /\.active-assignment-toolbar \.active-assignment-filters \.device-inventory-filter\s*\{\s*width:\s*150px;\s*flex:\s*0 0 150px;/.test(adminStyles) && /@media \(max-width: 420px\)[\s\S]*?\.active-assignment-toolbar \.active-assignment-filters \.device-inventory-filter\s*\{\s*width:\s*auto;\s*flex:\s*1 1 0;/.test(adminStyles)],
  ["device inventory filters show their selected names instead of collapsing to arrows", /id="device-inventory-type" aria-label="Filter devices by type"><option value="">All device types/.test(adminApplication) && /id="device-inventory-availability" aria-label="Filter devices by status"><option value="">All device statuses/.test(adminApplication) && /\.device-inventory-filter-group \.device-inventory-filter\s*\{\s*width:\s*168px;\s*flex:\s*0 1 168px;/.test(adminStyles) && /@media \(max-width: 420px\)[\s\S]*?\.device-inventory-filter-group\s*\{\s*display:\s*grid;[\s\S]*?grid-template-columns:\s*minmax\(0, 1fr\)/.test(adminStyles)],
  ["Assign Employee searchable employee options overlay the compact modal without moving laptop or footer fields", /\.device-assignment-create-dialog\s*\{[^}]*overflow:\s*visible/.test(adminStyles) && /\.device-assignment-employee-picker\s*\{[^}]*position:\s*relative/.test(adminStyles) && /\.device-assignment-employee-options\s*\{[^}]*position:\s*absolute;[^}]*z-index:\s*5;[^}]*top:\s*calc\(100% \+ 4px\)/.test(adminStyles) && /\.device-assignment-employee-option-list\s*\{[^}]*max-height:\s*102px;[^}]*overflow-y:\s*auto/.test(adminStyles) && /id="demo-assignment-employee-search"[\s\S]*?id="demo-assignment-device"[\s\S]*?id="demo-assignment-submit"/.test(adminApplication)],
  ["all table headers use readable theme-specific text colors without changing their background", /#view table thead th\s*\{\s*background:\s*color-mix\(in srgb, var\(--background\) 60%, var\(--card\)\);\s*color:\s*var\(--table-header-text\)/.test(adminStyles) && /--table-header-text:\s*#475569/.test(fs.readFileSync(path.join(root, "admin/assets/css/base.css"), "utf8")) && /\[data-theme="dark"\]\s*\{[^}]*--table-header-text:\s*#F8FAFC/.test(fs.readFileSync(path.join(root, "admin/assets/css/base.css"), "utf8"))],
  ["schedule employee search is left aligned and the shift legend is right aligned", /\.schedule-week-toolbar \.schedule-employee-search\s*\{[^}]*order:\s*0;/.test(adminStyles) && /\.schedule-week-toolbar-left\s*\{[^}]*order:\s*1;[^}]*margin-left:\s*auto/.test(adminStyles)],
  ["system controls and tables use inherited system typography", /button,\s*input,\s*select,\s*textarea\s*\{\s*font-family:\s*inherit/.test(fs.readFileSync(path.join(root, "admin/assets/css/base.css"), "utf8")) && /\.device-registration-table th,[\s\S]*?padding:\s*7px 8px/.test(adminStyles)],
  ["all Assign Employee tables have search, status filters, and shared pagination", /id="registration-request-search"/.test(adminApplication) && /id="registration-request-status"/.test(adminApplication) && /history \? "#assignment-history-search" : "#active-assignment-search"/.test(adminApplication) && /history \? "#assignment-history-status" : "#active-assignment-status"/.test(adminApplication) && /createTablePagination\(body, "registration request", 6\)/.test(adminApplication) && /createTablePagination\(body, history \? "assignment history record" : "active assignment", history \? 7 : 8\)/.test(adminApplication) && /device-registration-table-wrap/.test(adminApplication)],
  ["assignment status filters match the live database status values shown in their tables", /history \? '<option value="active">Active<\/option><option value="ended">Terminated<\/option>' : '<option value="active">Active<\/option>'/.test(adminApplication) && /status: assignment\.status/.test(adminApplication) && /device-registration-status is-\$\{active \? "active" : "terminated"\}[\s\S]*?\$\{active \? "Active" : "Terminated"\}/.test(adminApplication)],
  ["demo assignment eligibility, lifecycle state, and success feedback match live database rules", /demoEmployeeRole\(employee, index\)[\s\S]*?\["employee", "it_staff"\]\.includes\(employee\.role\)/.test(adminApplication) && /authorization_status = "pending_verification"/.test(adminApplication) && /assignment\.status = "ended"/.test(adminApplication) && /recordDemoAction\("ASSIGN"/.test(adminApplication) && /showActionFeedback\("Laptop assigned successfully\."\)/.test(adminApplication)],
  ["demo success feedback uses the same live database messages", /else showActionFeedback\("Live employee updated\."\)/.test(adminApplication) && /showActionFeedback\("Live employee password reset\."\)/.test(adminApplication) && /showActionFeedback\(`Employee \$\{employee\.employee_number\} permanently deleted\.`\)/.test(adminApplication) && /showActionFeedback\(existing \? "Device updated\." : "Device added to inventory\."\)/.test(adminApplication) && /showActionFeedback\("User role has been successfully changed to Administrator\."\)/.test(adminApplication) && /showActionFeedback\(`User role has been successfully changed to \$\{roleNames\[newRole\]\}\.`\)/.test(adminApplication) && /setMessage\(categoryMessage, values\.id \? "Category and default priority updated\." : "Category created\."\)/.test(adminApplication) && /setMessage\(priorityMessage, priorityId \? "Priority updated\." : "Priority created\."\)/.test(adminApplication) && /setMessage\("Reusable schedule template saved successfully\.", false\)/.test(adminApplication)],
  ["successful database actions show the GIF modal and success toast", /if \(resultType === "success"\) \{\s*showEmployeeCreationSuccess\(\);\s*\}/.test(adminApplication) && /feedback\.classList\.add\("is-visible"\)/.test(adminApplication) && /successDialog\.innerHTML = `<img src="\$\{escapeHtml\(successAnimationUrl\)\}" alt="" aria-hidden="true">`/.test(adminApplication)],
  ["Device Inventory search field displays the shared search icon", /<label class="device-inventory-search" aria-label="Search devices">\s*<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10\.8" cy="10\.8" r="6\.8"><\/circle><path d="m16 16 4\.5 4\.5"><\/path><\/svg>\s*<input id="device-inventory-search"/.test(adminApplication)],
  ["employee department and position filters align to the right of employee search", /id="employee-search"[\s\S]*?class="employee-directory-filters"[\s\S]*?id="employee-department-filter"[\s\S]*?id="employee-position-filter"/.test(adminApplication) && /\.employee-directory-filters\s*\{[^}]*display:\s*flex;[^}]*margin-left:\s*auto/.test(adminStyles)],
  ["employee search and all four filters stay on one desktop toolbar row and reflow into responsive grids", /\.employee-directory-toolbar\s*\{[^}]*flex-wrap:\s*nowrap/.test(adminStyles) && /\.employee-directory-filters\s*\{[^}]*flex-wrap:\s*nowrap/.test(adminStyles) && /@media \(max-width: 760px\)[\s\S]*?\.employee-directory-filters\s*\{[^}]*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/.test(adminStyles) && /@media \(max-width: 560px\)[\s\S]*?\.employee-directory-filters\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/.test(adminStyles)],
  ["employee search has no visible field heading and retains an accessible name", /<label class="employee-directory-search" aria-label="Search employees"><span class="employee-search-input">[\s\S]*?<input id="employee-search" type="search" aria-label="Search employees"/.test(adminApplication) && !/<label class="filter-field employee-directory-search"><span>Search employees<\/span>/.test(adminApplication)],
  ["employee department and position filters have no visible headings and retain accessible names", /<label class="employee-directory-filter" aria-label="Filter employees by department"><span class="employee-filter-select"><select id="employee-department-filter" aria-label="Filter employees by department"/.test(adminApplication) && /<label class="employee-directory-filter" aria-label="Filter employees by position"><span class="employee-filter-select"><select id="employee-position-filter" aria-label="Filter employees by position"/.test(adminApplication) && !/<label class="filter-field employee-directory-filter"[^>]*><span>(Department|Position)<\/span>/.test(adminApplication)],
  ["employee status filters are unique, independent, and match the two separate status columns", (adminApplication.match(/id="employee-connection-filter"/g) || []).length === 1 && (adminApplication.match(/id="employee-work-session-filter"/g) || []).length === 1 && /<th scope="col">Connection<\/th>[\s\S]*?<th scope="col">Work Session<\/th>/.test(adminApplication) && /employeeStatuses\.get\(employee\.id\)\?\.connection === connection/.test(adminApplication) && /employeeStatuses\.get\(employee\.id\)\?\.workSession === workSession/.test(adminApplication)],
  ["employee connection uses approved device assignment and recent heartbeat separately from work-session state", /authorization_status === "approved"[\s\S]*?received_at: `gte\.\$\{new Date\(Date\.now\(\) - 2 \* 60 \* 1000\)\.toISOString\(\)\}`[\s\S]*?employeeWorkSessionStatus\(workSession\)/.test(adminApplication) && /employeeStatuses\.get\(employee\.id\)\?\.connection \|\| "Unregistered"/.test(adminApplication)],
  ["work-session status maps only clock records and supported session states; disconnected is never a session status", /function employeeWorkSessionStatus\(workSession\)[\s\S]*?clock_out_at[\s\S]*?working: "Working"[\s\S]*?idle: "Idle"[\s\S]*?lunch: "Lunch Break"[\s\S]*?overtime: "Overtime"[\s\S]*?extended: "Extended Session"[\s\S]*?\|\| "Off Duty"/.test(adminApplication) && !/status:\s*"Offline"|status:\s*"offline"|Offline<\/span>/.test(adminApplication) && !/offlineEmployeeIds|offlineDeviceIds/.test(adminApplication)],
  ["analytics work-session and connection charts report separate database-backed status dimensions", /Employee Work Session<\/h2>[\s\S]*?independent of device connectivity/.test(adminApplication) && /Employee Connection<\/h2>[\s\S]*?latest two-minute heartbeat window/.test(adminApplication) && /Work-session status comes from the latest session record and is independent of connectivity/.test(adminApplication) && !/assigned-device connectivity|offlineEmployeeIds|status-offline/.test(adminApplication + adminStyles)],
  ["employee search and filter controls match employee action button height", /\.employee-search-input input,[\s\S]*?\.employee-filter-select select\s*\{[^}]*height:\s*38px;[^}]*min-height:\s*38px;[^}]*box-sizing:\s*border-box/.test(adminStyles) && /\.employee-directory-heading-actions \.button\s*\{[^}]*height:\s*38px;[^}]*min-height:\s*38px/.test(adminStyles)],
  ["employee ID is visible, readonly, and automatically incremented without helper text", /id="employee-edit-number" type="text" readonly/.test(adminApplication) && /numberInput\.value = employee\?\.employee_number \|\| nextEmployeeNumber\(\)/.test(adminApplication) && /employee_number: id[\s\S]*?: numberInput\.value/.test(adminApplication) && !/Generated automatically and cannot be changed\./.test(adminApplication)],
  ["Create Schedule opens the editor without showing a success toast", /document\.querySelector\("#add-schedule-template"\)\.addEventListener\("click", \(\) => \{\s*resetEditor\(\);\s*setMessage\("Create a reusable schedule template, then save it to your schedule library\.", false\);\s*openCreateTab\(\);\s*\}\)/.test(adminApplication) && !/New schedule template started/.test(adminApplication)],
  ["adding a schedule replaces existing employee dates, prevents the previous overnight schedule from overriding an explicit new assignment, and closes the form on success", /employee_id: employee\.id,\s*schedule_date: dateValue,\s*template_schedule_id: selectedBulkTemplateId/.test(adminApplication) && /const carryEnd = !assignment && priorRule\?\.enabled && priorRule\.overnight/.test(adminApplication) && /closeScheduleAddDialog\(\);\s*\}\s*scheduleWeekStart\.value = rangeStart;\s*await loadScheduleChart\(\)/.test(adminApplication) && /window\.LOCTIV_SUPABASE\.upsert\(\s*"employee_daily_schedule_assignments"[\s\S]*?"employee_id,schedule_date"/.test(adminApplication)],
  ["Active Schedules effective period uses the latest contiguous Employee Shift Schedule range", /const scheduleDateRangesByEmployee = new Map\(\)[\s\S]*?latestRange\.scheduleId === scheduleEntry\.template_schedule_id[\s\S]*?offsetScheduleDate\(latestRange\.endDate, 1\) === scheduleEntry\.schedule_date[\s\S]*?const rangesInMonth = scheduleDateRanges\.filter\([\s\S]*?rangesInMonth\[rangesInMonth\.length - 1\] \|\| null/.test(adminApplication) && /const activeSchedule = scheduleById\.get\(scheduleDateRange\?\.scheduleId\)/.test(adminApplication)],
  ["Add Schedule protects clocked-in employees in Supabase and local demo, skips only today's row, and reports when it was kept", /query\("work_sessions", \{\s*select: "employee_id,status,clock_in_at,clock_out_at"[\s\S]*?status: "in\.\(working,idle,lunch,overtime,extended\)"[\s\S]*?clock_out_at: "is\.null"/.test(adminApplication) && /getDemoExtensionWorkSession\(\)[\s\S]*?demoWorkSession\?\.clock_in_at[\s\S]*?employeesClockedInToday\.add\(demoState\.employee_id\)/.test(adminApplication) && /const rowsToSave = assignmentRows\.filter\(\(row\) =>\s*row\.schedule_date !== today \|\| !protectedEmployeeIds\.has\(row\.employee_id\)\s*\)/.test(adminApplication) && /Today's existing schedule was kept for \$\{protectedEmployeeNames\.join\(", "\)\} because they already clocked in\./.test(adminApplication) && /if \(!rowsToSave\.length\)[\s\S]*?Choose a future start date to assign this schedule\./.test(adminApplication) && /message\.type === "get-demo-work-session"[\s\S]*?workSession/.test(extensionBackground) && /loctiv-demo-get-work-session[\s\S]*?get-demo-work-session[\s\S]*?loctiv-demo-work-session-response/.test(demoAdminBridge) && /Unable to verify the local demo employee's clock-in state/.test(adminApplication)],
  ["laptop permanent Device ID is visible and readonly, populated only when the device already has an ID", /id="laptop-register-device-id" type="text" readonly placeholder="Assigned after device registration approval"/.test(adminApplication) && /permanentDeviceIdInput\.value = device\?\.device_id \|\| ""/.test(adminApplication) && /\.laptop-register-form input\[readonly\]/.test(adminStyles)]
];
const failedAssignmentModuleChecks = assignmentModuleChecks
  .filter(([, passed]) => !passed)
  .map(([description]) => description);

if (failedAssignmentModuleChecks.length) {
  console.error("Assignment module checks failed:");
  for (const check of failedAssignmentModuleChecks) console.error(`- ${check}`);
  process.exit(1);
}

const deviceLoginChecks = [
  ["LOCTIV logo is configured as the Chrome extension icon and popup favicon", ["16", "32", "48", "128"].every((size) => extensionManifest.icons?.[size] === "assets/loctiv-logo.png") && ["16", "32", "48"].every((size) => extensionManifest.action.default_icon?.[size] === "assets/loctiv-logo.png") && /rel="icon"[^>]*href="\.\/assets\/loctiv-logo\.png"/.test(extensionPopupHtml)],
  ["Extension Management is read-only within General and reports the deployed extension version", (() => {
    const generalSettingsStart = adminApplication.indexOf("function idleDetectionSettingsView()");
    const generalSettingsEnd = adminApplication.indexOf("function notificationSettingsView()", generalSettingsStart);
    const generalSettingsView = adminApplication.slice(generalSettingsStart, generalSettingsEnd);
    return !/\["extension-management", "Extension Management"/.test(adminApplication)
      && !/\["extension_management", "Extension Management"/.test(adminApplication)
      && !/"extension-management": \["settings\.view"\]/.test(adminApplication)
      && /\$\{extensionManagementView\(\)\}/.test(generalSettingsView)
      && /select: "version,release_date,title,features,bug_fixes,improvements,created_at"/.test(adminApplication)
      && /Last Configuration\/Deployment Information/.test(adminApplication)
      && !/supabase(?:Url|AnonKey)|Save Configuration|Save Demo Setting/.test(adminApplication)
      && new RegExp(`extensionVersion:\\s*"${extensionManifest.version}"`).test(adminConfig);
  })()],
  ["normal login hides identifiers in a collapsed Device Information disclosure", /<details id="device-information"[\s\S]*?<summary>Device Information<\/summary>[\s\S]*?id="device-info-id"/.test(extensionPopup) && !/id="active-device-identifiers"/.test(extensionPopup)],
  ["verification badge is mapped from registration states returned by the backend", /function setDeviceStatus\(status[\s\S]*?pending_verification[\s\S]*?rejected[\s\S]*?terminated/.test(extensionPopupScript) && /setDeviceStatus\(registration\.status/.test(extensionPopupScript)],
  ["employee login starts before protected extension content", /id="login-section"[^>]*|<section[^>]*id="login-section"/.test(extensionPopup) && /id="home-section"[^>]*hidden/.test(extensionPopup)],
  ["extension authorizes only after active registration and signed assignment-bound challenge verification", /registration\.status !== "active"[\s\S]*?signedIn: false[\s\S]*?verifyDeviceChallenge\(session, identity\.installationId, registration\.assignment_id\)[\s\S]*?signedIn: true/.test(extensionBackground)],
  ["extension requires explicit registration ID generation and request submission", /id="generate-registration-id"[^>]*>Generate Registration ID/.test(extensionPopup) && /id="send-registration-request"[^>]*>Send Registration Request/.test(extensionPopup) && /prepare_employee_device_registration/.test(extensionBackground) && /submit_employee_device_registration/.test(extensionBackground)],
  ["extension cryptographic identity is stored separately for each assignment", /getDeviceKeyPair\(assignmentId[\s\S]*?`assignment:\$\{assignmentId\}`/.test(extensionBackground) && /getDeviceCredential\(assignmentId/.test(extensionBackground)],
  ["challenge proof is bound to the assignment in both clients", /challenge\.assignment_id[\s\S]*?identity\.installationId[\s\S]*?challenge\.assignment_id/.test(extensionBackground) && /challenge\.installation_id,[\s\S]*?challenge\.assignment_id/.test(fs.readFileSync(path.join(root, "supabase/functions/device-auth/index.ts"), "utf8"))],
  ["extension creates a non-extractable device key and collects platform metadata", /generateKey\([\s\S]*?ECDSA[\s\S]*?false[\s\S]*?deviceInformation\(\)/.test(extensionBackground)],
  ["backend challenges are one-use and expiring and store device public keys", /create table if not exists public\.device_auth_challenges[\s\S]*?expires_at timestamptz[\s\S]*?consumed_at timestamptz/i.test(deviceAuthenticationMigration) && /public_key jsonb/i.test(deviceAuthenticationMigration)],
  ["device-auth endpoint verifies the authenticated user's ECDSA proof", /auth\.getUser\(accessToken\)/.test(fs.readFileSync(path.join(root, "supabase/functions/device-auth/index.ts"), "utf8")) && /crypto\.subtle\.verify/.test(fs.readFileSync(path.join(root, "supabase/functions/device-auth/index.ts"), "utf8"))],
  ["assignment tables show platform and read-only device details", /Installed Platform/.test(adminApplication) && /<summary>Device Information<\/summary>/.test(adminApplication) && /Permanent Device ID/.test(adminApplication)],
  ["Website Blocking uses the Shift Schedule day-state logic", (() => {
    const websiteLoadStart = adminApplication.indexOf("const loadWebsiteAssignments = async");
    const websiteLoadEnd = adminApplication.indexOf("const loadWebsiteAssignmentEditContext", websiteLoadStart);
    const websiteLoad = adminApplication.slice(websiteLoadStart, websiteLoadEnd);
    return /function resolveScheduleDayState\(assignment, rule, priorRule\)/.test(adminApplication)
      && /const dayState = resolveScheduleDayState\(assignment, rule, priorRule\)/.test(websiteLoad)
      && /assignmentByEmployeeDate/.test(websiteLoad)
      && !/template_schedule_id: "not\.is\.null"/.test(websiteLoad);
  })()],
  ["Website Blocking derives its active schedule from the latest contiguous Employee Shift Schedule range", (() => {
    const websiteLoadStart = adminApplication.indexOf("const loadWebsiteAssignments = async");
    const websiteLoadEnd = adminApplication.indexOf("const loadWebsiteAssignmentEditContext", websiteLoadStart);
    const websiteLoad = adminApplication.slice(websiteLoadStart, websiteLoadEnd);
    return /const scheduleIds = \[\.\.\.new Set\(\s*dailyScheduleEntries\.map\(\(item\) => item\.template_schedule_id\)\.filter\(Boolean\)/.test(websiteLoad)
      && /const scheduleDateRangesByEmployee = new Map\(\)[\s\S]*?latestRange\.scheduleId === scheduleEntry\.template_schedule_id/.test(websiteLoad)
      && /const scheduleDateRange = rangesInMonth\[rangesInMonth\.length - 1\] \|\| null/.test(websiteLoad)
      && /const activeSchedule = scheduleById\.get\(scheduleDateRange\?\.scheduleId\)/.test(websiteLoad)
      && /const schedulePeriod = startDate && endDate[\s\S]*?No schedule assigned/.test(websiteLoad)
      && !/linkedSchedule = scheduleById\.get\(assignment\.schedule_id\)/.test(websiteLoad);
  })()],
  ["admin assignment approval refreshes both assignment views after registration activation", /approve_employee_device_registration_request[\s\S]*?refreshDeviceAssignmentTables\?\.\(\)/.test(adminApplication) && /refreshDeviceAssignmentTables = \(\) => Promise\.all\(\[[\s\S]*?loadAssignments\(activeBody[\s\S]*?loadAssignments\(historyBody/.test(adminApplication)],
  ["Assign Employee employee picker shows three employee options at a time in a scrollable overlay without expanding the dialog", /<div class="device-assignment-employee-options"[^>]*hidden>[\s\S]*?id="demo-assignment-employee-search"[\s\S]*?id="demo-assignment-employee-options"[^>]*role="listbox"/.test(adminApplication) && /const employeeOptionsPanel = employeeOptions\.closest\("\.device-assignment-employee-options"\)/.test(adminApplication) && /employeeOptionsPanel\.hidden = false/.test(adminApplication) && /employeeOptionsPanel\.hidden = true/.test(adminApplication) && /if \(employeeOptionsPanel\.hidden\) openEmployeeOptions\(\)/.test(adminApplication) && /setEmployeeChoices\(assignmentEmployees, activeEmployeeIds\)/.test(adminApplication) && /\.device-assignment-employee-options\s*\{[^}]*position:\s*absolute/.test(adminStyles) && /\.device-assignment-employee-option-list\s*\{[^}]*max-height:\s*102px;[^}]*overflow-y:\s*auto/s.test(adminStyles) && /employeeTrigger\.addEventListener\("keydown"/.test(adminApplication)],
  ["Active Schedules displays a status column after Effective Period with compact Active, Upcoming, and Expired badges", /<thead><tr><th>Employee<\/th><th>Website template<\/th><th>Schedule type<\/th><th>Shift details<\/th><th>Effective Period<\/th><th>Status<\/th><th>Actions<\/th><\/tr><\/thead>/.test(adminApplication) && /website-assignment-status is-\$\{assignment\.status\}/.test(adminApplication) && /website-assignment-status\.is-active[\s\S]*?website-assignment-status\.is-upcoming[\s\S]*?website-assignment-status\.is-expired/.test(adminStyles) && /createTablePagination\(websiteAssignmentsBody, "active website schedule", 7\)/.test(adminApplication)],
  ["Active Schedules derives the three statuses from enabled state and effective dates in Asia/Manila and refreshes at local midnight", /const websiteAssignmentStatus = \(assignment, today\) => \{\s*if \(assignment\.isActive === false\) return "";\s*if \(assignment\.startDate && assignment\.startDate > today\) return "upcoming";\s*if \(assignment\.endDate && assignment\.endDate < today\) return "expired";\s*return "active";\s*\}/.test(adminApplication) && /timeZone: "Asia\/Manila"[\s\S]*?const websiteAssignmentStatus =/.test(adminApplication) && /const scheduleDateRange = rangesInMonth\[rangesInMonth\.length - 1\] \|\| null[\s\S]*?const startDate = scheduleDateRange\?\.startDate \|\| ""/.test(adminApplication) && /scheduleWebsiteAssignmentStatusRefresh[\s\S]*?nextMidnightManila[\s\S]*?filterWebsiteAssignments\(\)/.test(adminApplication)],
  ["Active Schedules status filter combines with existing search, schedule type, template, and month controls and offers only three statuses", /<option value="all" selected>All Statuses<\/option>\s*<option value="active">Active<\/option>\s*<option value="upcoming">Upcoming<\/option>\s*<option value="expired">Expired<\/option>/.test(adminApplication) && /matchesSearch[\s\S]*?matchesType[\s\S]*?matchesTemplate[\s\S]*?matchesStatus/.test(adminApplication) && /websiteAssignmentStatusFilter\.addEventListener\("change", filterWebsiteAssignments\)/.test(adminApplication) && /websiteAssignmentMonthInput/.test(adminApplication) && !/<option value="paused">|Pause Assignment|Resume Assignment/.test(adminApplication)],
  ["expired website assignments retain View only, while active and upcoming rows retain existing actions", /assignment\.status === "expired" \? "" : `[\s\S]*?website-assignment-change-schedule[\s\S]*?website-assignment-change[\s\S]*?website-assignment-delete/.test(adminApplication) && /if \(!assignment\.is_active\) return false;/.test(adminApplication) && /is_active: "eq\.true"/.test(adminApplication)],
  ["Assign Employee employee picker trigger uses the existing card color like the laptop selector", /\.device-assignment-employee-trigger\s*\{[^}]*background:\s*var\(--card\)/.test(adminStyles) && /\[data-theme="dark"\]\s*\{[^}]*--card:\s*#111F35/.test(fs.readFileSync(path.join(root, "admin/assets/css/base.css"), "utf8"))],
  ["website assignment employee and template selectors share the existing card surface color", /\.website-assign-dialog \.website-template-select-trigger\s*\{[^}]*background:\s*var\(--card\)/.test(adminStyles) && /id="website-assign-employee-trigger" class="website-template-select-trigger"/.test(adminApplication) && /id="website-assign-template-trigger" class="website-template-select-trigger"/.test(adminApplication)],
  ["registration approval requires verification but proceeds without a confirmation alert", /First click Verify Device[\s\S]*?Then click Approve and Assign/.test(adminApplication) && /if \(!selectedRequest \|\| !selectedRequest\.verified_at[\s\S]*?verifyButton\.focus\(\)/.test(adminApplication) && /approve_employee_device_registration_request/.test(adminApplication) && !/showAppConfirm\("Approve this verified request/.test(adminApplication)],
  ["admin assignment actions use registration, assignment, and termination workflows with a termination alert", /approve_employee_device_registration_request/.test(adminApplication) && /reject_employee_device_registration_request/.test(adminApplication) && /terminate_employee_device_assignment/.test(adminApplication) && /showAppConfirm\("Terminate this assignment and immediately revoke this device’s access\?", "Terminate"\)/.test(adminApplication) && !/reassign_employee_laptop/.test(adminApplication)],
  ["dashboard and extension errors use a consistent boxed error treatment", /#view p\.is-error:not\([\s\S]*?background:\s*color-mix\(in srgb, #ef4444 11%, var\(--card\)\)[\s\S]*?images\/remove\.png/.test(adminStyles) && /\.form-message\.is-error,[\s\S]*?#registration-message\.is-error,[\s\S]*?#login-message\.is-error/.test(ticketExtensionPopupStyles) && /\.report-upload-status\.is-error\s*\{[^}]*border:\s*1px solid/.test(ticketExtensionPopupStyles)],
  ["employee dropdowns across device, ticket, schedule history and analytics search inside their menus while ticket detail assignment remains permission-gated", /function addEmployeeSelectSearch\(select\)[\s\S]*?menu\.append\(search, options, empty\)[\s\S]*?item\.textContent\.toLocaleLowerCase\(\)\.includes\(query\)[\s\S]*?select\.dispatchEvent\(new Event\("change", \{ bubbles: true \}\)\)/.test(adminApplication) && /addEmployeeSelectSearch\(element\("employee_id"\)\)/.test(adminApplication) && /addEmployeeSelectSearch\(element\("assigned_to"\)\)/.test(adminApplication) && /<select class="ticket-management-assignee" name="assigned_to" data-ticket-management-assignee>/.test(adminApplication) && /assigneeSelect\.disabled = !canAssign/.test(adminApplication) && /addEmployeeSelectSearch\(employeeFilter\)/.test(adminApplication) && /addEmployeeSelectSearch\(employeeSelect\)/.test(adminApplication) && /id="demo-assignment-employee-search"[^>]*type="search"/.test(adminApplication) && /id="website-assign-employee-search"[^>]*type="search"/.test(adminApplication) && /id="schedule-export-employee-search"[^>]*type="search"/.test(adminApplication) && /\.employee-select-menu\s*\{[^}]*position:\s*absolute/.test(adminStyles) && /\.employee-select-search\s*\{[^}]*position:\s*sticky/.test(adminStyles) && /\.device-assignment-employee-search\s*\{/.test(adminStyles)],
  ["Website Usage by Employee shows all selected-employee domains in a scrollable hidden-scrollbar table", /analytics-employee-usage-table-wrap" tabindex="0"/.test(adminApplication) && /id="analytics-employee-usage-head"/.test(adminApplication) && /id="analytics-employee-usage-body"/.test(adminApplication) && (() => {
    const renderStart = adminApplication.indexOf("const renderEmployeeChart = () =>");
    const renderEnd = adminApplication.indexOf("const manilaBoundary =", renderStart);
    const renderEmployeeUsage = adminApplication.slice(renderStart, renderEnd);
    return /rangeUsage\.filter\(\(usage\) => usage\.employee_id === selectedEmployeeId\)/.test(renderEmployeeUsage)
      && /employeeUsageBody\.innerHTML = ranked\.map/.test(renderEmployeeUsage)
      && !/\.slice\(0,\s*6\)/.test(renderEmployeeUsage)
      && /\.analytics-blocked-sites-table-wrap,\s*\.analytics-employee-usage-table-wrap\s*\{[^}]*max-height:\s*182px;[^}]*overflow:\s*auto;[^}]*scrollbar-width:\s*none/s.test(adminStyles)
      && /\.analytics-blocked-sites-table-wrap::-webkit-scrollbar,\s*\.analytics-employee-usage-table-wrap::-webkit-scrollbar\s*\{\s*display:\s*none;/.test(adminStyles);
  })()],
  ["platform history is stored and limited to administrator reads", /create table if not exists public\.device_platform_history[\s\S]*?platform_info jsonb[\s\S]*?reported_at/i.test(deviceAuthenticationMigration) && /device platform history administrator read[\s\S]*?public\.is_admin\(\)/i.test(deviceAuthenticationMigration)],
  ["protected employee reads require a recently verified assigned device", /d\.availability = 'assigned'[\s\S]*?d\.authorization_status = 'approved'[\s\S]*?d\.last_verified_at >= now\(\) - interval '2 minutes'/i.test(deviceAuthenticationMigration)],
  ["physical laptop verification is rechecked at approval", /verified_asset_id = device_row\.asset_id[\s\S]*?verified_serial_number = device_row\.serial_number/i.test(deviceAuthenticationMigration) && /verified_asset_id is distinct from device_row\.asset_id[\s\S]*?verified_serial_number is distinct from device_row\.serial_number/i.test(deviceAuthenticationMigration)],
  ["termination clears device keys and revokes employee sessions", /authorization_status = 'revoked'[\s\S]*?device_credential_hash = null[\s\S]*?installation_id = null[\s\S]*?public_key = null[\s\S]*?delete from auth\.sessions/i.test(deviceAuthenticationMigration)],
  ["extension settings show authenticated account and device data read-only without the profile avatar", /id="settings-section"[\s\S]*?Employee Name[\s\S]*?Employee ID[\s\S]*?Work Email[\s\S]*?Account Status[\s\S]*?Permanent Device ID[\s\S]*?Last Verified/.test(extensionPopup) && /message\.type === "get-employee-settings"/.test(extensionBackground) && /settings-back/.test(extensionPopupScript) && /profileMenuHidden:\s*document\.querySelector\("#profile-menu"\)\.hidden/.test(extensionPopupScript) && /#profile-menu"\)\.hidden\s*=\s*true/.test(extensionPopupScript) && /#profile-menu"\)\.hidden\s*=\s*settingsReturnState\.profileMenuHidden/.test(extensionPopupScript)],
  ["registration codes are shown only inside the registration screen", /id="registration-section"[\s\S]*?id="registration-code"/.test(extensionPopup) && !/id="login-section"[\s\S]*?id="registration-code"/.test(extensionPopup)],
  ["extension theme icons match the admin dashboard moon and sun paths", /theme-moon-icon[^>]*>[\s\S]*?M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9/.test(extensionPopup) && /theme-sun-icon[^>]*>[\s\S]*?M12 2v2m0 16v2/.test(extensionPopup)],
  ["removed registration buttons have no stale popup event handlers", !/submit-registration|request-again/.test(extensionPopupScript)]
];
const failedDeviceLoginChecks = deviceLoginChecks
  .filter(([, passed]) => !passed)
  .map(([description]) => description);

if (failedDeviceLoginChecks.length) {
  console.error("Device login UI checks failed:");
  for (const check of failedDeviceLoginChecks) console.error(`- ${check}`);
  process.exit(1);
}

console.log("LOCTIV foundation validation passed.");
