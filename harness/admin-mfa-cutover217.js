'use strict';
// Isolated simulation only: this is NOT a deployable migration. It demonstrates
// one subset of the future cutover and explicitly does not cover other objects.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{PGlite}=require('@electric-sql/pglite');
(async()=>{const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
 create function auth.uid() returns uuid language sql stable as $$select nullif(auth.jwt()->>'sub','')::uuid$$;
 create table public.lab_access_members(user_id uuid primary key,role text,active boolean);
 create function public.lab_my_access_role() returns text language sql stable security definer set search_path='' as $$select m.role from public.lab_access_members m where m.user_id=auth.uid() and m.active and coalesce((auth.jwt()->>'is_anonymous')::boolean,true) is false$$;
 create table public.lab_registers(id text primary key,data jsonb not null,revision bigint not null,updated_at timestamptz default now(),client_id text,updated_by text);
 create function public.bump() returns trigger language plpgsql as $$begin new.revision=old.revision+1;return new;end$$;
 create trigger bump before update on public.lab_registers for each row execute function public.bump();
 insert into public.lab_registers(id,data,revision) values('ruli-dh','{"samples":[{"private":"secret"}],"staff":[{"name":"Example","private":"secret"}],"trainings":[{"id":"t1","title":"Staff catalog training","trainer":"Dr. Aline M.","start":"2026-10-10","end":"2026-10-11"}],"equipment":[]}',7);
 insert into public.lab_access_members values('11111111-1111-4111-8111-111111111111','Admin',true),('22222222-2222-4222-8222-222222222222','Viewer',true);
 alter table public.lab_registers enable row level security;
 grant select on public.lab_registers to anon;grant select,insert,update,truncate on public.lab_registers to authenticated;
 create policy old_read_anon on public.lab_registers for select to anon using (true);
 create policy old_read on public.lab_registers for select to authenticated using (true);
 create policy old_write on public.lab_registers for update to authenticated using (true) with check (true);`);
 for(const f of ['admin-register.sql','admin-register-mfa.sql','staff-read.sql'])await db.exec(fs.readFileSync(path.join(__dirname,'../supabase',f),'utf8'));
 const claims=c=>db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(c)]),query=s=>db.query(s),denied=fn=>assert.rejects(fn,e=>e.code==='42501');
 await db.exec('set role anon');assert.equal((await query('select count(*) as n from public.lab_registers')).rows[0].n,1);await db.exec('reset role');
 await db.exec('set role authenticated');await claims({sub:'11111111-1111-4111-8111-111111111111',aal:'aal1',is_anonymous:false});assert((await query('select public.lab_admin_read_register() as doc')).rows[0].doc.data.samples);await db.exec('reset role');
 // Model a subset of a future cutover: revoke direct table privileges including
 // TRUNCATE, and revoke the old role-only functions. No policies are dropped.
 await db.exec(`revoke all on public.lab_registers from public,anon,authenticated;
 revoke all on function public.lab_admin_read_register() from public,anon,authenticated;
 revoke all on function public.lab_admin_write_register(bigint,jsonb,text) from public,anon,authenticated;`);
 await db.exec('set role anon');await denied(()=>query('select * from public.lab_registers'));await denied(()=>query('truncate public.lab_registers'));await denied(()=>query('select public.lab_mfa_admin_read_register()'));await db.exec('reset role');
 await db.exec('set role authenticated');await claims({sub:'11111111-1111-4111-8111-111111111111',aal:'aal1',is_anonymous:false});
 await denied(()=>query('select * from public.lab_registers'));await denied(()=>query('truncate public.lab_registers'));await denied(()=>query('select public.lab_admin_read_register()'));await denied(()=>query('select public.lab_mfa_admin_read_register()'));
 await claims({sub:'22222222-2222-4222-8222-222222222222',aal:'aal1',is_anonymous:false});let catalog=(await query('select public.lab_staff_read_catalog() as c')).rows[0].c;assert.equal(catalog.data.staff[0].name,'Example');assert.equal(catalog.data.trainings[0].trainer,'Dr. Aline M.');assert(!JSON.stringify(catalog).includes('secret'));await denied(()=>query('select public.lab_mfa_admin_read_register()'));
 await claims({sub:'11111111-1111-4111-8111-111111111111',aal:'aal2',is_anonymous:false});let record=(await query('select public.lab_mfa_admin_read_register() as doc')).rows[0].doc;assert.equal(record.revision,7);assert.equal(record.data.samples[0].private,'secret');
 const next=JSON.stringify({...record.data,extra:'safe'});const written=await db.query('select public.lab_mfa_admin_write_register($1,$2,$3) as r',[7,next,'device']);assert.equal(Number(written.rows[0].r),8);
 await assert.rejects(()=>db.query('select public.lab_mfa_admin_write_register($1,$2,$3)',[7,next,'device']),e=>e.code==='40001');
 await db.exec('reset role');await db.exec("update public.lab_access_members set active=false where user_id='11111111-1111-4111-8111-111111111111'");await db.exec('set role authenticated');await denied(()=>query('select public.lab_mfa_admin_read_register()'));
 console.log('admin-mfa-cutover217: isolated direct table and old RPC bypass closure; staff projection and AAL2 CAS verified');
 }finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
