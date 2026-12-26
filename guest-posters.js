import './guest-posters.css'

export function mountPosters(root,{live,upcoming,completed,selection,esc,posterUrl,signupUrl,eventType,eventFormat,date,info,open}){
 const lists={live,upcoming,completed}
 const labels={live:'Đang đấu',upcoming:'Sắp diễn ra',completed:'Đã kết thúc'}
 const keys=Object.keys(lists).filter(key=>key!=='live'||live.length)
 const when=t=>esc(date(t.start_date))+(t.start_time?' · '+esc(t.start_time.slice(0,5)):'')
 const arrow='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>'
 root.innerHTML=`<div class="gp-heading"><h1>Giải đấu</h1>
  <label class="gp-jump"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h3m3 0h12M3 12h3m3 0h12M3 18h3m3 0h12"/></svg>Chọn nhanh
  <select aria-label="Chọn nhanh giải đấu">${keys.map(k=>`<optgroup label="${labels[k]}">${lists[k].map(t=>`<option value="${esc(t.id)}">${esc(t.name)} · ${when(t)}</option>`).join('')}</optgroup>`).join('')}</select></label></div>
  <div class="gp-tabs">${keys.map(k=>`<button data-kind="${k}" ${lists[k].length?'':'disabled'}>${labels[k]} <span>${lists[k].length}</span></button>`).join('')}</div>
  <div class="gp-stage" role="region" aria-label="Poster giải đấu" tabindex="0">
   <div class="gp-film"></div>
   <button class="gp-prev" aria-label="Giải trước">${arrow}</button><button class="gp-next" aria-label="Giải tiếp theo">${arrow}</button>
  </div>
  <div class="gp-counter"></div><div class="gp-details" aria-live="polite"></div>
  <dialog aria-label="Poster phóng to"><button aria-label="Đóng poster">×</button><img alt=""></dialog>`
 const $=s=>root.querySelector(s),stage=$('.gp-stage'),film=$('.gp-film'),dialog=$('dialog'),jump=$('select')
 const tabs=[...root.querySelectorAll('[data-kind]')]
 const details=new Map()
 for(const k of keys)for(const t of lists[k]){
  const item=document.createElement('article'),url=signupUrl(t.id,t.registration_url,t.signupOpen)
  item.hidden=true
  item.innerHTML=`<div class="gp-meta">${when(t)} <span>·</span> ${eventFormat(t)}</div>
   <h2>${esc(t.name)}</h2>
   <div class="gp-actions">
    ${url?`<a href="${esc(url)}" ${url.startsWith('/')?'':'target="_blank" rel="noopener noreferrer"'}>Đăng ký giải ↗</a>`:''}
    <button class="gp-info">Thông tin</button><button class="gp-open">${k==='live'?'Xem giải':k==='completed'?'Kết quả':'Chi tiết giải'} →</button>
   </div>${k==='live'?`<div data-progress="${esc(t.id)}"></div>`:''}`
  item.querySelector('.gp-info').onclick=()=>info(t.id)
  item.querySelector('.gp-open').onclick=()=>open(t.id)
  $('.gp-details').append(item)
  details.set(t.id,item)
 }
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 const wrap=(value,n)=>((value%n)+n)%n
 let list=[],index=0,slides=[],position=0,target=0,frame=0,drag=null,swiped=false
 // position is measured in poster widths. Only the current neighbourhood moves.
 function paint(){
  const n=slides.length,center=Math.round(position)
  for(let i=-2;i<=2;i++){
   if(n===1&&i!==0)continue
   const slide=slides[wrap(center+i,n)]
   const x=center+i-position,d=Math.abs(x),edge=Math.min(1,d)
   slide.style.transform=`translate3d(${x*103}%,0,0) scale(${1-.14*edge})`
   slide.style.opacity=Math.max(0,1-.38*edge-.62*Math.max(0,d-1))
   slide.style.pointerEvents=d>=1.8?'none':''
   slide.style.zIndex=d<.5?'2':'1'
  }
 }
 function settle(){
  cancelAnimationFrame(frame)
  const from=position,start=performance.now()
  const duration=Math.min(390,180+190*Math.abs(target-from))
  function tick(now){
   const t=reduced.matches?1:Math.max(0,Math.min(1,(now-start)/duration))
   position=target+(from-target)*(1-t)**3
   paint()
   frame=t<1&&root.isConnected?requestAnimationFrame(tick):0
  }
  tick(start)
 }
 function show(i,instant=false){
  target=i
  index=wrap(i,list.length)
  const t=list[index]
  selection.id=jump.value=t.id
  for(const [id,item] of details)item.hidden=id!==t.id
  slides.forEach((slide,j)=>{
   const distance=slides.length===1?0:wrap(j-target+2,slides.length)-2
   const visible=Math.abs(distance)<=2
   if(visible&&Math.abs(distance)===2){slide.style.opacity=0;slide.style.pointerEvents='none'}
   slide.hidden=!visible
   slide.dataset.pos=distance
   slide.tabIndex=distance===0?0:-1
   slide.setAttribute('aria-hidden',distance!==0)
   const img=slide.querySelector('img')
   if(visible&&img&&!img.src)img.src=img.dataset.src
  })
  if(instant||Math.abs(position-target)>1.99)position=target
  settle()
  $('.gp-counter').innerHTML=list.length>1?`<b>${String(index+1).padStart(2,'0')}</b><span style="--pages:${list.length};--page:${index}"></span>${String(list.length).padStart(2,'0')}`:''
 }
 function choose(k,id){
  list=lists[k]
  tabs.forEach(btn=>btn.setAttribute('aria-pressed',btn.dataset.kind===k))
  stage.classList.toggle('gp-single',list.length===1)
  drag=null
  // Short lists need a separate neighbour on each side when wrapping.
  const copies=list.length===1?1:Math.ceil(5/list.length)
  slides=Array.from({length:list.length*copies},(_,j)=>{
   const t=list[j%list.length]
   const url=posterUrl(t.id,t.poster_path),slide=document.createElement('button')
   slide.className='gp-slide'
   slide.setAttribute('aria-label','Giải '+t.name)
   slide.innerHTML=`<span class="gp-art"><small>THE PANTRY / ${eventType(t)}</small><strong>${esc(t.name)}</strong><small>${when(t)}</small></span>`
   if(url){
    const image=new Image()
    image.alt='Poster '+t.name
    image.dataset.src=url
    image.draggable=false
    image.onerror=()=>image.remove()
    slide.append(image)
   }
   slide.onclick=()=>{
    const offset=Number(slide.dataset.pos)
    if(offset)return show(target+offset)
    const img=slide.querySelector('img')
    if(!img)return info(t.id)
    const large=dialog.querySelector('img')
    large.src=img.src;large.alt=img.alt
    dialog.showModal()
   }
   return slide
  })
  film.replaceChildren(...slides)
  show(Math.max(0,list.findIndex(t=>t.id===id)),true)
 }
 dialog.onclick=()=>dialog.close()
 if(!details.size){root.innerHTML='<p>Chưa có giải đấu.</p>';return}
 tabs.forEach(btn=>btn.onclick=()=>choose(btn.dataset.kind))
 jump.onchange=()=>choose(keys.find(k=>lists[k].some(t=>t.id===jump.value)),jump.value)
 $('.gp-prev').onclick=()=>show(target-1)
 $('.gp-next').onclick=()=>show(target+1)
 stage.onkeydown=e=>{
  if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return
  e.preventDefault();show(target+(e.key==='ArrowLeft'?-1:1))
  if(e.target.classList.contains('gp-slide'))slides[wrap(target,slides.length)].focus({preventScroll:true})
 }
 film.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return
  swiped=false
  if(list.length<2)return
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,last:e.clientX,time:e.timeStamp,
   speed:0,step:film.querySelector('[data-pos="0"]').offsetWidth*1.03}
 }
 film.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y
  if(!swiped){
   if(Math.max(Math.abs(dx),Math.abs(dy))<6)return
   if(Math.abs(dy)>Math.abs(dx)){drag=null;return}
   swiped=true
   film.setPointerCapture(e.pointerId)
   cancelAnimationFrame(frame)
   drag.origin=position
  }
  drag.speed=(e.clientX-drag.last)/Math.max(8,e.timeStamp-drag.time)
  drag.last=e.clientX
  drag.time=e.timeStamp
  position=Math.max(target-1,Math.min(target+1,drag.origin-dx/drag.step))
  cancelAnimationFrame(frame)
  frame=requestAnimationFrame(paint)
 }
 function release(e){
  if(!drag||drag.id!==e.pointerId)return
  const gesture=drag
  drag=null
  if(!swiped)return
  cancelAnimationFrame(frame)
  const dx=gesture.last-gesture.x
  const flick=e.timeStamp-gesture.time<90&&Math.abs(gesture.speed)>.45&&Math.abs(dx)>14
  const advance=e.type==='pointerup'&&(flick||Math.abs(dx)>Math.min(54,gesture.step*.18))
  if(advance)show(target-Math.sign(flick?gesture.speed:dx))
  else settle()
 }
 film.onpointerup=film.onpointercancel=release
 film.onlostpointercapture=e=>{if(e.target===film)release(e)}
 film.onpointerleave=e=>{if(!swiped&&drag?.id===e.pointerId)drag=null}
 film.addEventListener('click',e=>{if(swiped&&e.detail){e.stopPropagation();swiped=false}},true)
 choose(keys.find(k=>lists[k].some(t=>t.id===selection.id))||keys.find(k=>lists[k].length),selection.id)
}
