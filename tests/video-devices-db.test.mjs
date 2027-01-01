import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const sql=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
const uuid=n=>'00000000-0000-4000-a000-'+String(n).padStart(12,'0');
const tid=uuid(100),eid=uuid(200);

test('server-only pairing, ten concurrent sessions, slot conflicts, scope, release and reuse',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      create role anon;create role authenticated;create role service_role bypassrls;
      create table public.tournaments(id uuid primary key,name text,start_date date);
      create table public.tournament_events(id uuid,tournament_id uuid,name text);
      create table public.teams(id uuid,tournament_id uuid,event_id uuid,name text);
      create table public.matches(id uuid,tournament_id uuid,event_id uuid,match_code text,status text,team1_id uuid,team2_id uuid,team1_score int,team2_score int,court_number int,scheduled_order int,completed_at timestamptz);
      insert into public.tournaments(id) values ('${tid}');
    `);
    await db.exec(await sql('pantry-match-live-streaming.sql'));
    await db.exec(await sql('supabase/migrations/20261227160113_match_video_devices.sql'));
    await db.exec(await sql('supabase/migrations/20261228150000_r2_backup.sql'));
    await db.exec(await sql('supabase/migrations/20270101210000_replay_recovery.sql'));
    for(const role of ['anon','authenticated']){
      await db.exec('set role '+role);
      for(const table of ['rooms','devices','recordings','sessions','listing']){
        await assert.rejects(db.query('select * from match_video_'+table),/permission denied/);
      }
      await assert.rejects(db.query('select match_video_unpair($1,$2)',[uuid(1),tid]),/permission denied/);
      await db.exec('reset role');
    }
    await db.exec(`set role service_role;
      insert into match_video_rooms values ('${tid}',repeat('b',64),'encrypted',now()+interval '12 hours');`);
    const device=n=>db.query(`insert into match_video_devices(id,tournament_id,slot,token_hash,armed,expires_at)
      values($1,$2,$3,repeat('a',64),true,now()+interval '12 hours')`,[uuid(n),tid,n]);
    const assign=(n,m=n,tournament=tid)=>db.query(`insert into match_video_sessions
      (id,device_id,tournament_id,event_id,match_id,created_by,status,invite_hash,invite_expires_at,hard_expires_at)
      values ($1,$2,$3,$4,$5,$6,'ready',repeat('c',64),now()+interval '90 seconds',now()+interval '4 hours')`,
      [uuid(m+700),uuid(n),tournament,eid,uuid(300+m),uuid(400)]);
    await Promise.all(Array.from({length:10},(_,i)=>device(i+1)));
    await assert.rejects(device(11),/check constraint/);
    await assert.rejects(assign(1,1,uuid(101)),/unavailable/);
    await db.exec('update match_video_devices set armed=false where slot=1');
    await assert.rejects(assign(1),/unavailable/);
    await db.exec('update match_video_devices set armed=true');
    await Promise.all(Array.from({length:10},(_,i)=>assign(i+1)));
    const count=await db.query("select count(*)::int n from match_video_sessions where status='ready'");
    assert.equal(count.rows[0].n,10);
    await assert.rejects(assign(1,11),/match_video_one_active_device/);
    await assert.rejects(db.exec(`update match_video_sessions set match_id='${uuid(301)}' where device_id='${uuid(2)}'`),/match_video_one_active_match/);
    // Real joins must bind the same tournament, event and match even if a
    // deleted match ID now belongs to another event.
    await db.exec(`reset role;
      insert into tournament_events(id,tournament_id,name) values ('${eid}','${tid}','Doubles');
      insert into matches(id,event_id,tournament_id,status,match_code)
        select match_id,event_id,tournament_id,'playing','A' from match_video_sessions;
      set role service_role;
      update match_video_sessions set status='live',lease_expires_at=now()+interval '1 min';`);
    const discovered=async()=>(await db.query('select * from match_video_listing')).rows;
    const live=await discovered();
    assert.equal(live.length,10);
    assert.equal(live[0].event_name,'Doubles');
    assert.ok(!('invite_hash' in live[0])&&!('credentials_ciphertext' in live[0]));
    await db.exec(`reset role;
      update matches set status='completed',completed_at=now()-interval '10 seconds' where id='${uuid(302)}';
      update matches set event_id='${uuid(1000)}' where id='${uuid(303)}';
      set role service_role;`);
    assert.equal((await discovered()).length,8);
    const remove=async()=>(await db.query('select match_video_unpair($1,$2) ok',[uuid(1),tid])).rows[0].ok;
    assert.equal(await remove(),false);
    await db.exec(`update match_video_sessions set status='ended' where device_id='${uuid(1)}'`);
    await assign(1,11);
    await db.exec(`update match_video_sessions set status='ended' where device_id='${uuid(1)}'`);
    assert.equal(await remove(),true);
    await assert.rejects(assign(1,12),/unavailable/);
  }finally{await db.close();}
});
