import {withVideoTimeout} from './video-timeout.js';

// Record independently of WHIP. Spool chunks to disk while the match is live,
// then send a bounded window at a time, leaving the upstream free for LIVE.
const CHUNK=8*1024*1024;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const resumable={'Tus-Resumable':'1.0.0'};
export async function uploadRecording(url,file,progress,request=fetch,delay=wait){
  let offset=0,retries=0;
  const readOffset=response=>{
    const header=response.headers.get('Upload-Offset'),n=Number(header);
    if(!response.ok||header==null||!Number.isSafeInteger(n)||n<0||n>file.size)throw new Error('Máy chủ chưa xác nhận bản ghi.');
    return n;
  };
  while(offset<file.size){
    try{
      const options={redirect:'error',credentials:'omit'};
      if(!offset||retries){
        offset=readOffset(await withVideoTimeout(15000,signal=>request(url,{...options,method:'HEAD',headers:resumable,signal})));
        if(offset===file.size)break;
      }
      const end=Math.min(offset+CHUNK,file.size);
      const part=await file.slice(offset,end);
      const next=readOffset(await withVideoTimeout(120000,signal=>request(url,{...options,method:'PATCH',headers:{...resumable,'Upload-Offset':String(offset),
        'Content-Type':'application/offset+octet-stream'},body:part,signal})));
      if(next!==end)throw new Error('Cần đồng bộ lại bản ghi.');
      offset=next;retries=0;progress(Math.floor(offset/file.size*100));
    }catch(error){
      if(++retries>4)throw error;
      await delay(1000*2**retries);
    }
  }
}

function database(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('pantry-match-clips',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('parts');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}
function transaction(db,mode,command){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('parts',mode);
    const req=command(tx.objectStore('parts'));
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(tx.error);
  });
}
function diskFile(db,id,sizes,type){
  const offsets=[0];
  for(const size of sizes)offsets.push(offsets[offsets.length-1]+size);
  return {
    size:offsets[offsets.length-1],
    async slice(from,to){
      const parts=[];
      for(let i=0;i<sizes.length&&offsets[i]<to;i++){
        if(offsets[i+1]<=from)continue;
        const value=await transaction(db,'readonly',s=>s.get([id,i]));
        if(!value||value.byteLength!==sizes[i])throw new Error('Thiếu dữ liệu video trên máy.');
        parts.push(value.slice(Math.max(0,from-offsets[i]),to-offsets[i]));
      }
      return new Blob(parts,{type});
    },
    async remove(){
      await transaction(db,'readwrite',s=>s.delete(IDBKeyRange.bound([id,-1],[id,Number.MAX_SAFE_INTEGER])));
      db.close();forget(id);
    }
  };
}

// Persist only the retry receipt in this tab. Never put a session token in a
// shared database. Expire abandoned chunks when this browser next opens LIVE.
const pendingKey='pantry.video.pending.';
const inProgress=new Set();
function track(id){
  inProgress.add(id);
  window.addEventListener('beforeunload',warnLeaving);
}
function warnLeaving(e){
  if(inProgress.size){e.preventDefault();e.returnValue='';}
}
function forget(id){
  inProgress.delete(id);
  if(!inProgress.size)window.removeEventListener('beforeunload',warnLeaving);
  try{sessionStorage.removeItem(pendingKey+id);}catch{}
}
export async function restoreRecordings(host,post){
  if(!host||!window.indexedDB)return;
  try{
    const db=await database();
    const timestamps=await transaction(db,'readonly',store=>store.getAllKeys());
    const ids=new Set(timestamps.map(key=>key[0]));
    for(const id of ids){
      const at=await transaction(db,'readonly',store=>store.get([id,-1]));
      if(typeof at==='number'&&at<Date.now()-24*3600000){
        await transaction(db,'readwrite',store=>store.delete(IDBKeyRange.bound([id,-1],[id,Number.MAX_SAFE_INTEGER])));
        forget(id);
      }
    }
    db.close();
    for(const key of Object.keys(sessionStorage).filter(k=>k.startsWith(pendingKey))){
      const {session,sizes,type}=JSON.parse(sessionStorage.getItem(key));
      if(!ids.has(session.session_id)){sessionStorage.removeItem(key);continue;}
      if(inProgress.has(session.session_id))continue;
      const item=document.createElement('div');
      item.className='cam-clip';host.append(item);
      track(session.session_id);
      const file=diskFile(await database(),session.session_id,sizes,type);
      queueUpload(file,type,session,item,post).catch(()=>{item.textContent='Chưa khôi phục được bản ghi.';});
    }
  }catch{ /* Storage may be disabled in a private browser. LIVE still works. */ }
}

async function queueUpload(file,type,session,item,post){
  const label=document.createElement('span'),retry=document.createElement('button'),save=document.createElement('button');
  const discard=document.createElement('button');
  retry.textContent='Thử tải lên lại';save.textContent='Lưu về máy';discard.textContent='Xóa bản tạm';
  item.replaceChildren(label,retry,save,discard);
  const ext=type.startsWith('video/mp4')?'mp4':'webm';
  const key=session.session_id.slice(0,6);
  const say=text=>{label.textContent='Video '+key+' · '+text;};
  save.onclick=async()=>{
    try{
      const a=document.createElement('a');
      a.href=URL.createObjectURL(await file.slice(0,file.size));
      a.download='pantry-'+key+'.'+ext;
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    }catch{say('Chưa lưu được tệp về máy.');}
  };
  discard.onclick=async()=>{
    if(confirm('Xóa bản tạm chưa tải xong trên máy này?')){await file.remove();item.remove();}
  };
  const run=async()=>{
    retry.hidden=save.hidden=discard.hidden=true;
    say('Đang chuẩn bị tải lên. Giữ trang này mở.');
    try{
      let target;
      for(let attempt=0;attempt<4;attempt++){
        try{target=await post('video-replay',{...session,bytes:file.size});break;}
        catch(error){if(attempt===3||[400,403].includes(error.status))throw error;await wait(2500);}
      }
      if(!target.ready)await uploadRecording(target.url,file,n=>say('Đã tải '+n+'% · Giữ trang này mở.'));
      await file.remove();
      say('Đã tải xong. Đang xử lý để xem lại.');
      setTimeout(()=>item.remove(),30000);
    }catch(error){
      say('Chưa tải xong. '+error.message+' Giữ trang này mở.');
      retry.hidden=save.hidden=discard.hidden=false;
    }
  };
  retry.onclick=run;
  await run();
}

export function recordMatch(media,session,host,post){
  const item=document.createElement('div');
  item.className='cam-clip';
  host.prepend(item);
  let recorder,dbPromise,write=Promise.resolve(),failed=false;
  const sizes=[];
  const error=()=>{failed=true;forget(session.session_id);item.textContent='Máy không thể lưu video. LIVE vẫn tiếp tục.';};
  try{
    const mimeType=['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus','video/webm']
      .find(t=>MediaRecorder.isTypeSupported(t));
    if(!mimeType||!window.indexedDB)throw new Error();
    recorder=new MediaRecorder(media,{mimeType,videoBitsPerSecond:1800000,audioBitsPerSecond:96000});
    dbPromise=database().then(async db=>{
      await transaction(db,'readwrite',s=>s.put(Date.now(),[session.session_id,-1]));
      return db;
    });
    dbPromise.catch(error);
    item.textContent='Đang ghi hình trên máy';
    recorder.ondataavailable=({data})=>{
      if(!data.size||failed)return;
      write=write.then(async()=>{
        if(failed)return;
        const db=await dbPromise,bytes=await data.arrayBuffer();
        await transaction(db,'readwrite',s=>s.put(bytes,[session.session_id,sizes.length]));
        sizes.push(bytes.byteLength);
      }).catch(()=>{error();if(recorder.state!=='inactive')recorder.stop();});
    };
    recorder.onerror=error;
    recorder.onstop=async()=>{
      try{
        await write;
        const file=diskFile(await dbPromise,session.session_id,sizes,mimeType);
        if(failed||!file.size){await file.remove();error();return;}
        try{sessionStorage.setItem(pendingKey+session.session_id,JSON.stringify({session,sizes,type:mimeType}));}catch{}
        await queueUpload(file,mimeType,session,item,post);
      }catch{error();}
    };
    recorder.start(4000);track(session.session_id);
    return ()=>{if(recorder.state!=='inactive')recorder.stop();};
  }catch{error();return ()=>{};}
}
