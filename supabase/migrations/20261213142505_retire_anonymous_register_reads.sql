-- Retire public register reads now that the console requires staff sign-in.
-- This removes direct anon/PUBLIC access and the retired public-snapshot RPC only.
-- It does not change register rows, authenticated grants/policies, or BFF RPCs.
-- Apply after the authenticated lab_admin_read_register, lab_admin_write_register,
-- and lab_admin_read_register_version RPCs are available.
begin;

-- Fail closed if the BFF path is not ready: do not remove the old visitor path until
-- the authenticated register read/write/version RPCs are present and executable.
do $$
begin
  if to_regclass('public.lab_registers') is null then
    raise exception 'anonymous register-read retirement stopped: public.lab_registers is missing';
  end if;
  if to_regprocedure('public.lab_admin_read_register()') is null
     or not has_function_privilege('authenticated','public.lab_admin_read_register()','EXECUTE')
     or to_regprocedure('public.lab_admin_write_register(bigint,jsonb,text)') is null
     or not has_function_privilege('authenticated','public.lab_admin_write_register(bigint,jsonb,text)','EXECUTE')
     or to_regprocedure('public.lab_admin_read_register_version()') is null
     or not has_function_privilege('authenticated','public.lab_admin_read_register_version()','EXECUTE') then
    raise exception 'anonymous register-read retirement stopped: authenticated BFF register RPCs are not ready';
  end if;
end $$;

-- RLS policies are permissive by default. Remove every policy that targets anon or
-- PUBLIC, regardless of its historical name; preserve authenticated/service policies.
do $$
declare
  v_policy record;
begin
  for v_policy in
    select policyname
    from pg_policies
    where schemaname='public'
      and tablename='lab_registers'
      and ('anon' = any(roles) or 'public' = any(roles))
  loop
    execute format('drop policy %I on public.lab_registers',v_policy.policyname);
  end loop;
end $$;

-- Remove table-level rights, including legacy TRUNCATE/TRIGGER grants. Revoke any
-- separately granted column rights too; table-level REVOKE does not clear those.
revoke all privileges on table public.lab_registers from anon, public;
do $$
declare
  v_column record;
begin
  for v_column in
    select attname
    from pg_attribute
    where attrelid='public.lab_registers'::regclass
      and attnum > 0
      and not attisdropped
  loop
    execute format(
      'revoke all privileges (%I) on table public.lab_registers from anon, public',
      v_column.attname
    );
  end loop;
end $$;

-- Retire the remaining anonymous read endpoint. The authenticated grant is left alone.
do $$
begin
  if to_regprocedure('public.lab_read_public_snapshot()') is not null then
    execute 'revoke all privileges on function public.lab_read_public_snapshot() from anon, public';
  end if;
end $$;

-- Verify the deny is effective (including inherited and column-level grants) and that
-- the authenticated BFF entry points remain executable before committing.
do $$
begin
  if has_table_privilege('anon','public.lab_registers','SELECT')
     or has_any_column_privilege('anon','public.lab_registers','SELECT') then
    raise exception 'anonymous register-read retirement failed: anon still has SELECT privilege';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname='public'
      and tablename='lab_registers'
      and ('anon' = any(roles) or 'public' = any(roles))
  ) then
    raise exception 'anonymous register-read retirement failed: an anon/PUBLIC RLS policy remains';
  end if;
  if to_regprocedure('public.lab_read_public_snapshot()') is not null
     and has_function_privilege('anon','public.lab_read_public_snapshot()','EXECUTE') then
    raise exception 'anonymous register-read retirement failed: public snapshot RPC remains executable by anon';
  end if;
  if not has_function_privilege('authenticated','public.lab_admin_read_register()','EXECUTE')
     or not has_function_privilege('authenticated','public.lab_admin_write_register(bigint,jsonb,text)','EXECUTE')
     or not has_function_privilege('authenticated','public.lab_admin_read_register_version()','EXECUTE') then
    raise exception 'anonymous register-read retirement failed: authenticated BFF RPC access changed';
  end if;
end $$;

commit;
