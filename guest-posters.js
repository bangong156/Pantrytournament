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
 let list=[],index=0,slides=[]
 function show(i){
  index=(i+list.length)%list.length
  const t=list[index]
  selection.id=jump.value=t.id
  for(const [id,item] of details)item.hidden=id!==t.id
  slides.forEach((slide,j)=>{
   const delta=(j-index+list.length)%list.length
   const pos=!delta?0:delta===1?1:delta===list.length-1?-1:2
   slide.dataset.pos=pos
   slide.tabIndex=pos===0?0:-1
   slide.setAttribute('aria-hidden',pos===2)
   const img=slide.querySelector('img')
   if(pos!==2&&img&&!img.src)img.src=img.dataset.src
  })
  $('.gp-counter').innerHTML=list.length>1?`<b>${String(index+1).padStart(2,'0')}</b><span style="--pages:${list.length};--page:${index}"></span>${String(list.length).padStart(2,'0')}`:''
 }
 function choose(k,id){
  list=lists[k]
  tabs.forEach(btn=>btn.setAttribute('aria-pressed',btn.dataset.kind===k))
  stage.classList.toggle('gp-single',list.length===1)
  slides=list.map((t,j)=>{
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
    if(j!==index)return show(j)
    const img=slide.querySelector('img')
    if(!img)return info(t.id)
    const large=dialog.querySelector('img')
    large.src=img.src;large.alt=img.alt
    dialog.showModal()
   }
   return slide
  })
  film.replaceChildren(...slides)
  show(Math.max(0,list.findIndex(t=>t.id===id)))
 }
 dialog.onclick=()=>dialog.close()
 if(!details.size){root.innerHTML='<p>Chưa có giải đấu.</p>';return}
 tabs.forEach(btn=>btn.onclick=()=>choose(btn.dataset.kind))
 jump.onchange=()=>choose(keys.find(k=>lists[k].some(t=>t.id===jump.value)),jump.value)
 $('.gp-prev').onclick=()=>show(index-1)
 $('.gp-next').onclick=()=>show(index+1)
 stage.onkeydown=e=>{
  if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return
  e.preventDefault();show(index+(e.key==='ArrowLeft'?-1:1))
  if(e.target.classList.contains('gp-slide'))slides[index].focus({preventScroll:true})
 }
 let start,swiped=false
 film.onpointerdown=e=>{if(e.isPrimary){start=[e.clientX,e.clientY];swiped=false}}
 film.onpointercancel=film.onpointerleave=()=>{start=null}
 film.onpointerup=e=>{
  if(!start||!e.isPrimary)return
  const dx=e.clientX-start[0],dy=e.clientY-start[1]
  start=null
  if(Math.abs(dx)>35&&Math.abs(dx)>Math.abs(dy)){
   swiped=true;show(index+(dx<0?1:-1))
  }
 }
 film.addEventListener('click',e=>{if(swiped&&e.detail){e.stopPropagation();swiped=false}},true)
 choose(keys.find(k=>lists[k].some(t=>t.id===selection.id))||keys.find(k=>lists[k].length),selection.id)
}
