import {randomUUID} from 'node:crypto';
import {requireVideoSessionMatch,requireOpenMatch,requireAutoCourt} from './video-match.js';
import {VideoError,capability,digest} from './video-security.js';

// Only a server-selected target may set automatic. The insert guard serializes
// provisioning before we spend anything on a provider input.
export async function provisionVideo({repository,stream,box},match,userId,camera,
  {automatic=false,stage=()=>{},logFailure=()=>{}}={}){
  const now=Date.now(),invite=capability();
  const row=await repository.insert({
    id:randomUUID(),match_id:match.id,event_id:match.event_id,tournament_id:match.tournament_id,
    created_by:userId,status:'creating',invite_hash:digest(invite),...(camera?{device_id:camera}:{}),
    ...(automatic?{auto_court:match.court_number,auto_started_at:match.started_at??null}:{}),
    invite_expires_at:new Date(now+(camera?90000:10*60000)).toISOString(),
    hard_expires_at:new Date(now+4*3600000).toISOString(),
    cleanup_after:new Date(now+60000).toISOString()
  });
  let input;
  try{
    stage('Cloudflare');
    input=await stream.create(row);
    stage('database');
    const current=await requireVideoSessionMatch(repository,row);
    requireOpenMatch(current);
    requireAutoCourt(row,current);
    const ready=await repository.cas(row,{
      status:'ready',input_uid:input.uid,credentials_ciphertext:box.seal({publish:input.publish,...(camera?{invite}:{})}),
      playback_url:input.playback,cleanup_after:row.invite_expires_at
    });
    if(!ready)throw new VideoError(409,'Phiên LIVE đã thay đổi. Vui lòng thử lại.');
    return {ready,invite};
  }catch(error){
    // Keep uncertain provider creations reserved for reconciliation. Never
    // release the active-match slot before a known input has been deleted.
    if(input){
      let removed=false;
      try{await stream.remove(input.uid);removed=true;}catch(error){logFailure('Cloudflare',error);}
      try{
        const current=await repository.get(row.id);
        if(current&&['creating','ready'].includes(current.status)){
          await repository.cas(current,removed?{
            status:'ended',ended_at:new Date().toISOString(),credentials_ciphertext:null,playback_url:null
          }:{status:'stopping',input_uid:input.uid,cleanup_after:new Date().toISOString()});
        }
      }catch(error){logFailure('database',error);}
    }
    throw error;
  }
}
