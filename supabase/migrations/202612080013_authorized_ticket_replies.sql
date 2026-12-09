drop policy if exists "ticket messages admin staff manage" on public.ticket_messages;
drop policy if exists "ticket messages authorized staff insert" on public.ticket_messages;
create policy "ticket messages authorized staff insert" on public.ticket_messages
  for insert with check (
    public.has_ticket_operations_permission()
    and author_profile_id = auth.uid()
  );

drop policy if exists "ticket attachments admin staff manage" on public.ticket_attachments;
drop policy if exists "ticket attachments authorized staff create" on public.ticket_attachments;
create policy "ticket attachments authorized staff create" on public.ticket_attachments
  for insert with check (
    public.has_ticket_operations_permission()
    and uploaded_by = auth.uid()
  );

drop policy if exists "ticket attachments employee upload" on storage.objects;
drop policy if exists "ticket attachments authorized upload" on storage.objects;
create policy "ticket attachments authorized upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'ticket-attachments'
    and owner_id = auth.uid()::text
  );

drop policy if exists "ticket attachments owner or admin read" on storage.objects;
drop policy if exists "ticket attachments owner or authorized staff read" on storage.objects;
create policy "ticket attachments owner or authorized staff read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'ticket-attachments'
    and (
      owner_id = auth.uid()::text
      or public.has_ticket_operations_permission()
    )
  );

drop policy if exists "ticket attachments admin delete" on storage.objects;
drop policy if exists "ticket attachments authorized staff delete" on storage.objects;
create policy "ticket attachments authorized staff delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'ticket-attachments'
    and public.has_ticket_operations_permission()
  );
