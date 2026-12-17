do $$
declare
  original_definition text;
  updated_definition text;
begin
  original_definition := pg_get_functiondef(
    'public.get_live_website_policy(text,text)'::regprocedure
  );
  updated_definition := replace(
    original_definition,
    $old$  employee_record := (validation->>'employee_id')::uuid;
  device_record := (validation->>'device_id')::uuid;

  for assignment in$old$,
    $new$  employee_record := (validation->>'employee_id')::uuid;
  device_record := (validation->>'device_id')::uuid;

  if not exists (
    select 1
    from public.work_sessions active_session
    where active_session.employee_id = employee_record
      and active_session.device_id = device_record
      and active_session.status::text in ('working', 'idle', 'lunch', 'overtime', 'extended')
      and active_session.clock_in_at is not null
      and active_session.clock_out_at is null
      and active_session.terminated_at is null
  ) then
    return;
  end if;

  for assignment in$new$
  );
  if updated_definition = original_definition then
    raise exception 'Could not require an active clock-in before returning website policies';
  end if;
  execute updated_definition;
end;
$$;

revoke all on function public.get_live_website_policy(text,text) from public, anon;
grant execute on function public.get_live_website_policy(text,text) to authenticated;
