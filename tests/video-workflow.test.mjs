import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler as deviceHandler} from '../netlify/functions/video-device.js';
import {createHandler as createLive} from '../netlify/functions/video-create.js';
import {createHandler as broadcastHandler} from '../netlify/functions/video-broadcast.js';
import {createHandler as playbackHandler} from '../netlify/functions/video-playback.js';
import {createHandler as replayHandler} from '../netlify/functions/video-replay.js';
import {secretBox,digest,VideoError} from '../server/video-security.js';
import {cloudflareStream} from '../server/cloudflare-stream.js';
import {uploadRecording} from '../video-recorder.js';
import {finalDeadline} from '../server/video-match.js';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const tid=id(1),eid=id(2),mid=id(3),uid='b'.repeat(32);
const scope={tournament_id:tid,event_id:eid};
const staff={authorization:'Bearer valid'};
function setup(){
  let room,device,row,recording;
  const match={...scope,id:mid,match_code:'A01',team1_id:id(4),team2_id:id(5),status:'playing',court_number:2};
  const repository={
    async rate(){},async authorizePublisher(){},
    async staff(token){if(token!=='valid')throw new VideoError(403,'No access');return id(6);},
    async room(){return room;},async setRoom(r){room=r;},
    async pair(d){device=d;},async device(k){return k===device?.id?device:null;},
    async pulse(k,hash,armed){
      if(k!==device.id||hash!==device.token_hash)return null;
      return Object.assign(device,{armed,last_seen_at:new Date().toISOString()});
    },
    async unpair(){return !row||row.status==='ended';},
    async assignment(){return row?.status==='ended'?null:row;},
    async activeMatch(){return row?.status==='ended'?null:row;},async match(k){return k===mid?match:null;},
    async insert(r){return row={...r,version:0,created_at:new Date().toISOString()};},
    async get(k){return row?.id===k?row:null;},
    async cas(r,patch){if(r.version!==row.version)return null;return row={...row,...patch,version:r.version+1};},
    async liveRows(){return [row];},async playbackSnapshot(){return [{...row,match_status:match.status,completed_at:match.completed_at}];},async recording(){return recording;},
    async reserve(r){recording={...r,status:'reserved'};},async changeRecording(old,r){return Object.assign(recording,r);},
    async recordings(){return recording?[recording]:[];},async claimCheck(){return true;}
  };
  const provider={async create(){return {uid,publish:'private',playback:'https://customer-test.cloudflarestream.com/'+uid+'/webRTC/play'};},
    async publish(url){assert.equal(url,'private');return {answer:'v=0',session:'private'};},async remove(){},
    async createUpload(){return {uid,url:'https://upload.videodelivery.net/private'};},
    async recordingStatus(){return {status:'ready',player_origin:'https://customer-test.cloudflarestream.com'};}};
  const box=secretBox(Buffer.alloc(32,2).toString('base64'));
  const deps=()=>({repository,stream:provider,box});
  const post=handler=>async(body,headers={})=>{
    const res=await handler({httpMethod:'POST',body:JSON.stringify(body),headers});
    return {status:res.statusCode,...JSON.parse(res.body)};
  };
  const get=handler=>async()=>JSON.parse((await handler({httpMethod:'GET',queryStringParameters:scope})).body);
  const deviceApi=post(deviceHandler(deps));
  return {deviceApi,create:post(createLive(deps)),broadcast:post(broadcastHandler(deps)),
    list:get(playbackHandler(deps)),replay:post(replayHandler(deps)),videos:get(replayHandler(deps)),
    db:repository,match,provider,row:()=>row,recording:()=>recording,
    async pair(){
      const code=await deviceApi({action:'code',tournament_id:tid},staff);
      assert.match(code.code,/^\d{8}$/);
      const pair=await deviceApi({action:'join',tournament_id:tid,code:code.code,slot:1,recording:true});
      assert.equal(pair.status,201);return {device_id:pair.device_id,token:pair.token};
    }
  };
}
test('only a paired and armed phone can receive a scoped assignment, publish, finish and return to standby',async()=>{
  const f=setup();
  assert.equal((await f.deviceApi({action:'board',tournament_id:tid})).status,401);
  assert.equal((await f.deviceApi({action:'code',tournament_id:tid},{authorization:'Bearer invalid'})).status,403);
  assert.equal((await f.deviceApi({action:'join',tournament_id:tid,code:'00000000',slot:2})).status,403);
  const pair=await f.pair();
  const assign={...scope,device_id:pair.device_id,match_id:mid};
  const poll={...pair,action:'poll',armed:true};
  assert.equal((await f.create(assign,staff)).status,409);
  assert.equal((await f.deviceApi({...poll,token:'a'.repeat(43)})).status,403);
  assert.equal((await f.deviceApi(poll)).assignment,null);
  assert.equal((await f.create({...assign,event_id:id(900)},staff)).status,409);
  assert.equal((await f.create({...assign,tournament_id:id(900)},staff)).status,409);
  const created=await f.create(assign,staff);
  assert.equal(created.status,'ready');assert.equal(created.invite_token,undefined);
  assert.equal((await f.create(assign,staff)).status,409);
  const {assignment}=await f.deviceApi(poll);
  assert.equal(assignment.session_id,created.session_id);
  assert.equal(digest(assignment.token),f.row().invite_hash);
  assert.equal((await f.broadcast({...assignment,action:'start',sdp:'v=0',recording:true})).status,200);
  assert.deepEqual(await f.list(),{streams:[]});
  assert.equal((await f.broadcast({...assignment,action:'heartbeat'})).stop_after_ms,null);
  assert.equal((await f.list()).streams.length,1);
  assert.equal((await f.deviceApi({...pair,action:'leave'})).status,409);
  f.match.status='completed';
  const completed=Date.now()-2300;
  f.match.completed_at=new Date(completed).toISOString();
  assert.equal(finalDeadline(f.match),completed+5000);
  const ack=await f.broadcast({...assignment,action:'heartbeat'});
  assert.ok(ack.stop_after_ms<=2700&&ack.stop_after_ms>0);
  assert.equal(Date.parse(ack.lease_expires_at),completed+5000);
  f.match.completed_at=new Date(Date.now()-5100).toISOString();
  assert.deepEqual(await f.list(),{streams:[]});
  assert.equal((await f.broadcast({...assignment,action:'stop'})).status,'ended');
  assert.equal((await f.deviceApi(poll)).assignment,null);
  assert.equal((await f.create(assign,staff)).status,409);
  const upload={...assignment,bytes:10000};
  assert.equal((await f.replay({...upload,token:pair.token})).status,403);
  assert.equal((await f.replay(upload)).status,201);
  assert.equal((await f.replay(upload)).status,200);
  assert.equal((await f.replay({...upload,bytes:200})).status,409);
  assert.deepEqual(await f.videos(),{recordings:[]});
  f.recording().next_check_at=new Date(0).toISOString();
  const {recordings}=await f.videos();
  assert.equal(recordings.length,1);
  assert.equal(recordings[0].url,'https://customer-test.cloudflarestream.com/'+uid+'/iframe');
  assert.equal(recordings[0].download_ready,false);
  f.recording().archived_at=new Date().toISOString();
  const [archived]=(await f.videos()).recordings;
  assert.equal(archived.download_ready,true);
  assert.equal(archived.archived_at,undefined);
  assert.equal(f.recording().upload_ciphertext,null);
  assert.doesNotMatch(JSON.stringify(recordings),/token|private|upload/);
});
test('the operator cannot stop a session in another tournament, or force unpaired broadcast',async()=>{
  const f=setup(),pair=await f.pair();
  await f.deviceApi({...pair,action:'poll',armed:true});
  const session=await f.create({...scope,device_id:pair.device_id,match_id:mid},staff);
  const stop={session_id:session.session_id,action:'stop',tournament_id:id(900)};
  assert.equal((await f.deviceApi(stop,staff)).status,404);
  assert.equal(f.row().status,'ready');
  assert.equal((await f.deviceApi({...stop,tournament_id:tid},staff)).status,'ended');
  assert.equal((await f.replay({session_id:session.session_id,token:pair.token,bytes:20})).status,403);
});
test('resumable direct upload uses a consistent chunk and reconciles the offset after a lost acknowledgement',async()=>{
  const size=19*1024**2+45,steps=[];
  let offset=0;
  await uploadRecording('url',{size,slice:(from,to)=>({size:to-from})},()=>{},async(url,options)=>{
    if(options.method==='PATCH'){
      assert.equal(Number(options.headers['Upload-Offset']),offset);
      steps.push(options.body.size);
      offset+=options.body.size;
      if(steps.length===1)throw new Error('Lost response');
    }
    return {ok:true,headers:new Headers({'Upload-Offset':String(offset)})};
  },async()=>{});
  assert.deepEqual(steps,[8*1024**2,8*1024**2,3*1024**2+45]);
  assert.equal(offset,size);
});
test('Cloudflare upload provisioning uses a duration limit and rejects untrusted destinations',async()=>{
  let location='https://upload.videodelivery.net/abc';
  const provider=cloudflareStream({accountId:uid,apiToken:'server-only',fetcher:async(url,options)=>{
    assert.ok(url.endsWith('/stream?direct_user=true'));
    assert.match(options.headers['Upload-Metadata'],/^maxDurationSeconds NjAw,/);
    assert.equal(options.headers['Upload-Length'],'100');
    return new Response(null,{status:201,headers:{Location:location,'stream-media-id':uid}});
  }});
  assert.deepEqual(await provider.createUpload({id:mid,match_id:mid},100,600),{uid,url:location});
  location='https://upload.videodelivery.net.invalid/abc';
  await assert.rejects(provider.createUpload({id:mid,match_id:mid},100,600),VideoError);
});

test('pinned phone starts on its assigned court only and cannot select a match or creator',async()=>{
  const f=setup(),pair=await f.pair(),poll={...pair,action:'poll',armed:true,match_id:id(900),court:7};
  const bind={action:'bind',tournament_id:tid,device_id:pair.device_id,court:2};
  f.db.bind=async(k,t,c,user)=>{
    if(k!==pair.device_id||t!==tid)return false;
    Object.assign(await f.db.device(k),{court_number:c,bound_by:user});return true;
  };
  let target,created=0;
  f.db.autoTarget=async()=>target;
  const start=f.provider.create;
  f.provider.create=async row=>{created++;return start(row);};
  assert.equal((await f.deviceApi(bind)).status,401);
  assert.equal((await f.deviceApi({...bind,court:0},staff)).status,400);
  assert.equal((await f.deviceApi({...bind,tournament_id:id(901)},staff)).status,409);
  assert.equal((await f.deviceApi(bind,staff)).status,200);
  assert.equal((await f.deviceApi(poll)).court,2);
  assert.equal((await f.create({...scope,device_id:pair.device_id,match_id:mid},staff)).status,409);
  for(const patch of [{court_number:7},{status:'scheduled'},{tournament_id:id(9)},{bound_by:id(8)},{device_id:id(7)},{paused:true}]){
    target={...f.match,device_id:pair.device_id,bound_by:id(6),...patch};
    assert.equal((await f.deviceApi(poll)).assignment,null);
  }
  target.paused=false;
  assert.equal((await f.deviceApi({...poll,armed:false})).assignment,null);
  f.db.authorizePublisher=async()=>{throw new VideoError(403,'expired')};
  assert.equal((await f.deviceApi(poll)).blocked,true);
  assert.equal(created,0);
  f.db.authorizePublisher=async r=>assert.equal(r.created_by,id(6));
  const first=await f.deviceApi(poll);
  assert.equal(first.assignment.court,2);
  assert.equal(f.row().match_id,mid);assert.equal(f.row().auto_court,2);
  assert.equal(first.bound_by,undefined);
  assert.equal((await f.deviceApi(poll)).assignment.session_id,first.assignment.session_id);
  assert.equal(created,1);
  assert.equal((await f.broadcast({...first.assignment,action:'start',sdp:'v=0'})).status,200);
  await f.broadcast({...first.assignment,action:'heartbeat'});
  f.match.court_number=3;
  assert.equal((await f.broadcast({...first.assignment,action:'heartbeat'})).status,'ended');
  assert.equal(f.row().status,'ended');
  f.match.court_number=2;
  const next=(await f.deviceApi(poll)).assignment;
  assert.notEqual(first.assignment.session_id,next.session_id);
  assert.equal((await f.deviceApi({action:'stop',session_id:next.session_id,tournament_id:tid},staff)).status,'ended');
  assert.equal(f.row().manual_stop,true);
});

test('score track is available for one ready replay in its original scope and contains only public fields',async()=>{
  const f=setup(),sid=id(700),req={...scope,match_id:mid,session_id:sid};
  const video={...req,uid,status:'uploading'};
  f.db.recording=async()=>video;
  const track={match_code:'A01',court_number:2,team_a:'A',team_b:'B',frames:[[0,0,0,false],[3000,1,0,false]]};
  f.db.scoreTrack=async key=>{assert.equal(key,sid);return {...track,referee_session_id:'private'};};
  const get=async query=>replayHandler(()=>({repository:f.db}))({httpMethod:'GET',queryStringParameters:query});
  assert.equal((await get(req)).statusCode,404);
  video.status='ready';
  for(const key of Object.keys(req))assert.equal((await get({...req,[key]:id(99)})).statusCode,404);
  assert.deepEqual(JSON.parse((await get(req)).body),{track});
  f.match.event_id=id(90);
  assert.equal((await get(req)).statusCode,409);
});
