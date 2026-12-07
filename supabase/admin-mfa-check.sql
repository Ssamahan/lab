-- Staging only. This helper does not restrict existing functions or tables.
-- A privileged server can call it with the user's bearer token, never its own
-- service key, to check the caller's current database membership and JWT AAL.
create or replace function public.lab_require_mfa_admin()
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if (auth.jwt()->>'aal') is distinct from 'aal2'
     or public.lab_my_access_role() is distinct from 'Admin' then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return true;
end $$;
revoke all on function public.lab_require_mfa_admin() from public, anon;
grant execute on function public.lab_require_mfa_admin() to authenticated;
