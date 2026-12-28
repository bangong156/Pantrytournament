import {provisionVideo} from '../../server/video-provision.js';
import {videoRepository} from '../../server/video-repository.js';
import {cloudflareStream} from '../../server/cloudflare-stream.js';
import {requireVideoMatch,requireOpenMatch} from '../../server/video-match.js';
import {VideoError,secretBox,validUUID} from '../../server/video-security.js';

export function dependencies(){
  const env=process.env;
  const invalid=name=>{console.error(name);throw new VideoError(503,'LIVE chưa được cấu hình.');};
  if(!env.SUPABASE_URL)invalid('SUPABASE_URL');
  if(!env.SUPABASE_SERVICE_ROLE_KEY)invalid('SUPABASE_SERVICE_ROLE_KEY');
  return {
    repository:videoRepository({url:env.SUPABASE_URL,key:env.SUPABASE_SERVICE_ROLE_KEY}),
    stream:(()=>{
      if(!/^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID||''))invalid('CLOUDFLARE_ACCOUNT_ID');
      if(!env.CLOUDFLARE_API_TOKEN)invalid('CLOUDFLARE_API_TOKEN');
      return cloudflareStream({accountId:env.CLOUDFLARE_ACCOUNT_ID,apiToken:env.CLOUDFLARE_API_TOKEN});
    })(),
    box:(()=>{
      if(Buffer.from(env.VIDEO_ENCRYPTION_KEY||'','base64').length!==32)invalid('VIDEO_ENCRYPTION_KEY');
      return secretBox(env.VIDEO_ENCRYPTION_KEY);
    })()
  };
}

export function createHandler(getDependencies=dependencies){
  return async event=>{
    let operation;
    const logFailure=(operation,error)=>{
      const details={operation};
      if(Number.isInteger(error?.status)&&error.status>=100&&error.status<=599)details.status=error.status;
      if(operation==='Cloudflare'&&Number.isSafeInteger(error?.cloudflareCode))details.cloudflare_code=error.cloudflareCode;
      console.error(details);
    };
    const reply=(statusCode,body)=>({statusCode,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...(statusCode===405?{Allow:'POST'}:{})},body:JSON.stringify(body)});
    try{
      if(event.httpMethod!=='POST')return reply(405,{error:'Chỉ hỗ trợ POST.'});
      const authorization=event.headers?.authorization||event.headers?.Authorization||'';
      const token=/^Bearer (\S+)$/i.exec(authorization)?.[1];
      if(!token){operation='authentication';throw new VideoError(401,'Vui lòng đăng nhập lại.');}
      const body=event.isBase64Encoded?Buffer.from(event.body||'','base64').toString('utf8'):event.body||'';
      if(Buffer.byteLength(body)>4096)throw new VideoError(413,'Yêu cầu quá lớn.');
      let payload;
      try{payload=JSON.parse(body);}catch{throw new VideoError(400,'Yêu cầu không hợp lệ.');}
      const {repository,stream,box}=getDependencies();
      operation='authentication';
      const userId=await repository.staff(token,payload?.match_id);
      operation='database';
      await repository.rate(`video-create:${userId}`,20);
      const match=await requireVideoMatch(repository,payload?.match_id);
      requireOpenMatch(match);
      const camera=payload.device_id;
      if(camera!==undefined){
        if(!validUUID(camera)||match.tournament_id!==payload.tournament_id||match.event_id!==payload.event_id)
          throw new VideoError(409,'Kiểm tra lại giải và nội dung trước khi gán máy.');
        const device=await repository.device(camera);
        if(device?.court_number)throw new VideoError(409,'Máy đã cố định theo sân. Chuyển sang thủ công trước khi gán trận.');
        if(!device||device.tournament_id!==match.tournament_id||!device.armed||
          !(Date.parse(device.last_seen_at)>Date.now()-25000)||!(Date.parse(device.expires_at)>Date.now()))
          throw new VideoError(409,'Máy không còn sẵn sàng. Hãy kiểm tra kết nối camera.');
      }
      const previous=await repository.activeMatch(match.id);
      if(previous){
        const expiry=previous.status==='ready'?previous.invite_expires_at:
          ['connecting','live'].includes(previous.status)?previous.lease_expires_at:previous.cleanup_after;
        if(!(Date.parse(expiry)<=Date.now()||Date.parse(previous.hard_expires_at)<=Date.now())){
          throw new VideoError(409,'Trận này đã có phiên LIVE. Hãy kết thúc phiên cũ trước.');
        }
        // Claim the exact version before deleting its input: a concurrent
        // heartbeat or startup must never lose its renewed session.
        const stopping=await repository.cas(previous,{status:'stopping',cleanup_after:new Date().toISOString()});
        if(!stopping)throw new VideoError(409,'Phiên LIVE đã thay đổi. Vui lòng thử lại.');
        if(stopping.input_uid){operation='Cloudflare';await stream.remove(stopping.input_uid);}
        operation='database';
        // Retain the unique slot if provider deletion or finalization fails.
        if(!await repository.cas(stopping,{status:'ended',ended_at:new Date().toISOString(),credentials_ciphertext:null,playback_url:null})){
          throw new VideoError(409,'Phiên LIVE đã thay đổi. Vui lòng thử lại.');
        }
      }
      const {ready,invite}=await provisionVideo({repository,stream,box},match,userId,camera,{
        stage:value=>{operation=value;},logFailure
      });
      if(camera)return reply(201,{session_id:ready.id,status:ready.status});
      return reply(201,{session_id:ready.id,status:ready.status,invite_token:invite,invite_expires_at:ready.invite_expires_at,
        broadcaster_url:`/?broadcaster=1#session=${ready.id}&token=${invite}`});
    }catch(error){
      if(operation)logFailure(operation,error);
      return reply(error instanceof VideoError?error.status:503,{error:error instanceof VideoError?error.message:'Không thể tạo phiên LIVE. Vui lòng thử lại.'});
    }
  };
}

export const handler=createHandler();
