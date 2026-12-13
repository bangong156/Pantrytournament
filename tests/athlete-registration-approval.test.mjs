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
      create table public.tournament_events(id uuid primary key, tournament_id uuid, name text, status text);
      insert into tournaments values ('${tour}','Giải thử','draft',current_date);
      insert into tournament_events values ('${event}','${tour}','Đôi mở','draft');
      create table public.pantry_ph_athletes(ph_id uuid primary key,display_name text,custom_display_name text,avatar_url text,source_rank int,directory_gender text,removed_at timestamptz);
      create table public.pantry_athlete_profiles(id uuid primary key,full_name text,nickname text,pvna_phone text,pvna_rating numeric,other_system text,other_rating numeric,self_rating numeric,portrait_url text,gender text);
      create table public.pantry_athlete_entries(tournament_id uuid,event_id uuid,athlete_id uuid,partner_id uuid,unique(tournament_id,event_id,athlete_id));
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20261213003513_athlete_registration_approval.sql', import.meta.url), 'utf8'));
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
    await db.exec("update tournament_events set status='closed'; set role anon");
    await assert.rejects(enter(),/đã đóng đăng ký/);
  } finally {
    await db.close();
  }
});
