# LOCTIV Entity Relationship Diagram

This diagram reflects the Supabase migrations in `supabase/migrations`. It
includes the current date-based employee schedule assignments and the legacy
direct employee-to-schedule relationship.

```mermaid
erDiagram
    AUTH_USERS {
        uuid id PK
    }

    PROFILES {
        uuid id PK, FK
        text email UK
        text full_name
        loctiv_role role
        boolean is_active
    }

    EMPLOYEES {
        uuid id PK
        uuid profile_id FK, UK
        text employee_number UK
        text department
        text position
        text status
    }

    DEVICES {
        uuid id PK
        uuid verified_by FK
        text device_id UK
        text serial_number UK
        loctiv_device_status authorization_status
    }

    DEVICE_APPROVAL_REQUESTS {
        uuid id PK
        text device_id UK "logical link to DEVICES.device_id; no FK constraint"
        text status
    }

    EMPLOYEE_DEVICE_ASSIGNMENTS {
        uuid id PK
        uuid employee_id FK
        uuid device_id FK
        uuid assigned_by FK
        loctiv_assignment_status status
    }

    SCHEDULES {
        uuid id PK
        uuid employee_id FK "legacy nullable direct assignment"
        uuid created_by FK
        text name
        loctiv_schedule_status status
        date effective_from
        date effective_until
    }

    DAILY_SCHEDULE_RULES {
        uuid id PK
        uuid schedule_id FK
        smallint weekday
        boolean enabled
        time start_time
        time end_time
        boolean overnight
    }

    EMPLOYEE_DAILY_SCHEDULE_ASSIGNMENTS {
        uuid employee_id PK, FK
        date schedule_date PK
        uuid template_schedule_id FK
        uuid assigned_by FK
        text remark
    }

    WORK_SESSIONS {
        uuid id PK
        uuid employee_id FK
        uuid device_id FK
        uuid schedule_id FK
        loctiv_session_status status
        timestamptz clock_in_at
        timestamptz clock_out_at
    }

    WEBSITE_TEMPLATES {
        uuid id PK
        uuid created_by FK
        text name
        boolean is_active
    }

    WEBSITE_TEMPLATE_DOMAINS {
        uuid id PK
        uuid template_id FK
        text domain
        text normalized_domain
    }

    WEBSITE_ASSIGNMENTS {
        uuid id PK
        uuid template_id FK
        uuid employee_id FK
        uuid schedule_id FK
        uuid assigned_by FK
        boolean is_active
        timestamptz starts_at
        timestamptz ends_at
    }

    WEBSITE_USAGE_LOGS {
        bigint id PK
        uuid employee_id FK
        uuid device_id FK
        text domain
        timestamptz visited_at
    }

    WEBSITE_BLOCK_EVENTS {
        bigint id PK
        uuid employee_id FK
        uuid device_id FK
        uuid policy_id FK
        text domain
        timestamptz attempted_at
    }

    TICKET_CATEGORIES {
        uuid id PK
        text name UK
        boolean is_active
    }

    TICKETS {
        uuid id PK
        uuid employee_id FK
        uuid category_id FK
        uuid assigned_to FK
        text subject
        loctiv_ticket_priority priority
        loctiv_ticket_status status
    }

    TICKET_MESSAGES {
        uuid id PK
        uuid ticket_id FK
        uuid author_profile_id FK
        text body
    }

    TICKET_ATTACHMENTS {
        uuid id PK
        uuid ticket_id FK
        uuid uploaded_by FK
        text storage_path
    }

    NOTIFICATIONS {
        uuid id PK
        uuid recipient_profile_id FK
        text type
        jsonb payload
        boolean is_read
    }

    USER_ROLES {
        uuid profile_id PK, FK
        loctiv_role role PK
        uuid granted_by FK
    }

    ROLE_PERMISSIONS {
        loctiv_role role PK
        text permission PK
    }

    SYSTEM_SETTINGS {
        text key PK
        uuid updated_by FK
        jsonb value
    }

    AUDIT_LOGS {
        bigint id PK
        uuid actor_profile_id FK
        text module
        text action
        text record_id "polymorphic record reference; no FK constraint"
        jsonb old_values
        jsonb new_values
        timestamptz created_at
    }

    RETENTION_LOGS {
        uuid id PK
        text entity_type
        bigint records_removed
        jsonb details
    }

    EXTENSION_VERSIONS {
        uuid id PK
        text version UK
        date release_date
        boolean is_published
    }

    HEARTBEAT_LOGS {
        bigint id PK
        uuid employee_id FK
        uuid device_id FK
        uuid session_id FK
        timestamptz received_at
    }

    AUTH_USERS ||--o| PROFILES : "auth account"
    PROFILES ||--o| EMPLOYEES : "employee profile"
    PROFILES ||--o{ DEVICES : verifies
    DEVICES o|..o| DEVICE_APPROVAL_REQUESTS : "device_id text match; not enforced"

    EMPLOYEES ||--o{ EMPLOYEE_DEVICE_ASSIGNMENTS : receives
    DEVICES ||--o{ EMPLOYEE_DEVICE_ASSIGNMENTS : assigned
    PROFILES o|--o{ EMPLOYEE_DEVICE_ASSIGNMENTS : assigns

    EMPLOYEES o|--o{ SCHEDULES : "legacy direct assignment"
    PROFILES o|--o{ SCHEDULES : creates
    SCHEDULES ||--o{ DAILY_SCHEDULE_RULES : defines
    EMPLOYEES ||--o{ EMPLOYEE_DAILY_SCHEDULE_ASSIGNMENTS : scheduled
    SCHEDULES o|--o{ EMPLOYEE_DAILY_SCHEDULE_ASSIGNMENTS : "template for date"
    PROFILES o|--o{ EMPLOYEE_DAILY_SCHEDULE_ASSIGNMENTS : assigns

    EMPLOYEES ||--o{ WORK_SESSIONS : works
    DEVICES ||--o{ WORK_SESSIONS : used_for
    SCHEDULES o|--o{ WORK_SESSIONS : governs

    PROFILES o|--o{ WEBSITE_TEMPLATES : creates
    WEBSITE_TEMPLATES ||--o{ WEBSITE_TEMPLATE_DOMAINS : contains
    WEBSITE_TEMPLATES ||--o{ WEBSITE_ASSIGNMENTS : assigned_template
    EMPLOYEES o|--o{ WEBSITE_ASSIGNMENTS : assigned_to
    SCHEDULES o|--o{ WEBSITE_ASSIGNMENTS : optional_schedule
    PROFILES o|--o{ WEBSITE_ASSIGNMENTS : assigns
    EMPLOYEES ||--o{ WEBSITE_USAGE_LOGS : generates
    DEVICES ||--o{ WEBSITE_USAGE_LOGS : reports
    EMPLOYEES o|--o{ WEBSITE_BLOCK_EVENTS : triggers
    DEVICES o|--o{ WEBSITE_BLOCK_EVENTS : reports
    WEBSITE_ASSIGNMENTS o|--o{ WEBSITE_BLOCK_EVENTS : policy

    TICKET_CATEGORIES o|--o{ TICKETS : categorizes
    EMPLOYEES ||--o{ TICKETS : requests
    PROFILES o|--o{ TICKETS : assigned_to
    TICKETS ||--o{ TICKET_MESSAGES : contains
    PROFILES ||--o{ TICKET_MESSAGES : authors
    TICKETS ||--o{ TICKET_ATTACHMENTS : includes
    PROFILES ||--o{ TICKET_ATTACHMENTS : uploads

    PROFILES o|--o{ NOTIFICATIONS : receives
    PROFILES ||--o{ USER_ROLES : has
    PROFILES o|--o{ USER_ROLES : grants
    PROFILES o|--o{ SYSTEM_SETTINGS : updates
    PROFILES o|--o{ AUDIT_LOGS : acts
    EMPLOYEES o|--o{ HEARTBEAT_LOGS : employee
    DEVICES ||--o{ HEARTBEAT_LOGS : reports
    WORK_SESSIONS o|--o{ HEARTBEAT_LOGS : session
```

## Relationship notes

- `EMPLOYEE_DAILY_SCHEDULE_ASSIGNMENTS` is the current employee/date-to-template
  relationship. Its composite primary key is `(employee_id, schedule_date)`.
- `SCHEDULES.employee_id` remains nullable for legacy individual schedules;
  reusable templates created by the current schedule module leave it null.
- A `WEBSITE_ASSIGNMENTS.schedule_id` is optional and is not populated by the
  current website assignment flow. Daily shifts are resolved through the
  employee's date-based schedule assignments.
- `DEVICE_APPROVAL_REQUESTS.device_id` is text matched to
  `DEVICES.device_id`; the schema does not declare a foreign key for it.
- `AUDIT_LOGS.record_id` can refer to records from different modules, so it is
  intentionally polymorphic and has no single foreign key.
- `ROLE_PERMISSIONS` uses the `loctiv_role` enum as a key but is not constrained
  to `USER_ROLES` by a foreign key.
