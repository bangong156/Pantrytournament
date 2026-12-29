import './referee-desk.css'

const historyKey='pantry:desk:v1'
const recent=()=>{try{return JSON.parse(localStorage.getItem(historyKey)||'[]').slice(0,8)}catch{return []}}
export function rememberDesk(desk,action){
 try{
  const rows=recent(),old=rows.find(r=>r.group===desk.group&&r.match===desk.match)
  const actions=old?.actions||[]
  if(action&&actions[0]?.text!==action)actions.unshift({text:action,time:Date.now()})
  localStorage.setItem(historyKey,JSON.stringify([{...desk,time:Date.now(),actions:actions.slice(0,12)},...rows.filter(r=>r!==old)].slice(0,8)))
 }catch{/* Private browsing may block storage. */}
}

export async function deskLogin(app,client,enter,esc){
 const params=new URLSearchParams(location.search)
 const records=recent()
 app.innerHTML=`<main class="desk-login"><a href="/">← The Pantry</a>
 <section><header><small>THE PANTRY &nbsp; / &nbsp; TRỌNG TÀI</small><h1>Vào bàn trọng tài</h1></header>
 <form><label>Giải đấu<select required name="cup"></select></label>
 <label>Nội dung<select required name="eventId"></select></label>
 <label>Bảng<select required name="pool"></select></label>
 <div class="desk-mode"><button type="button" aria-pressed="true">Bắt cả bảng</button><button type="button" aria-pressed="false">Bắt đơn lẻ</button></div>
 <label hidden>Trận đấu<select name="game"></select></label>
 <label>Tên trọng tài<input name="refName" required minlength="2" maxlength="80" autocomplete="name"></label>
 <label><span id="pinLabel">Mã bảng · 4 số</span><input name="pin" required type="password" inputmode="numeric" autocomplete="off" maxlength="4" pattern="[0-9]{4}"></label>
 <p role="alert"></p><button class="wide" disabled>Vào bàn trọng tài →</button></form></section>
 ${records.length?`<section class="desk-recent"><h2>Bàn gần đây</h2><p>Chọn lại bàn và nhập mã cũ để tiếp tục. Tỉ số lấy từ máy chủ.</p>
 ${records.map((r,i)=>`<button type="button" data-recent="${i}">${esc(r.label)}<small>${esc(r.name)} · ${new Date(r.time).toLocaleString('vi-VN')}</small></button>
 ${r.actions.length?`<details><summary>Nhật ký trên máy này</summary>${r.actions.map(a=>`<p>${new Date(a.time).toLocaleTimeString('vi-VN')} · ${esc(a.text)}</p>`).join('')}</details>`:''}`).join('')}</section>`:''}</main>`
 const form=app.querySelector('form'),{cup,eventId,pool,game,refName,pin}=form.elements
 const modes=[...form.querySelectorAll('.desk-mode button')],msg=form.querySelector('[role=alert]'),submit=form.querySelector('.wide')
 let single=false,version=0
 function options(select,items,label,format=r=>r.name,value=''){
  select.replaceChildren(new Option(label,''),...items.map(r=>new Option(format(r),r.id)))
  select.disabled=!items.length
  select.value=items.some(r=>r.id===value)?value:''
 }
 function ready(){submit.disabled=!(cup.value&&eventId.value&&pool.value&&(!single||game.value))}
 function mode(on){
  single=on
  modes.forEach((b,i)=>b.setAttribute('aria-pressed',String(Boolean(i)===on)))
  game.parentElement.hidden=!on
  game.required=on
  pin.value=''
  pin.maxLength=on?6:4
  pin.pattern='[0-9]{'+pin.maxLength+'}'
  form.querySelector('#pinLabel').textContent=on?'Mã trận · 6 số':'Mã bảng · 4 số'
  ready()
 }
 async function change(level,record={}){
  const seq=++version
  msg.textContent='';pin.value='';submit.disabled=true
  if(level<1)options(eventId,[],'Chọn nội dung')
  if(level<2)options(pool,[],'Chọn bảng')
  options(game,[],'Chọn trận')
  try{
   if(level<1&&cup.value){
    const {data,error}=await client.from('tournament_events').select('id,name,start_time').eq('tournament_id',cup.value).order('sort_order')
    if(seq!==version)return
    if(error)throw error
    options(eventId,data,'Chọn nội dung',e=>e.name+(e.start_time?' · '+e.start_time.slice(0,5):''),record.event)
   }
   if(level<2&&eventId.value){
    const {data,error}=await client.from('groups').select('id,name').eq('event_id',eventId.value).eq('tournament_id',cup.value).order('group_order')
    if(seq!==version)return
    if(error)throw error
    options(pool,data,data.length?'Chọn bảng':'Chưa chia bảng',g=>'Bảng '+g.name,record.group)
   }
   if(single&&pool.value){
    const {data,error}=await client.from('matches').select('id,match_code').eq('event_id',eventId.value).eq('group_id',pool.value).eq('stage','group').in('status',['scheduled','playing']).order('match_code')
    if(seq!==version)return
    if(error)throw error
    options(game,data,data.length?'Chọn trận':'Không có trận đang mở',m=>m.match_code,record.match)
   }
   ready()
  }catch{if(seq===version)msg.textContent='Không tải được danh sách. Hãy chọn lại.'}
 }
 cup.onchange=()=>change(0);eventId.onchange=()=>change(1);pool.onchange=()=>change(2)
 game.onchange=()=>{pin.value='';ready()}
 modes.forEach((b,i)=>b.onclick=()=>{mode(!!i);change(2)})
 function select(record){
  cup.value=record.cup||'';refName.value=record.name||''
  mode(!!record.match);return change(0,record)
 }
 form.onsubmit=async e=>{
  e.preventDefault()
  if(submit.disabled)return
  const tid=cup.value,seq=version
  submit.disabled=true;msg.textContent='Đang xác thực…'
  const {data,error}=single
   ?await client.rpc('claim_match_pass',{p_group:pool.value,p_match:game.value,p_name:refName.value.trim(),p_code:pin.value})
   :await client.rpc('claim_referee_access',{p_tournament_id:tid,p_group_id:pool.value,p_referee_name:refName.value.trim(),p_code:pin.value})
  const row=Array.isArray(data)?data[0]:data
  if(seq!==version||!form.isConnected){if(row?.session_token)await client.rpc('referee_logout',{p_token:row.session_token});return}
  if(error||!row?.session_token){msg.textContent=error?'Không thể đăng nhập. Kiểm tra tên và kết nối.':'Mã không đúng, hết hạn hoặc tạm khóa.';ready();return}
  pin.value=''
  await enter(tid,row.session_token,row)
 }
 options(cup,[],'Đang tải giải…')
 const {data,error}=await client.from('tournaments').select('id,name,start_date').order('start_date',{ascending:false})
 if(error){msg.textContent='Không tải được giải. Vui lòng tải lại trang.';return}
 options(cup,data,'Chọn giải đấu',t=>t.name+(t.start_date?' · '+t.start_date.split('-').reverse().join('/'):''))
 app.querySelectorAll('[data-recent]').forEach(b=>b.onclick=()=>{select(records[b.dataset.recent]);form.scrollIntoView({block:'start'})})
 await select(params.has('cup')?{cup:params.get('cup'),event:params.get('event')}:records[0]||{})
}

export function matchPassButton(client,match,token=null){
 const button=document.createElement('button')
 button.type='button';button.className='secondary desk-pass';button.textContent='Bắt đơn lẻ'
 button.onclick=async()=>{
  const dialog=document.createElement('dialog')
  dialog.className='desk-code'
  dialog.innerHTML='<form method="dialog"><button class="ghost">Đóng</button></form><small>BẮT ĐƠN LẺ</small><h2></h2><strong></strong><p role="status">Đang lấy mã…</p>'
  document.body.append(dialog)
  dialog.onclose=()=>dialog.remove()
  dialog.querySelector('h2').textContent='Trận '+match.match_code
  dialog.showModal()
  const {data,error}=await client.rpc('referee_match_pass',{p_match:match.id,p_token:token})
  const msg=dialog.querySelector('p')
  if(error||!data){msg.textContent=error?.code==='42501'?'Bạn không có quyền cấp mã trận này.':error?.message||'Không tạo được mã.';return}
  dialog.querySelector('strong').textContent=data
  msg.textContent='Vào giaipantry.com/trongtai, chọn Bắt đơn lẻ và đúng trận này. Nếu đang bàn giao, trọng tài hiện tại cần logout trước khi người mới tiếp tục.'
  const copy=document.createElement('button')
  copy.textContent='Sao chép mã';dialog.append(copy)
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(data);copy.textContent='Đã sao chép'}catch{copy.textContent='Hãy chọn và sao chép thủ công'}}
 }
 return button
}
