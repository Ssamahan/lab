-- STAGING ONLY. This additional endpoint does not revoke the legacy publisher.
-- The old publisher remains callable and is an AAL1 bypass until cutover.
-- Depends on public-snapshot.sql and admin-mfa-check.sql.
create or replace function public.lab_mfa_publish_public_snapshot(p_expected_revision bigint,p_data jsonb,p_reviewed boolean)
returns bigint language plpgsql security definer set search_path='' as $$
begin
  perform public.lab_require_mfa_admin();
  return public.lab_publish_public_snapshot(p_expected_revision,p_data,p_reviewed);
end $$;
revoke all on function public.lab_mfa_publish_public_snapshot(bigint,jsonb,boolean) from public,anon;
grant execute on function public.lab_mfa_publish_public_snapshot(bigint,jsonb,boolean) to authenticated;
