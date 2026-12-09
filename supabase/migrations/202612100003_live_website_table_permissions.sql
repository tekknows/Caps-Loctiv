-- Live admin and employee website policy access.
-- RLS continues to enforce administrator management and employee self-access.

grant select on table public.website_templates to authenticated;
grant insert, update, delete on table public.website_templates to authenticated;

grant select on table public.website_template_domains to authenticated;
grant insert, update, delete on table public.website_template_domains to authenticated;

grant select on table public.website_assignments to authenticated;
grant insert, update, delete on table public.website_assignments to authenticated;

grant select on table public.website_usage_logs to authenticated;
grant select on table public.website_block_events to authenticated;
