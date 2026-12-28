import {validTicket} from '../../server/archive-ticket.js';
import {dependencies} from './video-create.js';

export async function handler(event){
  const deny={statusCode:403,body:''};
  try{
    if(event.httpMethod!=='POST'||event.isBase64Encoded||event.body.length>512)return deny;
    const input=JSON.parse(event.body);
    if(!validTicket(input))return deny;
    const {repository}=dependencies();
    const row=await repository.recording(input.session);
    if(row?.status!=='ready'||row.archived_at||!/^https:\/\/customer-[a-z0-9-]+\.cloudflarestream\.com$/.test(row.player_origin)
       ||! /^[a-f0-9]{32}$/.test(row.uid))return deny;
    const {tournament_id,event_id,match_id,session_id,created_at}=row;
    const track=await repository.scoreTrack(session_id);
    return {statusCode:200,headers:{'Cache-Control':'no-store'},body:JSON.stringify({
      url:row.player_origin+'/'+row.uid+'/downloads/default.mp4',
      metadata:{tournament_id,event_id,match_id,session_id,created_at,track}
    })};
  }catch{return deny;}
}
