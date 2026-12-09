create or replace function public.generate_device_registration_code()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  loop
    new.registration_code := 'REG-' || upper(encode(gen_random_bytes(32), 'hex'));
    exit when not exists (
      select 1
      from public.device_approval_requests
      where registration_code = new.registration_code
    );
  end loop;
  return new;
end;
$$;

drop trigger if exists generate_device_registration_code on public.device_approval_requests;
create trigger generate_device_registration_code
before insert on public.device_approval_requests
for each row
execute function public.generate_device_registration_code();

revoke all on function public.generate_device_registration_code() from public, anon, authenticated;
