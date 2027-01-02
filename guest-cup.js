import {knockoutStages,knockoutLabel,sourceLabel} from './knockout-engine.js'
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>'&#'+ch.charCodeAt(0)+';')
const icons={
 home:'M3 10 12 3l9 7v11h-6v-8H9v8H3z',
 cup:'M6 3h12v6a6 6 0 0 1-12 0zm0 2H2q0 7 5 7m11-7h4q0 7-5 7M12 15v6m-5 0h10',
 play:'M6 3v18l14-9Z',
 rank:'M4 20V10h4v10zm6 0V4h4v16zm6 0v-7h4v7z',
 person:'M7 7a5 5 0 1 0 10 0 5 5 0 0 0-10 0M3 21a9 7 0 0 1 18 0Z',
 share:'M9 11l7-5M9 13l7 5M3 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0M16 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0M16 19a3 3 0 1 0 6 0 3 3 0 1 0-6 0'
}
const icon=k=>`<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="${k==='play'?'currentColor':'none'}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[k]}"/></svg>`
const label=g=>/^bảng\s/i.test(g.name)?g.name:'Bảng '+g.name

export function guestRounds({bracket,matches,teamMap},renderCard,tree=''){
 if(!bracket.length)return tree
 const ready=new Set(matches.map(m=>m.id))
 const isB=m=>m.match_code?.startsWith('B-')
 const split=bracket.some(isB)
 const stages=[...new Set([...knockoutStages,...bracket.map(m=>m.stage)])].filter(s=>bracket.some(m=>m.stage===s))
 const rows=stages.map(stage=>({
  stage,games:bracket.filter(m=>m.stage===stage).sort((a,b)=>(a.scheduled_order??Infinity)-(b.scheduled_order??Infinity)||String(a.match_code).localeCompare(String(b.match_code),'vi',{numeric:true}))
 }))
 const initial=rows.find(r=>r.games.some(m=>m.status==='playing'))||rows.find(r=>r.games.some(m=>m.status!=='completed'))||rows[rows.length - 1]
 function card(m){
  if(ready.has(m.id))return renderCard(m)
  const side=i=>esc(sourceLabel(m,i,bracket,teamMap).replace('Thắng chưa xác định','Chưa xác định'))
  return `<article class="gc-wait"><small>${esc(m.match_code)}</small><div>${side(1)}<br>${side(2)}</div></article>`
 }
 function section(games,label){
  if(!games.length)return ''
  return `<h3 class="gc-progress">${label} · ${games.filter(m=>m.status==='completed').length}/${games.length} trận</h3><div class="public-hub-match-list">${games.map(card).join('')}</div>`
 }
 return `<div class="gc-filters gc-rounds" role="group" aria-label="Vòng đấu Knockout" data-initial="${tree?'tree':esc(initial.stage)}">
  ${tree?'<button data-round="tree">Toàn nhánh</button>':''}
  ${rows.map(({stage})=>`<button data-round="${esc(stage)}">${esc(knockoutLabel(stage))}</button>`).join('')}
 </div>${tree?`<div data-round-panel="tree">${tree}</div>`:''}
 ${rows.map(({stage,games})=>`<div data-round-panel="${esc(stage)}" hidden>${split?section(games.filter(m=>!isB(m)),'Seri A')+section(games.filter(isB),'Seri B'):section(games,esc(knockoutLabel(stage)))}</div>`).join('')}`
}

function standingsTeam(c,row){
 const roster=c.members[row.id]
 const players=roster?.length?roster:String(row.name||'').split(' - ')
 const profiles=c.portraits?.get(row.id)
 const faces=players.slice(0,2).map((name,index)=>{
  const profile=profiles?.[index]
  const url=profile?.player_name===name?profile?.avatar_url:null
  const photo=typeof url==='string'&&url.startsWith('https://')
   ?`<img src="${esc(url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`:''
  const initial=String(name).trim().split(/\s+/).pop()[0]?.toUpperCase()
  return `<span class="roster-portrait">${esc(initial)}${photo}</span>`
 }).join('')
 const title=players.length===2&&players.join(' - ')===row.name
  ?players.map(esc).join('<span class="gc-partner-separator"> - </span>'):esc(row.name)
 return `<span class="gc-team"><span class="gc-faces" aria-hidden="true">${faces}</span><span>${title}</span></span>`
}

function schedule(c,tab,fixtures){
 const groups=c.groups.slice()
 if(tab==='matches'&&c.bracket.length)groups.push({id:null,name:'Knockout'})
 if(!groups.length)return '<p class="gc-empty">Chưa chia bảng cho nội dung này.</p>'
 return `<div class="gc-filters">${groups.map(g=>`<button data-group-choice="${esc(g.id||'ko')}">${esc(g.id?label(g):g.name)}</button>`).join('')}</div>`+
 groups.map((g,i)=>{
  if(!g.id)return `<section data-group-panel="ko" class="gc-panel" hidden><h2>Knockout</h2>${fixtures[i]}</section>`
  const rows=c.standings.find(s=>s.group.id===g.id)?.rows||[]
  const games=c.matches.filter(m=>g.id?m.group_id===g.id:m.stage!=='group')
  const courts=[...new Set(games.map(m=>m.court_number).filter(Boolean))].sort((a,b)=>a-b)
  const played=games.filter(m=>m.status==='completed').length
  const heading=`<h2>${esc(label(g))}</h2><p>${played}/${games.length} trận${courts.length?' · Sân '+esc(courts.join(', ')):''}</p>`
  const table=rows.length?`<div class="gc-list" role="group" aria-label="Xếp hạng ${esc(label(g))}">
   <div class="gc-list-top">${icon('rank')}${heading}</div>
   <div class="gc-line"><span>Đội</span><span>T</span><span>B</span><span>HS</span><span>Hạng</span></div>
   ${rows.map((r,index)=>{
    const rank=played?index+1:'–'
    return `<button class="gc-line" data-rank="${rank}" data-public-team="${esc(r.id)}" aria-label="${esc(r.name)}, ${r.w} thắng, ${r.l} thua, hiệu số ${r.diff}${played?', hạng '+rank:''}">
     ${standingsTeam(c,r)}<span>${r.w}</span><span>${r.l}</span><span>${r.diff>0?'+':''}${r.diff}</span><b>${rank}</b><span aria-hidden="true">›</span>
    </button>`
   }).join('')}
   <small><b>T</b> thắng · <b>B</b> thua · <b>HS</b> hiệu số</small>
  </div>`:''
  return `<section data-group-panel="${esc(g.id)}" class="gc-panel" hidden>${table||heading}${fixtures[i]||(!table?'<p>Chưa có đội.</p>':'')}</section>`
 }).join('')
}

export function cupView({c,events,event,tab,tabs,poster,signup,date,content,fixtures,summary,state,problem}){
 const live=c.matches.some(m=>m.status==='playing')
 const menu=events.map(e=>`<button data-public-event="${esc(e.id)}" aria-pressed="${event.id===e.id}">${esc(e.name)}${event.id===e.id?'<span>✓</span>':''}</button>`).join('')
 return `<main class="guest-cup" data-scope="${esc(event.id)}">
 ${poster?`<a class="gc-poster" href="${esc(poster)}" target="_blank" rel="noopener"><img src="${esc(poster)}" alt="Poster ${esc(c.t.name)}"></a>`:'<div class="gc-brand"><b>THE PANTRY</b><span>P I C K L E B A L L</span><i></i></div>'}
 <div class="gc-top"><div><h1>${esc(c.t.name)}${live?'<i></i>':''}</h1><div class="gc-meta">${esc(date)}${c.t.start_time?' · '+esc(c.t.start_time.slice(0,5)):''}${state?`<small>${esc(state)}</small>`:''}</div></div><div class="gc-tools"><button type="button" class="gc-ref" id="beReferee" aria-label="Tôi là trọng tài" title="Tôi là trọng tài">Trọng tài</button><button id="shareTournament" aria-label="Chia sẻ giải">${icon('share')}</button></div></div>
 <div id="shareFeedback" role="status"></div>
 <nav class="gc-tabs" aria-label="Xem giải">${tabs.map(([key,title])=>`<button data-public-tab="${key}" ${tab===key?'aria-current="page"':''}>${title}</button>`).join('')}</nav>
 <details class="gc-picker"><summary><span><small>Nội dung thi đấu</small>${esc(event.name)}${event.start_time?' · '+esc(event.start_time.slice(0,5)):''}</span><i></i></summary><div>${menu}</div></details>
 ${problem?'<p role="alert">Chưa tải được tiến độ thi đấu.</p>':''}
 ${tab==='overview'?`<p class="gc-summary">${esc(summary)}<span data-live-count></span></p>${signup?`<a class="gc-signup" href="${esc(signup)}">Đăng ký giải →</a>`:''}<div id="spectatorNext"></div>`:''}
 <div class="gc-content public-hub-view">${tab==='matches'?schedule(c,tab,fixtures):tab==='video'?'<h2>Trực tiếp và xem lại</h2><p class="gc-empty" id="gc-stream-note">Đang tìm trận phát trực tiếp…</p>'+fixtures.join(''):content}</div>
 <nav class="gc-dock" aria-label="Điều hướng"><button id="publicBack">${icon('home')}Trang chủ</button><button data-public-tab="matches" class="gc-current">${icon('cup')}Giải đấu</button><button data-public-tab="video" aria-label="LIVE · Xem trực tiếp và xem lại" class="gc-live">${icon('play')}LIVE</button><a href="/athletes#list">${icon('rank')}VĐV</a><a href="/athletes#register">${icon('person')}Tạo hồ sơ</a></nav>
 </main><div id="modal"></div>`
}

export function bindCup(previous,previousRound){
 const root=document.querySelector('.guest-cup')
 const picker=root.querySelector('details')
 root.addEventListener('click',e=>{if(!picker.contains(e.target))picker.open=false})
 root.addEventListener('keydown',e=>{if(e.key==='Escape'&&picker.open){picker.open=false;picker.querySelector('summary').focus()}})
 const buttons=[...root.querySelectorAll('[data-group-choice]')]
 function select(id){
  buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.groupChoice===id)))
  root.querySelectorAll('[data-group-panel]').forEach(p=>p.hidden=p.dataset.groupPanel!==id)
 }
 buttons.forEach(b=>b.onclick=()=>select(b.dataset.groupChoice))
 select((buttons.find(b=>b.dataset.groupChoice===previous)||buttons[0])?.dataset.groupChoice)
 const rounds=[...root.querySelectorAll('[data-round]')]
 function selectRound(stage){
  rounds.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.round===stage)))
  root.querySelectorAll('[data-round-panel]').forEach(p=>p.hidden=p.dataset.roundPanel!==stage)
 }
 rounds.forEach(b=>b.onclick=()=>selectRound(b.dataset.round))
 if(rounds.length)selectRound(rounds.some(b=>b.dataset.round===previousRound)?previousRound:root.querySelector('.gc-rounds').dataset.initial)
 const bar=root.querySelector('.gc-tabs'),active=bar.querySelector('[aria-current]')
 if(active)bar.scrollLeft=active.offsetLeft-(bar.clientWidth-active.offsetWidth)/2
}

export function showVideoGames(streams,failed){
 const note=document.querySelector('#gc-stream-note')
 if(!note)return
 const ids=new Set(streams.map(s=>s.match_id))
 let count=0
 document.querySelectorAll('.gc-content .public-hub-match-card').forEach(card=>{
  const slot=card.querySelector('[data-public-video]')
  card.hidden=!ids.has(slot.dataset.publicVideo)&&slot.dataset.hasReplay!=='true'
  if(!card.hidden)count++
 })
 note.hidden=!!count
 note.textContent=failed?'Chưa tải được video. Hệ thống sẽ tự thử lại.':'Chưa có trận trực tiếp hoặc video xem lại trong nội dung này.'
}
