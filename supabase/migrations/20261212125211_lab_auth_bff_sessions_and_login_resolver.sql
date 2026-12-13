-- Applied migration record: version 20261212125211,
-- lab_auth_bff_sessions_and_login_resolver, is already present in the primary
-- ruli-lab Supabase ledger. Keep this numbered source aligned for audit/review;
-- do not reapply it. No database change is made by this repository update.
--
-- Server-side sign-in/session foundation for the Lab Systems BFF.
--
-- The browser never receives an Auth email, Supabase access token, or refresh token.
-- A same-origin Worker forwards /api/lab-auth/* to the edge function; the edge function
-- keeps the real Supabase tokens encrypted in this service-role-only table and gives the
-- browser only an opaque HttpOnly session cookie. Permissions come from
-- lab_access_members.role, not profiles.role.
--
-- Preconditions: schema.sql (including the register history/revision triggers),
-- profiles-foundation.sql, staff-access-foundation.sql, and admin-register.sql are
-- already applied. The existing ruli-dh row is never created or overwritten here.
-- This migration deliberately seeds only the user-approved `kelvin` alias, and only
-- when exactly one active, non-anonymous Admin exists.
-- Reversibility: no data change yet; ROLLBACK before COMMIT aborts all transactional changes below.
begin;

-- Reversibility: read-only preflight; no database state changes to reverse.
do $$
declare
  v_missing_columns text;
  v_missing_triggers text;
begin
  if to_regclass('auth.users') is null
     or to_regclass('public.profiles') is null
     or to_regclass('public.lab_access_members') is null
     or to_regclass('public.lab_registers') is null
     or to_regclass('public.lab_register_history') is null then
    raise exception 'lab-auth-bff preflight stopped: apply schema.sql, profiles-foundation.sql, and staff-access-foundation.sql first';
  end if;

  select string_agg(required.table_name || '.' || required.column_name, ', ' order by required.table_name, required.column_name)
    into v_missing_columns
  from (values
    ('auth','users','id'), ('auth','users','is_anonymous'),
    ('public','profiles','id'), ('public','profiles','username'),
    ('public','profiles','role'), ('public','profiles','full_name'),
    ('public','lab_access_members','user_id'), ('public','lab_access_members','role'),
    ('public','lab_access_members','active'),
    ('public','lab_registers','id'), ('public','lab_registers','data'),
    ('public','lab_registers','revision'), ('public','lab_registers','updated_at'),
    ('public','lab_registers','updated_by'), ('public','lab_registers','client_id'),
    ('public','lab_register_history','id'), ('public','lab_register_history','register_id'),
    ('public','lab_register_history','revision'), ('public','lab_register_history','data'),
    ('public','lab_register_history','saved_at'), ('public','lab_register_history','replaced_by')
  ) as required(table_schema, table_name, column_name)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema=required.table_schema
      and c.table_name=required.table_name
      and c.column_name=required.column_name
  );
  if v_missing_columns is not null then
    raise exception 'lab-auth-bff preflight stopped: required columns are missing: %', v_missing_columns;
  end if;

  if to_regprocedure('public.lab_my_access_role()') is null
     or to_regprocedure('public.lab_admin_read_register()') is null
     or to_regprocedure('public.lab_admin_write_register(bigint,jsonb,text)') is null then
    raise exception 'lab-auth-bff preflight stopped: apply staff-access-foundation.sql and admin-register.sql first';
  end if;
  if not has_function_privilege('authenticated','public.lab_my_access_role()','EXECUTE')
     or not has_function_privilege('authenticated','public.lab_admin_read_register()','EXECUTE')
     or not has_function_privilege('authenticated','public.lab_admin_write_register(bigint,jsonb,text)','EXECUTE') then
    raise exception 'lab-auth-bff preflight stopped: authenticated role is missing required RPC execute grants';
  end if;

  select string_agg(required.trigger_name, ', ' order by required.trigger_name)
    into v_missing_triggers
  from (values
    ('lab_registers_touch','touch_lab_register'),
    ('lab_registers_revision','bump_lab_register_revision'),
    ('lab_register_version_trigger','keep_lab_register_version')
  ) as required(trigger_name,function_name)
  where not exists (
    select 1 from pg_trigger t
    join pg_proc p on p.oid=t.tgfoid
    where t.tgrelid='public.lab_registers'::regclass
      and t.tgname=required.trigger_name
      and p.proname=required.function_name
      and not t.tgisinternal
      and t.tgenabled in ('O','A')
  );
  if v_missing_triggers is not null then
    raise exception 'lab-auth-bff preflight stopped: required active register triggers are missing: %', v_missing_triggers;
  end if;
  if not exists (select 1 from public.lab_registers where id='ruli-dh') then
    raise exception 'lab-auth-bff preflight stopped: existing lab_registers row ruli-dh is required; no row was created';
  end if;
end $$;

-- Seed the username before upgrading old session rows so their new identity binding
-- can be backfilled from the profile created by this guarded, user-approved mapping.
-- Reversibility: reverse the alias insert only if this migration inserted it; retain a matching profile that existed before migration.
do $$
declare
  v_user_id uuid;
  v_admin_count integer;
begin
  select count(*) into v_admin_count
  from public.lab_access_members m
  join auth.users u on u.id=m.user_id
  where m.role='Admin' and m.active is true and u.is_anonymous is false;

  if v_admin_count <> 1 then
    raise exception 'kelvin alias seed stopped: expected exactly one active non-anonymous Admin';
  end if;

  select m.user_id into v_user_id
  from public.lab_access_members m
  join auth.users u on u.id=m.user_id
  where m.role='Admin' and m.active is true and u.is_anonymous is false;

  if exists (
    select 1 from public.profiles p
    where p.username='kelvin' and p.id<>v_user_id
  ) then
    raise exception 'kelvin alias seed stopped: username already belongs to another profile';
  end if;
  if exists (
    select 1 from public.profiles p
    where p.id=v_user_id and p.username<>'kelvin'
  ) then
    raise exception 'kelvin alias seed stopped: Admin already has a different username';
  end if;

  insert into public.profiles(id,username,role,full_name)
  values(v_user_id,'kelvin','admin','Kelvin SAMAHANI')
  on conflict (id) do nothing;

  if not exists (
    select 1 from public.profiles p
    where p.id=v_user_id and p.username='kelvin'
  ) then
    raise exception 'kelvin alias seed stopped: resulting mapping did not verify';
  end if;
end $$;

-- Reversibility: drop only if this migration created the table and after sessions are intentionally retired; dropping deletes session rows.
create table if not exists public.lab_auth_sessions (
  session_hash text primary key check (session_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users(id) on delete restrict,
  username text not null constraint lab_auth_sessions_username_check
    check (username=lower(username) and username ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  token_ciphertext text,
  access_expires_at timestamptz not null,
  expires_at timestamptz not null,
  remember_me boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz,
  constraint lab_auth_sessions_token_state check (
    (revoked_at is null and token_ciphertext is not null)
    or revoked_at is not null
  )
);
-- Keep an already-created session table compatible with this version before any new
-- session is issued. Older local drafts omitted username; the handler needs this
-- binding so a changed profile cannot silently relabel an existing cookie.
-- Reversibility: drop username only if this migration added it and no later code depends on it; removing it loses the backfill.
alter table public.lab_auth_sessions add column if not exists username text;
-- Reversibility: this backfill overwrites NULL usernames; restore the prior NULL values from a pre-migration snapshot if rolling back.
update public.lab_auth_sessions s
set username=p.username
from public.profiles p
where p.id=s.user_id and s.username is null;
-- Reversibility: drop the username constraint only if this block added it; the block also stops if unmapped sessions remain.
do $$
begin
  if exists (select 1 from public.lab_auth_sessions where username is null) then
    raise exception 'lab_auth_sessions upgrade stopped: every active session must map to a profile username';
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.lab_auth_sessions'::regclass
      and conname='lab_auth_sessions_username_check'
  ) then
    alter table public.lab_auth_sessions
      add constraint lab_auth_sessions_username_check
      check (username=lower(username) and username ~ '^[a-z0-9][a-z0-9._-]{0,63}$');
  end if;
end $$;
-- Reversibility: DROP NOT NULL only if this statement changed a nullable column; preserve a pre-existing NOT NULL state.
alter table public.lab_auth_sessions alter column username set not null;
-- Reversibility: DROP INDEX only if this migration created it; preserve a pre-existing index of the same name.
create index if not exists lab_auth_sessions_active_user_idx
  on public.lab_auth_sessions(user_id, expires_at)
  where revoked_at is null;
-- Reversibility: restore the prior RLS-enabled state; disable RLS only if it was disabled before this migration.
alter table public.lab_auth_sessions enable row level security;
-- Reversibility: restore the table grants recorded before migration; prior grants cannot be inferred safely afterward.
revoke all on table public.lab_auth_sessions from public, anon, authenticated;
-- Reversibility: REVOKE these privileges only if the migration added them; preserve pre-existing service_role grants.
grant select, insert, update on table public.lab_auth_sessions to service_role;

-- This RPC returns only a UUID, username, display label, and the current membership
-- role. It never returns an email. It is executable only by the server-side service role;
-- the edge function resolves the UUID to an email internally for the Auth password grant.
-- Reversibility: DROP if newly created; if it replaced an existing function, restore that prior definition from backup.
create or replace function public.lab_resolve_login(p_username text)
returns table(user_id uuid, username text, display_name text, member_role text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.full_name, m.role
  from public.profiles p
  join public.lab_access_members m on m.user_id=p.id and m.active is true
  join auth.users u on u.id=p.id and u.is_anonymous is false
  where p.username=lower(btrim(coalesce(p_username,'')))
$$;
-- Reversibility: restore the exact prior EXECUTE grants from a pre-migration catalog/backup; they cannot be reconstructed from this REVOKE.
revoke all on function public.lab_resolve_login(text) from public, anon, authenticated;
-- Reversibility: REVOKE EXECUTE only if this migration added the grant; keep any pre-existing service_role grant.
grant execute on function public.lab_resolve_login(text) to service_role;

-- A small revision-only read for background polling. It avoids downloading the entire
-- register on every tick while still using the server-side role check.
-- Reversibility: DROP if newly created; if it replaced an existing function, restore that prior definition from backup.
create or replace function public.lab_admin_read_register_version()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if public.lab_my_access_role() is distinct from 'Admin' then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'revision',r.revision,
    'updated_at',r.updated_at,
    'updated_by',r.updated_by,
    'client_id',r.client_id
  ) into v_result
  from public.lab_registers r where r.id='ruli-dh';
  if not found then raise exception 'register not found' using errcode = 'P0002'; end if;
  return v_result;
end $$;
-- Reversibility: restore the exact prior EXECUTE grants from a pre-migration catalog/backup; they cannot be reconstructed from this REVOKE.
revoke all on function public.lab_admin_read_register_version() from public, anon;
-- Reversibility: REVOKE EXECUTE only if this migration added the grant; keep any pre-existing authenticated grant.
grant execute on function public.lab_admin_read_register_version() to authenticated;

-- Reversibility: COMMIT makes the changes durable; use a reviewed reverse migration or restore plan rather than database ROLLBACK.
commit;
