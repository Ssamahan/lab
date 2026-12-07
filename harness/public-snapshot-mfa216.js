'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{PGlite}=require('@electric-sql/pglite');
(async()=>{const db=new PGlite();try{
 await db.exec(`create role anon; create role authenticated; create schema auth;
 create table auth.users(id uuid primary key);
 create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
 create function auth.uid() returns uuid language sql stable as $$select nullif(auth.jwt()->>'sub','')::uuid$$;
 create table public.members(id uuid primary key,role text,active boolean);
 create function public.lab_my_access_role() returns text language sql stable security definer set search_path='' as $$select m.role from public.members m where m.id=auth.uid() and m.active and coalesce((auth.jwt()->>'is_anonymous')::boolean,true) is false$$;
 insert into auth.users values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222'),('33333333-3333-4333-8333-333333333333');
 insert into public.members values ('11111111-1111-4111-8111-111111111111','Admin',true),('22222222-2222-4222-8222-222222222222','Viewer',true),('33333333-3333-4333-8333-333333333333','Admin',false);`);
 for(const f of ['public-snapshot.sql','admin-mfa-check.sql','public-snapshot-mfa.sql'])await db.exec(fs.readFileSync(path.join(__dirname,'../supabase',f),'utf8'));
 const set=c=>db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(c)]),publish=(rev=0,data='{"trainings":[],"equipment":[]}',review=true)=>db.query('select public.lab_mfa_publish_public_snapshot($1,$2,$3) as revision',[rev,data,review]);
 const denied=()=>assert.rejects(()=>publish(),e=>e.code==='42501');
 await db.exec('set role anon');await denied();await db.exec('reset role');await db.exec('set role authenticated');
 for(const c of [{},{sub:'11111111-1111-4111-8111-111111111111',aal:'aal1',is_anonymous:false},{sub:'22222222-2222-4222-8222-222222222222',aal:'aal2',is_anonymous:false},{sub:'33333333-3333-4333-8333-333333333333',aal:'aal2',is_anonymous:false},{sub:'11111111-1111-4111-8111-111111111111',aal:'aal2',is_anonymous:true}]){await set(c);await denied();}
 await set({sub:'11111111-1111-4111-8111-111111111111',aal:'aal2',is_anonymous:false});
 await assert.rejects(()=>publish(0,'{"trainings":[],"equipment":[]}',false),e=>e.code==='22023');
 await assert.rejects(()=>publish(0,'{"trainings":[],"equipment":[],"private":"bad"}'),e=>e.code==='22023');
 let r=await publish();assert.equal(Number(r.rows[0].revision),1);await assert.rejects(()=>publish(),e=>e.code==='40001');
 r=await db.query('select public.lab_read_public_snapshot() as snapshot');assert.equal(r.rows[0].snapshot.revision,1);assert.deepEqual(r.rows[0].snapshot.data,{trainings:[],equipment:[]});
 console.log('public-snapshot-mfa216: AAL2 role, reviewed allowlist and conflicts passed locally');
 }finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
