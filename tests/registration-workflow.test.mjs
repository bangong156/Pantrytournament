import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';

test('registration limits, approvals, swap, withdrawal and reentry', async () => {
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
      create table public.tournament_events(id uuid primary key, tournament_id uuid, name text, status text);
      insert into tournaments values ('${tour}','Giải thử','draft',current_date);
      insert into tournament_events values ('${event}','${tour}','Đôi mở','draft');
      create table public.pantry_ph_athletes(ph_id uuid primary key,display_name text,custom_display_name text,avatar_url text,source_rank int,directory_gender text,removed_at timestamptz);
      create table public.pantry_athlete_profiles(id uuid primary key,full_name text,nickname text,pvna_phone text,pvna_rating numeric,other_system text,other_rating numeric,self_rating numeric,portrait_url text,gender text);
      create table public.pantry_athlete_entries(tournament_id uuid,event_id uuid,athlete_id uuid,partner_id uuid,unique(tournament_id,event_id,athlete_id));
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20261213003513_athlete_registration_approval.sql', import.meta.url), 'utf8'));
    await db.exec(`
      create schema pantry_access;
      alter table tournament_events add expected_team_count int default 2,add is_started boolean default false,
        add sort_order int,add format text default 'doubles',add consolation_of uuid;
      update tournaments set start_date=current_date+2;
      alter table pantry_ph_athletes add merged_into uuid,add custom_avatar_url text,add doubles_1 numeric,add doubles_2 numeric,
        add mixed_1 numeric,add mixed_2 numeric,add ph_doubles numeric,add ph_mixed numeric,add mmp_score numeric,add lg_score numeric,add ypp_score numeric;
      create table teams(id uuid primary key default gen_random_uuid(),event_id uuid,tournament_id uuid,name text,registration_order int,fee_paid boolean default false);
      create table players(id uuid primary key default gen_random_uuid(),full_name text);
      create table team_members(team_id uuid references teams on delete cascade,player_id uuid,event_id uuid,slot_order int);
      create table groups(event_id uuid);
      create table matches(id uuid,event_id uuid,stage text,status text,match_code text,completed_at timestamptz,team1_id uuid,team2_id uuid,team1_score int,team2_score int,winner_id uuid);
      create table tournament_awards(team_id uuid,event_id uuid,placement int);
      alter table pantry_event_requests add partner_directory_id uuid,add roster_team_id uuid references teams on delete set null;
      create function pantry_access.directory_display_rating(numeric,numeric,numeric,numeric,numeric,numeric) returns numeric language sql as $$select $1$$;
      insert into pantry_ph_athletes(ph_id,display_name,directory_gender,source_rank,doubles_1,mixed_1)
        select gen_random_uuid(),'Player '||i,case when i%2=1 then 'male' else 'female' end,i,3,2.7 from generate_series(1,6)i;
    `);
    for(const file of ['20261219155934_resolve_duplicate_roster_names_on_approval','20261219170721_registration_workflow','20261220002000_pair_tolerance','20261220103000_optional_event_contact','20261220110000_pair_contact'])
      await db.exec(await readFile(new URL('../supabase/migrations/'+file+'.sql',import.meta.url),'utf8'));
    const one=async(sql,...args)=>(await db.query('select '+sql+' as result',args)).rows[0].result;
    await db.exec('set role anon');
    const list=await one('pantry_directory_cards()');
    const [a,b,c,d,e,f]=list.map(r=>r.ph_id);
    assert.equal(list[0].code,'PT-0001');
    assert.equal((await one('pantry_open_registrations()'))[0].rules.slots,2);
    await assert.rejects(one("pantry_review_board('pending')"),{code:'42501'});
    await db.exec("reset role; set role authenticated; set test.admin='no'");
    const limits=()=>one("pantry_set_limits($1,5.4,0.1,1,false)",event);
    await assert.rejects(limits(),/admin chính/);
    await db.exec("set test.admin='yes'");
    await limits();
    assert.equal((await one('pantry_registration_info($1)',event)).rules.mixedAllowance,.1);
    const settings=await one('pantry_set_pair_limits($1,5.4,.1,.2,1,false)',event);
    assert.equal(settings.mixedAllowance,.2);
    assert.equal(settings.allowance,.1);
    await db.exec("reset role");
    const enterPair=async(x,y)=>(await db.query("insert into pantry_event_requests(directory_id,partner_directory_id,event_id,contact) values($1,$2,$3,'0912345678') returning id",[x,y,event])).rows[0].id;
    const needs=(x,y)=>one('pantry_pair_needs_contact($1,$2)',x,y);
    await db.exec('set role anon');
    assert.equal(await needs(a,b),true);
    await assert.rejects(one('pantry_access.pair_phone($1,$2)',a,b),{code:'42501'});
    await db.exec('reset role');
    const submit=phone=>one('pantry_request_event_with_partner($1,true,$2,$3,$4)',a,event,phone,b);
    await assert.rejects(submit(null),{code:'PT422'});
    await assert.rejects(submit('abc'),/hợp lệ/);
    const id=await submit('0900 123 456');
    assert.equal(await one('(select contact from pantry_event_requests where id=$1)',id),'0900123456');
    await db.query("insert into pantry_athlete_profiles(id,pvna_phone) values($1,'0901 234 567')",[d]);
    assert.equal(await needs(c,d),false);
    assert.equal(await needs(d,c),false);
    await db.query("insert into pantry_athlete_profiles(id,pvna_phone) values($1,'0902 123 456')",[c]);
    assert.equal(await needs(c,d),false);
    await assert.rejects(enterPair(b,a),/đã có đơn/);
    const next=await one('pantry_request_event_with_partner($1,true,$2,null,$3)',c,event,d);
    assert.equal(await one('(select contact from pantry_event_requests where id=$1)',next),'0902123456');
    const act=(id,what,opts)=>one('pantry_review_action($1,$2,$3)',id,what,JSON.stringify(opts));
    const board=state=>one('pantry_review_board($1)',state);
    assert.equal((await board('pending')).events.length,2);
    await act(id,'fee',{paid:true});
    await act(id,'approve',{previous:b});
    await assert.rejects(act(next,'approve',{previous:d}),/đủ đội/);
    assert.equal(await one('(select count(*)::integer from teams)'),1);
    const [row]=(await board('approved')).events;
    assert.equal(row.paid,true);
    assert.equal(row.approval_rating.allowance,.2);
    assert.equal(row.approval_rating.total,5.4);
    await assert.rejects(act(id,'swap',{previous:b,partner:c}),/khả dụng/);
    await act(id,'swap',{previous:b,partner:e});
    assert.equal((await board('approved')).events[0].approval_rating.second,'PT-0002');
    const info=()=>one('pantry_registration_info($1)',event);
    assert.equal((await info()).busy.includes(b),false);
    assert.equal((await one('pantry_player_record($1)',e)).upcoming.length,1);
    assert.equal((await one('pantry_player_record($1)',b)).upcoming.length,0);
    await db.query('delete from teams where id=$1',[row.roster_team_id]);
    assert.equal((await board('withdrawn')).events.length,1);
    const again=await enterPair(a,b);
    await act(again,'swap',{previous:b,partner:f});
    await act(next,'approve',{previous:d});
    const tid=(await board('approved')).events[0].roster_team_id;
    const opponent=await one('gen_random_uuid()');
    await db.query("insert into teams(id,event_id,tournament_id,name) values ($1,$2,$3,'Opponent')",[opponent,event,tour]);
    await db.query("insert into matches(id,event_id,team1_id,team2_id,winner_id,stage,status,team1_score,team2_score) values(gen_random_uuid(),$1,$2,$3,$2,'group','completed',11,7)",[event,tid,opponent]);
    await db.query("insert into tournament_awards values ($1,$2,3)",[tid,event]);
    const record=await one('pantry_player_record($1)',c);
    assert.equal(record.wins,1);
    assert.equal(record.played,1);
    assert.equal(record.games[0].own,11);
    assert.equal(record.awards[0].placement,3);
    assert.equal((await info()).rules.locked,true);
    await db.query('delete from matches where event_id=$1',[event]);
    await db.query('insert into groups values($1)',[event]);
    assert.equal((await info()).rules.locked,true);
    await assert.rejects(enterPair(b,e),/đóng đăng ký/);
    assert.deepEqual(await one('pantry_open_registrations()'),[]);
    const profile=await one("pantry_register_athlete($1,'[]')",JSON.stringify({full_name:'New person',nickname:'Tester',pvna_phone:'0912345678',gender:'Nữ',self_rating:'3.2',portrait_url:'https://duuklzzxpegptsarcbqq.supabase.co/storage/v1/object/public/pantry-athlete-portraits/1234.jpg'}));
    await act(profile,'profile',{doubles:3.1,mixed:2.9});
    assert.equal((await one('pantry_player_record($1)',profile)).player.mixed,2.9);
  }finally{await db.close()}
});

import {scorePair,options} from '../registration-tools.js';
test('pair columns, caps to the thousandth and eligible partners',()=>{
 const first={ph_id:'a',display_name:'Anh',directory_gender:'male',mixed:2.7,doubles:3.1};
 const second={ph_id:'b',display_name:'Bình',nickname:'Bi',code:'PT-0002',directory_gender:'female',mixed:2.7,doubles:2.8};
 const rules={ceiling:5.4,allowance:.1};
 assert.equal(scorePair(first,second,rules).flag,'ok');
 assert.equal(scorePair(first,{...second,mixed:2.8},rules).flag,'near');
 assert.equal(scorePair(first,{...second,mixed:2.801},rules).flag,'over');
 assert.equal(scorePair(first,{...second,mixed:null},rules).flag,'unknown');
 assert.equal(scorePair(first,{...second,directory_gender:'male'},rules).total,5.9);
 assert.equal(scorePair(second,{...first,directory_gender:'female'},rules).type,'Doubles');
 for(const q of ['','bi','PT-0002','binh']){
   assert.equal(options([first,second],first,q,rules,new Set()).length,1);
   assert.equal(options([first,second],first,q,rules,new Set(['b'])).length,0);
 }
});

test('Doubles and Mixed use independent inclusive tolerances for both First Step events',()=>{
 for(const ceiling of [5.4,6.5]){
  const rules={ceiling,allowance:.1,mixedAllowance:.2};
  for(const gender of ['male','female']){
   const first={directory_gender:gender,doubles:3,mixed:3};
   for(const other of ['male','female']){
    const limit=ceiling-3+(other===gender ? .1 : .2);
    const check=n=>scorePair(first,{directory_gender:other,doubles:n,mixed:n},rules).flag;
    assert.equal(check(limit),'near');
    assert.equal(check(limit+.001),'over');
   }
  }
 }
});
