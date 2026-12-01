-- A signed-in user can permanently remove only their own account.
-- Existing foreign keys cascade to their profile, memberships, and practice;
-- a teacher's owned classes and the records inside those classes also cascade.
begin;

create or replace function public.ws_delete_account(p_confirmation text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
begin
  if viewer is null or auth.role() is distinct from 'authenticated' then
    raise exception 'Sign in to delete your account' using errcode='42501';
  end if;
  if p_confirmation is distinct from 'DELETE' then
    raise exception 'Type DELETE to confirm account deletion' using errcode='22023';
  end if;
  -- Refreshing an old session does not renew its password authentication time.
  if not exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) as method
    where method->>'method' = 'password'
      and (method->>'timestamp')::numeric >= extract(epoch from now()) - 300
  ) then
    raise exception 'Confirm your current password before deleting your account' using errcode='42501';
  end if;

  -- Never accept a target user ID from the caller. Removing auth.users also
  -- removes identities and refresh sessions. Cascaded app rows leave an old
  -- access token with no profile, classes, or memberships it can use.
  delete from auth.users where id = viewer;
  return jsonb_build_object('deleted',true);
end; $$;

revoke all on function public.ws_delete_account(text) from public,anon,authenticated;
grant execute on function public.ws_delete_account(text) to authenticated;
notify pgrst, 'reload schema';
commit;
