import {videoRepository} from '../../server/video-repository.js';
import {requireVideoMatch,finalDeadline} from '../../server/video-match.js';
import {VideoError,validUUID,cloudflareURL} from '../../server/video-security.js';

// Public reads never return invitation tokens or publishing credentials.
function dependencies(){
  const env=process.env;
  if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)throw new VideoError(503,'LIVE chưa được cấu hình.');
  return {repository:videoRepository({url:env.SUPABASE_URL,key:env.SUPABASE_SERVICE_ROLE_KEY})};
}

export function createHandler(resolve=dependencies){return async function handler(event){
  const reply=(statusCode,body)=>({statusCode,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...(statusCode===405?{Allow:'GET'}:{})},body:JSON.stringify(body)});
  try{
    if(event.httpMethod!=='GET')return reply(405,{error:'Chỉ hỗ trợ GET.'});
    const {tournament_id,event_id,match_id,homepage}=event.queryStringParameters||{};
    const home=homepage==='1'&&tournament_id===undefined&&event_id===undefined&&match_id===undefined;
    if(!home&&(!validUUID(tournament_id)||!validUUID(event_id)||(match_id!==undefined&&!validUUID(match_id))))throw new VideoError(400,'Thông tin trận đấu không hợp lệ.');
    const {repository}=resolve();
    if(match_id){
      const match=await requireVideoMatch(repository,match_id);
      if(match.event_id!==event_id||match.tournament_id!==tournament_id)throw new VideoError(404,'Trận đấu không thuộc nội dung này.');
    }
    // A connected WHIP broadcaster renews this lease and marks the session live.
    // Do not gate WHEP discovery on the separate live-input API status.
    const eligible=r=>r.status==='live'&&Date.parse(r.hard_expires_at)>Date.now()&&Date.parse(r.lease_expires_at)>Date.now()
      &&(home||r.tournament_id===tournament_id&&r.event_id===event_id)&&(!match_id||r.match_id===match_id);
    const rows=(await repository.liveRows(event_id,match_id)).filter(eligible);
    if(!rows.length)return reply(200,{streams:[]});
    // Recheck the same inputs in one joined snapshot, regardless of court count.
    const previous=new Map(rows.map(r=>[r.id,r]));
    const snapshot=await repository.playbackSnapshot([...previous.keys()]);
    const streams=[];
    for(const row of snapshot){
      const before=previous.get(row.id);
      if(!before||before.input_uid!==row.input_uid||before.match_id!==row.match_id||
        before.event_id!==row.event_id||before.tournament_id!==row.tournament_id||!eligible(row))continue;
      const end=finalDeadline({status:row.match_status,completed_at:row.completed_at});
      if(end!==null&&end<=Date.now())continue;
      let playback;
      try{playback=cloudflareURL(row.playback_url,{suffix:'/webRTC/play'});}catch{continue;}
      const item={match_id:row.match_id,session_id:row.id};
      if(match_id)item.playback_url=playback;
      if(home)for(const key of ['tournament_id','event_id','tournament_name','event_name','match_code','court_number','team_a','team_b'])item[key]=row[key];
      streams.push(item);
    }
    return reply(200,{streams});
  }catch(error){return reply(error instanceof VideoError?error.status:503,{error:error instanceof VideoError?error.message:'Không thể kiểm tra video LIVE lúc này.'});}
};}

export const handler=createHandler();
