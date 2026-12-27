# LOCTIV

Current demo release: **1.2.0** (2026-12-15).

LOCTIV is a managed browser distraction and usage analytics system with a static
Admin endpoint, a Chrome Manifest V3 employee extension, and a Supabase backend.

## Project status

The local project foundation and ordered Supabase schema/security migration
drafts are present. The migrations, including the administrator/IT role
hardening, have not been applied to a Supabase project. Admin sign-in remains a
local demo until Phase 3 authentication is configured. Supabase project setup,
GitHub repository creation, external hosting, and production deployment require
separate setup and explicit authorization.

The employee extension accepts active Employee and IT Staff accounts only when
their laptop assignment is active and the device has been verified. Users
without an assigned laptop cannot access the extension. Assignment or account
revocation clears the extension session at its next verification; an open
extension popup returns to sign-in. Demo accounts are subject to the same
assignment check.

The employee extension receives its Supabase URL and publishable anon key at
package time. Employees cannot edit connection settings or enable demo mode.
Production builds always disable local demo behavior and exclude the local
development dashboard bridge.

## Extension builds

Set the project URL and **publishable anon key** in the developer or deployment
environment, then package the desired build:

```powershell
$env:LOCTIV_SUPABASE_URL = "https://your-project.supabase.co"
$env:LOCTIV_SUPABASE_ANON_KEY = "your-publishable-anon-key"
$env:LOCTIV_LOCAL_DEMO_MODE = "true"
npm run package:extension:development
npm run package:extension:production
```

`LOCTIV_LOCAL_DEMO_MODE=true` enables only the development dashboard bridge.
The employee extension's Demo sign-in is controlled separately by the
administrator-only, system-wide switch under Settings → Roles & Access →
Individual Employee Assignment. It is disabled by default; when enabled, Demo
uses local sample data and never sends Demo credentials to Live authentication.
Production packages omit the local dashboard bridge. Both builds are written to
`dist/` with their environment in the filename. Never set a Supabase
service-role or secret key as `LOCTIV_SUPABASE_ANON_KEY`; the package script
rejects those keys. The publishable anon key is a browser client key and must be
protected by Supabase Row Level Security and backend authorization.
Admin Settings shows deployment and published-version metadata only; it does
not expose or edit technical credentials.

## Local Admin preview

```powershell
npx serve .
```

Open the printed URL followed by `/login.html`. The dashboard uses separate
directly addressable module pages: `/dashboard.html`, `/analytics.html`,
`/schedule.html`, `/website-blocking.html`, `/website-assignment.html`,
`/employee.html`, `/device.html`, `/ticket.html`, `/audit-trail.html`, and
`/settings.html`.

All pages load the reusable `admin/layout.html` shell through
`admin/assets/js/page-bootstrap.js`, then share the existing
`admin/assets/js/app.js` module implementations, the single
`admin/assets/js/supabase-client.js` client, common styles, and shared
navigation. Page-specific route metadata selects the module to render;
authentication and existing module permissions are checked by the shared app
on each page load. The browser session, theme, notification state, and
collapsed-sidebar preference continue to use the existing storage mechanisms.

## Foundation validation

```powershell
npm run validate
```

## External setup

Supabase project creation, migration application, GitHub repository creation,
Vercel deployment, and extension publication require credentials and explicit
approval. No external resources are created by this repository.
