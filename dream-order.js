import './dream-order.css'

export function mountDreamOrder(client,event,match,teams,token=null){
 const list=document.querySelector('#modal .mlp-game-list')
 if(!list)return
 const box=document.createElement('details')
 box.className='dream-order'
 box.innerHTML='<summary>Xếp thứ tự đánh đơn</summary><section></section>'
 list.lastElementChild.before(box)
 const panel=box.querySelector('section')
 const request=(order=null,revision=null)=>client.rpc('pantry_dream_order',{
  p_match:match.id,p_token:token,p_order:order,p_revision:revision
 }).setHeader('x-client-info','pantry-event/'+event.id)
 let busy=false,dirty=false
 box.ontoggle=async()=>{
  if(!box.open||busy||dirty)return
  busy=true
  panel.textContent='Đang tải đội hình…'
  try{
   const {data,error}=await request()
   if(error)throw error
   panel.innerHTML='<div class="dream-grid"><small>Lượt</small><strong></strong><strong></strong></div><p role="status"></p>'
   const grid=panel.firstElementChild,note=panel.lastElementChild
   const order=data.lineup.slice(),fields=[]
   const name=id=>data.names[data.ids.indexOf(id)]
   grid.querySelectorAll('strong').forEach((el,i)=>el.textContent=teams[i?match.team2_id:match.team1_id])
   if(!data.editable&&!data.saved){panel.textContent='Chưa lưu thứ tự đánh đơn.';return}
   const save=document.createElement('button')
   save.type='button'
   save.textContent='Lưu thứ tự cả hai đội'
   function sync(){
    fields.forEach((field,i)=>field.value=order[i])
    dirty=order.some((id,i)=>id!==data.lineup[i])
    save.disabled=data.saved&&!dirty
    note.textContent=dirty?'Đã đổi lượt, chưa lưu.':data.saved?'Đã lưu thứ tự cả hai đội.':'Chọn tên để đổi chỗ hai VĐV cùng đội.'
   }
   for(let row=0;row<4;row++){
    const label=document.createElement('b')
    label.textContent=row+1
    grid.append(label)
    for(const side of [0,1]){
     const i=row+side*4
     if(!data.editable){
      const player=document.createElement('span')
      player.textContent=name(order[i]);grid.append(player);continue
     }
     const field=document.createElement('select')
     field.setAttribute('aria-label',teams[side?match.team2_id:match.team1_id]+' · Lượt '+(row+1))
     for(const id of data.ids.slice(side*4,side*4+4))field.add(new Option(name(id),id))
     field.onchange=()=>{
      const j=order.indexOf(field.value)
      ;[order[i],order[j]]=[order[j],order[i]]
      sync()
     }
     fields[i]=field
     grid.append(field)
    }
   }
   sync()
   if(!data.editable)return
   panel.append(save)
   save.onclick=async()=>{
    busy=true
    fields.forEach(el=>el.disabled=true)
    save.disabled=true;note.textContent='Đang lưu…'
    try{
     const result=await request(order,data.revision)
     if(result.error)throw result.error
     Object.assign(data,result.data)
     sync()
    }catch(e){
     note.textContent=e.message
     if(e.message.includes('Thứ tự đã thay đổi'))dirty=false
     save.disabled=false
    }finally{busy=false;fields.forEach(el=>el.disabled=false)}
   }
  }catch(e){panel.textContent=e.message}
  finally{busy=false}
 }
}
