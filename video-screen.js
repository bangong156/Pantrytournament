// The score belongs to the player, so request fullscreen on the whole panel.
// On phones without element fullscreen, fill the visible viewport instead.
export function mountVideoScreen(panel,close){
  const score=panel.querySelector('.live-scoreboard');
  const toolbar=document.createElement('div');
  toolbar.className='video-tools';
  toolbar.innerHTML=`
    <button type="button" data-score hidden aria-pressed="true"><svg viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M12 5v14M6 10h2v4M16 10h2v4h-2"/></svg><span></span></button>
    <button type="button" data-fill aria-pressed="false">Lấp đầy</button>
    <button type="button" data-screen><svg viewBox="0 0 24 24"><path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/></svg><span></span></button>
    <button type="button" data-dismiss aria-label="Đóng video"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
  panel.append(toolbar);
  const expand=toolbar.querySelector('[data-screen]'),toggle=toolbar.querySelector('[data-score]');
  const fill=toolbar.querySelector('[data-fill]');
  fill.onclick=()=>{
    const cropped=panel.classList.toggle('video-cropped');
    fill.textContent=cropped?'Vừa khung':'Lấp đầy';
    fill.setAttribute('aria-pressed',String(cropped));
  };
  const landscape=matchMedia('(orientation: landscape) and (max-height: 540px), (orientation: landscape) and (pointer: coarse) and (max-width: 1370px)');
  const abort=new AbortController(),opts={signal:abort.signal};
  const active=()=> (document.fullscreenElement||document.webkitFullscreenElement)===panel;
  const label=(btn,text)=>{
    btn.querySelector('span').textContent=text;
    btn.setAttribute('aria-label',text);
    btn.title=text;
  };
  const setWide=wide=>{
    panel.classList.toggle('video-wide',wide);
    expand.setAttribute('aria-pressed',String(wide));
    label(expand,wide?'Thu nhỏ':'Toàn màn hình');
    expand.querySelector('path').setAttribute('d',wide?'M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4':'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5');
  };
  const leave=()=>{
    if(active()){
      const exit=document.exitFullscreen||document.webkitExitFullscreen;
      if(exit)Promise.resolve(exit.call(document)).catch(()=>{});
    }
    setWide(false);
  };
  let manual=false;
  expand.onclick=async()=>{
    if(panel.classList.contains('video-wide')){manual=false;leave();return;}
    manual=true;
    setWide(true);
    const enter=panel.requestFullscreen||panel.webkitRequestFullscreen;
    try{if(enter)await enter.call(panel);}catch{ /* Keep the viewport fallback. */ }
  };
  const changed=()=>{
    manual=active();
    setWide(manual);
  };
  for(const event of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(event,changed,opts);
  const rotate=()=>{if(!manual&&!active())setWide(landscape.matches);};
  landscape.addEventListener('change',rotate,opts);
  rotate();
  const updateScore=()=>{
    toggle.hidden=score.hidden||!score.isConnected;
    const visible=!panel.classList.contains('score-off');
    label(toggle,visible?'Ẩn điểm':'Hiện điểm');
    toggle.setAttribute('aria-pressed',String(visible));
  };
  const observer=new MutationObserver(updateScore);
  observer.observe(score,{attributes:true,attributeFilter:['hidden']});
  updateScore();
  toggle.onclick=()=>{panel.classList.toggle('score-off');updateScore();};
  toolbar.querySelector('[data-dismiss]').onclick=close;
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||active())return;
    if(panel.classList.contains('video-wide')){manual=false;leave();}
    else close();
  },opts);
  return ()=>{
    abort.abort();observer.disconnect();leave();
  };
}
