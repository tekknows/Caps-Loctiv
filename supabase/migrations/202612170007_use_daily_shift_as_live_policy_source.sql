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
    'schedule_record := assignment.schedule_id;',
    'schedule_record := null;'
  );
  updated_definition := replace(
    updated_definition,
    $old$    if schedule_record is null then
      schedule_record := assignment.schedule_id;
    end if;

    if schedule_record is null then
      continue;
    end if;$old$,
    $new$    if schedule_record is null then
      continue;
    end if;$new$
  );
  if updated_definition = original_definition then
    raise exception 'Could not make employee daily schedule the live policy source';
  end if;
  execute updated_definition;
end;
$$;

revoke all on function public.get_live_website_policy(text,text) from public, anon;
grant execute on function public.get_live_website_policy(text,text) to authenticated;
