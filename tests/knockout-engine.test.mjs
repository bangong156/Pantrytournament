import test from 'node:test';
import assert from 'node:assert/strict';
import {qualify,buildBracket,compareWildcard,knockoutRPC,sourceLabel} from '../knockout-engine.js';
import {publicBracket,threeGroupPreview} from '../knockout-ui.js';
import {teamJourney} from '../spectator-detail.js';
const standings=n=>Array.from({length:n},(_,i)=>({group:{id:`g${i}`,name:String.fromCharCode(65+i)},rows:Array.from({length:3},(_,j)=>({id:`${String.fromCharCode(65+i)}${j+1}`,name:`Team ${i}-${j}`,w:3-j,pf:50-i-j,diff:20-i-j}))}));
const nodes=n=>buildBracket(qualify(standings(n)));
test('8-group historical mapping and downstream paths',()=>{
 const b=nodes(8);assert.equal(b.length,15);assert.equal(sourceLabel(b[8],2,b,{}),'Thắng R16-2');
 assert.deepEqual(b.slice(0,8).map(m=>`${m.team1_id}-${m.team2_id}`),['A1-B2','C1-D2','E1-F2','G1-H2','H1-G2','F1-E2','D1-C2','B1-A2']);
 assert.deepEqual(b.slice(8,12).map(m=>[m.team1_source_code,m.team2_source_code]),[['R16-1','R16-2'],['R16-3','R16-4'],['R16-5','R16-6'],['R16-7','R16-8']]);
 assert.deepEqual(b.at(-1),{match_code:'F-1',stage:'final',scheduled_order:15,team1_id:null,team2_id:null,team1_source_code:'SF-1',team2_source_code:'SF-2'});
});
for(const [n,count] of [[7,2],[6,4]])test(`${n}-group wildcard count, deterministic first-round protection`,()=>{
 const q=qualify(standings(n)),b=buildBracket(q);assert.equal(q.qualifiers.length,16);assert.equal(q.qualifiers.filter(x=>x.group_position===3).length,count);
 assert.equal(b.filter(x=>x.stage==='round_of_16').length,8);assert.deepEqual(b,buildBracket(q));
 const groups=Object.fromEntries(q.qualifiers.map(x=>[x.team_id,x.group_id]));
 for(const m of b.slice(0,8))assert.notEqual(groups[m.team1_id],groups[m.team2_id]);
 for(const winner of q.qualifiers.filter(x=>x.group_position===1)){
  const half=b.slice(0,8).findIndex(m=>[m.team1_id,m.team2_id].includes(winner.team_id))>>2;
  for(const mate of q.qualifiers.filter(x=>x.group_id===winner.group_id&&x!==winner))assert.notEqual(b.slice(0,8).findIndex(m=>[m.team1_id,m.team2_id].includes(mate.team_id))>>2,half);
 }
});
test('5-group playoff: five direct QF entrants, no BYEs, protect both possible playoff winners',()=>{
 const b=nodes(5),po=b.filter(x=>x.stage==='playoff'),qf=b.filter(x=>x.stage==='quarterfinal');
 assert.equal(b.length,10);assert.equal(po.length,3);assert.equal(qf.length,4);
 assert.equal(qf.flatMap(m=>[m.team1_id,m.team2_id]).filter(Boolean).length,5);
 for(const m of po)assert.notEqual(m.team1_id[0],m.team2_id[0]);
 for(const m of qf){const direct=m.team1_id||m.team2_id,source=m.team1_source_code||m.team2_source_code;if(!source)continue;const upstream=po.find(p=>p.match_code===source);for(const id of [upstream.team1_id,upstream.team2_id])assert.notEqual(id[0],direct[0]);}
});
test('4-group direct QF only',()=>{const b=nodes(4);assert.equal(b.length,7);assert.equal(b[0].stage,'quarterfinal');assert.equal(b.filter(x=>x.team1_id&&x.team2_id).length,4)});
test('wildcards ignore wins and group size; exact cutoff ties require persisted full draw',()=>{
 const st=standings(7);st[0].rows[2].w=0;st[1].rows[2].w=99;
 st[1].rows[2].diff=st[2].rows[2].diff=10;st[1].rows[2].pf=st[2].rows[2].pf=30;
 st.slice(3).forEach(s=>s.rows[2].diff=-5);
 const q=qualify(st);assert.equal(q.unresolved.length,1);assert.throws(()=>buildBracket(q));
 const draw={group_position:3,point_difference:10,points_scored:30,ordered_team_ids:['C3','B3'],method:'admin_draw'};
 const resolved=qualify(st,[draw]);assert.deepEqual(resolved.qualifiers.filter(x=>x.group_position===3).map(x=>x.team_id),['A3','C3']);assert.deepEqual(resolved.snapshot.draws,[draw]);
 assert.equal(qualify(st,[{...draw,ordered_team_ids:['C3','C3']}]).unresolved.length,1);
 st[2].rows[2].pf++;assert.equal(qualify(st,[draw]).snapshot.draws.length,0);
 assert.ok(compareWildcard({point_difference:8,points_scored:1},{point_difference:7,points_scored:999})<0);
});
test('every possible 6/7 wildcard group set avoids first-round rematches',()=>{
 for(const n of [6,7])for(let mask=0;mask<(1<<n);mask++){
  const k=n===6?4:2;if([...Array(n)].filter((_,i)=>mask&(1<<i)).length!==k)continue;
  const st=standings(n);st.forEach((g,i)=>g.rows[2].diff=(mask&(1<<i)?100:0)+i);
  const b=buildBracket(qualify(st));for(const m of b.slice(0,8))assert.notEqual(m.team1_id[0],m.team2_id[0]);
 }
});
test('event-scoped RPC cannot be redirected through args; conflicts are visible',async()=>{
 let captured;const client={rpc:(name,args)=>({setHeader:async(header,value)=>{captured={name,args,header,value};return {data:1}}})};
 await knockoutRPC(client,{id:'event-a'},'pantry_knockout_generate',{p_event:'event-b'});assert.equal(captured.args.p_event,'event-a');assert.equal(captured.value,'pantry-event/event-a');
 await assert.rejects(()=>knockoutRPC({rpc:()=>({setHeader:async()=>({error:{code:'PT409',message:'Downstream started'}})})},{id:'a'},'score'),/Xung đột Admin/);
});
test('public sources and existing LIVE hooks; journey includes only reached stages',()=>{
 const matches=nodes(5).map(m=>({...m,id:m.match_code,status:'scheduled',team1_source_match_id:m.team1_source_code,team2_source_match_id:m.team2_source_code}));
 const names=Object.fromEntries(standings(5).flatMap(s=>s.rows).map(r=>[r.id,r.name]));
 assert.equal(sourceLabel(matches.at(-1),1,matches,names),'Thắng SF-1');
 const html=publicBracket(matches,names);assert.match(html,/Thắng PO-1/);assert.match(html,/data-public-video=/);assert.doesNotMatch(html,/>1\/16</);
 const journey=teamJourney(matches,'A2');assert.deepEqual(journey.map(x=>x.stage),['playoff']);assert.equal(new Set(journey.flatMap(s=>s.matches.map(m=>m.id))).size,1);
});

test('5-group routing protects against every possible wildcard origin',()=>{
 for(let k=0;k<5;k++){
  const st=standings(5);st[k].rows[2].diff=999;const b=buildBracket(qualify(st)),po=b.filter(m=>m.stage==='playoff');
  for(const m of po)assert.notEqual(m.team1_id[0],m.team2_id[0]);
  for(const m of b.filter(m=>m.stage==='quarterfinal')){
   const source=m.team1_source_code||m.team2_source_code;if(!source)continue;
   const direct=m.team1_id||m.team2_id,p=po.find(x=>x.match_code===source);
   for(const id of [p.team1_id,p.team2_id])assert.notEqual(id[0],direct[0]);
  }
 }
});

test('3 groups: eight QF entrants and fixed routing for every third-place combination',()=>{
 for(const omitted of [0,1,2]){
  const st=standings(3);st[omitted].rows[2].diff=-999;
  const result=qualify(st),b=buildBracket(result);
  assert.equal(result.qualifiers.length,8);
  assert.ok(result.qualifiers.every(q=>q.entry_stage==='quarterfinal'));
  assert.equal(b.length,7);
  assert.deepEqual(b.slice(0,4).map(m=>m.team1_id),['A1','B1','C1','A2']);
  assert.equal(b[1].team2_id,'C2');assert.equal(b[3].team2_id,'B2');
  const thirds=[b[0].team2_id,b[2].team2_id];
  assert.deepEqual([...thirds].sort(),st.filter((_,i)=>i!==omitted).map(g=>g.rows[2].id).sort());
  for(const m of b.slice(0,4))assert.notEqual(m.team1_id[0],m.team2_id[0]);
  assert.deepEqual(b,buildBracket({...result,qualifiers:[...result.qualifiers].reverse(),snapshot:{...result.snapshot,standings:[...result.snapshot.standings].reverse()}}));
  assert.deepEqual(b.slice(4,6).map(m=>[m.team1_source_code,m.team2_source_code]),[['QF-1','QF-2'],['QF-3','QF-4']]);
 }
});
test('3-group third-place cutoff uses points then a full persisted draw',()=>{
 const st=standings(3);st.forEach(g=>{g.rows[2].diff=-10;g.rows[2].pf=20});
 st[0].rows[2].pf=21;
 const tied=qualify(st);assert.equal(tied.unresolved.length,1);assert.throws(()=>buildBracket(tied));
 const q=qualify(st,[{group_position:3,point_difference:-10,points_scored:20,ordered_team_ids:['C3','B3'],method:'admin_draw'}]);
 assert.deepEqual(q.qualifiers.filter(q=>q.group_position===3).map(q=>q.team_id),['A3','C3']);
 assert.equal(buildBracket(q).length,7);
});

test('three-group symbolic preview includes all rounds before any scores exist',()=>{
 const html=threeGroupPreview();
 for(const label of ['Nhất A','Nhất B','Nhất C','Nhì A','Nhì B','Nhì C','Hạng 3 · suất 1','Hạng 3 · suất 2','Thắng QF-1','Thắng SF-2'])assert.ok(html.includes(label),label);
 assert.equal((html.match(/class="knockout-card"/g)||[]).length,7);
});

test('two groups cross-seed four teams directly into semifinals',()=>{
 const result=qualify(standings(2)), bracket=buildBracket(result);
 assert.deepEqual(bracket.map(m=>[m.stage,m.team1_id,m.team2_id]),[
  ['semifinal','A1','B2'],['semifinal','B1','A2'],['final',null,null]
 ]);
 assert.deepEqual([bracket[2].team1_source_code,bracket[2].team2_source_code],['SF-1','SF-2']);
 assert.ok(result.qualifiers.every(team=>team.entry_stage==='semifinal'));
});

test('Seri B qualifies eight distinct teams in every supported format',async()=>{
 const {buildSeriesB}=await import('../knockout-engine.js');
 for(const n of [4,5,6,7,8]){
  const groups=standings(n);
  for(const {group,rows} of groups){
   rows.push({id:group.name+'4',name:group.name+'4',w:0,diff:-15,pf:5});
   rows.push({id:group.name+'5',name:group.name+'5',w:0,diff:-20,pf:3});
  }
  if(n===6)groups[0].rows.splice(3);
  const result=qualify(groups),a=buildBracket(result),b=buildSeriesB(result,a.length);
  const ids=b.slice(0,4).flatMap(match=>[match.team1_id,match.team2_id]);
  assert.equal(new Set(ids).size,8);
  assert.ok(ids.every(id=>!result.qualifiers.some(q=>q.team_id===id)));
  assert.equal(ids.filter(id=>id.endsWith('3')).length,n===6?2:4);
  assert.equal(ids.filter(id=>id.endsWith('5')).length,n===6?1:0);
  assert.equal(b.length,7);
  assert.deepEqual([b[6].team1_source_code,b[6].team2_source_code],['B-SF-1','B-SF-2']);
 }
});

test('four groups of three send eight teams to Seri A and four third-place teams to Seri B semifinals',async()=>{
 const {buildSeriesB}=await import('../knockout-engine.js');
 const groups=standings(4),result=qualify(groups);
 const a=buildBracket(result),b=buildSeriesB(result,a.length);
 assert.equal(a.length,7);
 assert.deepEqual(result.qualifiers.map(team=>team.team_id).sort(),['A1','A2','B1','B2','C1','C2','D1','D2']);
 assert.deepEqual(b.map(match=>match.stage),['semifinal','semifinal','final']);
 assert.deepEqual(b.slice(0,2).flatMap(match=>[match.team1_id,match.team2_id]),['A3','D3','B3','C3']);
 assert.deepEqual([b[2].team1_source_code,b[2].team2_source_code],['B-SF-1','B-SF-2']);
 assert.match(publicBracket([...a,...b],{}),/Seri B/);

 groups[0].rows.push({id:'A4',name:'A4',w:0,diff:-15,pf:5});
 assert.throws(()=>buildSeriesB(qualify(groups),a.length),/cần đủ 8 đội/);
});
