import QRCode from 'qrcode';
import './video.css';
import {recordMatch,restoreRecordings} from './video-recorder.js';

export async function post(endpoint,body,token,signal){
  const response=await fetch(`/.netlify/functions/${endpoint}`,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body),signal:signal||AbortSignal.timeout(25000)});
  let result;try{result=await response.json();}catch{throw new Error('Dịch vụ LIVE chưa sẵn sàng.');}
  if(!response.ok)throw Object.assign(new Error(result.error||'Không thể kết nối LIVE.'),{status:response.status});
  return result;
}

// Preserve a newly created invitation when the operator closes/reopens the QR.
const invitations=new Map();
export async function showBroadcasterQR(supabase,matchId){
  const host=document.querySelector('#modal');
  host.innerHTML='<div class="overlay"><section class="modal video-qr" role="dialog" aria-modal="true" aria-label="Bật LIVE"><div class="modalhead"><h2>Bật LIVE</h2><button class="x" aria-label="Đóng">×</button></div><p role="status">Đang tạo QR…</p><canvas hidden></canvas><a hidden target="_blank" rel="noopener noreferrer">Mở trang phát trên thiết bị này</a></section></div>';
  const panel=host.querySelector('.video-qr'),message=panel.querySelector('p');
  panel.querySelector('.x').onclick=()=>host.replaceChildren();
  try{
    let result=invitations.get(matchId);
    if(!result||Date.parse(result.invite_expires_at)<=Date.now()){
      const {data:{session}}=await supabase.auth.getSession();
      if(!session)throw new Error('Vui lòng đăng nhập lại.');
      result=await post('video-create',{match_id:matchId},session.access_token);
      invitations.set(matchId,result);
    }
    const url=new URL(result.broadcaster_url,location.origin);
    if(url.origin!==location.origin)throw new Error('Liên kết LIVE không hợp lệ.');
    const canvas=panel.querySelector('canvas');
    await QRCode.toCanvas(canvas,url.href,{width:280,margin:2});
    canvas.hidden=false;
    const link=panel.querySelector('a');link.href=url.href;link.hidden=false;
    message.textContent=`Quét QR bằng điện thoại quay trận. Chỉ gửi cho người phát LIVE. QR có hiệu lực đến ${new Date(result.invite_expires_at).toLocaleTimeString('vi-VN')}.`;
    const cancel=document.createElement('button');cancel.className='secondary';cancel.textContent='Hủy phiên / tạo QR mới';panel.append(cancel);
    cancel.onclick=async()=>{
      cancel.disabled=true;
      try{await post('video-broadcast',{action:'stop',session_id:result.session_id,token:result.invite_token});invitations.delete(matchId);host.replaceChildren();}
      catch(error){message.textContent=error.message;cancel.disabled=false;}
    };
  }catch(error){message.textContent=error.message;}
}

export async function cameraFeed(){
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)
    throw new Error('Mở bằng Safari hoặc Chrome qua HTTPS để dùng camera và micro.');
  try{
    return await navigator.mediaDevices.getUserMedia({
      video:{facingMode:{ideal:'environment'},aspectRatio:{ideal:16/9},width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}},
      audio:true
    });
  }catch(error){
    throw new Error(error.name==='NotAllowedError'?'Hãy cấp quyền camera và micro trong trình duyệt.':'Không mở được camera. Đóng ứng dụng đang dùng camera rồi thử lại.');
  }
}

export function keepAwake(){
  let lock,released=false;
  const acquire=async()=>{
    if(!navigator.wakeLock||document.hidden||released||lock&&!lock.released)return;
    try{lock=await navigator.wakeLock.request('screen');if(released)await lock.release();}catch{}
  };
  acquire();
  window.addEventListener('pageshow',acquire);
  globalThis.document?.addEventListener('visibilitychange',acquire);
  return ()=>{
    released=true;lock?.release().catch(()=>{});
    window.removeEventListener('pageshow',acquire);
    document.removeEventListener('visibilitychange',acquire);
  };
}

// One publisher per assignment. A connected transport is not LIVE until the
// server acknowledges the lease. Stops and late responses belong to this peer only.
export function publisher({media,session,recording,clips,message,score=()=>{},done}){
  const {session_id,token}=session;
  const request=action=>({action,session_id,token});
  const peer=new RTCPeerConnection({bundlePolicy:'max-bundle'});
  let expiry,interval,deadline,disconnect,watchdog,pending,stopRecording,stopped=false,started=false;
  const stop=async(reason='',leaving=false,manual=false)=>{
    if(stopped)return;
    stopped=true;
    clearTimeout(expiry);clearInterval(interval);clearTimeout(deadline);clearTimeout(disconnect);clearTimeout(watchdog);
    pending?.abort();stopRecording?.();peer.onconnectionstatechange=null;peer.close();
    if(leaving){
      fetch('/.netlify/functions/video-broadcast',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request('stop')),keepalive:true}).catch(()=>{});
      return;
    }
    message('Đang dừng LIVE…');
    let failure;
    for(let n=0;n<3;n++){
      try{await post('video-broadcast',{...request('stop'),manual});failure=null;break;}
      catch(error){
        failure=error;
        if([400,403,404,410].includes(error.status))break;
        await new Promise(resolve=>setTimeout(resolve,800*(n+1)));
      }
    }
    done(reason,failure);
  };
  const renew=async()=>{
    if(stopped||peer.connectionState!=='connected'||pending)return;
    const controller=new AbortController();pending=controller;
    const timeout=setTimeout(()=>controller.abort(),9000);
    try{
      const ack=await post('video-broadcast',request('heartbeat'),null,controller.signal);
      if(stopped||peer.connectionState!=='connected')return;
      if(ack.status==='ended'||ack.stop_after_ms===0)return stop('Trận đã kết thúc.');
      clearTimeout(watchdog);
      watchdog=setTimeout(()=>stop('Máy chủ không còn xác nhận kết nối.'),59000);
      if(!started){
        started=true;
        if(recording)stopRecording=recordMatch(media,{session_id,token},clips,post);
      }
      score(ack);
      if(Number.isFinite(ack.stop_after_ms)){
        if(!deadline)deadline=setTimeout(()=>stop('Trận đã kết thúc.'),Math.max(0,Math.min(5000,ack.stop_after_ms)));
        message('Đã chốt tỉ số · Sắp dừng LIVE');
      }else{
        clearTimeout(deadline);deadline=null;message('● Đang LIVE');
      }
    }catch(error){
      if(stopped)return;
      if([400,403,404,409,410].includes(error.status))return stop(error.status===410?'Đã kết thúc LIVE.':error.message);
      message('Không gửi được tín hiệu LIVE. Đang thử lại…');
    }finally{clearTimeout(timeout);if(controller===pending)pending=null;}
  };
  const start=async()=>{
    try{
      message('Đang kết nối LIVE…');
      media.getTracks().forEach(track=>peer.addTransceiver(track,{direction:'sendonly',streams:[media]}));
      peer.onconnectionstatechange=()=>{
        if(stopped)return;
        if(peer.connectionState==='connected'){clearTimeout(disconnect);renew();}
        if(peer.connectionState==='disconnected'){
          message('Mạng gián đoạn. Đang chờ kết nối lại…');
          clearTimeout(disconnect);disconnect=setTimeout(()=>stop('Đã mất kết nối.'),25000);
        }
        if(peer.connectionState==='failed')stop('Mất kết nối LIVE.');
      };
      // Cloudflare WHIP accepts the initial offer without waiting for local ICE gathering.
      const offer=await peer.createOffer();
      await peer.setLocalDescription(offer);
      if(stopped)return;
      const result=await post('video-broadcast',{...request('start'),recording,sdp:offer.sdp});
      if(stopped)return;
      await peer.setRemoteDescription({type:'answer',sdp:result.sdp});
      if(stopped)return;
      interval=setInterval(renew,3000);
      if(!started)watchdog=setTimeout(()=>stop('Không nhận được tín hiệu LIVE.'),40000);
      expiry=setTimeout(()=>stop('Phiên đã hết hạn.'),Math.max(0,Date.parse(result.hard_expires_at)-Date.now()));
      renew();
    }catch(error){await stop(error.message);}
  };
  return {start,stop};
}

export function renderBroadcaster(app){
  const params=new URLSearchParams(location.hash.slice(1));
  const session_id=params.get('session'),token=params.get('token');
  app.innerHTML=`<main class="broadcaster">
    <section class="broadcast-rotation" hidden role="status"><div class="broadcast-rotation-icon">📱 ↻</div><h2>Xoay ngang điện thoại</h2><p>Đặt máy nằm ngang để quay trọn sân.</p></section>
    <small>THE PANTRY · LIVE</small><h1>Phát trực tiếp trận đấu</h1>
    <p>Đặt điện thoại nằm ngang, hướng camera về sân. Giữ trang này mở khi phát và tải video.</p>
    <video autoplay muted playsinline aria-label="Xem trước camera"></video>
    <div class="broadcast-actions">
    <label class="cam-opt"><input type="checkbox" id="recordMatch"> Ghi hình và đăng video xem lại công khai</label>
    <button id="camera">Cho phép camera & micro</button>
    <button id="broadcast" disabled>Bắt đầu LIVE</button><button id="stopBroadcast" class="secondary" disabled>Dừng LIVE</button>
    </div><p id="broadcastMessage" role="status"></p><div class="cam-clips"></div></main>`;
  const get=key=>app.querySelector(key);
  const video=get('video'),camera=get('#camera'),start=get('#broadcast'),stop=get('#stopBroadcast'),status=get('#broadcastMessage'),record=get('#recordMatch');
  const rotation=get('.broadcast-rotation');
  if(get('.cam-clips'))restoreRecordings(get('.cam-clips'),post);
  const portrait=window.matchMedia?.('(pointer: coarse) and (orientation: portrait)');
  let media,live,releaseLock,attempted=false;
  const message=text=>status.textContent=text;
  const orient=()=>{
    if(rotation){
      rotation.hidden=!portrait?.matches;
      rotation.classList.toggle('broadcast-rotation-live',!!live);
    }
    start.disabled=!media||attempted||!!portrait?.matches;
  };
  portrait?.addEventListener('change',orient);orient();
  const release=()=>{
    media?.getTracks().forEach(t=>t.stop());media=null;video.srcObject=null;
    releaseLock?.();releaseLock=null;orient();
  };
  if(!/^[0-9a-f-]{36}$/i.test(session_id||'')||!/^[A-Za-z0-9_-]{43}$/.test(token||'')){
    camera.disabled=true;message('Liên kết không hợp lệ. Hãy quét lại QR.');return;
  }
  camera.onclick=async()=>{
    camera.disabled=true;
    try{
      media=await cameraFeed();video.srcObject=media;await video.play();releaseLock=keepAwake();
      stop.disabled=false;orient();message('Camera đã sẵn sàng. Chưa phát LIVE.');
    }catch(error){release();camera.disabled=false;message(error.message);}
  };
  start.onclick=async()=>{
    if(!media||attempted||portrait?.matches)return;
    attempted=true;start.disabled=true;if(record)record.disabled=true;
    live=publisher({media,session:{session_id,token},recording:!!record?.checked,clips:get('.cam-clips'),message,
      done(reason,failure){
        live=null;release();stop.disabled=!failure;
        message(failure?'Đã tắt camera. Bấm Dừng LIVE để thử lại.':(reason||'Đã kết thúc LIVE.')+' Dùng QR mới để phát lại.');
      }});
    orient();await live.start();
  };
  stop.onclick=async()=>{
    stop.disabled=true;
    if(live){const closing=live.stop();release();await closing;return;}
    release();
    if(!attempted){camera.disabled=false;message('Đã tắt camera và micro.');return;}
    try{await post('video-broadcast',{action:'stop',session_id,token});message('Đã dừng LIVE.');}
    catch(error){stop.disabled=false;message(error.message);}
  };
  window.addEventListener('pagehide',()=>{
    portrait?.removeEventListener('change',orient);live?.stop('',true);release();
  },{once:true});
}
