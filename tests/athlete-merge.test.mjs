import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('admin merges directory profiles with average displayed scores and preserves registration history', async()=>{
 const db=new PGlite();
 const a='11111111-1111-4111-8111-111111111111', b='22222222-2222-4222-8222-222222222222', c='33333333-3333-4333-8333-333333333333', d='44444444-4444-4444-8444-444444444444', e='55555555-5555-4555-8555-555555555555', uid='66666666-6666-4666-8666-666666666666';
 try{
  await db.exec(`
   create role anon; create role authenticated;
   create schema auth; create schema pantry_access;
   create table auth.users(id uuid primary key); insert into auth.users values ('${uid}');
   create function auth.uid() returns uuid language sql stable as $$select '${uid}'::uuid$$;
   create function public.is_admin() returns boolean language sql stable as $$select current_setting('test.admin',true)='yes'$$;
   create table pantry_access.athlete_roster_players(athlete_id uuid primary key,player_id uuid unique);
   insert into pantry_access.athlete_roster_players values ('${b}','${d}');
   create table profiles(id uuid primary key,role text); insert into profiles values ('${uid}','admin');
   create table pantry_ph_athletes(ph_id uuid primary key,display_name text not null,custom_display_name text,avatar_url text,custom_avatar_url text,ph_doubles numeric,ph_mixed numeric,mmp_score numeric,lg_score numeric,ypp_score numeric,directory_gender text,doubles_1 numeric,doubles_2 numeric,mixed_1 numeric,mixed_2 numeric,removed_at timestamptz);
   create table pantry_athlete_profiles(id uuid primary key,full_name text,nickname text,pvna_phone text,pvna_rating numeric,other_system text,other_rating numeric,self_rating numeric,portrait_url text,gender text,created_at timestamptz default now());
   create table tournaments(id uuid primary key,name text,status text,start_date date);
   create table tournament_events(id uuid primary key,name text,status text,tournament_id uuid);
   create table pantry_athlete_entries(id uuid primary key default gen_random_uuid(),tournament_id uuid,event_id uuid,athlete_id uuid references pantry_athlete_profiles(id),partner_id uuid references pantry_athlete_profiles(id));
   create table pantry_event_requests(id uuid primary key default gen_random_uuid(),event_id uuid,directory_id uuid references pantry_ph_athletes(ph_id),legacy_id uuid references pantry_athlete_profiles(id),partner_directory_id uuid references pantry_ph_athletes(ph_id),contact text,status text default 'pending',check(num_nonnulls(directory_id,legacy_id)=1),check(partner_directory_id is null or partner_directory_id<>coalesce(directory_id,legacy_id)));
   insert into pantry_ph_athletes(ph_id,display_name,ph_doubles,ph_mixed,doubles_1,doubles_2,directory_gender) values
    ('${a}','Tên chính',2.5,null,3.4,3.6,null),('${b}','Tên trùng',3.1,3.8,null,null,'male'),('${c}','C',2.9,3.1,null,null,'female'),('${d}','D',3.5,3.5,null,null,null);
   insert into pantry_athlete_profiles(id,full_name,nickname,pvna_phone,portrait_url) values ('${b}','Tên trùng','Tên trùng','0912345678','https://example.test/p.jpg');
   insert into pantry_event_requests(event_id,directory_id,partner_directory_id,contact) values ('${e}','${b}','${c}','0912345678');
   insert into pantry_athlete_entries(tournament_id,event_id,athlete_id) values ('${e}','${e}','${b}');
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20261219160034_admin_athlete_profile_merge.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261219160211_merge_athlete_roster_identity.sql',import.meta.url),'utf8'));
  const expected={keep_name:'Tên chính',merge_name:'Tên trùng',keep_doubles:3.5,keep_mixed:null,merge_doubles:3.1,merge_mixed:3.8};
  const merge=() => db.query('select pantry_admin_merge_athletes($1,$2,$3) as result',[a,b,JSON.stringify(expected)]);
  await db.exec('set role anon');
  await assert.rejects(merge(),{code:'42501'});
  await db.exec("reset role; set role authenticated; set test.admin='no'");
  await assert.rejects(merge(),/Chỉ admin/);
  await db.exec("set test.admin='yes'");
  await assert.rejects(db.query('select pantry_admin_merge_athletes($1,$2,$3)',[a,b,JSON.stringify({...expected,merge_doubles:2})]),/đã thay đổi/);
  const {rows:[{result}]}=await merge();
  assert.equal(Number(result.doubles_1),3.3);assert.equal(Number(result.mixed_1),3.8);
  await db.exec('reset role');
  const {rows:[duplicate]}=await db.query('select removed_at,merged_into from pantry_ph_athletes where ph_id=$1',[b]);
  assert.ok(duplicate.removed_at);assert.equal(duplicate.merged_into,a);
  assert.equal((await db.query('select directory_id from pantry_event_requests')).rows[0].directory_id,a);
  assert.equal((await db.query('select athlete_id from pantry_athlete_entries')).rows[0].athlete_id,a);
  assert.equal((await db.query('select count(*)::int as n from pantry_athlete_merges')).rows[0].n,1);
  assert.equal((await db.query('select athlete_id from pantry_access.athlete_roster_players')).rows[0].athlete_id,a);
  const {rows:[{profiles}]}=await db.query('select pantry_athlete_public_list() as profiles');
  assert.equal(profiles.length,1);assert.equal(profiles[0].id,a);
  await db.exec("set role authenticated; set test.admin='yes'");
  await assert.rejects(merge(),/không còn/);
  await assert.rejects(db.query('select pantry_admin_merge_athletes($1,$2,$3)',[a,c,JSON.stringify({keep_name:'Tên chính',merge_name:'C',keep_doubles:3.3,keep_mixed:3.8,merge_doubles:2.9,merge_mixed:3.1})]),/đồng đội/);
  await db.exec('reset role');
  assert.equal((await db.query('select count(*)::int as n from pantry_ph_athletes where removed_at is null')).rows[0].n,3);
 }finally{await db.close()}
});
