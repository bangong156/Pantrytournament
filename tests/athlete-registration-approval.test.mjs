import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';

test('profiles and event registrations only become approved through admin review', async () => {
  const db = new PGlite();
  const uid = '11111111-1111-4111-8111-111111111111';
  const tour = '22222222-2222-4222-8222-222222222222';
  const event = '33333333-3333-4333-8333-333333333333';
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth; create table auth.users(id uuid primary key);
      insert into auth.users values ('${uid}');
      create function auth.uid() returns uuid language sql stable as $$select '${uid}'::uuid$$;
      create function public.is_admin() returns boolean language sql stable as $$select current_setting('test.admin',true)='yes'$$;
      create table public.tournaments(id uuid primary key, name text, status text, start_date date);
      create table public.tournament_events(id uuid primary key, tournament_id uuid, name text, status text, format text default 'doubles', is_started boolean default false);
      create table public.players(id uuid primary key default gen_random_uuid(),full_name text not null,created_at timestamptz default now());
      create table public.teams(id uuid primary key default gen_random_uuid(),tournament_id uuid not null,event_id uuid not null,name text,registration_order int,fee_paid boolean default false,checked_in boolean default false);
      create table public.team_members(id uuid primary key default gen_random_uuid(),team_id uuid references teams(id) on delete cascade,event_id uuid not null,player_id uuid references players(id),slot_order int,unique(team_id,player_id));
      create table public.groups(event_id uuid); create table public.matches(event_id uuid);
      insert into tournaments values ('${tour}','Giải thử','draft',current_date);
      insert into tournament_events(id,tournament_id,name,status) values ('${event}','${tour}','Đôi mở','draft');
      create table public.pantry_ph_athletes(ph_id uuid primary key,display_name text,custom_display_name text,avatar_url text,source_rank int,directory_gender text,removed_at timestamptz);
      create table public.pantry_athlete_profiles(id uuid primary key,full_name text,nickname text,pvna_phone text,pvna_rating numeric,other_system text,other_rating numeric,self_rating numeric,portrait_url text,gender text);
      create table public.pantry_athlete_entries(tournament_id uuid,event_id uuid,athlete_id uuid,partner_id uuid,unique(tournament_id,event_id,athlete_id));
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20261213003513_athlete_registration_approval.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/20261219153940_athlete_registration_partner.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/20261219155201_approved_pairs_to_event_roster.sql', import.meta.url), 'utf8'));
    await db.exec('set role anon');
    const profile = {
      full_name:'Vận động viên thử', nickname:'VĐV thử', pvna_phone:'0912345678', gender:'Nữ',
      portrait_url:'https://duuklzzxpegptsarcbqq.supabase.co/storage/v1/object/public/pantry-athlete-portraits/1234.jpg'
    };
    const submit = () => db.query("select pantry_register_athlete($1,'[]') as id",[JSON.stringify(profile)]);
    const {rows:[{id}]} = await submit();
    await assert.rejects(submit(), /đang chờ admin duyệt/);
    await assert.rejects(db.query('select * from pantry_profile_requests'), {code:'42501'});
    const enter = () => db.query('select pantry_request_event($1,true,$2,$3) as id',[id,event,'0912 345 678']);
    await assert.rejects(enter(),/Không tìm thấy hồ sơ/);
    await db.exec("reset role; set role authenticated; set test.admin='no'");
    const review = (kind, item, approved) => db.query('select pantry_admin_review_registration($1,$2,$3)',[kind,item,approved]);
    await assert.rejects(review('profile',id,true),{code:'42501'});
    await db.exec("set test.admin='yes'");
    await review('profile',id,true);
    await assert.rejects(review('profile',id,true),/đã được xử lý/);
    await db.exec('reset role; set role anon');
    await assert.rejects(submit(),/đã có hồ sơ/);
    const {rows:[{id: entry}]} = await enter();
    await assert.rejects(enter(),/đã gửi đăng ký/);
    await db.exec("reset role; set role authenticated; set test.admin='yes'");
    const {rows:[{pending}]} = await db.query("select pantry_admin_registration_requests('pending') as pending");
    assert.equal(pending.events[0].event,'Đôi mở');
    await review('event',entry,true);
    await db.exec('reset role');
    const {rows:[record]} = await db.query('select athlete_id,event_id from pantry_athlete_entries');
    assert.equal(record.athlete_id,id);
    assert.equal(record.event_id,event);
    const partner='44444444-4444-4444-8444-444444444444';
    const pairedEvent='55555555-5555-4555-8555-555555555555';
    await db.exec(`
      insert into tournament_events(id,tournament_id,name,status) values ('${pairedEvent}','${tour}','Đôi hỗn hợp','draft');
      insert into pantry_ph_athletes(ph_id,display_name,source_rank,directory_gender) values ('${partner}','Partner thử',2,'male');
      set role anon;
    `);
    const pair = (athlete, teammate) => db.query('select pantry_request_event_with_partner($1,true,$2,$3,$4) as id',[athlete,pairedEvent,'0912345678',teammate]);
    await assert.rejects(pair(id,id),/chính mình/);
    await assert.rejects(pair(id,'66666666-6666-4666-8666-666666666666'),/Không tìm thấy hồ sơ partner/);
    const {rows:[{id:pairId}]}=await pair(id,partner);
    await assert.rejects(pair(partner,id),/đã gửi đăng ký/);
    await assert.rejects(db.query('select pantry_request_event($1,true,$2,$3)',[partner,pairedEvent,'0912345678']),/đã gửi đăng ký/);
    await db.exec("reset role; set role authenticated; set test.admin='yes'");
    const {rows:[{pair_review}]}=await db.query("select pantry_admin_registration_requests('pending') as pair_review");
    assert.equal(pair_review.events.find(e=>e.id===pairId).partner_name,'Partner thử');
    await review('event',pairId,true);
    await db.exec('reset role');
    const {rows:[pairRecord]}=await db.query('select partner_directory_id,status,roster_team_id from pantry_event_requests where id=$1',[pairId]);
    assert.equal(pairRecord.partner_directory_id,partner);
    assert.equal(pairRecord.status,'approved');
    assert.ok(pairRecord.roster_team_id);
    const {rows:[team]}=await db.query('select * from teams where id=$1',[pairRecord.roster_team_id]);
    assert.equal(team.event_id,pairedEvent); assert.equal(team.tournament_id,tour);
    assert.equal(team.name,'Vận động viên thử - Partner thử'); assert.equal(team.fee_paid,false); assert.equal(team.checked_in,false);
    const {rows: roster}=await db.query('select p.full_name,tm.slot_order from team_members tm join players p on p.id=tm.player_id where tm.team_id=$1 order by tm.slot_order',[team.id]);
    assert.deepEqual(roster.map(x=>x.full_name),['Vận động viên thử','Partner thử']);
    assert.equal((await db.query('select count(*)::int as n from teams where event_id=$1',[event])).rows[0].n,0);

    // Existing manual pair is linked without a duplicate, mismatched roster leaves approval pending.
    const sameEvent='77777777-7777-4777-8777-777777777777', conflictEvent='88888888-8888-4888-8888-888888888888', startedEvent='99999999-9999-4999-8999-999999999999';
    await db.exec(`
      insert into tournament_events(id,tournament_id,name,status) values ('${sameEvent}','${tour}','Đôi trùng','draft'),('${conflictEvent}','${tour}','Đôi xung đột','draft'),('${startedEvent}','${tour}','Đôi bắt đầu','draft');
      insert into teams(id,tournament_id,event_id,name) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','${tour}','${sameEvent}','Existing pair'),('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','${tour}','${conflictEvent}','Existing other team');
      insert into team_members(team_id,event_id,player_id,slot_order) select 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','${sameEvent}',player_id,slot_order from team_members where team_id='${team.id}';
      insert into team_members(team_id,event_id,player_id,slot_order) select 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','${conflictEvent}',player_id,slot_order from team_members where team_id='${team.id}' and slot_order=1;
      set role anon;
    `);
    const submitPair=async eid=>(await db.query('select pantry_request_event_with_partner($1,true,$2,$3,$4) as id',[id,eid,'0912345678',partner])).rows[0].id;
    const sameRequest=await submitPair(sameEvent), conflictRequest=await submitPair(conflictEvent), startedRequest=await submitPair(startedEvent);
    await db.exec(`reset role; update tournament_events set is_started=true where id='${startedEvent}'; set role authenticated; set test.admin='yes'`);
    await review('event',sameRequest,true);
    await assert.rejects(review('event',conflictRequest,true), /đã thuộc đội khác/);
    await assert.rejects(review('event',startedRequest,true), /đã chia bảng/);
    await assert.rejects(review('event',sameRequest,true), /đã được xử lý/);
    await db.exec('reset role');
    assert.equal((await db.query('select roster_team_id from pantry_event_requests where id=$1',[sameRequest])).rows[0].roster_team_id,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    assert.equal((await db.query('select count(*)::int as n from teams where event_id=$1',[sameEvent])).rows[0].n,1);
    assert.equal((await db.query('select status from pantry_event_requests where id=$1',[conflictRequest])).rows[0].status,'pending');
    assert.equal((await db.query('select status from pantry_event_requests where id=$1',[startedRequest])).rows[0].status,'pending');
    await db.exec("update tournament_events set status='closed'; set role anon");
    await assert.rejects(enter(),/đã đóng đăng ký/);
  } finally {
    await db.close();
  }
});
