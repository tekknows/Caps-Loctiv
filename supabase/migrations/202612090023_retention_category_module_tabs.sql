create or replace function public.set_retention_category_audit_location()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  category_key text := coalesce(
    new.metadata->>'retention_category',
    new.new_values #>> '{retention_cleanup,category}'
  );
begin
  if new.entity_type <> 'retention_category' then
    return new;
  end if;

  case category_key
    when 'tickets' then
      new.module := 'Tickets';
      new.location_tab := 'Ticket Records';
    when 'assignment_history' then
      new.module := 'Assign Employee';
      new.location_tab := 'Assignment History';
    when 'device_registration_requests' then
      new.module := 'Assign Employee';
      new.location_tab := 'Device Registration Requests';
    when 'audit_records' then
      new.module := 'Audit Trail';
      new.location_tab := 'Audit Records';
    else
      return new;
  end case;

  return new;
end;
$$;

revoke all on function public.set_retention_category_audit_location() from public, anon, authenticated;

drop trigger if exists retention_category_audit_location on public.audit_logs;
create trigger retention_category_audit_location
before insert on public.audit_logs
for each row
execute function public.set_retention_category_audit_location();

update public.audit_logs
set module = case coalesce(metadata->>'retention_category', new_values #>> '{retention_cleanup,category}')
  when 'tickets' then 'Tickets'
  when 'assignment_history' then 'Assign Employee'
  when 'device_registration_requests' then 'Assign Employee'
  when 'audit_records' then 'Audit Trail'
  else module
end,
location_tab = case coalesce(metadata->>'retention_category', new_values #>> '{retention_cleanup,category}')
  when 'tickets' then 'Ticket Records'
  when 'assignment_history' then 'Assignment History'
  when 'device_registration_requests' then 'Device Registration Requests'
  when 'audit_records' then 'Audit Records'
  else location_tab
end
where entity_type = 'retention_category'
  and coalesce(metadata->>'retention_category', new_values #>> '{retention_cleanup,category}')
    in ('tickets', 'assignment_history', 'device_registration_requests', 'audit_records');
