import {dependencies} from './video-create.js';
import {VideoError,validUUID,matchesToken,cloudflareURL} from '../../server/video-security.js';
import {requireVideoSessionMatch} from '../../server/video-match.js';

const reply=(statusCode,body)=>({statusCode,headers:{'Content-Type':'application/json','Cache-Control':'no-store'},body:JSON.stringify(body)});

// The phone cannot supply a playback URL or mark an arbitrary video ready.
// Claim each lookup before calling Stream, even if many viewers refresh at once.
export async function checkReady(db,stream,row){
  if(row.status!=='uploading'||Date.parse(row.next_check_at)>Date.now())return row;
  if(!await db.claimCheck(row,new Date(Date.now()+30000).toISOString()))return row;
  const result=await stream.recordingStatus(row.uid);
  if(!result&&Date.now()-Date.parse(row.created_at)<86400000)return row;
  const patch={...(result||{status:'failed'}),upload_ciphertext:null};
  await db.saveRecording(row.session_id,patch);
  return {...row,...patch};
}

export function createHandler(resolve=dependencies){
  return async event=>{
    try{
      if(!['GET','POST'].includes(event.httpMethod))return reply(405,{error:'Chỉ hỗ trợ GET và POST.'});
      const {repository:db,stream,box}=resolve();
      if(event.httpMethod==='GET'){
        const {event_id,tournament_id,session_id,match_id}=event.queryStringParameters||{};
        if(!validUUID(event_id)||!validUUID(tournament_id))throw new VideoError(400,'Thiếu thông tin giải.');
        // Timelines are only fetched when opening one published replay, never
        // as part of the periodic list refresh.
        if(session_id!==undefined){
          if(!validUUID(session_id)||!validUUID(match_id))throw new VideoError(400,'Thiếu thông tin bản ghi.');
          const video=await db.recording(session_id);
          if(video?.status!=='ready'||video.session_id!==session_id||video.tournament_id!==tournament_id||
            video.event_id!==event_id||video.match_id!==match_id||!/^[a-f0-9]{32}$/.test(video.uid))
            throw new VideoError(404,'Không tìm thấy bản ghi.');
          await requireVideoSessionMatch(db,video);
          const track=await db.scoreTrack(session_id);
          if(!track)return reply(200,{track:null});
          const {match_code,court_number,team_a,team_b,frames}=track;
          return reply(200,{track:{match_code,court_number,team_a,team_b,frames}});
        }
        const rows=await db.recordings(tournament_id,event_id);
        const recordings=await Promise.all(rows.map(async row=>{
          try{
            const video=await checkReady(db,stream,row);
            if(video.status!=='ready'||!/^[a-f0-9]{32}$/.test(video.uid))return null;
            return {session_id:video.session_id,match_id:video.match_id,created_at:video.created_at,
              url:cloudflareURL(video.player_origin+'/'+video.uid+'/iframe',{suffix:'/iframe'})};
          }catch{return null;}
        }));
        return reply(200,{recordings:recordings.filter(Boolean)});
      }
      const raw=event.isBase64Encoded?Buffer.from(event.body||'','base64').toString('utf8'):event.body||'';
      if(Buffer.byteLength(raw)>2048)throw new VideoError(413,'Yêu cầu quá lớn.');
      let data;
      try{data=JSON.parse(raw);}catch{throw new VideoError(400,'Thông tin không hợp lệ.');}
      const {session_id,token,bytes}=data||{};
      if(!validUUID(session_id)||!Number.isSafeInteger(bytes)||bytes<=0||bytes>5*1024**3)throw new VideoError(400,'Kích thước bản ghi không hợp lệ.');
      const row=await db.get(session_id);
      if(!row||!matchesToken(token,row.invite_hash)||!row.recording||!row.last_media_at)throw new VideoError(403,'Phiên không hỗ trợ lưu bản ghi.');
      if(row.status!=='ended'||!(Date.parse(row.ended_at)>Date.now()-6*3600000))throw new VideoError(409,'Chỉ lưu trong 6 giờ sau khi dừng LIVE.');
      await db.rate('video-replay:'+row.id,10);
      await db.authorizePublisher(row);
      await requireVideoSessionMatch(db,row);
      const existing=await db.recording(session_id);
      if(existing){
        if(existing.status==='ready')return reply(200,{ready:true});
        if(existing.status!=='uploading'||existing.bytes!==bytes)throw new VideoError(409,'Bản ghi đang xử lý hoặc đã thay đổi.');
        return reply(200,{url:box.open(existing.upload_ciphertext)});
      }
      const seconds=Math.min(14520,Math.max(60,Math.ceil((Date.parse(row.ended_at)-Date.parse(row.created_at))/1000)+30));
      if(!Number.isFinite(seconds)||bytes>seconds*1500000)throw new VideoError(400,'Bản ghi quá lớn so với thời lượng LIVE.');
      await db.reserve({session_id,bytes,tournament_id:row.tournament_id,event_id:row.event_id,match_id:row.match_id});
      try{
        const {uid,url}=await stream.createUpload(row,bytes,seconds);
        await db.saveRecording(session_id,{uid,status:'uploading',upload_ciphertext:box.seal(url),
          next_check_at:new Date(Date.now()+15000).toISOString()});
        return reply(201,{url});
      }catch(error){await db.releaseReservation(session_id);throw error;}
    }catch(error){
      return error instanceof VideoError?reply(error.status,{error:error.message}):reply(503,{error:'Dịch vụ lưu video đang gián đoạn.'});
    }
  };
}
export const handler=createHandler();

