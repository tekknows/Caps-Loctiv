# Deployment Preparation

## Web application and Vercel

Deploy the repository root to Vercel. The root-level `login.html`,
`dashboard.html`, legal pages, `vercel.json`, and `admin/assets/` files form the
static web application; deploying only `admin/` omits its entry pages.
`admin/assets/js/config.js` contains only the Supabase project URL and a
publishable/anon key, which are public client configuration and must remain
protected by Supabase RLS.

This repository does not currently implement Vercel server-side API routes.
Privileged operations run in Supabase Edge Functions and must read
`SUPABASE_SERVICE_ROLE_KEY` from Supabase's server-side function secrets. Do not
put service-role keys in browser code or static-build variables: static build
variables can be embedded in the deployed client. The Vercel headers enforce
HSTS and upgrade/block insecure subresources. Vercel's domain-level HTTP to
HTTPS redirect, certificate, and canonical hostname must be confirmed in the
project after the production domain is assigned.

The legal pages and storage-choice banner are drafts pending confirmation of
the legal operator, jurisdiction, production retention settings, and review by
qualified privacy/legal counsel. Repository migrations describe intended RLS
and retention behavior but do not establish that the live Supabase project has
applied or correctly configured them. Verify live policies before production.

## Supabase

Apply migration files to a fresh project in filename order. Run migrations only
after credentials and isolated environment access are available.
The Shift Schedule editor requires migration
`supabase/migrations/202612010008_schedule_effective_dates.sql` on existing
projects before saving effective date ranges. Night-shift policy settings use
the existing `system_settings` table and administrator-only policies; no
additional migration is required.
Apply `supabase/migrations/202612150002_extension_demo_access.sql` to add the
globally controlled employee-extension Demo option. It defaults to disabled;
an administrator can enable or disable it from Settings → Roles & Access.
Changes are administrator-authorized and recorded in the Audit Trail. The
extension checks this setting before offering Demo and while using a Demo
session. Demo uses local sample accounts and data; Live continues to
authenticate against the production Supabase project.
Apply `supabase/migrations/202612090010_employee_monitoring_auto_sync.sql` to
enable administrator-controlled monitoring sync, and
`supabase/migrations/202612090011_general_settings_release_notes.sql` to publish
the latest General Settings features in the Admin update log for existing
projects. Apply
`supabase/migrations/202612090012_employee_session_activity_tracking.sql` to
enable Session Activity Tracking controls, followed by
`supabase/migrations/202612090013_session_activity_tracking_release_notes.sql`
to publish the new activity controls in the update log.
Apply `supabase/migrations/202612090014_audit_assignment_retention_deletions.sql`
to record each automatically expired assignment in the Audit Trail with the
System actor. Apply
`supabase/migrations/202612090015_device_registration_request_retention.sql`
to enable configurable cleanup of resolved device registration requests and
record each deletion in the Audit Trail. Pending and active requests are
preserved. Apply
`supabase/migrations/202612090016_grouped_delete_audit_events.sql` to add
deletion classification, failed/partial status, and grouped bulk-delete audit
events with complete affected-record details.
Apply `supabase/migrations/202612090017_unified_notifications.sql` after the
grouped delete-audit migration. It standardizes notification severity, adds
deduplicated Notification Center delivery for audited administrator actions,
notifies affected users of role and permission changes, and records
System-attributed retention outcomes for administrators. Deploy the updated
`role-promotion` Edge Function to route role changes through the protected
`promote_profile_role` database RPC, and to enable role-change delivery.
Reload the employee extension to enable notifications. The Admin dashboard
checks for new notifications every 15 seconds; the employee extension checks
while open and uses its background alarm when closed.
Before deploying the updated `role-promotion` Edge Function, apply
`supabase/migrations/202612120007_secure_administrator_promotion_attempts.sql`.
It moves administrator promotion rate-limit reads and writes into serialized,
service-only database functions while preserving the five-failure limit.
Apply `supabase/migrations/202612170001_secure_role_promotion_audit.sql` before
deploying the updated `role-promotion` function. It records promotion
authorization through a protected database RPC and prevents reusing a
successful password attempt for another account.
Apply `supabase/migrations/202612120008_enforce_administrator_full_permissions.sql`
to ensure administrators retain laptop lifecycle and ticket configuration
access even when IT Staff role permissions are changed. The Roles & Access UI
now configures these permission sets for IT Staff only; administrators always
retain full access. Then apply
`supabase/migrations/202612120009_enforce_individual_staff_permissions.sql`
before deploying the updated Admin app or Edge Functions. It applies the
per-employee IT Staff overrides in server-side permission checks and RLS,
removes the default broad IT Staff device/ticket grants, and limits dashboard
navigation to granted modules. Role promotion and permission administration
remain administrator-only; employee dashboard access remains unavailable, and
extension access still requires a verified active device assignment.
Apply `supabase/migrations/202612190008_employee_directory_role_edit_rules.sql`
before deploying the updated Admin app. Administrators can edit other Employee
and IT Staff records; IT Staff with `employees.edit` can edit Employee records
only. Administrators may also edit their own Administrator record when global
Own Profile access is enabled, but cannot edit another Administrator's record.
IT Staff cannot edit their own record. The update RPC enforces the same rules;
login-email changes remain in the My Profile flow.
Apply `supabase/migrations/202612190009_restore_global_own_profile_access.sql`
before deploying the updated Admin app to restore the Own Profile access RPCs
and refresh the PostgREST schema cache on existing projects.
Apply `supabase/migrations/202612130001_repair_employee_laptop_assignment.sql`
after migration 120009 to install the permission-checked laptop assignment RPC
with row locking for the selected employee and device.
Apply `supabase/migrations/202612130002_fix_assignment_audit_notification_uuid_cast.sql`
to fix the assignment audit notification trigger, which was applying a text
regular-expression operator to a UUID and rolling back otherwise valid laptop
assignments.
Apply `supabase/migrations/202612130003_grant_employee_verification_reads_to_service_role.sql`
before deploying `create-employee`; its password-reset verification queries
require service-role SELECT access to profiles and employees. This does not
grant these reads to browser-facing roles.
Apply `supabase/migrations/202612130004_report_extension_role_ineligibility.sql`
to distinguish active non-employee roles from inactive employee accounts in
the extension's device-registration state. The extension still permits
employee-role accounts only; IT Staff and administrators use the Admin
dashboard.
Apply `supabase/migrations/202612090018_bulk_delete_extension_release_notes.sql`
after migration 017, then apply
`supabase/migrations/202612090019_employee_extension_release_notes.sql` to keep
the employee extension's published update log focused on extension features.
Apply `supabase/migrations/202612090020_retention_category_audit_events.sql`
after migration 019 to record each retention category as its own System audit
event while preserving one summary Notification Center message per cleanup
run. The cleanup function reports deleted totals per category but not failed
totals per category; audit details leave those counts unreported rather than
attributing the global failure count to individual categories.
Then apply `supabase/migrations/202612090021_retention_deleted_record_details.sql`
to include every deleted ticket, assignment, registration request, and audit
record in its category event. Audit details show record ID, a safe display
identifier, related employee/device identity where available, result, and
searchable, paginated rows. This keeps deleted-record details in the existing
retention audit events and existing audit table.
Apply `supabase/migrations/202612090022_correct_retention_category_status.sql`
to derive each category's status from its own affected-record results. An
overall partial cleanup no longer marks a category partial when every listed
record in that category succeeded.
Apply `supabase/migrations/202612090023_retention_category_module_tabs.sql`
to classify each retention category under the module and tab for the affected
records, and to update existing category audit events. For example, expired
tickets appear under Tickets / Ticket Records rather than System Settings.
Local administrator demo accounts receive one illustrative audit event per
retention category with sample deleted-record detail rows and valid success,
partial, and failure examples. These do not delete demo records. Any previously seeded
fake device bulk-delete samples and combined retention demo rows are removed
from local demo audit history.
Permanent employee deletion requires
`supabase/migrations/202612120006_permanent_employee_deletion.sql` and the
updated `delete-user` Edge Function. Apply the migration before deploying with
`supabase functions deploy delete-user`. The database cleanup runs as part of
Auth user deletion: employee-linked assignments, tickets, sessions, and
activity data are removed; reusable schedules remain detached, and audit
history is retained with deleted profile references anonymized.
Employee password reset also requires deploying the updated `create-employee`
Edge Function with `supabase functions deploy create-employee`. Reset requests
are handled independently from employee creation fields and are limited to
active, linked non-administrator employee accounts.
Changing an employee or IT Staff login email from the Employee editor requires
applying `supabase/migrations/202612160001_sync_profile_email_after_auth_email_change.sql`
and deploying the `update-account-email` Edge Function with
`supabase functions deploy update-account-email`. Apply
`supabase/migrations/202612160003_reconcile_profile_email_with_auth.sql` to
repair profile email values that were already out of sync.
The employee-specific 7-day Shift Schedule view requires
`supabase/migrations/202612010009_employee_daily_schedule_assignments.sql` on
existing projects before viewing or changing date-specific employee schedules.
Assignment remarks require
`supabase/migrations/202612010011_employee_schedule_assignment_remarks.sql` on
existing projects before saving remarks with schedule changes.
The admin-controlled laptop registration workflow requires
`supabase/migrations/202612070001_device_registration_lifecycle.sql` on existing
projects. Employee sign-in and cryptographic extension-device verification also
require `supabase/migrations/202612080001_employee_device_authentication.sql`
and deployment of the `device-auth` Edge Function. Apply
`supabase/migrations/202612080002_registration_code_entropy.sql` to generate
new registration codes with 256 bits of cryptographic randomness on both fresh
and existing projects. Apply
`supabase/migrations/202612080003_assignment_bound_device_reregistration.sql`
to bind approvals to a specific assignment, revoke credentials at termination,
remove direct reassignment, and enable explicit registration-ID generation and
submission. Redeploy the Edge Function with
`supabase functions deploy device-auth`; Supabase provides its URL, anon key,
and service-role key to the function environment. Never package a service-role
key in the extension. Build the extension with `LOCTIV_SUPABASE_URL` and
`LOCTIV_SUPABASE_ANON_KEY`; the publishable/anon key is the only Supabase key
that may be included in the extension package.
Apply `supabase/migrations/202612080004_archive_available_devices.sql` to
add archive support, then apply
`supabase/migrations/202612080005_device_lifecycle_hardening.sql` to enforce
history-aware permanent deletion, archive restrictions, assignment termination,
and reassignment rules in the database. The latest migration also blocks direct
device mutations that would bypass registration approval and lifecycle checks.
Archived devices are revoked and cannot be assigned again. Then apply
`supabase/migrations/202612080006_laptop_lifecycle_permissions.sql` to add
independent Archive Laptop, Unarchive Laptop, and Permanently Delete Laptop
permissions, backend authorization, and restore handling. Then apply
`supabase/migrations/202612080007_audit_laptop_lifecycle_actions.sql` so
successful archive, unarchive, and permanent-delete actions appear in Audit
Trail under Devices with the administrator, device identifiers,
action, and timestamp.
Apply
`supabase/migrations/202612080008_use_delete_action_for_permanent_laptop_deletion.sql`
afterward to use the standard `DELETE` action in the Audit Trail Action filter;
the record description continues to identify permanent deletions explicitly.
Then apply
`supabase/migrations/202612080009_audit_module_tab_locations.sql` to normalize
Audit Trail locations to the sidebar modules (including Devices), store specific
tabs, enable dependent Module and Tab filters, and include Location in exports.
Then apply
`supabase/migrations/202612080010_ticket_category_priority_management.sql` to
configure ticket categories and priorities, apply role-based
permissions, and preserve ticket category/priority snapshots and history.
Apply `supabase/migrations/202612080011_sequential_ticket_numbers.sql` to assign
existing and future tickets sequential identifiers displayed as `TKT-000001`,
`TKT-000002`, and so on. The extension's local demo ticket cache is refreshed
when the updated extension is loaded.
Apply `supabase/migrations/202612080012_prevent_replies_to_closed_tickets.sql`
to reject replies to resolved or closed tickets at the database level for
employees, administrators, and IT staff.
Apply `supabase/migrations/202612080013_authorized_ticket_replies.sql` to
restrict administrative ticket replies and attachment writes/deletes to users
with the `tickets.manage` or `admin.full` permission. Ticket details reuse the
existing `tickets`, `ticket_messages`, and private `ticket-attachments` storage
records; no conversation tables are added.
Apply `supabase/migrations/202612080014_ticket_category_priorities.sql` to add
category-specific ticket priority assignments. Existing categories retain all
existing priority choices; administrators can edit assignments from Tickets →
Ticket Categories. These existing mappings and ticket priority assignments are
preserved by later migrations.
Apply `supabase/migrations/202612080015_ticket_attachment_constraints.sql` to
enforce the existing 10 MB attachment limit and supported MIME types on
attachment metadata writes. The private Storage bucket independently enforces
the same file-size and MIME restrictions for uploaded objects.
Apply `supabase/migrations/202612080016_ticket_category_default_priorities.sql`
to add a Low, Medium, High, or Urgent default to each ticket category. The
migration preserves existing category-priority mappings and ticket priority
assignments; employee ticket creation uses the selected category's default.
Category setup and default priorities are managed only in Tickets → Ticket
Categories, with access controlled by the existing category permissions in
Role & Permissions. Category changes are recorded in Audit Trail under
Tickets → Ticket Categories.

The employee extension creates a non-extractable P-256 key pair, submits only
the public key and platform metadata after the employee explicitly generates a
Registration ID and sends the request. Each assignment receives a separate
key pair and credential, and approval is valid only for the assignment that
submitted it. Terminate an assignment, then use Assign Employee to create the
next assignment; the employee must submit a new registration for approval even
when the same laptop is assigned again. Termination also records revoked auth
session IDs so an unexpired access token cannot start the next registration.
The extension signs a one-use backend
challenge after approval. The `device_platform_history` table keeps platform
changes for administrator audit. Assignment or device revocation prevents
subsequent protected employee reads through the database assignment and
verification policies. Those policies currently accept a
server-recorded device proof for up to two minutes and recheck the account,
assignment, and device state on each protected database request. PostgREST
does not verify a fresh private-key signature for every individual request; a
strict per-request signature requirement would require routing all protected
employee API operations through a signed-request Edge Function.

## Extension

Set `LOCTIV_SUPABASE_URL` and `LOCTIV_SUPABASE_ANON_KEY` in the build
environment, then run `npm run package:extension:production` to create
`dist/loctiv-extension-production.zip`. For local testing, use
`npm run package:extension:development`. Production packaging omits the local
admin dashboard bridge. The employee extension reads the administrator-
controlled Demo Environment Access setting from the Supabase backend; Demo is
hidden until enabled in Settings → Roles & Access → Individual Employee
Assignment. The switch remains global to all extension users. Demo uses local
sample data and accepts only Demo account credentials, while Live authenticates
against the configured production project. Both environments require an active laptop
assignment. Terminating an assignment or deactivating an account clears the
employee session at its next verification and returns an open popup to sign-in.
Apply the extension demo access migration before enabling Demo. The package
utility rejects Supabase service-role/secret keys; use only the publishable anon
key.

## Explicitly deferred

- Creating GitHub repositories.
- Creating Supabase projects.
- Setting production environment variables.
- Deploying to Vercel.
- Publishing the browser extension.
