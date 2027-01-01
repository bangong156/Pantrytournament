import {post,cameraFeed,keepAwake,publisher} from './video-ui.js';
import {bindLiveShade} from './live-shade.js';
import './live-camera.css';
import {restoreRecordings} from './video-recorder.js';

const storageKey='pantry.live.device';
const remember=value=>{try{if(value)sessionStorage.setItem(storageKey,JSON.stringify(value));else sessionStorage.removeItem(storageKey);}catch{}};
const slotName=n=>'Máy '+String(n).padStart(2,'0');

export function renderLiveDevice(app){
  document.title='Camera LIVE · The Pantry';
  document.body.classList.add('camera-page');
  app.innerHTML=`<main class="cam-page">
    <div class="cam-brand"><a href="/">THE PANTRY</a><span>CAMERA LIVE</span></div>
    <form class="cam-join">
      <small>THIẾT BỊ PHÁT</small><h1>Kết nối camera</h1>
      <p>Dùng mã từ mục Camera LIVE của ban điều hành giải.</p>
      <label>Giải đấu<select required name="tournament"><option value="">Đang tìm giải…</option></select></label>
      <div class="cam-fields">
        <label>Số máy<select name="slot">${Array.from({length:10},(_,i)=>'<option value="'+(i+1)+'">'+slotName(i+1)+'</option>').join('')}</select></label>
        <label>Mã kết nối<input name="code" inputmode="numeric" autocomplete="off" maxlength="8" required pattern="[0-9]{8}" placeholder="8 chữ số"></label>
      </div>
      <label class="cam-opt"><input name="recording" type="checkbox" checked> Ghi hình và đăng video xem lại công khai</label>
      <p class="cam-hint">Khi được gắn sân và bật camera, máy tự phát hình và âm thanh khi trọng tài bắt đầu trận. Giữ trang mở và không khóa màn hình đến khi tải video xong.</p>
      <button type="submit" disabled>Kết nối máy</button>
      <button type="button" class="cam-plain" data-refresh>Tải lại danh sách</button>
      <p class="cam-error" role="alert"></p>
    </form>
    <section class="cam-stage" hidden>
      <div class="cam-preview"><video muted playsinline autoplay></video><span data-score hidden></span></div>
      <div class="cam-tools">
        <small data-slot></small><h2 data-cup></h2>
        <div data-state role="status"></div><p data-help></p>
        <label class="cam-opt"><input type="checkbox" data-auto-shade checked> Màn hình đen sau 30 giây LIVE</label>
        <button data-arm>Bật camera và cho phép phát</button>
        <button class="cam-danger" data-stop hidden>Dừng LIVE</button>
        <button class="cam-plain" data-leave>Ngắt máy</button>
      </div>
    </section>
    <div class="cam-clips" role="status"></div>
  </main>
  <dialog class="cam-shade" aria-label="Camera đang phát trực tiếp">
    <button type="button"><strong>Đang LIVE</strong><span>Chạm để xem camera</span></button>
  </dialog>`;
  const $=selector=>app.querySelector(selector);
  const form=$('form'),select=form.elements.tournament,submit=$('[type=submit]'),error=$('.cam-error');
  const stage=$('.cam-stage'),video=$('video'),arm=$('[data-arm]'),leave=$('[data-leave]'),stop=$('[data-stop]');
  const help=$('[data-help]'),score=$('[data-score]'),status=$('[data-state]');
  const portrait=matchMedia('(orientation: portrait) and (pointer: coarse)');
  const setLiveShade=bindLiveShade($('.cam-shade'),$('[data-auto-shade]'));
  const say=text=>{
    const live=text==='● Đang LIVE';
    status.textContent=text;status.classList.toggle('is-live',live);
    setLiveShade(live);
  };
  let device,media,session,releaseLock,timer,polling=false,closing=false;
  const list=async()=>{
    submit.disabled=true;error.textContent='';select.replaceChildren(new Option('Đang tìm giải…',''));
    try{
      const {rooms}=await post('video-device',{action:'rooms'});
      select.replaceChildren(...rooms.map(r=>new Option(r.name+(r.date?' · '+r.date.split('-').reverse().join('/'):' '),r.id)));
      if(!rooms.length)select.add(new Option('Chưa có giải mở kết nối',''));
      const preferred=new URLSearchParams(location.search).get('tournament');
      if(rooms.some(r=>r.id===preferred))select.value=preferred;
      submit.disabled=!rooms.length;
    }catch(e){select.replaceChildren(new Option('Chưa tải được giải',''));error.textContent=e.message;}
  };
  const controls=()=>{
    arm.hidden=!!session||!!media;
    leave.disabled=!!session;
    stop.hidden=!session&&!media;
    stop.textContent=session?'Dừng LIVE':'Tắt camera';
    if(!session)help.textContent=portrait.matches?'Xoay ngang điện thoại để quay trọn sân.':
      device?.recording?'Ghi và lưu video công khai · Giữ màn hình mở.':'Chỉ phát trực tiếp · Giữ màn hình mở.';
    else if(portrait.matches)help.textContent='Xoay ngang máy. LIVE vẫn tiếp tục.';
  };
  const release=()=>{
    setLiveShade(false);
    media?.getTracks().forEach(track=>track.stop());media=null;video.srcObject=null;
    releaseLock?.();releaseLock=null;
  };
  const reset=()=>{
    clearTimeout(timer);release();remember(null);device=null;stage.hidden=true;form.hidden=false;
    form.elements.code.value='';list();
  };
  const deviceRequest=action=>({action,device_id:device.device_id,token:device.token,armed:!!media&&!portrait.matches});
  const schedule=(time=3500)=>{clearTimeout(timer);if(device&&!closing&&!session)timer=setTimeout(poll,time);};
  const begin=assignment=>{
    if(session||!media||closing)return;
    const code=assignment.match_code||'Trận đấu';
    help.textContent=code+(assignment.court?' · Sân '+assignment.court:'');
    session=publisher({media,session:assignment,recording:device.recording,clips:$('.cam-clips'),message:say,
      score(ack){
        score.hidden=false;
        score.textContent=(ack.court?'Sân '+ack.court+' · ':'')+(ack.match_code||code)+'  |  '+(ack.score||[]).map(v=>v??0).join(' – ');
      },
      done(reason,failure){
        session=null;score.hidden=true;stop.disabled=false;
        if(failure||!media?.getVideoTracks().some(t=>t.readyState==='live'))release();
        controls();say(failure?'Đã ngắt hình. Nhờ điều hành dừng phiên cũ.':reason||'Đã dừng LIVE.');
        schedule(1000);
      }});
    controls();session.start();
  };
  async function poll(){
    if(!device||closing||session||polling)return;
    const current=device,ready=!!media&&!portrait.matches;
    polling=true;
    try{
      const result=await post('video-device',deviceRequest('poll'),null,AbortSignal.timeout(23000));
      if(current!==device||closing||session)return;
      $('[data-slot]').textContent=slotName(device.slot)+(result.court?' · Sân '+result.court+' · Tự động':' · Thủ công');
      if(ready&&media&&!portrait.matches&&result.assignment)begin(result.assignment);
      else say(!media?'Đã kết nối · Chưa bật camera':portrait.matches?'Chờ xoay ngang máy':
        result.blocked?'Quyền điều hành đã hết. Cần gắn lại sân.':
        result.busy?'Đang đồng bộ phiên cũ…':result.paused?'Đã dừng trận này · Chờ trận kế tiếp':
        result.court?'Sẵn sàng · Chờ trọng tài bắt đầu':'Sẵn sàng · Chờ gán sân hoặc trận');
    }catch(e){
      if(current!==device||closing)return;
      if(e.status===403){reset();error.textContent=e.message;return;}
      say('Kết nối gián đoạn · Đang thử lại');
    }finally{polling=false;if(device&&!closing&&!session)schedule(ready!==(!!media&&!portrait.matches)?50:3500);}
  }
  function connected(pair){
    device=pair;remember(pair);form.hidden=true;stage.hidden=false;
    $('[data-slot]').textContent=slotName(pair.slot);
    $('[data-cup]').textContent=pair.cup;
    say('Đã kết nối · Chưa bật camera');controls();poll();
  }
  form.onsubmit=async e=>{
    e.preventDefault();submit.disabled=true;error.textContent='';
    const data=new FormData(form),slot=Number(data.get('slot')),recording=data.has('recording');
    try{
      const credentials=await post('video-device',{action:'join',tournament_id:select.value,slot,code:data.get('code'),recording});
      connected({...credentials,slot,cup:select.selectedOptions[0].textContent,recording});
      form.elements.code.value='';
    }catch(e){error.textContent=e.message;}
    finally{submit.disabled=false;}
  };
  $('[data-refresh]').onclick=list;
  arm.onclick=async()=>{
    const current=device;arm.disabled=true;leave.disabled=true;
    try{
      const feed=await cameraFeed();
      if(current!==device||closing){feed.getTracks().forEach(t=>t.stop());return;}
      video.srcObject=feed;media=feed;await video.play();
      feed.getTracks().forEach(track=>track.addEventListener('ended',()=>{
        if(media!==feed)return;
        session?.stop('Camera gián đoạn.');release();controls();say('Đã mất tín hiệu camera.');schedule(0);
      }));
      releaseLock=keepAwake();controls();schedule(0);
    }catch(e){release();say(e.message);}
    finally{arm.disabled=false;leave.disabled=!!session;}
  };
  stop.onclick=async()=>{
    if(session){stop.disabled=true;await session.stop('Đã dừng trận này.',false,true);return;}
    release();controls();say('Đã tắt camera và micro.');schedule(0);
  };
  leave.onclick=async()=>{
    if(session||closing)return;
    closing=true;leave.disabled=true;release();clearTimeout(timer);
    try{await post('video-device',deviceRequest('leave'));reset();}
    catch(e){if(e.status===403)reset();else{say(e.message);controls();}}
    finally{closing=false;leave.disabled=false;schedule();}
  };
  portrait.addEventListener('change',()=>{controls();schedule(0);});
  window.addEventListener('pagehide',()=>{
    closing=true;clearTimeout(timer);session?.stop('',true);release();
  });
  window.addEventListener('pageshow',e=>{
    if(e.persisted){closing=false;session=null;score.hidden=true;controls();schedule(0);}
  });
  restoreRecordings($('.cam-clips'),post);
  let pair;
  try{pair=JSON.parse(sessionStorage.getItem(storageKey));}catch{}
  if(pair?.device_id&&pair.token)connected(pair);else list();
}
