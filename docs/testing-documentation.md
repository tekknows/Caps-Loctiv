# LOCTIV Testing Documentation

## Automated checks

```powershell
npm test
npm run validate
```

The foundation check verifies required files, JSON syntax, Manifest V3, and
static authorization invariants in the role-hardening migration.

## Database tests

Execute these against an isolated or local Supabase project:

1. Verify unauthorized profiles cannot approve devices.
2. Verify one active employee-device assignment.
3. Verify wrong employee/device combinations are denied.
4. Verify overnight and per-day clock-in windows.
5. Verify heartbeat and usage idempotency.
6. Verify employee RLS isolation.
7. Verify ticket upload MIME and size limits.
8. Verify retention removes only expired resolved and ended records, and
   records each deleted assignment in the Audit Trail with the System actor.
9. Configure device registration request retention and verify only expired
   rejected, terminated, and revoked requests are removed, each with a System
   DELETE entry in the Audit Trail. Confirm pending and active requests remain.
10. Verify successful single deletes include the actor, record identifier,
    deletion type, and timestamp; verify failed delete attempts include a
    failure reason when the client can capture it.
11. Submit grouped bulk-delete audit results containing successes and failures.
    Confirm one parent event, accurate partial status and counts, and that
    searching and pagination in View Details reaches every affected record.
12. Run the complete integration workflow.

No database test is complete until executed against Supabase.

## Website monitoring and blocking

On an isolated Supabase project, apply
`supabase/migrations/202612180009_record_active_website_duration.sql`.

1. Assign an active website policy for a test domain such as
   `docs.google.com`, then verify the extension blocks that host over HTTP and
   HTTPS, including its leading `www.` alias. Confirm it does not block
   `google.com` or another subdomain such as `mail.docs.google.com`.
2. With an active work session and browser monitoring enabled, keep an allowed
   site in the focused browser tab for at least two monitoring intervals.
   Confirm its `website_usage_logs.duration_seconds` increases and retrying a
   duration update does not double-count.
3. Switch to another app, become idle, disable browser monitoring, or clock out.
   Confirm website duration stops accumulating and unauthorized duration
   updates are rejected.
4. In the local Demo environment, change the monitoring and idle-threshold
   settings and confirm the extension follows the admin configuration.

## Device registration after termination

On an isolated Supabase project, apply the employee device authentication and
assignment-bound registration migrations, then deploy `device-auth`.

1. Assign an available laptop to an active employee and sign in from the
   extension. Confirm the Device Registration screen shows the authenticated
   employee, assignment, laptop, and detected platform, with no Registration ID
   generated automatically.
2. Click **Generate Registration ID** repeatedly. Confirm the same generated
   ID is returned and no duplicate generated request appears.
3. Click **Send Registration Request** repeatedly. Confirm one pending request
   appears in **Assign Employee → Device Registration Requests** and the
   extension remains blocked at Awaiting Admin Approval.
4. Verify the physical asset ID or serial number and approve. Confirm the
   extension verifies its signed challenge before opening Home.
5. Terminate the assignment. Confirm the assignment ends, the registration is
   retained as Terminated, device credentials and employee sessions are
   revoked, and protected employee requests fail. Retain the former employee
   access token and confirm it remains rejected after a later assignment.
6. Assign the same laptop to the same employee again. Confirm the new
   assignment ID has no inherited registration, the extension generates a
   distinct Registration ID and keypair, and Home stays blocked until a new
   request is approved.
7. Attempt to approve a request from the terminated assignment. Confirm the
   backend rejects it. Confirm the dashboard offers termination, not a direct
   Reassign action.

These database and Edge Function checks require an isolated Supabase instance;
the static foundation validator does not replace end-to-end testing.

## Local demo activity export

1. Sign in with the local demo account.
2. Make changes in **Schedules**, **Website Blocking**, or **Profile settings**.
3. Open **Audit Trail** and confirm each change appears with its action, module,
   actor, timestamp, and before/after details where available.
4. Filter, paginate, open a record, and export the filtered records as CSV and XLSX.
5. Sign out and sign back in; confirm the browser-local audit history remains.

These are browser-local admin audit events, not Supabase records. Supabase-backed
changes are recorded by database triggers after applying the audit-trail migration.

## Supabase audit events

Apply `supabase/migrations/202612010010_audit_trail.sql` to an isolated Supabase
project. Verify administrator and IT staff mutations create one audit record per
database change, automated changes are attributed to System, and event RPC calls
reject inactive or ordinary employee accounts. Confirm secret-like values are
excluded and audit records remain append-only for application roles.

## Permanent employee deletion

On an isolated Supabase project, apply
`supabase/migrations/202612120006_permanent_employee_deletion.sql` and deploy
the updated `delete-user` Edge Function.

1. Open an employee action menu and choose **Delete**. Confirm the modal names
   the employee and warns that deletion is permanent and cannot be undone.
2. Cancel and verify no database request is made and the employee remains.
3. Confirm deletion for a disposable employee with device assignments, tickets,
   schedules, and activity records. Verify the Auth user and employee/profile
   rows are removed and employee-linked operational records are cleaned up.
4. Verify reusable schedules remain available but detached, ticket replies and
   attachment attribution are anonymized where retained, and audit history
   remains available with the deleted profile references cleared.
5. Attempt to delete an administrator account and verify the backend rejects
   it. Cause a server-side deletion failure and verify the employee remains in
   the refreshed directory with an explicit error message.

## Local employee schedule demo

The Admin sign-in page accepts administrator accounts only. Employee accounts
are rejected from the Admin Dashboard. Use the local administrator demo to view
sample employees in **Schedules → Shift Schedule**, open **Add Schedule**, and
apply a template to one or more employees. Local assignments are stored in this
browser; the admin login does not provide an employee sign-in.
