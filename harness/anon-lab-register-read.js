'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');

(async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table public.lab_registers(
      id text primary key,
      data jsonb not null,
      revision bigint not null default 1,
      updated_at timestamptz not null default now(),
      client_id text,
      updated_by text
    );
    alter table public.lab_registers enable row level security;
    insert into public.lab_registers(id,data) values
      ('ruli-dh','{"samples":[{"id":"synthetic-row","note":"test-only"}]}');
    grant all privileges on table public.lab_registers to anon;
    grant all privileges on table public.lab_registers to public;
    grant all privileges on table public.lab_registers to authenticated;
    grant select (data) on table public.lab_registers to anon;
    create policy "legacy anonymous register read" on public.lab_registers
      for select to anon using (true);
    create policy "legacy public register read" on public.lab_registers
      for select to public using (true);
    create policy "authenticated register read" on public.lab_registers
      for select to authenticated using (true);

    create function public.lab_admin_read_register()
      returns jsonb language sql stable security definer set search_path='' as $$
        select jsonb_build_object('data',r.data,'revision',r.revision)
        from public.lab_registers r where r.id='ruli-dh'
      $$;
    create function public.lab_admin_write_register(bigint,jsonb,text)
      returns bigint language sql security definer set search_path='' as $$ select 1::bigint $$;
    create function public.lab_admin_read_register_version()
      returns jsonb language sql stable security definer set search_path='' as $$ select '{"revision":1}'::jsonb $$;
    revoke all on function public.lab_admin_read_register() from public,anon;
    revoke all on function public.lab_admin_write_register(bigint,jsonb,text) from public,anon;
    revoke all on function public.lab_admin_read_register_version() from public,anon;
    grant execute on function public.lab_admin_read_register() to authenticated;
    grant execute on function public.lab_admin_write_register(bigint,jsonb,text) to authenticated;
    grant execute on function public.lab_admin_read_register_version() to authenticated;

    create function public.lab_read_public_snapshot()
      returns jsonb language sql stable security definer set search_path='' as $$ select '{"legacy":"public"}'::jsonb $$;
    revoke all on function public.lab_read_public_snapshot() from public;
    grant execute on function public.lab_read_public_snapshot() to anon,authenticated;
  `);

  await db.exec('set role anon');
  assert.equal((await db.query('select data from public.lab_registers where id=$1',['ruli-dh'])).rows[0].data.samples[0].id,
    'synthetic-row','fixture reproduces the old anonymous raw-register read');
  assert.deepEqual((await db.query('select public.lab_read_public_snapshot() as snapshot')).rows[0].snapshot,
    {legacy:'public'},'fixture reproduces the old anonymous snapshot RPC');
  await db.exec('reset role');

  const migration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261213142505_retire_anonymous_register_reads.sql'),'utf8');
  await db.exec(migration);
  await db.exec(migration); // Idempotent re-application must not restore public access.

  await db.exec('set role anon');
  await assert.rejects(()=>db.query('select data from public.lab_registers where id=$1',['ruli-dh']),
    e=>e.code==='42501','anon cannot SELECT the register, including a separately granted column');
  await assert.rejects(()=>db.query('select public.lab_read_public_snapshot()'),
    e=>e.code==='42501','anon cannot call the retired public-snapshot RPC');
  await db.exec('reset role');

  const privileges=(await db.query(`select
    has_table_privilege('anon','public.lab_registers','SELECT') as anon_table_select,
    has_any_column_privilege('anon','public.lab_registers','SELECT') as anon_column_select,
    has_table_privilege('authenticated','public.lab_registers','SELECT') as staff_table_select,
    has_function_privilege('authenticated','public.lab_admin_read_register()','EXECUTE') as bff_read,
    has_function_privilege('authenticated','public.lab_admin_write_register(bigint,jsonb,text)','EXECUTE') as bff_write,
    has_function_privilege('authenticated','public.lab_admin_read_register_version()','EXECUTE') as bff_version,
    has_function_privilege('authenticated','public.lab_read_public_snapshot()','EXECUTE') as authenticated_snapshot
  `)).rows[0];
  assert.deepEqual(privileges,{
    anon_table_select:false,
    anon_column_select:false,
    staff_table_select:true,
    bff_read:true,
    bff_write:true,
    bff_version:true,
    authenticated_snapshot:true
  },'only anonymous table/snapshot access is removed');

  await db.exec('set role authenticated');
  assert.equal((await db.query('select count(*)::int as n from public.lab_registers')).rows[0].n,1,
    'authenticated table access remains intact');
  const bff=(await db.query('select public.lab_admin_read_register() as register')).rows[0].register;
  assert.equal(bff.data.samples[0].id,'synthetic-row','authenticated BFF read RPC remains usable');
  assert.deepEqual((await db.query('select public.lab_read_public_snapshot() as snapshot')).rows[0].snapshot,
    {legacy:'public'},'the snapshot function remains available only through authenticated access');
  await db.exec('reset role');

  const schema=fs.readFileSync(path.join(__dirname,'../supabase/schema.sql'),'utf8');
  assert.match(schema,/revoke all privileges on table public\.lab_registers from anon, public/i);
  assert.match(schema,/revoke all privileges \(%I\) on table public\.lab_registers from anon, public/i,
    'the canonical schema also removes separately granted anon column privileges');
  assert.doesNotMatch(schema,/grant\s+select\s+on\s+public\.lab_registers\s+to\s+anon/i);
  assert.doesNotMatch(schema,/create\s+policy[^;]*\bto\s+anon\b/i);
  const snapshotSql=fs.readFileSync(path.join(__dirname,'../supabase/public-snapshot.sql'),'utf8');
  assert.match(snapshotSql,/revoke all on function public\.lab_read_public_snapshot\(\) from public, anon/i);
  assert.doesNotMatch(snapshotSql,/grant execute on function public\.lab_read_public_snapshot\(\) to anon/i);

  console.log('anon-lab-register-read: anonymous table/column SELECT and snapshot RPC denied; authenticated BFF/table access preserved');
 }finally{
  await db.close();
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
