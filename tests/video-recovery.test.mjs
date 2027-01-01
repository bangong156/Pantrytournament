import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../netlify/functions/video-replay.js';
import {replayLimits} from '../server/replay-upload.js';
import {digest,VideoError} from '../server/video-security.js';
import {cloudflareStream} from '../server/cloudflare-stream.js';
import {sendAndVerify} from '../video-recorder.js';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={tournament_id:id(1),event_id:id(2),match_id:id(3),session_id:id(4)};
const token='a'.repeat(43),bytes=336597074,uid='b'.repeat(32),old='a'.repeat(32);
const repair={...scope,action:'repair',tag:'c'.repeat(32),bytes};
const phone={session_id:scope.session_id,token,bytes};
const at=ms=>new Date(Date.now()-ms).toISOString();

function fixture(){
  const row={...scope,id:scope.session_id,status:'ended',recording:true,invite_hash:digest(token),
    last_media_at:at(11000),created_at:at(1522310),ended_at:at(10000)};
  const match={...scope,id:scope.match_id,status:'completed'};
  const track={match_code:'QF-2',frames:[[0,0,0,false],[1510000,11,5,true]]};
  let video={...scope,bytes,status:'failed',uid:old,failure_code:'ERR_DURATION_TOO_LONG',prior_uids:[]};
  let allocated=0;
  const db={
    get:async()=>row,match:async()=>match,recording:async()=>({...video}),
    rate:async()=>{},authorizePublisher:async()=>{},scoreTrack:async sid=>sid===row.id?track:null,
    staff:async (user,mid,tid,{adminOnly})=>{
      if(adminOnly&&user!=='admin')throw new VideoError(403,'admin');
      return id(5);
    },
    claimCheck:async()=>true,
    changeRecording:async (before,patch)=>{
      if(['uid','status','attempt_started_at'].some(k=>before[k]!==video[k]))return null;
      video={...video,...patch};
      return {...video};
    }
  };
  const stream={
    createUpload:async (session,length,seconds)=>{
      allocated++;
      assert.equal(session.id,scope.session_id);
      assert.equal(seconds,5139);
      return {url:'ticket',uid};
    },
    recordingStatus:async()=>({status:'ready',player_origin:'https://customer-test.cloudflarestream.com'})
  };
  const handler=createHandler(()=>({repository:db,stream,box:{seal:s=>'#'+s,open:s=>s.slice(1)}}));
  const post=async(data,user)=>{
    const r=await handler({httpMethod:'POST',headers:user?{authorization:'Bearer '+user}:{},body:JSON.stringify(data)});
    return {http:r.statusCode,...JSON.parse(r.body)};
  };
  return {row,match,track,stream,db,post,handler,video:()=>video,allocated:()=>allocated};
}

test('Stream duration gets headroom while byte caps stay tied to the live session',()=>{
  const row=fixture().row;
  assert.deepEqual(replayLimits(row),{seconds:2390,bytes:1543*1500000});
  assert.deepEqual(replayLimits(row,true),{seconds:5139,bytes:1543*1500000});
  assert.equal(replayLimits({...row,created_at:at(50000000)},true).seconds,14520);
  assert.throws(()=>replayLimits({...row,ended_at:null}),VideoError);
});

test('a failed upload can be retried once by its phone without changing the score track',async()=>{
  const f=fixture();
  const status={...phone,action:'status'},retry={...phone,action:'retry'};
  assert.equal((await f.post({...status,token:'z'.repeat(43)})).http,403);
  assert.equal((await f.post(status)).retryable,true);
  assert.equal((await f.post({...retry,bytes:42})).http,409);
  assert.equal((await f.post(retry)).http,201);
  assert.equal((await f.post(retry)).url,'ticket');
  assert.equal(f.allocated(),1);
  assert.deepEqual(f.video().prior_uids,[old]);
  assert.equal(f.video().session_id,scope.session_id);
  assert.equal((await f.post(status)).ready,false);
  f.video().next_check_at=at(1);
  const receipt=await f.post(status);
  assert.equal(receipt.ready,true);
  assert.equal(f.video().upload_ciphertext,null);
  assert.doesNotMatch(JSON.stringify(receipt),/ticket|ciphertext|prior_uids|repaired_by/);
  const get=await f.handler({httpMethod:'GET',queryStringParameters:scope});
  assert.deepEqual(JSON.parse(get.body).track,f.track);
  assert.equal((await f.post(repair,'admin')).http,409);
  assert.equal(f.allocated(),1);
});

test('failed retry leaves old provider id intact and no automatic retry loop',async()=>{
  const f=fixture(),retry={...phone,action:'retry'};
  const create=f.stream.createUpload;
  f.stream.createUpload=async()=>{throw Error('offline');};
  assert.equal((await f.post(retry)).http,503);
  assert.equal(f.video().uid,old);
  assert.equal(f.video().status,'failed');
  f.stream.createUpload=create;
  await f.post(retry);
  f.video().next_check_at=at(1);
  f.stream.recordingStatus=async()=>({status:'failed',failure_code:'ERR_DURATION_TOO_LONG'});
  const receipt=await f.post({...phone,action:'status'});
  assert.equal(receipt.retryable,false);
  assert.equal(f.video().archive_status,'failed');
  assert.equal((await f.post(retry)).http,409);
  assert.equal(f.allocated(),1);
});

test('only admin can replace an expired failed upload for the exact completed match',async()=>{
  const f=fixture();
  f.row.ended_at=at(25000000);f.row.created_at=at(26512310);
  assert.equal((await f.post({...phone,action:'retry'})).http,409);
  assert.equal((await f.post(repair)).http,401);
  assert.equal((await f.post(repair,'staff')).http,403);
  for(const field of Object.keys(scope))assert.equal((await f.post({...repair,[field]:id(8)},'admin')).http,403);
  f.match.status='playing';
  assert.equal((await f.post(repair,'admin')).http,409);
  f.match.status='completed';
  const results=await Promise.all([f.post(repair,'admin'),f.post({...repair,tag:'d'.repeat(32)},'admin')]);
  assert.deepEqual(results.map(r=>r.http).sort(),[201,409]);
  assert.equal(f.allocated(),1);
  assert.equal((await f.post(repair,'admin')).url,'ticket');
  assert.equal((await f.post({...repair,tag:'d'.repeat(32)},'admin')).http,409);
  f.video().next_check_at=at(1);
  const status=await f.post({...phone,action:'status'});
  assert.equal(status.manual,true);
  assert.equal(status.ready,false);
  assert.equal(f.video().status,'ready');
});

test('a completed transfer is not enough to release the phone file',async()=>{
  const states=[{state:'ending'},{state:'missing'},{state:'uploading'},
    {state:'failed',retryable:true},{state:'uploading'},{state:'ready',ready:true}];
  const calls=[],receipt={sent:false},file={size:bytes};
  const post=async (name,body)=>{
    assert.equal(name,'video-replay');assert.equal(body.bytes,bytes);
    if(body.action==='status')return states.shift();
    calls.push(body.action||'create');return {url:'upload'};
  };
  let sent=0;
  await sendAndVerify(file,phone,post,()=>{},receipt,{delay:async()=>{},send:async (url,f)=>{
    assert.equal(f,file);assert.equal(receipt.sent,false);sent++;
  }});
  assert.equal(sent,2);assert.equal(states.length,0);
  assert.deepEqual(calls,['create','retry']);
  for(const response of [{state:'ready',ready:false,manual:true},{state:'failed',retryable:false},
    {state:'failed',retryable:true},{state:'uploading'}]){
    await assert.rejects(sendAndVerify(file,phone,async()=>response,()=>{},{sent:true},{delay:async()=>{}}));
  }
});

test('provider exposes a bounded error code only',async()=>{
  let errorReasonCode='ERR_DURATION_TOO_LONG';
  const provider=cloudflareStream({accountId:uid,apiToken:'test',fetcher:async()=>Response.json({
    result:{uid,status:{state:'error',errorReasonCode,errorReasonText:'private'}}})});
  assert.deepEqual(await provider.recordingStatus(uid),{status:'failed',failure_code:errorReasonCode});
  errorReasonCode='private details';
  assert.equal((await provider.recordingStatus(uid)).failure_code,'STREAM_ERROR');
});
