# LOCTIV Installation Guide

Load `extension/` through Chrome or Edge extension developer mode. Open the
extension's Options page and enter the Supabase project URL and public anon key
(never a service-role key). Apply the Supabase migrations before testing device
registration.

Assign an inventoried laptop to an active employee first. On first sign-in, the
employee extension then displays the assigned laptop and platform details. Select
**Generate Registration ID**, then **Send Registration Request**. The request
appears in **Assign Employee → Device Registration Requests**. Extension access
remains blocked until an administrator verifies and approves the request.

For a browser-only walkthrough, leave Supabase configuration blank and open the
local admin dashboard in the same browser. Sign in as the administrator and keep
that dashboard tab open. Assign an employee and laptop, then sign in to the
extension with that employee's demo account. The extension displays the assigned
device, generates a Registration ID, and submits it to **Assign Employee →
Device Registration Requests**. Verify and approve the request in the dashboard
before reopening the extension. Refresh the admin page after loading or reloading
the extension so its local demo bridge is available.

Local demo registration is only a UI workflow backed by browser-local demo data;
it does not authenticate against Supabase or provide cryptographic device
authorization. For real employee access, configure Supabase and apply the
migrations. Configured Supabase always takes precedence over local demo mode.
