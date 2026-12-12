'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const root=path.resolve(__dirname,'..');
const migrationPath=path.join(root,'supabase/migrations/20261020120000_lab_auth_bff.sql');
const migration=fs.readFileSync(migrationPath,'utf8');
const baseline=fs.readFileSync(path.join(root,'supabase/lab-auth-bff.sql'),'utf8');
const executableBaseline=migration.split(/\r?\n/).filter(line=>!line.startsWith('-- Reversibility:')).join('\n');
assert.equal(executableBaseline,baseline,'review migration contains the complete tested BFF SQL baseline');
const statementCount=(migration.match(/^(?:begin;|do \$\$|create table|alter table|update public\.lab_auth_sessions|create index|revoke all|grant |create or replace function|commit;)/gm)||[]).length;
const reversibilityCount=(migration.match(/^-- Reversibility:/gm)||[]).length;
assert.equal(reversibilityCount,statementCount,'each top-level migration statement has a one-line reversibility note');
const prerequisites=['schema.sql','profiles-foundation.sql','staff-access-foundation.sql','admin-register.sql']
 .map((file,index)=>{
  const sql=fs.readFileSync(path.join(root,'supabase',file),'utf8');
  // PGlite omits optional extensions; pgcrypto is not used by these SQL fixtures.
  return index===0?sql.replace(/^create extension if not exists pgcrypto;\s*$/m,''):sql;
 });
async function fixture({omitTouchTrigger=false,extraAdmin=false}={}){
 const db=new PGlite();
 await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key,is_anonymous boolean not null default false);
  create function auth.jwt() returns jsonb language sql stable as $$
   select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
  $$;
  create function auth.uid() returns uuid language sql stable as $$
   select nullif(auth.jwt()->>'sub','')::uuid
  $$;
 `);
 for(const sql of prerequisites) await db.exec(sql);
 await db.exec(`
  insert into auth.users(id,is_anonymous) values
   ('11111111-1111-4111-8111-111111111111',false),
   ('22222222-2222-4222-8222-222222222222',true);
  insert into public.lab_access_members(user_id,role,active) values
   ('11111111-1111-4111-8111-111111111111','Admin',true),
   ('22222222-2222-4222-8222-222222222222','Admin',true);
  insert into public.lab_registers(id,data,revision,updated_by,client_id)
   values('ruli-dh','{"samples":[],"staff":[]}',7,'tester','device-1');
  -- Simulate an older draft table that predates the required username binding.
  create table public.lab_auth_sessions(
   session_hash text primary key,
   user_id uuid not null references auth.users(id) on delete restrict,
   token_ciphertext text,
   access_expires_at timestamptz not null,
   expires_at timestamptz not null,
   remember_me boolean not null default false,
   created_at timestamptz not null default now(),
   last_seen_at timestamptz,
   revoked_at timestamptz,
   constraint lab_auth_sessions_token_state check(
    (revoked_at is null and token_ciphertext is not null) or revoked_at is not null
   )
  );
 `);
 await db.query(`insert into public.lab_auth_sessions(session_hash,user_id,token_ciphertext,access_expires_at,expires_at)
  values($1,$2,'encrypted-old-session',now()+interval '1 hour',now()+interval '1 day')`,[
   'a'.repeat(64),'11111111-1111-4111-8111-111111111111'
 ]);
 if(extraAdmin) await db.exec(`
  insert into auth.users(id,is_anonymous) values('33333333-3333-4333-8333-333333333333',false);
  insert into public.lab_access_members(user_id,role,active) values('33333333-3333-4333-8333-333333333333','Admin',true);
 `);
 if(omitTouchTrigger) await db.exec('drop trigger lab_registers_touch on public.lab_registers');
 return db;
}
(async()=>{
 const db=await fixture();
 try{
  // The fixture has one active non-anonymous Admin and one anonymous Admin. Only
  // the former may receive the explicitly approved alias.
  await db.exec(migration);
  const sessionColumns=(await db.query("select column_name,is_nullable from information_schema.columns where table_schema='public' and table_name='lab_auth_sessions' and column_name='username'")).rows;
  assert.equal(sessionColumns.length,1,'migration adds the handler-required username column');
  assert.equal(sessionColumns[0].is_nullable,'NO');
  const oldSession=(await db.query("select username,token_ciphertext from public.lab_auth_sessions where session_hash=$1",['a'.repeat(64)])).rows[0];
  assert.deepEqual(oldSession,{username:'kelvin',token_ciphertext:'encrypted-old-session'},'the old session is backfilled only after the guarded profile seed exists');
  const profiles=(await db.query('select id,username,role,full_name from public.profiles')).rows;
  assert.equal(profiles.length,1);
  assert.equal(profiles[0].username,'kelvin');
  assert.equal(profiles[0].role,'admin');
  assert.equal(profiles[0].full_name,'Kelvin SAMAHANI');
  assert.deepEqual(Object.keys(profiles[0]).sort(),['full_name','id','role','username']);
  let resolved=(await db.query("select * from public.lab_resolve_login('KELVIN')")).rows;
  assert.equal(resolved.length,1);
  assert.equal(resolved[0].member_role,'Admin');
  assert.equal(resolved[0].username,'kelvin');
  assert(!Object.hasOwn(resolved[0],'email'));
  await db.exec("update public.lab_access_members set active=false where user_id='11111111-1111-4111-8111-111111111111'");
  assert.equal((await db.query("select count(*)::int as n from public.lab_resolve_login('kelvin')")).rows[0].n,0);
  await db.exec("update public.lab_access_members set active=true where user_id='11111111-1111-4111-8111-111111111111'");
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:'11111111-1111-4111-8111-111111111111',is_anonymous:false})]);
  const version=await db.query('select public.lab_admin_read_register_version() as result');
  assert.equal(version.rows[0].result.revision,7);
  assert.equal(version.rows[0].result.client_id,'device-1');
  const versionGrants=(await db.query(`select
   has_function_privilege('authenticated','public.lab_admin_read_register_version()','EXECUTE') as authenticated,
   has_function_privilege('anon','public.lab_admin_read_register_version()','EXECUTE') as anonymous`)).rows[0];
  assert.equal(versionGrants.authenticated,true);
  assert.equal(versionGrants.anonymous,false);
  await db.exec('set role anon');
  await assert.rejects(()=>db.query('select * from public.lab_auth_sessions'),e=>e.code==='42501');
  await db.exec('reset role');
  await db.exec('set role authenticated');
  await assert.rejects(()=>db.query('select * from public.lab_auth_sessions'),e=>e.code==='42501');
  await db.exec('reset role');
  await db.exec('set role service_role');
  await db.query(`insert into public.lab_auth_sessions(session_hash,user_id,username,token_ciphertext,access_expires_at,expires_at)
   values($1,$2,$3,$4,now()+interval '1 hour',now()+interval '1 day')`,[
    'b'.repeat(64),'11111111-1111-4111-8111-111111111111','kelvin','encrypted-test-payload'
  ]);
  assert.equal((await db.query('select count(*)::int as n from public.lab_auth_sessions')).rows[0].n,2);
  await db.exec('reset role');
  const changed=(await db.query("select public.lab_admin_write_register(7,'{\"samples\":[{\"id\":\"synthetic\"}],\"staff\":[]}'::jsonb,'test-device') as revision")).rows[0].revision;
  assert.equal(changed,8,'the prerequisite compare-and-swap RPC remains functional after migration');
  const history=(await db.query("select register_id,revision,replaced_by from public.lab_register_history where register_id='ruli-dh'")).rows;
  assert.equal(history.length,1,'the pre-existing history trigger records the replaced revision');
  assert.equal(history[0].revision,7);
  assert.equal(history[0].replaced_by,'test-device');
  // The migration is safe to re-run after an interrupted client rollout.
  await db.exec(migration);
  assert.equal((await db.query('select count(*)::int as n from public.profiles')).rows[0].n,1);
  console.log('lab-auth-bff-sql: prerequisite preflight, prior-session username backfill, isolated alias seed, role source, grants, RLS and revision/history RPCs passed');
 }finally{await db.close();}
 const incomplete=await fixture({omitTouchTrigger:true});
 try{
  await assert.rejects(()=>incomplete.exec(migration),/required active register triggers are missing/);
  try{await incomplete.exec('rollback');}catch(_){}
  assert.equal((await incomplete.query("select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='lab_auth_sessions' and column_name='username'")).rows[0].n,0,'failed preflight rolls back all BFF changes');
  assert.equal((await incomplete.query('select count(*)::int as n from public.profiles')).rows[0].n,0,'failed preflight does not seed the alias');
  assert.equal((await incomplete.query("select to_regprocedure('public.lab_resolve_login(text)') is null as missing")).rows[0].missing,true);
  console.log('lab-auth-bff-sql: incomplete prerequisite rejected before the BFF migration changed the fixture');
 }finally{await incomplete.close();}
 const ambiguous=await fixture({extraAdmin:true});
 try{
  await assert.rejects(()=>ambiguous.exec(migration),/exactly one active non-anonymous Admin/);
  try{await ambiguous.exec('rollback');}catch(_){}
  assert.equal((await ambiguous.query('select count(*)::int as n from public.profiles')).rows[0].n,0,'an ambiguous Admin set never receives the kelvin alias');
  assert.equal((await ambiguous.query("select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='lab_auth_sessions' and column_name='username'")).rows[0].n,0,'an ambiguous Admin set stops before session-table changes');
  console.log('lab-auth-bff-sql: multiple active named Admins rejected before alias seed or session upgrade');
 }finally{await ambiguous.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
