-- Additive profile foundation only. It does not secure the legacy register or
-- create accounts. AAL2 is required for sysadmin-wide access.
create table public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 username text not null unique check (username=lower(username) and username ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
 role text not null check (role in ('sysadmin','admin','staff')),
 full_name text not null,
 created_at timestamptz not null default now()
);
create unique index profiles_username_lower_idx on public.profiles (lower(username));
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
create function public.is_sysadmin() returns boolean language sql stable security definer set search_path = public as $$
 select coalesce((auth.jwt()->>'is_anonymous')::boolean,true) is false
    and (auth.jwt()->>'aal') = 'aal2'
    and exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='sysadmin');
$$;
revoke all on function public.is_sysadmin() from public, anon;
grant execute on function public.is_sysadmin() to authenticated;
create policy profiles_own_read on public.profiles for select to authenticated
 using (id=auth.uid() and coalesce((auth.jwt()->>'is_anonymous')::boolean,true) is false);
create policy profiles_sysadmin_all on public.profiles for all to authenticated
 using (public.is_sysadmin()) with check (public.is_sysadmin());
