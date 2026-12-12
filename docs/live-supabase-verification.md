# LOCTIV Live Supabase Verification

**Verification target:** project `yngxduewmyteuwkkjjky` (`Caps-Loctiv`)  
**Verification mode:** Read-only remote database queries and migration comparison  
**Status:** Live database inspected; no production schema changes have been applied

## Executive Summary

The live production database is broadly consistent with the repository migrations.

- All local migrations are recorded as applied on the remote project.
- The live `public` schema contains 35 tables.
- 35 public tables have RLS enabled.
- 103 public functions and 47 public triggers were found.
- The live role, profile, assignment, request, ticket, attachment, and notification relationships have zero checked orphan records.
- The canonical `admin@loctiv.com` Auth user is linked to `profiles.id`, is active, and has role `administrator`.
- The live database contains the core LOCTIV enums and the expected primary/foreign/unique/check constraints.

## Live Database Inventory

### Public Tables

- `admin_password_attempts`
- `audit_logs`
- `daily_schedule_rules`
- `device_approval_requests`
- `device_auth_challenges`
- `device_connection_state`
- `device_platform_history`
- `devices`
- `employee_daily_schedule_assignments`
- `employee_device_assignments`
- `employee_monitoring_events`
- `employee_permission_overrides`
- `employees`
- `extension_versions`
- `heartbeat_logs`
- `notifications`
- `profiles`
- `retention_logs`
- `revoked_employee_sessions`
- `role_permissions`
- `schedules`
- `system_settings`
- `ticket_attachments`
- `ticket_categories`
- `ticket_category_priorities`
- `ticket_messages`
- `ticket_priorities`
- `tickets`
- `user_roles`
- `work_sessions`
- `website_assignments`
- `website_block_events`
- `website_template_domains`
- `website_templates`
- `website_usage_logs`

## Live-to-Migration Relationship Verification

| Relationship | Live foreign key | Verification |
|---|---|---|
| `profiles.id -> auth.users.id` | Confirmed | `ON DELETE CASCADE` |
| `employees.profile_id -> profiles.id` | Confirmed | `ON DELETE CASCADE`; unique profile ID |
| `employee_device_assignments.employee_id -> employees.id` | Confirmed | No orphan rows |
| `employee_device_assignments.device_id -> devices.id` | Confirmed | No orphan rows |
| `device_approval_requests.employee_id -> employees.id` | Confirmed | No orphan rows |
| `device_approval_requests.device_record_id -> devices.id` | Confirmed | No orphan rows |
| `device_approval_requests.assignment_id -> employee_device_assignments.id` | Confirmed | No orphan rows |
| `work_sessions.employee_id -> employees.id` | Confirmed | Active design |
| `work_sessions.device_id -> devices.id` | Confirmed | Active design |
| `work_sessions.schedule_id -> schedules.id` | Confirmed | Active design |
| `ticket_messages.ticket_id -> tickets.id` | Confirmed | No orphan rows |
| `ticket_attachments.ticket_id -> tickets.id` | Confirmed | No orphan rows |
| `notifications.recipient_profile_id -> profiles.id` | Confirmed | No orphan rows |

## Corrected Live ERD

```mermaid
erDiagram
    AUTH_USERS ||--o| PROFILES : "id references auth.users.id"
    PROFILES ||--o| EMPLOYEES : "one profile per employee"

    EMPLOYEES ||--o{ EMPLOYEE_DEVICE_ASSIGNMENTS : "employee receives"
    DEVICES ||--o{ EMPLOYEE_DEVICE_ASSIGNMENTS : "device assigned"
    PROFILES o|--o{ EMPLOYEE_DEVICE_ASSIGNMENTS : "assigned_by"

    EMPLOYEES ||--o{ DEVICE_APPROVAL_REQUESTS : "employee_id"
    DEVICES o|--o{ DEVICE_APPROVAL_REQUESTS : "device_record_id"
    EMPLOYEE_DEVICE_ASSIGNMENTS o|--o{ DEVICE_APPROVAL_REQUESTS : "assignment_id"

    EMPLOYEES ||--o{ WORK_SESSIONS : "works"
    DEVICES o|--o{ WORK_SESSIONS : "uses"
    SCHEDULES o|--o{ WORK_SESSIONS : "scheduled by"

    EMPLOYEES ||--o{ EMPLOYEE_DAILY_SCHEDULE_ASSIGNMENTS : "date schedule"
    SCHEDULES o|--o{ EMPLOYEE_DAILY_SCHEDULE_ASSIGNMENTS : "template"

    EMPLOYEES ||--o{ TICKET_MESSAGES : "ticket author"
    TICKETS ||--o{ TICKET_MESSAGES : "contains"
    EMPLOYEES ||--o{ TICKET_ATTACHMENTS : "ticket file"
    TICKETS ||--o{ TICKET_ATTACHMENTS : "includes"

    PROFILES o|--o{ NOTIFICATIONS : "recipient"
    EMPLOYEES o|--o{ EMPLOYEE_PERMISSION_OVERRIDES : "permission state"
    PROFILES o|--o{ AUDIT_LOGS : "actor"

    PROFILES {
        uuid id PK,FK
        text email UK
        text full_name
        text phone
        loctiv_role role
        boolean is_active
    }

    EMPLOYEES {
        uuid id PK
        uuid profile_id FK,UK
        text employee_number UK
        text department
        text position
        text status
    }

    DEVICES {
        uuid id PK
        text device_id UK
        text asset_id UK
        text serial_number UK
        loctiv_device_status authorization_status
        text availability
    }

    DEVICE_APPROVAL_REQUESTS {
        uuid id PK
        text device_id
        text registration_code UK
        uuid employee_id FK
        uuid device_record_id FK
        uuid assignment_id FK
        text status
    }

    EMPLOYEE_DEVICE_ASSIGNMENTS {
        uuid id PK
        uuid employee_id FK
        uuid device_id FK
        uuid assigned_by FK
        loctiv_assignment_status status
    }

    WORK_SESSIONS {
        uuid id PK
        uuid employee_id FK
        uuid device_id FK
        uuid schedule_id FK
        loctiv_session_status status
    }

    TICKETS {
        uuid id PK
        uuid employee_id FK
        uuid category_id FK
        uuid assigned_to FK
        loctiv_ticket_priority priority
        loctiv_ticket_status status
    }

    TICKET_MESSAGES {
        uuid id PK
        uuid ticket_id FK
        uuid author_profile_id FK
    }

    TICKET_ATTACHMENTS {
        uuid id PK
        uuid ticket_id FK
        uuid uploaded_by FK
    }

    NOTIFICATIONS {
        uuid id PK
        uuid recipient_profile_id FK
        boolean is_read
        text dedupe_key UK
    }

    AUDIT_LOGS {
        bigint id PK
        uuid actor_profile_id FK
        text entity_type
        text entity_id
        jsonb metadata
    }
```

## Confirmed Live Database Findings

### 1. Pgcrypto Function Namespace

The `pgcrypto` extension is installed and contains `digest`, `gen_random_bytes`, and `gen_random_uuid` under the `extensions` namespace. Several live functions call these functions without an explicit namespace and use `search_path = public, pg_temp`, so PostgreSQL lint cannot resolve them.

Affected device registration and authentication functions include:

- `create_device_registration_request`
- `submit_device_registration_request`
- `get_device_registration_status`
- `validate_registered_device`
- `prepare_employee_device_registration`
- `begin_employee_device_registration`
- `create_employee_device_challenge`
- `generate_device_registration_code`

**Risk:** device credential hashing and challenge/registration-code generation can fail at runtime.

### 2. Legacy Approval Function Conflict Target

Live `submit_device_approval_request` still contains `ON CONFLICT(device_id)`, but migration `202612080001` removed the unique constraint on `device_approval_requests.device_id` and the table evolved to support generated, pending, approved, and rejected request records.

The function is currently not granted to `public`, `anon`, or `authenticated`, but PostgreSQL lint confirms it is invalid at parse/planning scope.

No duplicate non-null `device_id` rows exist, so a unique index would be unnecessary and could be unsafe. The safe fix is to rewrite the legacy function without `ON CONFLICT` and keep the new assignment-bound workflow.

### 3. Audit Function Volatility

`public.audit_safe_values(jsonb)` is declared `IMMUTABLE` even though it uses stable/runtime JSON behavior. This is a lint warning, not confirmed data corruption.

### 4. Migration/Live Consistency

Migration history and live migration state match through `202612120001`. No missing migration is currently recorded.

### 5. RLS Security

- All 35 live public tables have RLS enabled.
- Administrator-only policies protect profiles updates, employee overrides, role permissions, devices, audit logs, and notifications.
- IT Staff and administrator reads are separated through `is_admin()`.
- Employees retain self/assignment-specific reads where intended.
- Ticket messages and attachments require matching ownership or ticket operations permission.
- Notification recipients can mark their own rows read and delete their own rows.
- No orphan records were found for the relationships checked.

No RLS disabling or unrestricted policy is recommended.

## Proposed Migration

See `supabase/migrations/202612120002_database_verification_fixes.sql`.

The proposal:

- Adds pgcrypto to the live search path for confirmed device functions.
- Rewrites the legacy approval function without `ON CONFLICT(device_id)`.
- Keeps the current assignment-bound request workflow unchanged.
- Marks `audit_safe_values` stable.
- Adds no foreign keys, deletes no rows, and drops no tables or columns.

## Post-Migration Verification

The approved migration `202612120002_database_verification_fixes.sql` was applied.

Verified live results:

- `pgcrypto`/digest and challenge lint errors were removed.
- The legacy `submit_device_approval_request` conflict error was removed.
- Live `admin@loctiv.com` remains active as `administrator`.
- Core profile, assignment, request, and ticket orphan counts remain zero.
- Local and remote migration history now includes `202612120002`.

Remaining lint findings are non-functional warnings:

- `submit_device_approval_request.p_idempotency_key` is retained for API compatibility but currently unused.
- `get_live_website_policy` contains an unused local variable.

## Further Post-Migration Verification

After deployment:

- Run `supabase db lint --remote --schema public`.
- Verify the device registration, credential, challenge, and approval RPCs execute.
- Re-run orphan relationship queries.
- Confirm RLS policy counts remain unchanged except for explicitly approved additions.
- Confirm `admin@loctiv.com` remains `administrator` and `is_active=true`.
