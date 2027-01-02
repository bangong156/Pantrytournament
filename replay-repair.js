import {uploadRecording} from './video-recorder.js';

function node(parent,kind,text){
  const el=document.createElement(kind);
  if(text!=null)el.textContent=text;
  parent.append(el);
  return el;
}

function fileTag(row,file){
  // Resume only this operator's own file. Don't send its name to the server.
  const key='pantry.repair.'+row.session_id;
  const local=[file.name,file.size,file.lastModified].join('|');
  try{
    const last=JSON.parse(sessionStorage.getItem(key));
    if(last?.local===local)return last.tag;
  }catch{}
  const tag=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  try{sessionStorage.setItem(key,JSON.stringify({local,tag}));}catch{}
  return tag;
}

// Separate polling from live camera controls so a file picker or slow upload
// never blocks pairing, score updates or stopping a camera.
export function mountReplayRepairs(host,{active,call,canRepair,event}){
  if(!host||!event?.id)return;
  const details=node(host,'details'),heading=node(details,'summary');
  const list=node(details,'div'),message=node(host,'p');
  message.setAttribute('role','status');
  let timer,working=false,previous='',lastUpload;
  const api=(action,data={})=>call(action,{event_id:event.id,...data},'video-replay');
  const warn=e=>{e.preventDefault();e.returnValue='';};
  async function upload(row,file,title){
    if(!file||working)return;
    if(!file.size||file.size>5*1024**3){message.textContent='Tệp cần có dữ liệu và không vượt 5 GB.';return;}
    if(!confirm('Nạp “'+file.name+'” để công khai bản xem lại của '+title+'? Chọn đúng đoạn trận đấu để khớp bảng điểm.'))return;
    clearTimeout(timer);
    working=true;
    window.addEventListener('beforeunload',warn);
    list.querySelectorAll('button').forEach(b=>b.disabled=true);
    const note=text=>{message.textContent=row.match_code+' · '+text;};
    try{
      note('Đang chuẩn bị nạp video…');
      const target=await api('repair',{session_id:row.session_id,match_id:row.match_id,bytes:file.size,tag:fileTag(row,file)});
      if(!target.url)throw Error('Chưa có địa chỉ tải lên.');
      await uploadRecording(target.url,file,p=>note('Đã gửi '+p+'% · Giữ trang mở.'));
      lastUpload=row;
      note('Đã gửi tệp. Đang chờ xác nhận xem được.');
    }catch(e){note(e.message);}
    finally{
      working=false;
      window.removeEventListener('beforeunload',warn);
      list.querySelectorAll('button').forEach(b=>b.disabled=false);
      previous='';
      refresh();
    }
  }
  function render(rows){
    const failed=rows.filter(r=>r.status==='failed'||r.stale);
    heading.textContent='Bản ghi · '+event.name+' · '+failed.length+' lỗi · '+(rows.length-failed.length)+' đang xử lý';
    host.classList.toggle('has-failures',!!failed.length);
    if(lastUpload){
      const current=rows.find(r=>r.session_id===lastUpload.session_id);
      if(!current||current.status==='failed'){
        message.textContent=lastUpload.match_code+' · '+(current?'Chưa xử lý được video. Hãy giữ tệp gốc.':'Đã gửi tệp. Hãy kiểm tra nút Xem Video của trận.');
        lastUpload=null;
      }
    }
    details.hidden=!rows.length;
    host.hidden=!rows.length&&!message.textContent;
    list.replaceChildren();
    for(const r of rows){
      const line=node(list,'article');
      const label=node(line,'div');
      const match=(r.match_code||r.session_id.slice(0,6))+(r.court_number?' · Sân '+r.court_number:'');
      const title=[match,r.team_a,r.team_b].filter(Boolean).join(' · ');
      node(label,'strong',title);
      const failed=r.status==='failed'||r.stale;
      const status=failed?(r.failure_code==='ERR_DURATION_TOO_LONG'?'Vượt thời lượng cho phép':r.stale?'Chưa cấp được lượt tải':'Không xử lý được video'):'Đang tải hoặc xử lý';
      node(label,'span',status+' · '+(r.bytes/1e6).toFixed(1)+' MB');
      if(!canRepair||(!failed&&!r.manual))continue;
      const tools=node(line,'div');
      const a=node(tools,'a','Tìm bản tạm');
      a.href='/livedevice?'+new URLSearchParams({recover:r.session_id,bytes:String(r.bytes)});
      a.target='_blank';a.rel='noopener';a.title='Mở trên máy và trình duyệt đã quay';
      const input=node(tools,'input');input.type='file';input.hidden=true;
      input.accept='video/*,.mp4,.webm,.mov,.mkv';
      const b=node(tools,'button',failed?'Nạp lại video':'Tiếp tục tải');
      b.type='button';b.className='secondary';
      b.onclick=()=>{input.value='';input.click();};
      input.onchange=()=>upload(r,input.files[0],title);
    }
  }
  async function refresh(){
    clearTimeout(timer);
    if(!active()||working)return;
    try{
      const {issues}=await api('issues');
      if(!active()||working||!Array.isArray(issues))return;
      const signature=JSON.stringify(issues);
      if(signature!==previous){
        if(message.dataset.error){message.textContent='';delete message.dataset.error;}
        render(issues);previous=signature;
      }
    }catch{
      if(active()&&!working){host.hidden=false;message.textContent='Chưa kiểm tra được bản ghi. Đang thử lại.';message.dataset.error='1';previous='';}
    }finally{
      if(active()&&!working)timer=setTimeout(refresh,30000);
    }
  }
  refresh();
}
