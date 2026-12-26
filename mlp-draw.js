const key=name=>name.normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('vi')
const lines=value=>value.split(/[\r\n\t]+/).map(s=>s.trim().replace(/\s+/g,' ')).filter(Boolean)

export function drawMlp({men,women,count,teams,groups,links,players,shuffle,groupName}){
 const target=2*Math.max(1,Math.ceil(Math.max(men.length,women.length)/2))
 const missing=[men.length<target&&`${target-men.length} nam`,women.length<target&&`${target-women.length} nữ`].filter(Boolean)
 if(missing.length)throw Error('Cần thêm '+missing.join(' và ')+' để ghép đủ đội.')
 const used=new Set(players.map(p=>key(p.full_name)))
 for(const name of [...men,...women]){
  if(used.has(key(name)))throw Error(`“${name}” trùng tên hoặc đã có đội. Hãy thêm biệt danh để phân biệt.`)
  used.add(key(name))
 }
 const total=teams.length+men.length/2
 if(!Number.isInteger(count)||count<1||count>total)throw Error(`Chọn từ 1 đến ${total} bảng.`)
 const plan=groups.length?groups.map(({id,name})=>({id,name,teams:[]})):Array.from({length:count},(_,i)=>({name:groupName(i),teams:[]}))
 const pool=[]
 for(const {id,name} of teams){
  const link=links.find(l=>l.team_id===id)
  const group=link&&plan.find(g=>g.id===link.group_id)
  if(link&&!group)throw Error('Bảng đã thay đổi. Vui lòng tải lại.')
  ;(group?group.teams:pool).push({id,name})
 }
 // Keep the first two entries from each list together across redraws.
 const rosters=[[...shuffle(men.slice(0,2)),...shuffle(women.slice(0,2))]]
 const male=shuffle(men.slice(2)),female=shuffle(women.slice(2))
 for(let i=0;i<male.length;i+=2){
  rosters.push([male[i],male[i+1],female[i],female[i+1]])
 }
 const names=new Set(teams.map(t=>key(t.name)))
 let number=1
 for(const players of shuffle(rosters)){
  while(names.has(key('Đội '+number)))number++
  pool.push({name:'Đội '+number++,players})
 }
 for(const team of shuffle(pool)){
  const smallest=plan.reduce((a,b)=>a.teams.length<=b.teams.length?a:b)
  smallest.teams.push(team)
 }
 return plan
}

export async function openMlpDraw({modal,db,client,teams,players,shuffle,groupName,esc,done}){
 modal.innerHTML=`<div class="overlay"><section class="modal mlp-draw" role="dialog" aria-modal="true" aria-labelledby="mlpTitle">
 <div class="modalhead"><h2 id="mlpTitle">Xé Túi Mù · MLP</h2><button type="button" class="x" aria-label="Đóng">×</button></div>
 <p>Mỗi dòng một VĐV. Mỗi đội gồm 2 nam và 2 nữ.</p>
 <div class="mlp-columns"><label>Nam <span id="menCount">0</span><textarea id="men" rows="6" placeholder="Nam 1&#10;Nam 2"></textarea></label>
 <label>Nữ <span id="womenCount">0</span><textarea id="women" rows="6" placeholder="Nữ 1&#10;Nữ 2"></textarea></label></div>
 <div class="mlp-options"><label>Số bảng<input type="number" id="mlpCount" min="1" value="1"></label><button id="mlpRandom" disabled>Random đội</button></div>
 <p id="mlpHint">Đang kiểm tra bảng và lịch đấu…</p><div id="mlpPreview"></div>
 <p id="mlpMessage" role="status"></p><button id="mlpSave" class="wide" hidden>Lưu đội và chia bảng</button>
 </section></div>`
 const root=modal.querySelector('.mlp-draw'),get=id=>root.querySelector('#'+id)
 const close=root.querySelector('.x'),random=get('mlpRandom'),save=get('mlpSave'),hint=get('mlpHint'),message=get('mlpMessage')
 const men=get('men'),women=get('women'),count=get('mlpCount'),preview=get('mlpPreview')
 let plan=null,busy=false
 close.onclick=()=>{if(!busy)modal.replaceChildren()}
 function reset(){
  get('menCount').textContent=lines(men.value).length
  get('womenCount').textContent=lines(women.value).length
  plan=null;save.hidden=true;preview.replaceChildren();message.textContent=''
 }
 men.oninput=women.oninput=count.oninput=reset
 const results=await Promise.all([
  db.from('groups').select('id,name').order('group_order'),
  db.from('group_teams').select('group_id,team_id'),
  db.from('matches').select('id').limit(1)
 ])
 if(!root.isConnected)return
 if(results.some(r=>r.error)){hint.textContent='Không tải được bảng. Hãy đóng và mở lại.';return}
 const [groups,links,matches]=results.map(r=>r.data)
 if(matches.length){hint.textContent='Đã có lịch đấu. Không thể thêm đội bằng Xé Túi Mù.';return}
 if(groups.length){count.value=groups.length;count.disabled=true}
 hint.textContent=groups.length?'Giữ nguyên đội đã có bảng. Đội mới sẽ vào bảng ít đội nhất.':'Các đội sẽ được chia đều theo số bảng đã chọn.'
 random.disabled=false
 random.onclick=()=>{
  reset()
  try{
   plan=drawMlp({men:lines(men.value),women:lines(women.value),count:Number(count.value),teams,groups,links,players,shuffle,groupName})
   preview.innerHTML=plan.map(g=>`<article><b>Bảng ${esc(g.name)} · ${g.teams.length} đội</b>${g.teams.map(t=>`<div><strong>${esc(t.name)}</strong>${t.players?`<div>Nam · ${t.players.slice(0,2).map(esc).join(' / ')}</div><div>Nữ · ${t.players.slice(2).map(esc).join(' / ')}</div>`:' · Đã có'}</div>`).join('')}</article>`).join('')
   save.hidden=false
   if(plan.some(g=>g.teams.length<2))message.textContent='Có bảng chưa đủ 2 đội để thi đấu.'
   else message.textContent='Có thể bấm Random đội để bốc lại trước khi lưu.'
  }catch(e){message.textContent=e.message}
 }
 save.onclick=async()=>{
  if(!plan||busy)return
  busy=true
  for(const el of [close,men,women,count,random,save])el.disabled=true
  message.textContent='Đang lưu đội và bảng…'
  try{
   const {error}=await client.rpc('pantry_save_mlp_draw',{p_event:db.event.id,p_groups:plan}).setHeader('x-client-info','pantry-event/'+db.event.id)
   if(error)throw error
  }catch(e){
   busy=false
   for(const el of [close,men,women,random,save])el.disabled=false
   count.disabled=groups.length>0
   message.textContent=e.message
   return
  }
  if(root.isConnected)done()
 }
}
