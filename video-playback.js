import {syncReplayScore} from './replay-score.js';
import './video-playback.css';
import {competitionClient} from './event-scope.js';

let dispose=()=>{};
export function stopPublicVideo(){dispose();dispose=()=>{};}

async function requestWithTimeout(url,options,consume){
  const controller=new AbortController(),parent=options.signal;
  const abort=()=>controller.abort();
  if(parent?.aborted)abort();else parent?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,12000);
  try{return await consume(await fetch(url,{...options,signal:controller.signal}));}
  finally{clearTimeout(timer);parent?.removeEventListener('abort',abort);}
}

async function readStreams(scope,signal){
  return requestWithTimeout('/.netlify/functions/video-playback?'+new URLSearchParams(scope),{cache:'no-store',signal},async response=>{
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'Không thể tải video LIVE.');
    return result.streams;
  });
}

const scoreboardMarkup='<div class="live-scoreboard" hidden aria-label="Tỉ số trận đấu"><div class="live-scoreboard-head"><span data-score-status></span><span data-score-code></span></div><div class="live-scoreboard-row"><span data-score-name="1"></span><strong data-score-value="1"></strong></div><div class="live-scoreboard-row"><span data-score-name="2"></span><strong data-score-value="2"></strong></div></div>';

function openReplay(recording,label,scope){
  if(!/^https:\/\/customer-[a-z0-9-]+\.cloudflarestream\.com\/[a-f0-9]{32}\/iframe$/.test(recording.url))return ()=>{};
  const host=document.querySelector('#modal');
  host.innerHTML='<div class="overlay"><section class="modal public-video-player" role="dialog" aria-modal="true" aria-label="Xem lại trận đấu"><div class="modalhead"><h2></h2><button class="x" aria-label="Đóng">×</button></div><div class="replay-body"><div class="public-video-frame"><video controls playsinline preload="metadata" controlslist="nofullscreen" disablepictureinpicture></video>'+scoreboardMarkup+'</div><div class="replay-tools"><button class="secondary" data-toggle-score hidden>Ẩn bảng điểm</button><button class="secondary" data-expand>Phóng to</button></div></div><div role="status" class="replay-note"></div></section></div>';
  const panel=host.querySelector('section'),body=panel.querySelector('.replay-body');
  const video=panel.querySelector('video'),card=panel.querySelector('.live-scoreboard');
  const toggle=panel.querySelector('[data-toggle-score]'),expand=panel.querySelector('[data-expand]');
  const note=panel.querySelector('.replay-note'),controller=new AbortController();
  let hls,detach=()=>{},closed=false,fallback=false;
  const alive=()=>!closed&&!fallback&&panel.isConnected;
  const release=()=>{
    controller.abort();detach();video.onerror=null;hls?.destroy();
    video.pause();video.removeAttribute('src');video.load();
    document.removeEventListener('keydown',onKey);
    window.removeEventListener('pagehide',close);
  };
  const close=()=>{
    if(closed)return;
    closed=true;
    if(!fallback)release();
    if(panel.isConnected)host.replaceChildren();
  };
  const original=(warning='')=>{
    if(!alive())return;
    fallback=true;release();
    const frame=document.createElement('iframe');
    frame.title='Video trận đấu';frame.allow='autoplay; encrypted-media; picture-in-picture';
    frame.allowFullscreen=true;frame.src=recording.url;
    body.classList.remove('replay-wide');body.replaceChildren(frame);
    note.textContent=warning;
  };
  const onKey=e=>{if(e.key==='Escape'&&body.classList.contains('replay-wide'))expand.click();};
  panel.querySelector('h2').textContent='Xem lại · '+label;
  panel.querySelector('.x').onclick=close;
  panel.parentElement.onclick=e=>{if(e.target===panel.parentElement)close();};
  toggle.onclick=()=>{
    card.hidden=!card.hidden;
    toggle.textContent=card.hidden?'Hiện bảng điểm':'Ẩn bảng điểm';
  };
  expand.onclick=()=>{
    const large=body.classList.toggle('replay-wide');
    expand.textContent=large?'Thu nhỏ':'Phóng to';
  };
  document.addEventListener('keydown',onKey);
  window.addEventListener('pagehide',close);
  const failure=()=>original('Trình phát dự phòng chỉ hiển thị video gốc.');
  const prepare=async()=>{
    if(!recording.session_id)return original();
    note.textContent='Đang mở bản ghi…';
    try{
      const params=new URLSearchParams({...scope,match_id:recording.match_id,session_id:recording.session_id});
      const {track}=await requestWithTimeout('/.netlify/functions/video-replay?'+params,{cache:'no-store',signal:controller.signal},async r=>{
        if(!r.ok)throw Error('Replay unavailable');
        return r.json();
      });
      if(!alive())return;
      if(!track?.frames?.length)return original('Bản ghi này chưa có dữ liệu bảng điểm.');
      detach=syncReplayScore(video,card,track);
      toggle.hidden=false;
      const url=recording.url.replace(/\/iframe$/,'/manifest/video.m3u8');
      video.onerror=failure;
      if(video.canPlayType('application/vnd.apple.mpegurl'))video.src=url;
      else{
        const {default:Hls}=await import('hls.js');
        if(!alive())return;
        if(!Hls.isSupported())return failure();
        hls=new Hls({maxBufferLength:25});
        hls.on(Hls.Events.ERROR,(_,data)=>{if(data.fatal)failure();});
        hls.loadSource(url);hls.attachMedia(video);
      }
      if(alive())note.textContent='';
    }catch{failure();}
  };
  prepare();
  return close;
}

// Keep one WHEP player open. Switching courts closes both the old peer and score poll.
function picker(){
  let current,select,options=[];
  const draw=()=>{
    if(!select?.isConnected||document.activeElement===select)return;
    const available=options.filter(o=>o.tournament_id===current.tournament_id);
    select.hidden=!available.some(o=>o.match_id!==current.match_id);
    select.replaceChildren(new Option('Chuyển sân…',''),...available.map(o=>new Option(
      [o.court_number?'Sân '+o.court_number:'',o.label].filter(Boolean).join(' · '),o.match_id)));
    select.value=current.match_id;
    if(!select.value)select.value='';
  };
  return {
    update(choices){options=choices;draw();},
    attach(scope){
      current=scope;
      select=document.querySelector('#modal')?.querySelector('.public-video-player')?.querySelector('[data-switch-court]');
      if(!select)return;
      select.onchange=()=>options.find(o=>o.match_id===select.value&&o.match_id!==current.match_id)?.open();
      draw();
    }
  };
}

export function mountPublicVideo(scope,onStreams=()=>{},client){
  stopPublicVideo();
  const slots=[...document.querySelectorAll('[data-public-video]')];
  const controller=new AbortController(),switcher=picker();
  let timer,closePlayer=()=>{},active=new Map(),recordings=[],replayTimer;
  dispose=()=>{clearTimeout(timer);clearTimeout(replayTimer);controller.abort();closePlayer();};
  const render=failed=>{
    const choices=[];
    for(const slot of slots){
      const id=slot.dataset.publicVideo,label=slot.dataset.videoLabel;
      slot.replaceChildren();
      const clips=recordings.filter(r=>r.match_id===id);
      slot.dataset.hasReplay=clips.length?'true':'false';
      if(active.has(id)){
        const button=document.createElement('button');button.type='button';button.textContent='PLAY LIVE';button.className='public-video-button play-live';
        button.setAttribute('aria-label','Play LIVE · '+label);
        button.onclick=()=>{
          closePlayer();
          const selected={...scope,match_id:id};
          closePlayer=openPlayer(selected,label,()=>{slot.textContent='Video ngoại tuyến / đã kết thúc';},client);
          switcher.attach(selected);
        };
        choices.push({...scope,match_id:id,label,court_number:slot.dataset.videoCourt,open:button.onclick});
        slot.append(button);
      }else slot.textContent=failed&&!clips.length?'Chưa xác định trạng thái video':'';
      clips.forEach((clip,i)=>{
        const button=document.createElement('button');button.className='public-video-button replay-button';
        button.textContent=clips.length===1?'XEM LẠI':'XEM LẠI · '+(clips.length-i);
        button.onclick=()=>{closePlayer();closePlayer=openReplay(clip,label,scope);};
        slot.append(button);
      });
    }
    switcher.update(choices);
    onStreams([...active.values()],failed);
  };
  let failed=false;
  const replays=async()=>{
    try{
      const result=await requestWithTimeout('/.netlify/functions/video-replay?'+new URLSearchParams(scope),
        {cache:'no-store',signal:controller.signal},async response=>response.ok?response.json():null);
      if(controller.signal.aborted||!Array.isArray(result?.recordings))return;
      recordings=result.recordings;render(failed);
    }catch{ /* A replay outage must never affect live discovery. */ }
    finally{if(!controller.signal.aborted)replayTimer=setTimeout(replays,30000);}
  };
  const refresh=async()=>{
    try{
      const streams=await readStreams(scope,controller.signal);
      if(controller.signal.aborted)return;
      active=new Map(streams.map(row=>[row.match_id,row]));failed=false;
    }catch{
      if(controller.signal.aborted)return;
      active.clear();failed=true;
    }
    const count=document.querySelector('[data-live-count]');
    if(count)count.textContent=failed?'':` • ${active.size>0?'🔴 ':''}${active.size} LIVE`;
    document.querySelectorAll('[data-match-state]').forEach(node=>{node.textContent=active.has(node.dataset.matchState)?'🔴 ĐANG ĐẤU':node.dataset.baseStatus;});
    render(failed);
    if(!controller.signal.aborted)timer=setTimeout(refresh,10000);
  };
  refresh();
  if(client&&slots.length)replays();
}

export function mountHomepageVideo(client){
  stopPublicVideo();
  const section=document.querySelector('#homepageLive'),cards=section.querySelector('.discovery-grid');
  const controller=new AbortController(),switcher=picker();let timer,closePlayer=()=>{};
  dispose=()=>{clearTimeout(timer);controller.abort();closePlayer();};
  const refresh=async()=>{
    try{
      const streams=await readStreams({homepage:'1'},controller.signal);
      if(controller.signal.aborted)return;
      cards.replaceChildren();section.hidden=!streams.length;const choices=[];
      for(const stream of streams){
        const card=document.createElement('article');card.className='discovery-card homepage-live-card';
        const add=(tag,text,className)=>{const node=document.createElement(tag);node.textContent=text;if(className)node.className=className;card.append(node);return node;};
        add('span','● LIVE','homepage-live-indicator');
        add('h3',stream.tournament_name);
        add('p',`${stream.event_name} · ${stream.match_code||'Trận đấu'}${Number.isInteger(stream.court_number)&&stream.court_number>0?' • SÂN '+stream.court_number:''}`);
        add('strong',`${stream.team_a} vs ${stream.team_b}`);
        const button=add('button','XEM LIVE');
        button.onclick=()=>{closePlayer();closePlayer=openPlayer({tournament_id:stream.tournament_id,event_id:stream.event_id,match_id:stream.match_id},stream.match_code,()=>{card.remove();section.hidden=!cards.children.length;},client);switcher.attach(stream);};
        choices.push({...stream,label:stream.event_name+' · '+stream.match_code,open:button.onclick});
        cards.append(card);
      }
      switcher.update(choices);
    }catch{if(!controller.signal.aborted){cards.replaceChildren();section.hidden=true;}}
    finally{if(!controller.signal.aborted)timer=setTimeout(refresh,10000);}
  };
  refresh();
}

function openPlayer(scope,label,onOffline,client){
  const host=document.querySelector('#modal');
  host.innerHTML='<div class="overlay"><section class="modal public-video-player" role="dialog" aria-modal="true" aria-label="Video trực tiếp"><div class="modalhead"><h2></h2><button class="x" aria-label="Đóng">×</button></div><select hidden data-switch-court aria-label="Chuyển sân"></select><div class="public-video-frame"><video controls autoplay muted playsinline></video>'+scoreboardMarkup+'</div><p role="status" aria-live="polite">Đang kết nối video LIVE…</p><button class="secondary" data-retry>Thử lại</button></section></div>';
  const panel=host.querySelector('.public-video-player'),video=panel.querySelector('video'),message=panel.querySelector('p'),retry=panel.querySelector('[data-retry]');
  panel.querySelector('h2').textContent=`Video LIVE · ${label||'Trận đấu'}`;
  const stopScoreboard=mountScoreboard(panel,scope,client);
  const controller=new AbortController();let peer,viewerURL,timer,sessionId,closed=false,checking=false;
  const release=()=>{
    if(peer){peer.onconnectionstatechange=null;peer.close();peer=null;}
    video.srcObject?.getTracks().forEach(track=>track.stop());video.srcObject=null;
    if(viewerURL){fetch(viewerURL,{method:'DELETE',keepalive:true}).catch(()=>{});viewerURL=null;}
  };
  const close=()=>{if(closed)return;closed=true;stopScoreboard();clearTimeout(timer);controller.abort();release();if(panel.isConnected)host.replaceChildren();window.removeEventListener('pagehide',close);};
  panel.querySelector('.x').onclick=close;
  host.querySelector('.overlay').onclick=event=>{if(event.target===panel.parentElement)close();};
  window.addEventListener('pagehide',close);
  const check=async()=>{
    if(closed||checking)return;checking=true;clearTimeout(timer);retry.disabled=true;
    try{
      const [stream]=await readStreams(scope,controller.signal);
      if(closed)return;
      if(!stream){release();sessionId=null;message.textContent='Video ngoại tuyến / buổi phát đã kết thúc.';onOffline();return;}
      if(peer&&sessionId===stream.session_id)return;
      release();sessionId=stream.session_id;
      if(!window.RTCPeerConnection)throw new Error('Trình duyệt chưa hỗ trợ video LIVE. Hãy mở bằng Safari hoặc Chrome.');
      peer=new RTCPeerConnection({bundlePolicy:'max-bundle'});
      const connection=peer,media=new MediaStream();video.srcObject=media;
      peer.addTransceiver('video',{direction:'recvonly'});peer.addTransceiver('audio',{direction:'recvonly'});
      peer.ontrack=event=>{media.addTrack(event.track);video.play().catch(()=>{message.textContent='Bấm phát trên video để xem LIVE.';});};
      peer.onconnectionstatechange=()=>{
        if(connection.connectionState==='connected')message.textContent='🔴 VIDEO LIVE · Bật âm thanh bằng nút trên video.';
        if(connection.connectionState==='disconnected')message.textContent='Video tạm gián đoạn. Đang kiểm tra lại…';
        if(connection.connectionState==='failed'){release();message.textContent='Mất kết nối video. Đang kiểm tra lại…';}
      };
      await connection.setLocalDescription(await connection.createOffer());
      // WHEP accepts the initial offer without client-side ICE trickling.
      const answer=await requestWithTimeout(stream.playback_url,{method:'POST',headers:{'Content-Type':'application/sdp'},body:connection.localDescription.sdp,signal:controller.signal},async response=>{
        if(response.status!==201)throw new Error('Video ngoại tuyến hoặc kết nối bị gián đoạn. Vui lòng thử lại.');
        const location=response.headers.get('Location');
        if(location){const url=new URL(location,stream.playback_url);if(url.origin===new URL(stream.playback_url).origin)viewerURL=url.href;}
        return response.text();
      });
      if(closed)return;
      await connection.setRemoteDescription({type:'answer',sdp:answer});
    }catch(error){if(!closed){release();message.textContent=error instanceof SyntaxError?'Không thể tải video LIVE lúc này.':error.message;}}
    finally{checking=false;if(!closed){retry.disabled=false;timer=setTimeout(check,10000);}}
  };
  retry.onclick=()=>{if(!checking){release();check();}};
  check();return close;
}

// Independent of stream discovery, connection state and player retries.
function mountScoreboard(panel,scope,client){
  if(!client||!scope.match_id||!scope.event_id)return ()=>{};
  const card=panel.querySelector('.live-scoreboard');
  let db;
  try{db=competitionClient(client,{id:scope.event_id,tournament_id:scope.tournament_id});}catch{return ()=>{};}
  let pending,timer,stopped=false,teamKey='',names={};
  const refresh=async()=>{
    const controller=new AbortController();pending=controller;
    const timeout=setTimeout(()=>controller.abort(),12000);
    try{
      const {data:match,error}=await db.from('matches').select('match_code,status,team1_id,team2_id,team1_score,team2_score,court_number').eq('tournament_id',scope.tournament_id).eq('id',scope.match_id).abortSignal(controller.signal).maybeSingle();
      if(error||!match||stopped||!panel.isConnected)return;
      const ids=[match.team1_id,match.team2_id].filter(Boolean),key=ids.join(',');
      if(key!==teamKey){
        const result=await db.from('teams').select('id,name').eq('tournament_id',scope.tournament_id).in('id',ids).abortSignal(controller.signal);
        if(result.error)return;
        names=Object.fromEntries((result.data||[]).map(team=>[team.id,team.name]));teamKey=key;
      }
      if(stopped||!panel.isConnected)return;
      card.querySelector('[data-score-status]').textContent=(match.status==='completed'?'✓ KẾT THÚC':'🔴 LIVE')+(Number.isInteger(match.court_number)&&match.court_number>0?' · SÂN '+match.court_number:'');
      card.querySelector('[data-score-code]').textContent=match.match_code||'';
      for(const n of [1,2]){
        const name=card.querySelector(`[data-score-name="${n}"]`);
        name.textContent=names[match[`team${n}_id`]]||'—';name.title=name.textContent;
        card.querySelector(`[data-score-value="${n}"]`).textContent=match[`team${n}_score`]??'—';
      }
      card.hidden=false;
    }catch{ /* Keep the last known score; never affect playback. */ }
    finally{clearTimeout(timeout);if(!stopped&&panel.isConnected)timer=setTimeout(refresh,2000);}
  };
  refresh();
  return ()=>{stopped=true;clearTimeout(timer);pending?.abort();};
}
