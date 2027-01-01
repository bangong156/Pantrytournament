import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createClient} from '@supabase/supabase-js';
import {competitionClient} from '../event-scope.js';
import {courtLabel,courtOptions,assignCourt,courtConflictMessage} from '../match-courts.js';
import {nextMatch} from '../spectator.js';
import {videoRepository} from '../server/video-repository.js';

test('assign, change, remove are event scoped and do not touch scores or match status',async()=>{
 const requests=[];
 const client=createClient('https://example.supabase.co','test',{auth:{persistSession:false},global:{fetch:async(url,init)=>{
  requests.push({url:new URL(url),...init});const row=JSON.parse(init.body);
  return new Response(JSON.stringify({id:'match',court_number:row.court_number}),{headers:{'Content-Type':'application/json'}});
 }}});
 const db=competitionClient(client,{id:'event-b',tournament_id:'cup'});
 for(const value of ['2','5',''])await assignCourt(db,'cup','match',value);
 assert.deepEqual(requests.map(r=>JSON.parse(r.body)),[2,5,null].map(court_number=>({court_number,event_id:'event-b'})));
 for(const r of requests){assert.equal(r.url.searchParams.get('event_id'),'eq.event-b');assert.equal(r.url.searchParams.get('tournament_id'),'eq.cup');assert.equal(new Headers(r.headers).get('x-client-info'),'pantry-event/event-b');}
 for(const value of ['0','-1','1.5','abc'])await assert.rejects(assignCourt(db,'cup','match',value));
 assert.equal(requests.length,3);
});
test('court labels and options handle unassigned and future court numbers',()=>{
 assert.equal(courtLabel(null),'');assert.equal(courtLabel(3),'SÂN 3');
 assert.deepEqual(courtOptions(null),[1,2,3,4,5,6]);assert.ok(courtOptions(9,9).includes(9));
 assert.ok(!courtOptions(9,6).includes(9));
});
test('unique-index race error resolves occupied court across events in the tournament',async()=>{
 const queries=[];let index=0;
 const client={from(){const q={};queries.push(q);for(const key of ['select','eq','neq','limit'])q[key]=(...args)=>{(q[key+'Args']??=[]).push(args);return q};q.maybeSingle=async()=>({data:index++===0?{tournament_id:'cup',court_number:3}:{match_code:'A07'}});return q;}};
 assert.equal(await courtConflictMessage(client,'match',{code:'23505',message:'matches_playing_court_unique'}),'Sân 3 đang có trận A07.');
 assert.deepEqual(queries[1].eqArgs,[['tournament_id','cup'],['court_number',3],['status','playing']]);
 assert.equal(await courtConflictMessage(client,'match',{message:'Sân 3 đang có trận A07.'}),'Sân 3 đang có trận A07.');
});
const source=fs.readFileSync(new URL('../src.js',import.meta.url),'utf8');
test('actual next-match rendering shows assigned court or waiting, never a time',()=>{
 const node={innerHTML:''};const context=vm.createContext({document:{querySelector:()=>node},showVideoGames(){},nextMatch,courtLabel,Set,esc:s=>s,context:{matches:[{id:'m',match_code:'A07',status:'scheduled',court_number:3,team1_id:'a',team2_id:'b'}]},teamMap:{a:'Alpha',b:'Beta'}});
 const start=source.indexOf('const renderNext=');const end=source.indexOf('\n if(tab==="video")',start);
 vm.runInContext(source.slice(start,end)+'\nrenderNext();',context);
 assert.match(node.innerHTML,/SÂN 3/);assert.match(node.innerHTML,/Alpha/);
 context.context.matches[0].court_number=null;vm.runInContext('renderNext()',context);assert.match(node.innerHTML,/ĐANG CHỜ SÂN/);
 vm.runInContext("renderNext([{match_id:'m'}])",context);assert.equal(node.innerHTML,'');
});
test('homepage snapshot retrieves courts for the requested sessions, separate from match lifecycle lookup',async()=>{
 const oldFetch=globalThis.fetch,requests=[];
 globalThis.fetch=async url=>{
  const u=new URL(url);requests.push(u);
  const data=u.pathname.endsWith('/match_video_listing')
    ?[{court_number:3,event_id:'e',match_id:'m',team_a:'Alpha',team_b:'Beta'}]
    :{id:'m',event_id:'e',tournament_id:'t',match_code:'A07',team1_id:'a',team2_id:'b',status:'playing'};
  return new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
 };
 try{
  const repo=videoRepository({url:'https://example.supabase.co',key:'test'});
  const match=await repo.match('m');
  const [details]=await repo.playbackSnapshot(['s1','s2']);
  assert.equal(details.court_number,3);assert.equal(details.event_id,match.event_id);
  assert.equal(requests[0].searchParams.get('select'),'id,event_id,tournament_id,match_code,team1_id,team2_id,status,completed_at,started_at,court_number,team1_score,team2_score');
  assert.equal(requests[1].searchParams.get('id'),'in.(s1,s2)');
  assert.equal(requests[1].searchParams.get('order'),'court_number.asc');
  assert.equal(requests.length,2);
 }finally{globalThis.fetch=oldFetch;}
});
const permissions=source.slice(source.indexOf('const isOrganizer='),source.indexOf('async function loadOrganizerState('));
const matchCode=source.slice(source.indexOf('function scheduledMatchCode('),source.indexOf('async function loadTeamProfiles('));
test('court UI stays role gated, serves both scoring formats, and is compact',()=>{
 const ui=source.slice(source.indexOf('function mountCourtSelect('),source.indexOf('async function renderMatches('));
 assert.match(permissions,/\['admin','staff'\]/);assert.match(ui,/!canOperate\(tid\)/);assert.match(ui,/aria-label/);assert.match(ui,/Chưa xếp sân/);
 assert.match(source,/data-group-court/);
 assert.doesNotMatch(source,/video-enable|showBroadcasterQR|Bật LIVE/i);
 assert.doesNotMatch(fs.readFileSync(new URL('../video-ui.js',import.meta.url),'utf8'),/showBroadcasterQR|video-qr|Bật LIVE/i);
 const css=fs.readFileSync(new URL('../style.css',import.meta.url),'utf8');assert.match(css,/\.match-court-select\{[^}]*max-width:150px/);assert.match(css,/\.public-court\{display:block/);
});
test('court dropdown saves changes, removes assignment, and restores value on failure',async()=>{
 let select;const alerts=[],saved=[];let fail=false;
 const context=vm.createContext({profile:{role:'staff'},currentTournament:{court_count:6},courtOptions,document:{createElement:()=>select={setAttribute(){}}},assignCourt:async(db,tid,id,value)=>{if(fail)throw {message:'Sân 3 đang có trận A07.'};saved.push({db,tid,id,value});return {court_number:value===''?null:Number(value)};},courtConflictMessage:async(client,id,error)=>error.message,supabase:{},alert:message=>alerts.push(message)});
 vm.runInContext(permissions+matchCode+source.slice(source.indexOf('function mountCourtSelect('),source.indexOf('async function renderMatches(')),context);
 context.match={id:'m',match_code:'A01',court_number:2};context.db={event:{id:'e'}};context.host={append(){}};
 vm.runInContext("mountCourtSelect(host,match,db,'cup')",context);
 assert.equal(select.value,'2');select.value='5';await select.onchange();assert.equal(context.match.court_number,5);
 select.value='';await select.onchange();assert.equal(context.match.court_number,null);
 fail=true;select.value='3';await select.onchange();assert.equal(select.value,'');assert.equal(select.disabled,false);assert.deepEqual(alerts,['Sân 3 đang có trận A07.']);
 assert.equal(saved[0].db,context.db);assert.equal(saved[0].tid,'cup');
 context.Option=class{constructor(label,value){this.label=label;this.value=value}};
 context.document.createElement=()=>select={setAttribute(){},add(option){this.previous=option}};
 context.match.court_number=9;
 vm.runInContext("mountCourtSelect(host,match,db,'cup')",context);
 assert.equal(select.value,'9');assert.equal(select.previous.value,'9');assert.equal(select.previous.disabled,true);
 context.profile.role='player';select=null;vm.runInContext("mountCourtSelect(host,match,db,'cup')",context);assert.equal(select,null);
});

test('group renderer mounts a court selector for every Admin/Staff match independently of LIVE controls',async()=>{
 for(const role of ['admin','staff','player'])for(const basic of [false,true]){
  const matches=[{id:'uuid-match',group_id:'g',match_code:'A01',court_number:3,status:'scheduled'},
   {id:42,group_id:'g',match_code:'A02',court_number:null,status:'playing'}];
  const hosts=[];const work={
   querySelector(selector){ // The single group fixture has no group switcher.
    assert.equal(selector,'.match-switch');assert.doesNotMatch(this.html,/class="match-switch"/);return null;
   },
   set innerHTML(html){
   this.html=html;hosts.splice(0,hosts.length,...[...html.matchAll(/data-group-court="([^"]+)"/g)].map(m=>({dataset:{groupCourt:m[1]},children:[],append(node){this.children.push(node)}})));
  }};
  const db={event:{id:'e'},from(table){const q={select(){return q},eq(){return q},order(){return q},then(resolve){return Promise.resolve({data:table==='matches'?matches:table==='groups'?[{id:'g',name:'A'}]:[]}).then(resolve)}};return q}};
  const context=vm.createContext({profile:{role},courtOptions,competitionClient:()=>db,supabase:{rpc:async()=>({data:[]})},activeEvent:{},renderEpoch:0,currentTournament:{name:'Cup',format:basic?'mlp':'doubles'},standingsData:async()=>[],getMlpConfig:async()=>({style:'basic'}),fairMatchOrder:m=>m,esc:s=>String(s??''),startLive(){},document:{querySelector:()=>work,querySelectorAll:selector=>selector==='#workcontent [data-group-court]'?hosts:[],createElement:()=>({setAttribute(){}})}});
  vm.runInContext(permissions+matchCode+source.slice(source.indexOf('function mountCourtSelect('),source.indexOf('async function standingsData(')),context);
  await vm.runInContext("renderMatches('cup')",context);
  assert.equal(hosts.length,2);
  assert.doesNotMatch(work.html,/Bật LIVE/i);
  assert.match(work.html,/🔴 LIVE/);
  assert.equal((work.html.match(/data-reorder=/g)||[]).length,role==='player'?0:4);
  assert.equal(work.html.includes('data-default-court='),role!=='player');
  assert.match(work.html,basic?/data-open-mlp=/:/data-save=/);
  for(const [i,host] of hosts.entries()){
   assert.equal(host.children.length,role==='player'?0:1);
   if(role==='player')continue;
   const select=host.children[0];assert.equal(select.className,'match-court-select');
   assert.equal(select.value,i===0?'3':'');assert.match(select.innerHTML,/Chưa xếp sân/);
   for(let court=1;court<=6;court++)assert.ok(select.innerHTML.includes(`Sân ${court}</option>`));
  }
 }
});

test('knockout keeps the viewer and does not inject per-match broadcast controls',async()=>{
 const calls=[],appended=[];
 const card={append(node){appended.push(node)}};
 const context=vm.createContext({
  activeEvent:{id:'e'},renderEpoch:1,profile:{role:'admin'},supabase:{},
  document:{querySelector:()=>card,createElement:()=>({})},
  renderManagedKnockout:({mountLive})=>mountLive([{id:'m'}]),
  mountPublicVideo:scope=>calls.push([scope.tournament_id,scope.event_id])
 });
 vm.runInContext(permissions+source.slice(source.indexOf('async function renderKnockout('),source.indexOf('function stageLabel(')),context);
 await vm.runInContext("renderKnockout('cup')",context);
 assert.deepEqual(calls,[['cup','e']]);
 assert.deepEqual(appended,[]);
});
