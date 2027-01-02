import {mountVideoScreen} from './video-screen.js';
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

const replayURL=/^https:\/\/customer-[a-z0-9-]+\.cloudflarestream\.com\/[a-f0-9]{32}\/iframe$/;
const playIcon='<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M5 4.8a1.8 1.8 0 0 1 2.7-1.56l12.1 7.2a1.8 1.8 0 0 1 0 3.12l-12.1 7.2A1.8 1.8 0 0 1 5 19.2Z"/></svg>';
const downloadIcon='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>';

// Stream serves the MP4 directly, so even a long match needs no in-memory Blob.
function downloadControl(clip,label){
  const ready=clip.download_ready===true;
  const control=document.createElement(ready?'a':'button');
  const action=ready?'Tải xuống':'Đang tạo MP4';
  control.className='replay-download';
  control.innerHTML=downloadIcon+'<span>'+action+'</span>';
  control.setAttribute('aria-label',action+' · '+label);
  control.title=action+' · '+label+' · MP4 gốc không kèm bảng điểm';
  if(ready){
    const code=label.replace(/[^a-z0-9_-]+/gi,'-').replace(/^-+|-+$/g,'').slice(0,60);
    const name='Giaipantry-'+(code||'video')+'-'+clip.session_id.slice(0,8);
    const url=new URL(clip.url);
    url.pathname=url.pathname.replace(/\/iframe$/,'/downloads/default.mp4');
    url.searchParams.set('filename',name);
    control.href=url.href;
    control.download=name+'.mp4';
    control.target='_blank';
    control.rel='noopener noreferrer';
  }else{
    control.type='button';
    control.disabled=true;
    control.dataset.pendingClip=clip.session_id;
    control.dataset.clipLabel=label;
  }
  return control;
}

function openReplay(recording,label,scope){
  if(!replayURL.test(recording.url))return ()=>{};
  const host=document.querySelector('#modal');
  host.innerHTML='<div class="overlay video-overlay"><section class="modal public-video-player" role="dialog" aria-modal="true" aria-label="Xem Video trận đấu"><div class="modalhead"><h2></h2><button class="x" aria-label="Đóng">×</button></div><div class="replay-body"><div class="public-video-frame"><video controls playsinline preload="metadata"></video>'+scoreboardMarkup+'</div></div><div role="status" class="replay-note"></div></section></div>';
  const panel=host.querySelector('section'),body=panel.querySelector('.replay-body');
  const video=panel.querySelector('video'),card=panel.querySelector('.live-scoreboard');
  const note=panel.querySelector('.replay-note'),controller=new AbortController();
  let hls,detach=()=>{},closed=false,fallback=false;
  const alive=()=>!closed&&!fallback&&panel.isConnected;
  const release=()=>{
    controller.abort();detach();video.onerror=null;hls?.destroy();
    video.pause();video.removeAttribute('src');video.load();
  };
  const close=()=>{
    if(closed)return;
    closed=true;
    stopScreen();window.removeEventListener('pagehide',close);
    if(!fallback)release();
    if(panel.isConnected)host.replaceChildren();
  };
  const original=(warning='')=>{
    if(!alive())return;
    fallback=true;release();
    const frame=document.createElement('iframe');
    frame.title='Video trận đấu';frame.allow='autoplay; encrypted-media; picture-in-picture';
    frame.allowFullscreen=true;frame.src=recording.url;
    panel.querySelector('[data-score]').hidden=true;
    panel.querySelector('[data-fill]').hidden=true;
    body.replaceChildren(frame);
    note.textContent=warning;
  };
  const stopScreen=mountVideoScreen(panel,close);
  panel.querySelector('h2').textContent='Xem Video · '+label;
  panel.querySelector('.x').before(downloadControl(recording,label));
  panel.querySelector('.x').onclick=close;
  panel.parentElement.onclick=e=>{if(e.target===panel.parentElement)close();};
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
        const part=clips.length===1?'':' · '+(clips.length-i);
        const title=(label||'Trận đấu')+part;
        const group=document.createElement('span');group.className='replay-actions';
        const button=document.createElement('button');button.type='button';
        button.className='public-video-button replay-button';
        button.innerHTML=playIcon+'Xem Video'+part;
        button.setAttribute('aria-label','Xem Video · '+title);
        button.onclick=()=>{closePlayer();closePlayer=openReplay(clip,title,scope);};
        group.append(button,downloadControl(clip,title));
        slot.append(group);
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
      recordings=result.recordings.filter(clip=>clip&&typeof clip.session_id==='string'&&clip.session_id&&replayURL.test(clip.url));
      render(failed);
      // Enable the player's own download without interrupting the current video.
      const pending=document.querySelector('#modal .public-video-player [data-pending-clip]');
      if(pending?.dataset?.pendingClip){
        const ready=recordings.find(clip=>clip.session_id===pending.dataset.pendingClip&&clip.download_ready);
        if(ready)pending.replaceWith(downloadControl(ready,pending.dataset.clipLabel));
      }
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
  host.innerHTML='<div class="overlay video-overlay"><section class="modal public-video-player" role="dialog" aria-modal="true" aria-label="Video trực tiếp"><div class="modalhead"><h2></h2><button class="x" aria-label="Đóng">×</button></div><select hidden data-switch-court aria-label="Chuyển sân"></select><div class="public-video-frame"><video controls autoplay muted playsinline></video>'+scoreboardMarkup+'</div><p role="status" aria-live="polite">Đang kết nối video LIVE…</p><button class="secondary" data-retry>Thử lại</button></section></div>';
  const panel=host.querySelector('.public-video-player'),video=panel.querySelector('video'),message=panel.querySelector('p'),retry=panel.querySelector('[data-retry]');
  panel.querySelector('h2').textContent=`Video LIVE · ${label||'Trận đấu'}`;
  const stopScoreboard=mountScoreboard(panel,scope,client);
  const controller=new AbortController();let peer,viewerURL,timer,sessionId,closed=false,checking=false;
  const release=()=>{
    panel.classList.remove('video-connected');
    if(peer){peer.onconnectionstatechange=null;peer.close();peer=null;}
    video.srcObject?.getTracks().forEach(track=>track.stop());video.srcObject=null;
    if(viewerURL){fetch(viewerURL,{method:'DELETE',keepalive:true}).catch(()=>{});viewerURL=null;}
  };
  const close=()=>{if(closed)return;closed=true;stopScreen();stopScoreboard();clearTimeout(timer);controller.abort();release();if(panel.isConnected)host.replaceChildren();window.removeEventListener('pagehide',close);};
  panel.querySelector('.x').onclick=close;
  const stopScreen=mountVideoScreen(panel,close);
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
        panel.classList.toggle('video-connected',connection.connectionState==='connected');
        if(connection.connectionState==='connected')message.textContent='';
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
