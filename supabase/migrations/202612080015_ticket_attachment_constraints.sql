alter table public.ticket_attachments
  drop constraint if exists ticket_attachments_file_size_limit_check,
  drop constraint if exists ticket_attachments_mime_type_check;

alter table public.ticket_attachments
  add constraint ticket_attachments_file_size_limit_check
    check (file_size between 0 and 10485760),
  add constraint ticket_attachments_mime_type_check
    check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf'));
