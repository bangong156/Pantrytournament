import {createClient} from '@supabase/supabase-js';
import {ticket} from '../../server/archive-ticket.js';
import {dependencies} from './video-create.js';
import {checkReady} from './video-replay.js';

const worker='https://pantry-match-archive.lannie7590.workers.dev/';
const future=ms=>new Date(Date.now()+ms).toISOString();

async function backup(row,repository,stream){
  const session=row.session_id;
  const save=(archive_status,delay,fields={})=>repository.changeRecording(row,{
    archive_status,archive_retry_at:future(delay),...fields
  });
  try{
    row=await checkReady(repository,stream,row);
    if(row.status==='failed')return;
    if(row.status!=='ready')return save('encoding',120000);
    if(!/^[a-f0-9]{32}$/.test(row.uid))throw Error('invalid-video');
    const endpoint='https://api.cloudflare.com/client/v4/accounts/'+process.env.CLOUDFLARE_ACCOUNT_ID+'/stream/'+row.uid+'/downloads';
    const options={headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN},redirect:'error'};
    const read=async method=>{
      const res=await fetch(endpoint,{...options,method,signal:AbortSignal.timeout(5000)});
      if(!res.ok)throw Error('stream-'+res.status);
      const body=await res.json();
      if(!body.success)throw Error('download-failed');
      return body.result?.default;
    };
    const download=await read('GET')||await read('POST');
    if(download?.status==='error')throw Error('download-failed');
    if(download?.status!=='ready')return save('preparing',60000);
    const expires=Date.now()+120000;
    const response=await fetch(worker,{method:'POST',redirect:'error',signal:AbortSignal.timeout(45000),
      headers:{'Content-Type':'application/json'},body:JSON.stringify({session,expires,mac:ticket(session,expires)})});
    if(!response.ok)throw Error('worker-'+response.status);
    const result=await response.json();
    if(result.session!==session||!Number.isSafeInteger(result.bytes)||result.bytes<1)throw Error('unverified');
    await save('saved',0,{archived_at:future(0),archive_bytes:result.bytes});
  }catch(err){
    const code=/^(stream-\d+|worker-\d+|download-failed|unverified|invalid-video)$/.test(err.message)?err.message:'retry';
    await save(code,600000);
  }
}

export default async function run(){
  const {repository,stream}=dependencies();
  const db=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
  const table=()=>db.from('match_video_recordings');
  const {data,error}=await table().select('session_id').in('status',['uploading','ready'])
    .is('archived_at',null).lte('archive_retry_at',future(0)).order('archive_retry_at').limit(6);
  if(error)throw Error('Archive queue unavailable');
  await Promise.all(data.map(async item=>{
    const {data:row,error}=await table().update({archive_retry_at:future(180000),archive_status:'copying'})
      .eq('session_id',item.session_id).in('status',['uploading','ready']).is('archived_at',null).lte('archive_retry_at',future(0)).select('*').maybeSingle();
    if(error)throw Error('Archive claim failed');
    if(row)await backup(row,repository,stream);
  }));
}
export const config={schedule:'*/2 * * * *'};
