# LOCTIV Database Schema

Ordered Supabase SQL migration drafts are present. They have not been applied
to a Supabase project or tested against a live database.

See the [LOCTIV Entity Relationship Diagram](./entity-relationship-diagram.md)
for the tables, key relationships, and notes about logical links that are not
enforced by foreign keys.

## Implemented migration set

- Initial profiles, roles, employees, devices, schedules, sessions, websites,
  tickets, notifications, settings, audit, retention, and heartbeat entities.
- Default-deny RLS with employee-owned and administrator role policies.
- Privileged RPCs for approval requests, device approval, assignment, clock-in,
  clock-out, heartbeat, usage, and retention.
- Private ticket attachment storage with 10 MB limit and MIME allowlist.
- Role hardening for administrator, IT staff, and employee access, including
  admin-only profile role updates and device approval/rejection.
- Work-session logging RPCs require an authorized device and an active session;
  direct client writes to session, heartbeat, and usage tables are disabled.
- Employee schedule assignments can select a reusable schedule template for an
  individual calendar date; employee/admin reads and admin-only writes are
  governed by RLS.
- Employee schedule assignment remarks are stored with each date-specific
  assignment and limited to 500 characters.
- Employee device registration requests reference the exact assignment that
  created them. Terminating an assignment revokes its device credentials and
  sessions while preserving assignment and registration history. The employee
  must generate and submit a new registration request after a later assignment;
  approvals from an ended assignment cannot authorize it.
