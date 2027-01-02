import {requestReplay} from '../../server/replay-upload.js';
import {dependencies} from './video-create.js';
import {VideoError,validUUID,cloudflareURL} from '../../server/video-security.js';
import {requireVideoSessionMatch} from '../../server/video-match.js';

const reply=(statusCode,body)=>({statusCode,headers:{'Content-Type':'application/json','Cache-Control':'no-store'},body:JSON.stringify(body)});

// The phone cannot supply a playback URL or mark an arbitrary video ready.
// Claim each lookup before calling Stream, even if many viewers refresh at once.
export async function checkReady(db,stream,row){
  if(row.status!=='uploading'||Date.parse(row.next_check_at)>Date.now())return row;
  if(!await db.claimCheck(row,new Date(Date.now()+30000).toISOString()))return row;
  const result=await stream.recordingStatus(row.uid);
  if(!result&&Date.now()-Date.parse(row.attempt_started_at||row.created_at)<86400000)return row;
  const patch={...(result||{status:'failed',failure_code:'STREAM_TIMEOUT'}),upload_ciphertext:null};
  if(patch.status==='failed')patch.archive_status='failed';
  const saved=await db.changeRecording(row,patch);
  return saved||row;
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
            // Playback can be ready before the MP4. The archive job verifies
            // that Stream's downloadable file exists before setting archived_at.
            return {session_id:video.session_id,match_id:video.match_id,created_at:video.created_at,
              download_ready:!!video.archived_at,
              url:cloudflareURL(video.player_origin+'/'+video.uid+'/iframe',{suffix:'/iframe'})};
          }catch{return null;}
        }));
        return reply(200,{recordings:recordings.filter(Boolean)});
      }
      const raw=event.isBase64Encoded?Buffer.from(event.body||'','base64').toString('utf8'):event.body||'';
      if(Buffer.byteLength(raw)>2048)throw new VideoError(413,'Yêu cầu quá lớn.');
      let data;
      try{data=JSON.parse(raw);}catch{throw new VideoError(400,'Thông tin không hợp lệ.');}
      const bearer=/^Bearer (\S+)$/i.exec(event.headers?.authorization||event.headers?.Authorization||'')?.[1];
      const {created,...body}=await requestReplay({repository:db,stream,box},data,bearer,checkReady);
      return reply(created?201:200,body);
    }catch(error){
      return error instanceof VideoError?reply(error.status,{error:error.message}):reply(503,{error:'Dịch vụ lưu video đang gián đoạn.'});
    }
  };
}
export const handler=createHandler();

