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

// Keep the capability in this tab only. A closed tab can still export the
// on-device chunks by session ID, but cannot publish them without permission.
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
    const keys=await transaction(db,'readonly',store=>store.getAllKeys());
    db.close();
    const ids=new Set(keys.map(key=>key[0]));
    for(const key of Object.keys(sessionStorage).filter(k=>k.startsWith(pendingKey))){
      let receipt;
      try{receipt=JSON.parse(sessionStorage.getItem(key));}catch{continue;}
      const {session,sizes,type}=receipt||{};
      if(!session?.session_id||key!==pendingKey+session.session_id||!Array.isArray(sizes)||!sizes.length)continue;
      if(!ids.has(session.session_id)){sessionStorage.removeItem(key);continue;}
      if(inProgress.has(session.session_id))continue;
      const item=document.createElement('div');
      item.className='cam-clip';host.append(item);
      track(session.session_id);
      const file=diskFile(await database(),session.session_id,sizes,type);
      queueUpload(file,type,session,item,post,receipt).catch(()=>{item.textContent='Chưa khôi phục được bản ghi.';});
    }
  }catch{ /* Private storage can be unavailable. Do not interrupt LIVE. */ }
}

async function downloadLocal(file,type,id){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(await file.slice(0,file.size));
  a.download='pantry-'+id.slice(0,6)+(type.startsWith('video/mp4')?'.mp4':'.webm');
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}

// Read only this browser's existing chunks. Older recordings stored just a
// timestamp at -1. Walk a cursor to avoid loading the entire video into memory.
export async function localRecording(id){
  const db=await database();
  try{
    const sizes=[];
    let type='video/mp4';
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('parts','readonly');
      const req=tx.objectStore('parts').openCursor(IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]));
      req.onsuccess=()=>{
        const cursor=req.result;
        if(!cursor)return;
        const part=cursor.value;
        if(cursor.key[1]!==sizes.length||!part?.byteLength){tx.abort();return;}
        if(!sizes.length&&new Uint8Array(part)[0]===0x1a)type='video/webm';
        sizes.push(part.byteLength);
        cursor.continue();
      };
      tx.oncomplete=resolve;tx.onabort=()=>reject(new Error('Một số phần của video bị thiếu.'));
    });
    if(!sizes.length){db.close();return null;}
    const file=diskFile(db,id,sizes,type);
    return {size:file.size,type,file,save:()=>downloadLocal(file,type,id),close:()=>db.close()};
  }catch(error){db.close();throw error;}
}

export async function renderLocalRecovery(app,id,expected){
  document.title='Tìm bản ghi trên máy · Giaipantry';
  app.innerHTML='<main class="cam-page"><div class="cam-join"><small>THE PANTRY · CAMERA LIVE</small><h1>Tìm bản ghi trên máy</h1><p data-local role="status">Đang tìm trong trình duyệt này…</p><button type="button" hidden>Lưu về máy</button><p class="cam-hint">Dùng đúng điện thoại và trình duyệt đã quay trận này. Trang chỉ đọc bộ nhớ trên máy, không bật camera hoặc gửi video.</p></div></main>';
  const note=app.querySelector('[data-local]'),save=app.querySelector('button');
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)){note.textContent='Liên kết bản ghi không hợp lệ.';return;}
  try{
    const found=await localRecording(id);
    const prefix='Video '+id.slice(0,6)+' · ';
    if(!found){note.textContent=prefix+'Không còn bản tạm trong trình duyệt này.';return;}
    note.textContent=prefix+(found.size/1e6).toFixed(1)+' MB. '+(expected>0&&expected!==found.size?'Dung lượng khác tệp đã gửi. Hãy lưu và kiểm tra lại.':'Hãy lưu tệp và kiểm tra trước khi nạp lại.');
    save.hidden=false;
    save.onclick=()=>found.save().catch(()=>{note.textContent='Không lưu được video. Hãy kiểm tra dung lượng trống.';});
  }catch{note.textContent='Không đọc được bộ nhớ video. Hãy mở đúng trình duyệt đã dùng để quay.';}
}

// A successful TUS PATCH means bytes arrived, not that the video is playable.
// The phone may re-send a rejected file once. The server also enforces this
// limit across tabs, retries and page reloads.
export async function sendAndVerify(file,session,post,say,receipt,{delay=wait,send=uploadRecording}={}){
  const body={session_id:session.session_id,token:session.token,bytes:file.size};
  const persist=()=>{try{sessionStorage.setItem(pendingKey+body.session_id,JSON.stringify(receipt));}catch{}};
  const call=async data=>{
    for(let attempt=0;attempt<4;attempt++){
      try{return await post('video-replay',data);}
      catch(error){
        if(attempt===3||[400,401,403,409,413].includes(error.status))throw error;
        await delay(3000*(attempt+1));
      }
    }
  };
  let retry=false;
  for(let poll=0;poll<360;poll++){
    const result=await call({...body,action:'status'});
    if(result.state==='ending'&&poll<10){await delay(2500);continue;}
    if(result.state==='ending')throw new Error('Phiên LIVE chưa đóng xong. Thử lại sau.');
    if(result.ready&&result.state==='ready')return;
    if(result.state==='ready')throw new Error('Bản đã phát khác tệp trên máy. Hãy giữ tệp gốc.');
    if(result.manual)throw new Error('Quản trị viên đang xử lý bản khác. Hãy lưu tệp gốc.');
    if(result.state==='failed'){
      if(retry||!result.retryable)throw new Error(result.code==='ERR_DURATION_TOO_LONG'?
        'Video vượt thời lượng cho phép. Hãy lưu tệp gốc.':'Xử lý video thất bại. Hãy lưu tệp gốc.');
      retry=true;
      receipt.sent=false;persist();
      say('Đang tải lại một lần với giới hạn thời lượng cao hơn.');
    }
    if(result.state==='missing'||result.state==='failed'||(result.state==='uploading'&&!receipt.sent)){
      const target=await call(result.state==='failed'?{...body,action:'retry'}:body);
      if(!target.ready){
        if(!target.url)throw new Error('Chưa có nơi nhận video.');
        await send(target.url,file,n=>say((retry?'Tải lại ':'Đang tải ')+n+'% · Giữ trang này mở.'));
        receipt.sent=true;persist();
      }
    }
    say('Đang xử lý để xem lại. Bản gốc vẫn lưu trên máy.');
    await delay(20000);
  }
  throw new Error('Chưa có xác nhận phát được. Hãy lưu video hoặc kiểm tra lại sau.');
}

async function queueUpload(file,type,session,item,post,receipt){
  const label=document.createElement('span'),retry=document.createElement('button'),save=document.createElement('button');
  const discard=document.createElement('button');
  retry.textContent='Kiểm tra và tải lại';save.textContent='Lưu về máy';discard.textContent='Xóa bản tạm';
  item.replaceChildren(label,retry,save,discard);
  const key=session.session_id.slice(0,6);
  const say=text=>{label.textContent=(session.match_code?session.match_code+' · ':'')+'Video '+key+' · '+text;};
  save.onclick=()=>downloadLocal(file,type,session.session_id).catch(()=>say('Chưa lưu được tệp về máy.'));
  discard.onclick=async()=>{
    if(confirm('Xóa bản tạm trên máy? Nếu chưa tải thành công, bạn có thể mất video.')){await file.remove();item.remove();}
  };
  const run=async()=>{
    retry.hidden=discard.hidden=true;save.hidden=false;
    say('Đang chuẩn bị tải lên. Giữ trang này mở.');
    try{
      await sendAndVerify(file,session,post,say,receipt);
      await file.remove();
      save.hidden=true;
      say('Đã tải xong. Video đã sẵn sàng xem lại.');
      setTimeout(()=>item.remove(),30000);
    }catch(error){
      say('Đã giữ bản tạm. '+error.message);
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
        const db=await dbPromise;
        const file=diskFile(db,session.session_id,sizes,mimeType);
        if(failed||!file.size){db.close();error();return;}
        const receipt={session,sizes,type:mimeType,sent:false};
        try{sessionStorage.setItem(pendingKey+session.session_id,JSON.stringify(receipt));}catch{}
        await queueUpload(file,mimeType,session,item,post,receipt);
      }catch{error();}
    };
    recorder.start(4000);track(session.session_id);
    return ()=>{if(recorder.state!=='inactive')recorder.stop();};
  }catch{error();return ()=>{};}
}
