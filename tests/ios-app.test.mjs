import test from 'node:test';
import assert from 'node:assert/strict';
import {callsFor,watchList,nativeRequest,nextNotice,reminderAt,site,linkPath} from '../ios-client/pantry.js';
import {device} from '../platform.js';
import {shareTournament,shareTeam,shareMatch,competitionURL,teamURL} from '../public-links.js';
const id=n=>'11111111-2222-4333-8444-00000000000'+n;
const team={id:id(1),event:id(2),tournament:id(3)};
const t={id:id(3),name:'Cup',start_date:'2027-01-02',start_time:'09:00:00'};
const match={id:id(4),team1_id:id(1),team2_id:id(5),event_id:id(2),tournament_id:id(3),court_number:2,status:'scheduled'};

test('iOS links permit only public, event-scoped competition routes',()=>{
  const query='?tournament='+t.id+'&event='+team.event+'&team='+team.id;
  assert.equal(linkPath('giaipantry://open'+query),'/'+query);
  for(const path of ['?team=x','?tournament='+t.id+'&team='+team.id,query+'&match='+match.id,query+'#token=a',query+'&event='+id(4),query+'&broadcaster=1',query+'&tournament='+t.id]){
    assert.equal(linkPath('giaipantry://open'+path),null);
  }
  for(const host of ['https://open','giaipantry://fake','giaipantry://x@open','giaipantry://open/path'])
    assert.equal(linkPath(host+query),null);
});
test('native history remains local while all three shares produce public HTTPS URLs', async()=>{
  globalThis.location={href:'capacitor://localhost/index.html?private=1#token=x',origin:'null'};
  let shared;
  device.origin=site;
  device.share=async payload=>{shared=payload.url;};
  try{
    assert.ok(competitionURL(t.id,team.event).startsWith('capacitor://localhost/'));
    assert.ok(teamURL(t.id,team.event,team.id).startsWith('capacitor://localhost/'));
    await shareTournament(t.id,'Cup');
    assert.equal(shared,site+'/?tournament='+t.id+'&view=info');
    await shareMatch(t.id,team.event,match.id,'Cup');
    assert.equal(shared,site+'/?tournament='+t.id+'&event='+team.event+'&match='+match.id);
    await shareTeam(t.id,team.event,team.id,'Cup');
    assert.equal(shared,site+'/?tournament='+t.id+'&event='+team.event+'&team='+team.id);
  }finally{delete device.origin;delete device.share;delete globalThis.location;}
});
test('native HTTP is limited to Pantry services and preserves status and payload',async()=>{
  let options;
  const request=nativeRequest(async o=>{options=o;return {status:409,data:{error:'Occupied'}};});
  const reply=await request('/.netlify/functions/video-create',{method:'POST',body:'{"match_id":"A"}',headers:{Authorization:'Bearer test'}});
  assert.equal(reply.status,409);assert.equal(reply.ok,false);
  assert.equal((await reply.json()).error,'Occupied');
  assert.equal(options.url,site+'/.netlify/functions/video-create');
  assert.deepEqual(options.data,{match_id:'A'});
  assert.equal(options.headers.Authorization,'Bearer test');
  await request('/.netlify/functions/video-playback?homepage=1');
  assert.equal(options.url,site+'/.netlify/functions/video-playback?homepage=1');
  for(const path of ['//example.com/.netlify/functions/video-create','/.netlify/functions/not-public','/.netlify/functions/../wrong']){
    await assert.rejects(request(path),TypeError);
  }
});
test('abort closes a pending service read even when the native result arrives later',async()=>{
  const request=nativeRequest(()=>new Promise(()=>{}));
  const ctrl=new AbortController();
  const pending=request('/.netlify/functions/video-playback',{signal:ctrl.signal});
  ctrl.abort();
  await assert.rejects(pending,{name:'AbortError'});
  await assert.rejects(request('/.netlify/functions/video-playback',{signal:ctrl.signal}),{name:'AbortError'});
});
test('reminders follow Vietnam time and never collide with other pending notifications',()=>{
  const at=Date.parse('2027-01-02T01:30:00Z');
  assert.equal(reminderAt(t),at);
  const notice=nextNotice([{id:1},{id:3}],t,at-3600000);
  assert.equal(notice.id,2);
  assert.equal(notice.extra.tournament,t.id);
  assert.equal(notice.schedule.at.getTime(),at);
  assert.equal(nextNotice([],t,at),null);
  assert.equal(nextNotice([],{...t,start_time:null},0),null);
  assert.equal(nextNotice([],{...t,start_time:'25:00'},0),null);
});
test('call alerts require a watched team, correct scope, valid court and two known sides',()=>{
  const [call]=callsFor([team],[match]);
  assert.match(call.href,/event=.*&match=/);
  assert.equal(call.court,2);
  for(const change of [{court_number:null},{court_number:0},{status:'playing'},{status:'completed'},{team1_id:match.team2_id},{team2_id:null},{event_id:id(9)},{tournament_id:id(8)}])
    assert.deepEqual(callsFor([team],[{...match,...change}]),[]);
  assert.notEqual(callsFor([team],[{...match,court_number:3}])[0].key,call.key);
});
test('only valid UUIDs from the local watch list can enter a query',()=>{
  assert.deepEqual(watchList({getItem:()=>'{'}),[]);
  assert.deepEqual(watchList({getItem:()=>JSON.stringify([team,{...team,id:'a,b)'},null])}),[team]);
});
