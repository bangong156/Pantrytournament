import test from 'node:test'
import assert from 'node:assert/strict'
import {PGlite} from '@electric-sql/pglite'
import {readFile} from 'node:fs/promises'
import {drawMlp} from '../mlp-draw.js'
const names=(n,s)=>Array.from({length:n},(_,i)=>s+i)
const input={men:names(14,'Nam'),women:names(14,'Nữ'),count:3,teams:[],groups:[],links:[],players:[],shuffle:a=>a.slice().reverse(),groupName:i=>'ABC'[i]}
test('14 men and 14 women make seven teams distributed 3/2/2',()=>{
 const result=drawMlp(input)
 assert.deepEqual(result.map(g=>g.teams.length),[3,2,2])
 const players=result.flatMap(g=>g.teams.map(t=>t.players))
 assert.equal(new Set(players.flat()).size,28)
 for(const row of players)assert.deepEqual(row.map(n=>n.startsWith('Nam')),[true,true,false,false])
})
test('Reject incomplete teams and repeated names',()=>{
 for(const patch of [{men:[]},{women:names(13,'Nữ')},{men:input.women},{players:[{full_name:' nam1 '}]},{count:8}]){
  assert.throws(()=>drawMlp({...input,...patch}))
 }
})
test('Keep old assignments and fill the smallest groups first',()=>{
 const groups=['A','B','C'].map(name=>({id:name,name}))
 const teams=[{id:'one',name:'Đội 1'},{id:'two',name:'Second'}]
 const links=teams.map(t=>({team_id:t.id,group_id:'A'}))
 const result=drawMlp({...input,teams,groups,links})
 assert.deepEqual(result.map(g=>g.teams.length),[3,3,3])
 assert.deepEqual(result[0].teams.slice(0,2),teams)
 assert.equal(new Set(result.flatMap(g=>g.teams.map(t=>t.name))).size,9)
})
test('Atomic save, permissions, duplicate prevention, schedule lock',async t=>{
 const db=new PGlite()
 t.after(()=>db.close())
 const id='00000000-0000-4000-8000-000000000001'
 await db.exec(`create schema auth; create schema pantry_access; create role authenticated; create role anon;
 create function auth.uid() returns uuid language sql as $$select '${id}'::uuid$$;
 create function pantry_access.can_operate_event(uuid) returns bool language sql as $$select current_setting('test.allowed',true)='yes'$$;
 create function public._competition_write_scope(uuid) returns bool language sql as $$select true$$;
 create table tournament_events(id uuid,tournament_id uuid,format text,is_started boolean);
 create table mlp_configs(event_id uuid,style text,members_per_team integer);
 create table mlp_slots(event_id uuid,slot_order integer,gender text);
 create table matches(event_id uuid);
 create table players(id uuid default gen_random_uuid(),full_name text,gender text);
 create table teams(id uuid default gen_random_uuid(),event_id uuid,tournament_id uuid,name text);
 create table team_members(event_id uuid,team_id uuid,player_id uuid,slot_order integer);
 create table groups(id uuid default gen_random_uuid(),event_id uuid,tournament_id uuid,name text,group_order integer);
 create table group_teams(event_id uuid,team_id uuid,group_id uuid);
 create function pantry_access.roster_player(uuid,text,text) returns setof players language sql as $$insert into public.players(full_name,gender) values($2,$3) returning *$$;
 insert into tournament_events values('${id}','${id}','mlp',false);
 insert into mlp_configs values('${id}','basic',4);
 insert into mlp_slots select '${id}',i,case when i<=2 then 'male' else 'female' end from generate_series(1,4) i;`)
 await db.exec(await readFile('supabase/migrations/20261226050000_mlp_blind_draw.sql','utf8'))
 const plan=drawMlp(input)
 const save=data=>db.query('select public.pantry_save_mlp_draw($1,$2) as n',[id,JSON.stringify(data)])
 await db.exec('set role authenticated')
 await assert.rejects(save(plan),{code:'42501'})
 await db.exec("set test.allowed='yes'")
 const bad=structuredClone(plan)
 bad[2].teams[1].players[0]=bad[0].teams[0].players[0]
 await assert.rejects(save(bad),/trùng/)
 assert.equal((await save(plan)).rows[0].n,7)
 await assert.rejects(save(plan))
 await db.exec('reset role')
 for(const [table,n] of Object.entries({groups:3,group_teams:7,teams:7,players:28,team_members:28})){
  assert.equal((await db.query('select * from '+table)).rows.length,n)
 }
 await db.exec(`insert into matches values('${id}')`)
 await assert.rejects(save(plan),/lịch đấu/)
})
test('First two men and women stay together across draws with variable team number and group',()=>{
 const fixed=['Nam0','Nam1','Nữ0','Nữ1']
 const positions=[0,1,2].map(offset=>{
  const shuffle=a=>a.slice(offset).concat(a.slice(0,offset))
  const groups=drawMlp({...input,shuffle})
  const group=groups.find(g=>g.teams.some(t=>t.players.includes('Nam0')))
  const team=group.teams.find(t=>t.players.includes('Nam0'))
  assert.deepEqual(new Set(team.players),new Set(fixed))
  assert.equal(new Set(groups.flatMap(g=>g.teams.flatMap(t=>t.players))).size,28)
  return [group.name,team.name]
 })
 for(const i of [0,1])assert.ok(new Set(positions.map(p=>p[i])).size>1)
 const single=drawMlp({...input,men:fixed.slice(0,2),women:fixed.slice(2),count:1})
 assert.deepEqual(new Set(single[0].teams[0].players),new Set(fixed))
})
