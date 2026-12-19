create or replace function public.suppress_extension_activity_audit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.action = 'device.login_verified' then
    return null;
  end if;

  if new.entity_type = 'devices'
    and new.action = 'UPDATE'
    and jsonb_typeof(new.old_values) = 'object'
    and jsonb_typeof(new.new_values) = 'object'
    and (new.old_values - 'last_verified_at' - 'updated_at')
      = (new.new_values - 'last_verified_at' - 'updated_at')
    and (
      new.old_values -> 'last_verified_at' is distinct from new.new_values -> 'last_verified_at'
      or new.old_values -> 'updated_at' is distinct from new.new_values -> 'updated_at'
    )
  then
    return null;
  end if;

  return new;
end;
$$;

revoke all on function public.suppress_extension_activity_audit() from public, anon, authenticated;

drop trigger if exists suppress_extension_activity_audit on public.audit_logs;
create trigger suppress_extension_activity_audit
before insert on public.audit_logs
for each row execute function public.suppress_extension_activity_audit();
