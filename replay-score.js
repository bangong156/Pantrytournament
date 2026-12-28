// Frames are [milliseconds from the first live heartbeat, A, B, finished].
// Search by media time, not elapsed wall time. Backward seeks and corrections
// must be able to decrease either score.
export function frameAt(frames,seconds){
  if(!frames.length)return null;
  const ms=Math.max(0,Number(seconds)||0)*1000;
  let low=0,high=frames.length;
  while(low<high){
    const mid=(low+high)>>>1;
    if(frames[mid][0]<=ms)low=mid+1;
    else high=mid;
  }
  return frames[Math.max(0,low-1)];
}

export function syncReplayScore(video,card,track){
  const {frames,team_a,team_b,match_code,court_number}=track;
  card.querySelector('[data-score-code]').textContent=match_code||'';
  [team_a,team_b].forEach((team,i)=>{
    const name=card.querySelector('[data-score-name="'+(i+1)+'"]');
    name.textContent=team||'Đội '+(i+1);name.title=name.textContent;
  });
  let previous=null;
  const draw=()=>{
    const frame=frameAt(frames,video.currentTime);
    if(!frame||frame===previous)return;
    previous=frame;
    card.querySelector('[data-score-status]').textContent=(frame[3]?'✓ KẾT THÚC':'XEM LẠI')+(court_number?' · SÂN '+court_number:'');
    for(const n of [1,2])card.querySelector('[data-score-value="'+n+'"]').textContent=String(frame[n]);
  };
  const events=['loadedmetadata','timeupdate','seeking','seeked','play','ended'];
  events.forEach(e=>video.addEventListener(e,draw));
  draw();card.hidden=false;
  return ()=>events.forEach(e=>video.removeEventListener(e,draw));
}
