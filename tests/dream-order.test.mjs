import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
test('DreamBreaker orders are tied to a 2-2 match, authorized and saved together',async()=>{
 const db=new PGlite()
 try{
 const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`
 await db.exec(`create role anon;create role authenticated;create schema auth;create schema pantry_access;
 create function auth.uid() returns uuid language sql as $$select null::uuid$$;
 create function pantry_access.can_operate_event(uuid) returns boolean language sql as $$select false$$;
 create function public._competition_write_scope(uuid) returns boolean language sql as $$select true$$;
 create table matches(id uuid,stage text,status text,event_id uuid,group_id uuid,tournament_id uuid,team1_id uuid,team2_id uuid);
 create table mlp_games(id uuid primary key,match_id uuid,game_order integer,winner_team_id uuid);
 create table team_members(team_id uuid,slot_order int,event_id uuid,player_id uuid);
 create table players(id uuid,full_name text);
 create table referee_sessions(id uuid,event_id uuid);
 create table referee_match_controllers(match_id uuid,referee_session_id uuid);
 create function get_referee_session(uuid) returns table(session_token uuid,group_id uuid,tournament_id uuid) language sql as $$select $1,'${id(10)}'::uuid,'${id(10)}'::uuid$$;
 insert into referee_sessions values('${id(11)}','${id(10)}');
 insert into matches values('${id(10)}','group','scheduled','${id(10)}','${id(10)}','${id(10)}','${id(1)}','${id(2)}');
 insert into players select gen_random_uuid(),i::text from generate_series(1,8) i;
 insert into team_members select case when full_name::int<=4 then '${id(1)}'::uuid else '${id(2)}'::uuid end,full_name::int,'${id(10)}',id from players;
 insert into mlp_games select gen_random_uuid(),'${id(10)}',i,case when i<=2 then '${id(1)}'::uuid else '${id(2)}'::uuid end from generate_series(1,4) i;`)
 await db.exec(await readFile('supabase/migrations/20261227090000_dream_order.sql','utf8'))
 await db.exec('set role anon')
 const call=async(order=null,rev=null,token=id(11))=>(await db.query('select public.pantry_dream_order($1,$2,$3,$4) as result',[id(10),token,order,rev])).rows[0].result
 await assert.rejects(call(null,null,id(12)))
 const {ids}=await call()
 const order=[...ids.slice(0,4).reverse(),...ids.slice(4).reverse()]
 await assert.rejects(call(ids.slice().reverse(),0))
 await assert.rejects(call(Array(8).fill(ids[0]),0))
 await call(order,0)
 assert.deepEqual((await call()).lineup,order)
 await assert.rejects(call(ids,0))
 await db.exec("reset role;update matches set status='completed'; set role anon")
 await assert.rejects(call(ids,1))
 await db.exec("reset role;delete from mlp_games where game_order=4;set role anon")
 await assert.rejects(call())
 }finally{await db.close()}
})
