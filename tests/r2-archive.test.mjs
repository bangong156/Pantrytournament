import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloudflare/worker.js';
import {ticket,validTicket} from '../server/archive-ticket.js';

const session='12345678-1234-1234-1234-123456789012';
const secret=Buffer.alloc(32,7).toString('base64');
const make=(expires=Date.now()+60000)=>({session,expires,mac:ticket(session,expires,secret)});
test('tickets expire and cannot be used for a different match session',()=>{
  assert.ok(validTicket(make(),secret));
  assert.ok(!validTicket(make(Date.now()-10),secret));
  assert.ok(!validTicket({...make(),session:session.replace('1','2')},secret));
});
test('archive verifies metadata, avoids duplicate video and refuses unsigned requests',async t=>{
  let streams=0;
  const items=new Map();
  const metadata={session_id:session,match_id:'m',event_id:'e',tournament_id:'t',track:{frames:[[1,11,2,true]]}};
  const env={ARCHIVE:{
    head:async k=>items.get(k),get:async k=>items.get(k),
    put:async(k,v)=>{const blob=await new Response(v).blob();items.set(k,blob);}
  }};
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url.includes('archive-source')){
      if(!validTicket(JSON.parse(opts.body),secret))return new Response(null,{status:403});
      return Response.json({metadata,url:'https://customer-ee72z2ydivyiwziv.cloudflarestream.com/abc/downloads/default.mp4'});
    }
    if(!url.includes('?signed'))return Response.redirect(url+'?signed',302);
    streams++;
    return new Response('video',{headers:{'content-length':'5','content-type':'video/mp4'}});
  });
  const send=data=>worker.fetch(new Request('https://example.org/',{method:'POST',body:JSON.stringify(data)}),env);
  assert.equal((await send({})).status,403);
  assert.equal((await send({...make(),mac:'a'.repeat(64)})).status,403);
  assert.equal(items.size,0);
  for(let i=0;i<2;i++)assert.deepEqual(await (await send(make())).json(),{session,bytes:5});
  assert.equal(streams,1);
  assert.equal(items.size,2);
  assert.deepEqual(JSON.parse(await items.get('matches/t/e/m/'+session+'.json').text()).track,metadata.track);
});
