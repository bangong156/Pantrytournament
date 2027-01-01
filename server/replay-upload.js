import {VideoError,validUUID,matchesToken} from './video-security.js';
import {requireVideoSessionMatch} from './video-match.js';

const hour=3600000;
const uidOK=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
const fail=(status,message)=>{throw new VideoError(status,message);};

// Stream checks the media timeline, which can differ from the session clock.
// Keep the byte check tied to wall time. A retry gets extra time, not extra bytes.
export function replayLimits(row,replacement=false){
  const elapsed=Math.ceil((Date.parse(row.ended_at)-Date.parse(row.created_at))/1000);
  if(!Number.isFinite(elapsed)||elapsed<0)fail(409,'Thời gian của phiên chưa hợp lệ.');
  const seconds=replacement?Math.max(1800,elapsed*3+600):Math.max(300,Math.ceil(elapsed*1.5)+120);
  return {seconds:Math.min(14520,seconds),bytes:Math.min(5*1024**3,Math.min(14520,Math.max(60,elapsed+30))*1500000)};
}

export function staleClaim(row){
  return row.status==='reserved'&&Date.parse(row.attempt_started_at||row.created_at)<Date.now()-120000;
}

export async function requestReplay({repository:db,stream,box},data,bearer,checkReady){
  const {session_id,token,bytes,action,tournament_id:tid,event_id:eid}=data||{};
  if(![undefined,'status','retry','issues','repair'].includes(action))fail(400,'Yêu cầu không hợp lệ.');
  const admin=action==='repair',inspect=action==='status';
  let operator;
  if(admin||action==='issues'){
    if(!bearer)fail(401,'Vui lòng đăng nhập lại.');
    if(!validUUID(tid)||!validUUID(eid))fail(400,'Thiếu thông tin giải.');
    operator=await db.staff(bearer,null,tid,{adminOnly:admin});
    await db.rate('replay-desk:'+operator,30);
    if(!admin){
      const issues=await db.replayAlerts(tid,eid);
      return {issues:issues.map(r=>({...r,stale:staleClaim(r)}))};
    }
    if(!validUUID(data.match_id)||typeof data.tag!=='string'||!/^[a-f0-9]{32}$/.test(data.tag))fail(400,'Thiếu thông tin tệp thay thế.');
  }
  if(!validUUID(session_id))fail(400,'Mã phiên không hợp lệ.');
  if(!inspect&&(!Number.isSafeInteger(bytes)||bytes<=0||bytes>5*1024**3))fail(400,'Kích thước bản ghi không hợp lệ.');
  const row=await db.get(session_id);
  if(!row||row.id!==session_id||!row.recording||!row.last_media_at||
    (admin?(row.tournament_id!==tid||row.event_id!==eid||row.match_id!==data.match_id):!matchesToken(token,row.invite_hash)))
    fail(403,'Phiên không hỗ trợ lưu bản ghi.');
  if(inspect&&row.status!=='ended')return {state:'ending'};
  if(row.status!=='ended')fail(409,'Chờ phiên LIVE kết thúc.');
  if(!admin&&!inspect&&!(Date.parse(row.ended_at)>Date.now()-6*hour))
    fail(409,'Đã hết hạn tải tự động. Lưu tệp để quản trị viên nạp lại.');
  await db.rate((inspect?'video-status:':'video-replay:')+row.id,10);
  if(!admin&&!inspect)await db.authorizePublisher(row);
  const match=await requireVideoSessionMatch(db,row);
  const old=await db.recording(session_id);
  if(old&&(old.session_id!==session_id||old.tournament_id!==row.tournament_id||
      old.event_id!==row.event_id||old.match_id!==row.match_id))fail(409,'Bản ghi không khớp trận đấu.');
  if(inspect){
    if(!old)return {state:'missing'};
    const current=await checkReady(db,stream,old);
    // A manual replacement is not a receipt for the original phone file.
    const own=!current.repaired_by&&current.bytes===bytes;
    return {state:current.status,ready:own&&current.status==='ready'&&uidOK(current.uid)&&!!current.player_origin,
      manual:!!current.repaired_by,code:current.failure_code||null,
      retryable:own&&current.status==='failed'&&!current.prior_uids?.length&&Date.parse(row.ended_at)>Date.now()-6*hour};
  }
  if(admin&&(match.status!=='completed'||!old))fail(409,'Chỉ nạp lại bản ghi lỗi của trận đã kết thúc.');
  if(old?.status==='ready'){
    if(admin||old.repaired_by||bytes!==old.bytes)fail(409,'Trận đã có bản xem lại. Tệp trên máy được giữ nguyên.');
    if(!uidOK(old.uid)||!old.player_origin)fail(409,'Chưa xác nhận được video.');
    return {ready:true};
  }
  if(old?.archived_at)fail(409,'Bản ghi đã được sao lưu.');
  if(old?.status==='uploading'){
    const same=admin?old.repaired_by===operator&&old.repair_tag===data.tag:!old.repaired_by;
    if(!same||old.bytes!==bytes||!old.upload_ciphertext)fail(409,'Bản ghi đang được xử lý từ lần tải khác.');
    return {url:box.open(old.upload_ciphertext)};
  }
  if(old){
    if(old.status!=='failed'&&!staleClaim(old))fail(409,'Hệ thống đang chuẩn bị tải video.');
    if(!admin&&(action!=='retry'||old.repaired_by||old.prior_uids?.length||old.bytes!==bytes))
      fail(409,'Video chưa xử lý được. Hãy lưu về máy và chuyển cho quản trị viên.');
  }else if(action==='retry')fail(409,'Không tìm thấy lần tải trước.');
  const limits=replayLimits(row,!!old);
  if(bytes>limits.bytes)fail(400,'Bản ghi quá lớn so với thời lượng LIVE.');
  // Lock the failed generation before allocating a new Stream upload. Keep the
  // old UID until a replacement exists. A delayed response cannot update a new UID.
  const now=new Date().toISOString();
  let claim;
  if(old){
    claim=await db.changeRecording(old,{status:'reserved',attempt_started_at:now});
    if(!claim)fail(409,'Lần tải khác đã bắt đầu.');
  }else{
    await db.reserve({session_id,bytes,tournament_id:row.tournament_id,event_id:row.event_id,
      match_id:row.match_id,attempt_started_at:now});
    claim={session_id,status:'reserved',attempt_started_at:now};
  }
  try{
    const {uid,url}=await stream.createUpload(row,bytes,limits.seconds);
    if(!uidOK(uid)||uid===old?.uid)fail(502,'Cloudflare chưa cấp mã video mới.');
    const updated=await db.changeRecording(claim,{uid,bytes,status:'uploading',upload_ciphertext:box.seal(url),
      next_check_at:new Date(Date.now()+15000).toISOString(),player_origin:null,failure_code:null,
      archive_retry_at:now,archive_status:null,repaired_by:operator||null,repair_tag:admin?data.tag:null,
      prior_uids:old?.uid?[...(old.prior_uids||[]),old.uid]:old?.prior_uids||[]});
    if(!updated)fail(409,'Phiên tải lên đã thay đổi.');
    return {url,created:true};
  }catch(error){
    if(old)await db.changeRecording(claim,{status:'failed',failure_code:old.failure_code||'UPLOAD_ERROR'});
    else await db.releaseReservation(session_id,now);
    throw error;
  }
}
