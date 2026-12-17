do $$
declare
  original_definition text;
  updated_definition text;
begin
  original_definition := pg_get_functiondef(
    'public.promote_profile_role(uuid,public.loctiv_role)'::regprocedure
  );
  updated_definition := replace(
    original_definition,
    $old$  if p_new_role = 'administrator' and target_profile.role <> 'administrator' then
    raise exception 'Administrator promotions require authenticated password confirmation.';
  end if;$old$,
    $new$  if p_new_role = 'administrator' and target_profile.role <> 'administrator' then
    if not exists (
      select 1
      from public.admin_password_attempts attempt
      where attempt.administrator_profile_id = auth.uid()
        and attempt.promotion_target_profile_id = p_profile_id
        and attempt.successful
        and attempt.promotion_authorized_at >= now() - interval '15 minutes'
    ) then
      raise exception 'Administrator promotions require authenticated password confirmation.';
    end if;
  end if;$new$
  );
  if updated_definition = original_definition then
    raise exception 'Could not patch password-confirmed role promotion';
  end if;
  execute updated_definition;
end;
$$;

revoke execute on function public.promote_profile_role(uuid, public.loctiv_role)
  from public, anon;
grant execute on function public.promote_profile_role(uuid, public.loctiv_role)
  to authenticated;
