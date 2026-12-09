-- Allow authenticated live administrators and authorized staff to read approval requests.
-- Row Level Security continues to control which requests each role can access.

grant select on table public.device_approval_requests to authenticated;
