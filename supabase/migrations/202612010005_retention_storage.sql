insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values(
  'ticket-attachments',
  'ticket-attachments',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
) on conflict(id) do update set
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "ticket attachments employee upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'ticket-attachments'
    and (
      public.is_admin()
      or owner_id = auth.uid()::text
    )
  );

create policy "ticket attachments owner or admin read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'ticket-attachments'
    and (public.is_admin() or owner_id = auth.uid()::text)
  );

create policy "ticket attachments admin delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'ticket-attachments' and public.is_admin());

create or replace function public.execute_retention()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  ticket_days integer;
  assignment_days integer;
  removed_tickets bigint;
  removed_assignments bigint;
begin
  if not public.is_administrator() then raise exception 'Forbidden'; end if;

  select coalesce((value->>'days')::integer, 365)
  into ticket_days
  from public.system_settings
  where key = 'ticket_retention';
  ticket_days := coalesce(ticket_days, 365);

  select coalesce((value->>'days')::integer, 365)
  into assignment_days
  from public.system_settings
  where key = 'device_assignment_retention';
  assignment_days := coalesce(assignment_days, 365);

  with removed as (
    delete from public.tickets
    where status in ('resolved', 'closed')
      and updated_at < now() - make_interval(days => ticket_days)
    returning 1
  ) select count(*) into removed_tickets from removed;

  with removed as (
    delete from public.employee_device_assignments
    where status = 'ended'
      and ended_at < now() - make_interval(days => assignment_days)
    returning 1
  ) select count(*) into removed_assignments from removed;

  insert into public.retention_logs(
    entity_type, records_removed, details
  ) values(
    'mixed',
    removed_tickets + removed_assignments,
    jsonb_build_object(
      'tickets', removed_tickets,
      'device_assignments', removed_assignments
    )
  );

  return jsonb_build_object(
    'tickets', removed_tickets,
    'device_assignments', removed_assignments
  );
end;
$$;

revoke execute on function public.execute_retention() from public;
grant execute on function public.execute_retention() to authenticated;
