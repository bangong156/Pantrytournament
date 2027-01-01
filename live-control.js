import {post} from './video-ui.js';
import {courtOptions} from './match-courts.js';
import './live-camera.css';
import {mountReplayRepairs} from './replay-repair.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
const number=n=>String(n).padStart(2,'0');
const names={ready:'Đã gán',creating:'Đang tạo',publishing:'Đang phát tín hiệu',connecting:'Đang kết nối',live:'● LIVE',stopping:'Đang dừng'};
const label=m=>[m.court?'Sân '+m.court:'Chưa xếp sân',m.code,m.a+' / '+m.b].filter(Boolean).join(' · ');

export function mountCameras({host,client,tournament,event,isCurrent,canRepair=false}){
  const tid=tournament.id;
  const url=new URL('/livedevice',location.origin);url.searchParams.set('tournament',tid);
  host.innerHTML=`<section class="cam-admin">
    <div class="cam-heading"><div><small>ĐIỀU HÀNH</small><h1>Camera LIVE</h1></div>
      <a href="${esc(url.href)}" target="_blank" rel="noopener">Mở trang camera ↗</a></div>
    <section class="cam-pair">
      <div><small>MÃ KẾT NỐI GIẢI</small><b data-code>•••• ••••</b><span data-expiry></span></div>
      <div class="cam-buttons"><button data-show hidden>Hiện mã</button><button data-code-new disabled>Tạo mã</button></div>
    </section>
    <p>Mở <b>giaipantry.com/livedevice</b> trên mỗi điện thoại, nhập mã và bật camera. Gắn máy với sân thực tế một lần. Máy sẽ tự phát khi trọng tài bắt đầu trận trên sân đó, ở mọi nội dung trong giải.</p>
    <div class="cam-heading"><h2 data-total>Thiết bị</h2><button class="secondary" data-reload>Làm mới</button></div>
    <p class="cam-feedback" role="status"></p>
    <section data-repairs hidden></section>
    <div data-devices>Đang tải thiết bị…</div>
    <div data-other></div>
  </section>`;
  const $=selector=>host.querySelector(selector),list=$('[data-devices]'),note=$('.cam-feedback');
  const show=$('[data-show]'),generate=$('[data-code-new]');
  let board,busy=false,timer,visible=false,previous='';
  const active=()=>host.isConnected&&isCurrent();
  const call=async(action,values={},endpoint='video-device')=>{
    const {data:{session}}=await client.auth.getSession();
    if(!session)throw new Error('Vui lòng đăng nhập lại.');
    return post(endpoint,{action,tournament_id:tid,...values},session.access_token);
  };
  mountReplayRepairs($('[data-repairs]'),{active,call,canRepair,event});
  function displayCode(){
    const room=board?.room;
    show.hidden=!room;show.textContent=visible?'Ẩn mã':'Hiện mã';
    $('[data-code]').textContent=room?(visible?room.code.slice(0,4)+' '+room.code.slice(4):'•••• ••••'):'Chưa mở';
    $('[data-expiry]').textContent=room?'Hết hạn '+new Date(room.expires_at).toLocaleString('vi-VN',{hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'}):'Mã dùng trong 12 giờ';
    generate.textContent=room?'Đổi mã':'Tạo mã';
    generate.disabled=false;
  }
  function render(){
    const {devices,sessions,matches,now}=board;
    displayCode();
    const assigned=new Set(sessions.filter(s=>Date.parse(s.cleanup_after)>now).map(s=>s.match_id));
    const games=matches.filter(m=>m.event_id===event.id&&!assigned.has(m.id));
    const live=s=>s.status==='live'&&Date.parse(s.cleanup_after)>now;
    $('[data-total]').textContent=devices.length+'/10 máy · '+sessions.filter(live).length+' LIVE';
    const choices=new Map([...list.querySelectorAll('[data-choice]')].map(s=>[s.dataset.choice,s.value]));
    const edits=new Map([...list.querySelectorAll('select[data-pin]')].map(s=>[s.dataset.pin,{saved:s.dataset.saved,value:s.value}]));
    const occupied=new Map(devices.filter(d=>d.court_number).map(d=>[d.court_number,d.slot]));
    const sessionInfo=s=>{
      const m=matches.find(m=>m.id===s.match_id);
      const expired=Date.parse(s.cleanup_after)<=now;
      return `<strong class="${live(s)?'cam-on':''}">${expired?'Đã hết hạn':esc(names[s.status])}</strong>
       <p>${m?esc(m.event+' · '+label(m)):'Trận đã kết thúc hoặc được thay đổi'}</p>
       ${m&&live(s)?'<b class="cam-points">'+m.score.map(n=>Number(n||0)).join(' – ')+'</b>':''}
       <button class="cam-danger" data-stop="${s.id}">${expired?'Đóng phiên cũ':'Dừng phiên'}</button>`;
    };
    const markup=devices.map(d=>{
      const s=sessions.find(s=>s.device_id===d.id);
      const ready=Date.parse(d.last_seen_at)>now-25000&&Date.parse(d.expires_at)>now;
      const text=!ready?'Ngoại tuyến':!d.armed?'Chờ bật camera':d.paused?'Chờ trận sau':'Sẵn sàng';
      const court=d.court_number;
      const options=courtOptions(null,tournament.court_count).map(n=>{
        const slot=occupied.get(n),taken=slot&&slot!==d.slot;
        return '<option value="'+n+'" '+(taken?'disabled ':'')+(n===court?'selected':'')+'>Sân '+n+(taken?' · Máy '+number(slot):'')+'</option>';
      }).join('');
      const current=court&&matches.find(m=>m.status==='playing'&&m.court===court);
      return `<article class="cam-unit"><div class="cam-heading"><h3>Máy ${number(d.slot)}</h3>
        ${!s?'<span class="cam-state '+(ready&&d.armed?'armed':'')+'">'+text+'</span>':''}</div>
        <small>${d.recording?'Ghi và lưu video':'Chỉ phát trực tiếp'}</small>
        ${court?'<strong class="cam-pinned">Sân '+court+' · Tự động</strong>':''}
        ${s?sessionInfo(s):`
        <label>Phát theo sân
          <select data-pin="${d.id}" data-saved="${court||''}">
            <option value="">Thủ công · Gán từng trận</option>${options}
          </select>
        </label>
        <button data-bind="${d.id}" data-paused="${!!d.paused}" disabled>${court?'Lưu thay đổi':'Gắn sân'}</button>
        ${court?`<p>${d.paused?'Đã dừng trận này. Máy sẽ tự phát trận tiếp theo.':current?esc(current.event+' · '+label(current)):'Chờ trọng tài bắt đầu trận trên sân '+court+'.'}</p>
          <button class="cam-plain" data-unpair="${d.id}">Ngắt máy</button>`:`
        <label>Gán trận · ${esc(event.name)}
        <select data-choice="${d.id}" ${!ready||!d.armed||!games.length?'disabled':''}>
          <option value="">${games.length?'Chọn trận đấu':'Chưa có trận trống'}</option>
          ${games.map(m=>'<option value="'+m.id+'">'+(m.status==='playing'?'● ':'')+esc(label(m))+'</option>').join('')}
        </select></label>
        <div class="cam-buttons"><button data-assign="${d.id}" disabled>Gán và phát</button><button class="cam-plain" data-unpair="${d.id}">Ngắt máy</button></div>`}`}
      </article>`;
    }).join('');
    if(markup!==previous){
      previous=markup;
      list.innerHTML=markup||'<div class="cam-empty">Chưa có máy kết nối. Mỗi điện thoại chọn một số máy riêng từ 01 đến 10.</div>';
      for(const select of list.querySelectorAll('[data-choice]')){
        select.value=choices.get(select.dataset.choice)||'';
        const button=select.closest('article').querySelector('[data-assign]');
        select.onchange=()=>button.disabled=select.disabled||!select.value||!!select.closest('article').querySelector('[data-pin]').value;
      }
      for(const select of list.querySelectorAll('select[data-pin]')){
        const prev=edits.get(select.dataset.pin),saved=select.dataset.saved;
        if(prev?.saved===saved&&[...select.options].some(o=>o.value===prev.value&&!o.disabled))select.value=prev.value;
        const unit=select.closest('article'),button=unit.querySelector('[data-bind]'),manual=unit.querySelector('[data-choice]');
        select.onchange=()=>{
          const same=select.value===saved,paused=button.dataset.paused==='true';
          button.disabled=same&&!paused;
          button.textContent=same&&paused?'Phát lại trận này':select.value?'Gắn sân '+select.value:saved?'Chuyển sang thủ công':'Gắn sân';
          if(manual){
            manual.closest('label').hidden=!!select.value;
            unit.querySelector('[data-assign]').hidden=!!select.value;
            manual.onchange();
          }
        };
        select.onchange();
      }
    }
    const other=sessions.filter(s=>!s.device_id&&Date.parse(s.cleanup_after)>now);
    $('[data-other]').innerHTML=other.length?'<h2>Phát bằng QR</h2><div class="cam-extra">'+other.map(s=>'<article class="cam-unit">'+sessionInfo(s)+'</article>').join('')+'</div>':'';
  }
  const refresh=async task=>{
    if(!active()||busy)return;
    clearTimeout(timer);
    if(!task&&list.querySelector('select:focus')){timer=setTimeout(()=>refresh(),2000);return;}
    busy=true;
    try{
      if(task){delete note.dataset.retry;note.textContent='Đang xử lý…';note.textContent=await task();}
      const next=await call('board');
      if(!active())return;
      board=next;render();
      if(!task&&note.dataset.retry){note.textContent='';delete note.dataset.retry;}
    }catch(error){
      if(active()){note.textContent=error.message;if(!task)note.dataset.retry='1';}
    }finally{busy=false;if(active())timer=setTimeout(()=>refresh(),5000);}
  };
  $('[data-reload]').onclick=()=>{document.activeElement?.blur();refresh();};
  show.onclick=()=>{visible=!visible;displayCode();};
  generate.onclick=()=>{
    if(board?.room&&!confirm('Đổi mã kết nối? Máy đã ghép vẫn tiếp tục hoạt động.'))return;
    refresh(async()=>{await call('code');visible=true;return 'Mã mới đã sẵn sàng.';});
  };
  $('.cam-admin').onclick=e=>{
    const b=e.target.closest('button');if(!b||busy)return;
    const {assign,stop,unpair,bind}=b.dataset;
    if(bind){
      const court=Number(b.closest('article').querySelector('[data-pin]').value)||null;
      const game=court&&board.matches.find(m=>m.status==='playing'&&m.court===court);
      if(game&&!confirm('Sân '+court+' đang có trận '+game.code+'. Gắn máy và phát ngay khi camera sẵn sàng?'))return;
      refresh(async()=>{
        await call('bind',{device_id:bind,court});
        return court?'Đã bật tự động cho sân '+court+'.':'Đã chuyển sang gán trận thủ công.';
      });
    }
    if(assign){
      const match_id=b.closest('article').querySelector('[data-choice]').value;
      if(!match_id)return;
      refresh(async()=>{
        await call('assign',{device_id:assign,match_id,event_id:event.id},'video-create');
        return 'Đã gửi lệnh phát tới máy.';
      });
    }
    if(stop&&confirm('Dừng phát trận này?'))refresh(async()=>{await call('stop',{session_id:stop});return 'Đã dừng phiên.';});
    if(unpair&&confirm('Ngắt máy này khỏi giải?'))refresh(async()=>{await call('unpair',{device_id:unpair});return 'Đã ngắt máy.';});
  };
  refresh();
}
