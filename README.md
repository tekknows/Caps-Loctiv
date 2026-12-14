# LOCTIV

Current demo release: **1.1.0**.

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
without an assigned laptop cannot access the extension.

The employee extension uses LOCTIV's bundled Supabase project configuration by
default, so eligible users can enter their account credentials directly in the
extension without configuring the project on each browser profile.

## Local Admin preview

```powershell
npx serve admin
```

Open the printed URL followed by `/login.html`.

## Foundation validation

```powershell
npm run validate
```

## External setup

Supabase project creation, migration application, GitHub repository creation,
Vercel deployment, and extension publication require credentials and explicit
approval. No external resources are created by this repository.
