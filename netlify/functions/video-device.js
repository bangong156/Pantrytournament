import {randomInt,randomUUID} from 'node:crypto';
import {dependencies} from './video-create.js';
import {VideoError,capability,digest,validUUID} from '../../server/video-security.js';
import {requireVideoSessionMatch,requireOpenMatch,requireAutoCourt,stopSession} from '../../server/video-match.js';
import {provisionVideo} from '../../server/video-provision.js';

const current=room=>room&&Date.parse(room.expires_at)>Date.now();
const reply=(statusCode,body)=>({statusCode,headers:{'Content-Type':'application/json','Cache-Control':'no-store'},body:JSON.stringify(body)});
const invalid=()=>{throw new VideoError(400,'Yêu cầu camera không hợp lệ.');};

export function createHandler(resolve=dependencies){
  return async event=>{
    try{
      if(event.httpMethod!=='POST')return reply(405,{error:'Chỉ hỗ trợ POST.'});
      const raw=event.isBase64Encoded?Buffer.from(event.body||'','base64').toString('utf8'):event.body||'';
      if(Buffer.byteLength(raw)>4096)invalid();
      let body;
      try{body=JSON.parse(raw);}catch{invalid();}
      const {action,tournament_id:tid,device_id:id}=body||{};
      const {repository:db,stream,box}=resolve();
      if(action==='rooms')return reply(200,{rooms:await db.rooms()});
      if(action==='join'){
        if(!validUUID(tid)||!Number.isInteger(body.slot)||body.slot<1||body.slot>10||typeof body.code!=='string'||!/^\d{8}$/.test(body.code))invalid();
        await db.rate('video-join:'+tid+':'+(event.headers?.['x-nf-client-connection-ip']||'shared'),24);
        await db.rate('video-room:'+tid,80);
        const room=await db.room(tid);
        if(!current(room)||room.code_hash!==digest(tid+':'+body.code))throw new VideoError(403,'Mã kết nối sai hoặc đã hết hạn.');
        const token=capability(),device_id=randomUUID();
        await db.pair({id:device_id,tournament_id:tid,slot:body.slot,token_hash:digest(token),recording:body.recording===true,
          expires_at:new Date(Date.now()+16*3600000).toISOString()});
        return reply(201,{device_id,token});
      }
      if(['poll','leave'].includes(action)){
        if(!validUUID(id)||typeof body.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(body.token))invalid();
        const device=await db.pulse(id,digest(body.token),action==='poll'&&body.armed===true);
        if(!device)throw new VideoError(403,'Máy đã ngắt kết nối. Vui lòng ghép lại.');
        if(action==='leave'){
          if(!await db.unpair(id,device.tournament_id))throw new VideoError(409,'Cần dừng phiên LIVE trước khi rời giải.');
          return reply(200,{disconnected:true});
        }
        const standby=(extra={})=>reply(200,{court:device.court_number??null,assignment:null,...extra});
        if(!device.armed)return standby();
        let row=await db.assignment(id);
        if(!row&&device.court_number){
          // The phone does not get to choose a court, match or operator.
          const target=await db.autoTarget(id);
          if(!target||target.device_id!==id||target.tournament_id!==device.tournament_id||
              target.bound_by!==device.bound_by||target.court_number!==device.court_number||
              target.status!=='playing'||!validUUID(target.id)||!validUUID(target.event_id))return standby();
          if(target.paused)return standby({paused:true});
          requireOpenMatch(target);
          try{
            await db.authorizePublisher({created_by:device.bound_by,tournament_id:device.tournament_id});
            await db.rate('video-auto:'+id,5);
            // Expired QR sessions from an earlier round must not occupy a
            // court forever. A concurrent renewal wins via stopSession's CAS.
            const old=await db.activeMatch(target.id);
            if(old){
              if(old.tournament_id!==target.tournament_id||old.event_id!==target.event_id||
                (Date.parse(old.cleanup_after)>Date.now()&&Date.parse(old.hard_expires_at)>Date.now()))
                return standby({busy:true});
              await stopSession({repository:db,stream},old);
            }
            const created=await provisionVideo({repository:db,stream,box},target,device.bound_by,id,{automatic:true});
            row=created.ready;
          }catch(error){
            if(error.status===409)return standby({busy:true});
            if(error.status===403)return standby({blocked:true});
            throw error;
          }
        }
        if(!row||row.tournament_id!==device.tournament_id||row.device_id!==id)return standby();
        if(Date.parse(row.cleanup_after)<=Date.now()||Date.parse(row.hard_expires_at)<=Date.now()){
          await stopSession({repository:db,stream},row);
          return standby();
        }
        if(row.status!=='ready')return standby({busy:true});
        let match;
        try{
          match=await requireVideoSessionMatch(db,row);
          requireOpenMatch(match);
          requireAutoCourt(row,match);
        }catch(error){
          if(![400,404,409].includes(error.status))throw error;
          await stopSession({repository:db,stream},row);
          return standby();
        }
        const {invite}=box.open(row.credentials_ciphertext);
        return standby({assignment:{session_id:row.id,token:invite,match_code:match.match_code,court:match.court_number}});
      }
      if(!validUUID(tid)||!['board','code','unpair','stop','bind'].includes(action))invalid();
      const bearer=/^Bearer (\S+)$/i.exec(event.headers?.authorization||event.headers?.Authorization||'')?.[1];
      if(!bearer)throw new VideoError(401,'Vui lòng đăng nhập lại.');
      const user=await db.staff(bearer,null,tid);
      await db.rate('video-operator:'+user,90);
      if(action==='board'){
        const [room,board]=await Promise.all([db.room(tid),db.board(tid)]);
        return reply(200,{...board,now:Date.now(),room:current(room)?{code:box.open(room.code_ciphertext),expires_at:room.expires_at}:null});
      }
      if(action==='code'){
        const code=String(randomInt(10000000,100000000)),expires_at=new Date(Date.now()+12*3600000).toISOString();
        await db.setRoom({tournament_id:tid,code_hash:digest(tid+':'+code),code_ciphertext:box.seal(code),expires_at});
        return reply(200,{code,expires_at});
      }
      if(action==='stop'){
        if(!validUUID(body.session_id))invalid();
        const row=await db.get(body.session_id);
        if(!row||row.tournament_id!==tid)throw new VideoError(404,'Không tìm thấy phiên LIVE trong giải.');
        await stopSession({repository:db,stream},row,true);
        return reply(200,{status:'ended'});
      }
      if(!validUUID(id))invalid();
      if(action==='bind'){
        const court=body.court;
        if(court!==null&&(!Number.isSafeInteger(court)||court<1||court>2147483647))invalid();
        if(!await db.bind(id,tid,court,user))throw new VideoError(409,'Kiểm tra số sân, hạn ghép máy và dừng phiên cũ trước khi đổi sân.');
        return reply(200,{court});
      }
      if(!await db.unpair(id,tid))throw new VideoError(409,'Dừng LIVE trước khi ngắt máy.');
      return reply(200,{disconnected:true});
    }catch(error){
      return error instanceof VideoError?reply(error.status,{error:error.message}):reply(503,{error:'Không thể kết nối dịch vụ camera. Vui lòng thử lại.'});
    }
  };
}
export const handler=createHandler();
