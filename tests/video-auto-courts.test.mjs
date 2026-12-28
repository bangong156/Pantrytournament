import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {frameAt,syncReplayScore} from '../replay-score.js';

const sql=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
const uuid=n=>'00000000-0000-4000-a000-'+String(n).padStart(12,'0');
const tid=uuid(100),eid=uuid(200),staff=uuid(3),token=uuid(4),gid=uuid(5);
async function setup(db){
  await db.exec(`
    create role anon;create role authenticated;create role service_role bypassrls;
    create table public.tournaments(id uuid primary key,name text,start_date date,court_count int default 5);
    create table public.tournament_events(id uuid,tournament_id uuid,name text);
    create table public.teams(id uuid,tournament_id uuid,event_id uuid,name text);
    create table public.matches(id uuid primary key,tournament_id uuid,event_id uuid,match_code text,status text,
      team1_id uuid,team2_id uuid,team1_score int,team2_score int,court_number int,scheduled_order int,
      started_at timestamptz,completed_at timestamptz,group_id uuid,stage text,score_version bigint default 0);
    create unique index matches_playing_court_unique on matches(tournament_id,court_number) where status='playing';
    create table public.referee_sessions(id uuid,event_id uuid);
    insert into public.referee_sessions values ('${token}','${eid}');
    create function public.get_referee_session(uuid) returns table(group_id uuid,tournament_id uuid,session_token uuid)
      language sql as $$select '${gid}'::uuid,'${tid}'::uuid,id from public.referee_sessions where id=$1$$;
    create function public.referee_live_start(uuid,uuid,integer,boolean) returns jsonb language plpgsql as $$
      begin
        if $3<1 then raise exception 'bad target'; end if;
        update public.matches set status='playing',started_at=clock_timestamp() where id=$2;
        return '{}'::jsonb;
      end $$;
    create schema pantry_knockout;
    create function pantry_knockout.lock_event(uuid) returns void language plpgsql as $$begin end$$;
    create function pantry_knockout.require_supported_scoring(uuid) returns void language plpgsql as $$begin end$$;
    create function public.pantry_knockout_referee_state(text,uuid,uuid) returns jsonb language plpgsql as $$
      begin if $1 is distinct from 'example' then raise exception 'bad code'; end if;
        return '{"revision":2}'::jsonb;
      end $$;
    insert into public.tournaments(id) values ('${tid}');
    insert into public.tournament_events values ('${eid}','${tid}','Mixed');
    insert into public.teams values ('${uuid(6)}','${tid}','${eid}','Minh – Hà'),('${uuid(7)}','${tid}','${eid}','Lan – Tâm');
  `);
  for(const file of ['pantry-match-live-streaming.sql','supabase/migrations/20261227160113_match_video_devices.sql',
    'supabase/migrations/20261227235813_match_video_auto_courts.sql'])await db.exec(await sql(file));
  await db.exec(`insert into match_video_rooms values ('${tid}',repeat('b',64),'cipher',now()+interval '12 hours');`);
  for(let i=1;i<=6;i++){
    await db.query(`insert into matches(id,tournament_id,event_id,match_code,team1_id,team2_id,group_id,status,stage)
      values ($1,$2,$3,$4,$5,$6,$7,'scheduled',$8)`,[uuid(i+10),tid,eid,'A0'+i,uuid(6),uuid(7),gid,i===6?'final':'group']);
    await db.query(`insert into match_video_devices(id,tournament_id,slot,token_hash,armed,expires_at)
      values($1,$2,$3,repeat('a',64),true,now()+interval '12 hours')`,[uuid(i+20),tid,i]);
  }
}

test('five pinned courts, referee checks, live-only triggers, point corrections, pause and next match',async()=>{
  const db=new PGlite();
  try{
    await setup(db);
    const role=r=>db.exec('reset role;set role '+r);
    const get=async(query,args=[])=>(await db.query(query,args)).rows;
    const bind=async(i,n,scope=tid)=>(await get('select match_video_bind_court($1,$2,$3,$4) ok',[uuid(i+20),scope,n,staff]))[0].ok;
    const target=()=>get('select * from match_video_auto_target order by court_number');
    const start=(i,n,s=token,score=11)=>get('select referee_start_on_court($1,$2,$3,false,$4,null)',[s,uuid(i+10),score,n]);
    const launch=(n,seq=n)=>get(`insert into match_video_sessions
      (id,device_id,tournament_id,event_id,match_id,created_by,status,invite_hash,invite_expires_at,hard_expires_at,auto_court,auto_started_at,recording,lease_expires_at,cleanup_after)
      select $1,device_id,tournament_id,event_id,id,bound_by,'connecting',repeat('c',64),now()+interval '90 seconds',now()+interval '4 hours',court_number,started_at,true,now()+interval '1 minute',now()+interval '1 minute'
      from match_video_auto_target where court_number=$2 returning id`,[uuid(seq+30),n]);
    for(const r of ['anon','authenticated']){
      await role(r);
      await assert.rejects(target(),/permission denied/);
      await assert.rejects(get('select * from match_video_score_tracks'),/permission denied/);
      await assert.rejects(bind(1,1),/permission denied/);
      await assert.rejects(start(1,1,uuid(333)),/revoked/);
      await assert.rejects(start(6,1),/permission/);
      await assert.rejects(start(1,1,token,0),/bad target/);
    }
    await role('service_role');
    assert.equal(await bind(1,0),false);
    assert.equal(await bind(1,6),false);
    assert.equal(await bind(1,1,uuid(333)),false);
    for(let i=1;i<=5;i++)assert.equal(await bind(i,i),true);
    await assert.rejects(bind(6,2),/one_phone_per_court/);
    assert.deepEqual(await target(),[]);
    await role('anon');
    await start(1,1);
    await assert.rejects(start(2,1),/matches_playing_court_unique/);
    for(let i=2;i<=5;i++)await start(i,i);
    await role('service_role');
    const rows=await target();assert.equal(rows.length,5);
    for(let i=1;i<=5;i++){
      assert.equal(rows[i-1].device_id,uuid(i+20));assert.equal(rows[i-1].id,uuid(i+10));
      assert.equal((await launch(i)).length,1);
    }
    assert.equal(await bind(2,null),false);
    assert.deepEqual(await target(),[]);
    await db.exec("update match_video_sessions set status='live'");
    assert.equal((await get('select * from match_video_listing')).length,5);
    const track=async n=>(await get('select * from match_video_score_tracks where session_id=$1',[uuid(n+30)]))[0];
    assert.equal((await track(1)).team_a,'Minh – Hà');
    await db.exec(`reset role;
      update matches set team1_score=1 where id='${uuid(11)}';
      update matches set team1_score=2 where id='${uuid(11)}';
      update matches set team1_score=1 where id='${uuid(11)}';
      update matches set team2_score=1 where id='${uuid(11)}';
      update matches set team1_score=11,status='completed',completed_at=clock_timestamp() where id='${uuid(11)}';
      update matches set status='scheduled' where id='${uuid(12)}';
      set role service_role;`);
    const {frames}=await track(1);
    assert.deepEqual(frames.map(f=>f.slice(1)),[[0,0,false],[1,0,false],[2,0,false],[1,0,false],[1,1,false],[11,1,true]]);
    assert.ok(frames.every((f,i)=>!i||f[0]>=frames[i-1][0]));
    assert.equal((await track(2)).frames.length,1);
    assert.equal((await get('select * from match_video_listing')).length,4);
    await db.exec(`update match_video_sessions set status='ended',manual_stop=true;`);
    assert.ok((await target()).every(r=>r.paused));
    await assert.rejects(launch(3,33),/changed/);
    assert.equal(await bind(3,3),true);
    assert.equal((await launch(3,33)).length,1);
    await role('anon');
    const ko=(team,delta,version,pin='example')=>get('select pantry_knockout_referee_live($1,$2,$3,2,$4,1,$5,$6,$7) as game',
      [pin,eid,uuid(16),version,version?1:null,team,delta]);
    await assert.rejects(ko(null,null,0,'wrong'),/bad code/);
    const game=(await ko(null,null,0))[0].game;
    assert.equal(game.status,'playing');
    assert.equal((await ko(2,1,1))[0].game.team2_score,1);
    await assert.rejects(ko(2,1,1),/thay đổi/);
    await assert.rejects(ko(1,-1,2),/âm/);
    await role('service_role');
    const next=(await target()).find(r=>r.court_number===1);
    assert.equal(next.id,uuid(16));assert.equal(next.paused,false);
    assert.equal((await launch(1,66)).length,1);
    await db.exec("update match_video_sessions set status='live' where status='connecting'");
    assert.deepEqual((await track(66)).frames[0],[0,0,1,false]);
    assert.deepEqual((await track(1)).frames,frames);
  }finally{await db.close();}
});

test('MLP Basic remains one camera session while four games lead to DreamBreaker',async()=>{
  const db=new PGlite();
  try{
    await setup(db);
    await db.exec(`
      alter table referee_sessions add column is_secondary boolean default false;
      alter table tournament_events add column format text default 'mlp';
      create table public.mlp_slots(event_id uuid);
      create table public.mlp_configs(event_id uuid,style text,members_per_team int);
      insert into mlp_configs values ('${eid}','basic',4);
      create function public._referee_match_controller(uuid,uuid,boolean) returns void language plpgsql as $$
        begin if $1 is distinct from '${token}'::uuid then raise exception 'bad session'; end if;end $$;
      create function public.referee_submit_mlp_game(uuid,uuid,integer,text,integer,integer) returns void language plpgsql as $$
        begin
          update public.matches set team1_score=team1_score+case when $5>$6 then 1 else 0 end,
            team2_score=team2_score+case when $6>$5 then 1 else 0 end,
            status=case when $3=5 then 'completed' else 'scheduled' end where id=$2;
        end $$;
      set role service_role;
      select match_video_bind_court('${uuid(21)}','${tid}',1,'${staff}');
      set role anon;
      select referee_start_on_court('${token}','${uuid(11)}',null,null,1,null);
      set role service_role;
      insert into match_video_sessions
        (id,device_id,tournament_id,event_id,match_id,created_by,status,invite_hash,invite_expires_at,hard_expires_at,auto_court,auto_started_at,recording,lease_expires_at,cleanup_after)
      select '${uuid(31)}',device_id,tournament_id,event_id,id,bound_by,'connecting',repeat('c',64),now()+interval '90 seconds',now()+interval '4 hours',court_number,started_at,true,now()+interval '1 minute',now()+interval '1 minute'
        from match_video_auto_target;
      update match_video_sessions set status='live';
    `);
    for(let i=1;i<=5;i++){
      await db.exec('reset role;set role anon');
      await db.query("select referee_live_mlp_game($1,$2,$3,$4,$5,$6)",[token,uuid(11),i,i===5?'dreambreaker':'regular',i%2?11:7,i%2?7:11]);
      await db.exec('reset role;set role service_role');
      assert.equal((await db.query("select status from matches where id=$1",[uuid(11)])).rows[0].status,i===5?'completed':'playing');
    }
    const {rows}=await db.query('select frames from match_video_score_tracks');
    assert.equal(rows.length,1);
    assert.deepEqual(rows[0].frames.map(f=>f.slice(1)),[[0,0,false],[1,0,false],[1,1,false],[2,1,false],[2,2,false],[3,2,true]]);
  }finally{await db.close();}
});

test('replay uses media time, including reverse seeks, ties, corrections, pauses and teardown',()=>{
  const frames=[[0,2,1,false],[2500,3,1,false],[2600,4,1,false],[2600,3,1,false],[5000,3,2,false],[9900,11,2,true]];
  assert.equal(frameAt(frames,0),frames[0]);assert.equal(frameAt(frames,2.6),frames[3]);
  const video=new EventTarget(),nodes={};
  video.currentTime=0;
  const card={querySelector:key=>nodes[key]??={}};
  const detach=syncReplayScore(video,card,{court_number:4,match_code:'D02',team_a:'A',team_b:'B',frames});
  for(const [event,time,points] of [['timeupdate',6,'3:2'],['seeking',10,'11:2'],['seeked',1,'2:1'],['play',2.5,'3:1']]){
    video.currentTime=time;video.dispatchEvent(new Event(event));
    assert.equal(nodes['[data-score-value="1"]'].textContent+':'+nodes['[data-score-value="2"]'].textContent,points);
    assert.equal(nodes['[data-score-status]'].textContent,(time>=9.9?'✓ KẾT THÚC':'XEM LẠI')+' · SÂN 4');
  }
  detach();video.currentTime=0;video.dispatchEvent(new Event('timeupdate'));
  assert.equal(nodes['[data-score-value="1"]'].textContent,'3');
});
