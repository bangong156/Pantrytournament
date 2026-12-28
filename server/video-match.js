import {VideoError,validUUID} from './video-security.js';

// Resolve ownership from the current match, never from client-supplied IDs.
export async function requireVideoMatch(repository,matchId){
  if(!validUUID(matchId))throw new VideoError(400,'Mã trận đấu không hợp lệ.');
  const match=await repository.match(matchId);
  if(!match)throw new VideoError(404,'Trận đấu không còn tồn tại.');
  if(!validUUID(match.event_id)||!validUUID(match.tournament_id)){
    throw new VideoError(409,'Trận đấu chưa có thông tin giải đấu hợp lệ.');
  }
  return match;
}

// Sessions retain cleanup state after deletion or regrouping, but must no
// longer authorize publishing or viewing a match whose ownership changed.
export async function requireVideoSessionMatch(repository,session){
  const match=await requireVideoMatch(repository,session.match_id);
  if(match.event_id!==session.event_id||match.tournament_id!==session.tournament_id){
    throw new VideoError(409,'Trận đấu đã đổi nội dung hoặc giải đấu. Hãy tạo phiên LIVE mới.');
  }
  return match;
}

export function requireOpenMatch(match){
  if(match.status && (!['playing','scheduled'].includes(match.status)||!match.team1_id||!match.team2_id||match.team1_id===match.team2_id)){
    throw new VideoError(409,'Chỉ phát trận chưa kết thúc và đã có đủ hai đội.');
  }
}

// Use the official final whistle even when a phone's clock is inaccurate.
export function finalDeadline(match,now=Date.now()){
  if(match.status!=='completed')return null;
  const completed=Date.parse(match.completed_at);
  return (Number.isFinite(completed)?Math.min(now,completed):now)+5000;
}

// Historical sessions can still upload after the court changes. Only enforce
// this during provisioning, publishing and lease renewal.
export function requireAutoCourt(row,match){
  if(row.auto_court!=null && (match.court_number!==row.auto_court ||
      (match.started_at??null)!==(row.auto_started_at??null) ||
      !['playing','completed'].includes(match.status))){
    throw new VideoError(409,'Trận đã đổi sân, bị hủy hoặc bắt đầu lại.');
  }
}

export async function stopSession({repository,stream},row,manual=false){
  if(row.status==='ended')return;
  if(['creating','publishing'].includes(row.status)&&Date.parse(row.cleanup_after)>Date.now())
    throw new VideoError(409,'Máy đang kết nối. Thử dừng lại sau vài giây.');
  const stopping=await repository.cas(row,{status:'stopping',...(manual&&row.auto_court?{manual_stop:true}:{}),cleanup_after:new Date().toISOString()});
  if(!stopping)throw new VideoError(409,'Phiên LIVE vừa thay đổi. Vui lòng thử lại.');
  if(stopping.input_uid)await stream.remove(stopping.input_uid);
  if(!await repository.cas(stopping,{status:'ended',ended_at:new Date().toISOString(),credentials_ciphertext:null,playback_url:null}))
    throw new VideoError(409,'Vui lòng thử kết thúc LIVE lại.');
}
