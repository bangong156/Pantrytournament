import './registration.css';
import './mlp-draw.css';
import {openMlpDraw} from './mlp-draw.js';
import {mountLimits} from './registration-tools.js';
import { pairRatingType } from './pair-rating.js';
import { knockoutPodium, downloadAwardsPoster } from './awards-podium.js'
import { loginEmail } from './account-login.js';
import { rankGroupRows } from './group-ranking.js'
import { mountRefereeTimeouts } from './referee-timeouts.js'
import { secondaryRefereeControls, bindSecondaryRefereeControls, secondaryRefereeLoginMarkup, bindSecondaryRefereeLogin } from './secondary-referee.js'
import { mountOperations, readinessBadge } from './operations.js'
import { ORGANIZER_EXPIRED, organizerFetch, organizerValid, organizerManages } from './organizer-access.js'
import { renderManagedKnockout, publicBracket, bindPublicKnockoutReferee } from './knockout-ui.js'
import { courtLabel, courtOptions, assignCourt, courtConflictMessage } from './match-courts.js'
import { validMatches, nextMatch, matchStatus, summaryText, eventState } from './spectator.js'
import { linkedTournament, shareTournament, publicRoute, competitionURL, matchURL, teamURL, shareMatch, shareTeam } from './public-links.js'
import { spectatorDetail, loadSpectatorDetail } from './spectator-detail.js'
import { mountHomepageVideo, mountPublicVideo, stopPublicVideo } from './video-playback.js'
import { parseRosterRows } from './roster-import.js'
import { competitionClient } from './event-scope.js'
import { createClient } from '@supabase/supabase-js'
import './style.css'
import './mobile.css'
import pantryLogo from './assets/the-pantry-logo.png'
import {cupView,bindCup,showVideoGames} from './guest-cup.js'
const pantryLogoMarkup=(className)=>`<img class="pantry-logo ${className}" src="${pantryLogo}" alt="The Pantry">`
const supabase=createClient('https://duuklzzxpegptsarcbqq.supabase.co','sb_publishable_FmGKX67AD3M4QvCuL3dSyg_w0X5vIX9',{global:{fetch:organizerFetch(()=>String(profile?.role||'').toLowerCase(),()=>setTimeout(()=>organizerBlocked(),0))}})
const app=document.querySelector('#app'); let activeEvent=null, tournamentEvents=[], session=null, profile=null, currentTournament=null, liveTimer=null, liveView=null, liveBusy=false, renderEpoch=0, discoveryTimer=null;
let organizerState=null, organizerTimer=null, managementTournamentId=null;
const isOrganizer=()=>String(profile?.role||'').toLowerCase()==='organizer';
const organizerAccess=tid=>isOrganizer()&&organizerManages(organizerState,tid);
const canOperate=tid=>['admin','staff'].includes(String(profile?.role||'').toLowerCase())||organizerAccess(tid);
async function loadOrganizerState(){
 const {data,error}=await supabase.rpc('organizer_access_state');if(error)throw error;
 organizerState=data;return data;
}
function organizerBlocked(message=ORGANIZER_EXPIRED){
 if(!isOrganizer())return;
 stopLive();renderEpoch++;managementTournamentId=null;
 app.innerHTML=`<main class="wrap"><h1>GIẢI CỦA TÔI</h1><p role="alert">${esc(message)}</p><button id="organizerRetry">Kiểm tra lại quyền</button><button class="ghost" id="organizerPublic">Xem giải công khai</button><button class="ghost" id="organizerLogout">Đăng xuất</button></main>`;
 document.querySelector('#organizerRetry').onclick=dashboard;
 document.querySelector('#organizerPublic').onclick=publicDashboard;
 document.querySelector('#organizerLogout').onclick=async()=>{await supabase.auth.signOut();session=null;profile=null;render()};
}
function watchOrganizerAccess(){
 clearInterval(organizerTimer);if(!isOrganizer())return;
 organizerTimer=setInterval(async()=>{
  if(!isOrganizer()){clearInterval(organizerTimer);return}
  if(!document.querySelector('.workspace,#tournamentCards'))return;
  try{await loadOrganizerState();if(!organizerValid(organizerState))organizerBlocked();
    else if(managementTournamentId&&!organizerAccess(managementTournamentId))organizerBlocked('Bạn không còn được phân công vận hành giải đấu này.');
    else if(document.querySelector('#new'))document.querySelector('#new').hidden=!organizerState.account.can_create_tournaments;
  }catch{organizerBlocked('Không thể xác minh quyền vận hành. Vui lòng thử lại.');}
 },15000);
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
function registrationLink(value){
 const input=String(value||'').trim();
 if(!input||/\s/.test(input))return null;
 try{const url=new URL(input);return url.protocol==='https:'&&url.hostname&&!url.username&&!url.password?url.href:null}catch{return null}
}
async function openTournamentIds(){
 const {data,error}=await supabase.rpc('pantry_open_registrations');
 return new Set((error?[]:data||[]).map(row=>row.tournament_id));
}
function signupUrl(id,external,open){
 return registrationLink(external)||(open?'/athletes.html?registerFor='+encodeURIComponent(id)+'#join':null);
}
function stopLive(){stopPublicVideo();if(liveTimer)clearInterval(liveTimer);if(discoveryTimer)clearInterval(discoveryTimer);discoveryTimer=null;liveTimer=null;liveView=null;liveBusy=false}
function startLive(view,refresh,interval=15000){stopLive();liveView=view;liveTimer=setInterval(async()=>{if((view.startsWith('public:')&&(document.hidden||document.querySelector('.gc-picker[open]')))||liveBusy||liveView!==view||document.querySelector('#modal')?.hasChildNodes()||document.activeElement?.matches('input[type=number],.match-court-select'))return;if(view.startsWith('ref:')&&[...document.querySelectorAll('[data-ref-s1],[data-ref-s2]')].some(x=>x.value!==x.dataset.original))return;if(view.startsWith('admin:matches:')&&[...document.querySelectorAll('[data-s1],[data-s2]')].some(x=>x.value!==x.dataset.original))return;liveBusy=true;try{await refresh()}catch(error){console.error('Live refresh:',error)}finally{liveBusy=false}},interval)}
function clearRefereeSession(tid){localStorage.removeItem(`pantry_ref_${tid}`);if(localStorage.getItem('pantry_ref_active')===tid)localStorage.removeItem('pantry_ref_active')}
async function validRefereeSession(tid,token){const {data,error}=await supabase.rpc('get_referee_session',{p_session_token:token});if(error)throw error;const row=data?.[0];return row?.tournament_id===tid?row:null}
async function refereeWriteError(tid,token,error){try{if(!await validRefereeSession(tid,token)){clearRefereeSession(tid);await publicTournament(tid);return false}}catch{}alert(error.message);return true}
async function restoreRefereeSession(){
 const preferred=localStorage.getItem('pantry_ref_active'),ids=[...new Set([preferred,...Object.keys(localStorage).filter(k=>k.startsWith('pantry_ref_')&&k!=='pantry_ref_active').map(k=>k.slice(11))].filter(Boolean))];
 let fallback=null;
 for(const tid of ids){
  let saved;try{saved=JSON.parse(localStorage.getItem(`pantry_ref_${tid}`)||'null')}catch{}
  if(!saved?.session_token){clearRefereeSession(tid);fallback??=tid;continue}
  let row;try{row=await validRefereeSession(tid,saved.session_token)}catch(error){console.error('Referee session check:',error);await publicTournament(tid);return true}
  if(row){localStorage.setItem('pantry_ref_active',tid);await refereeConsole(tid,row.session_token,row);return true}
  clearRefereeSession(tid);fallback??=tid;
 }
 if(fallback){await publicTournament(fallback);return true}
 return false;
}
async function getOrCreatePlayer(fullName, gender=null){
  if(isOrganizer()){
    const {data,error}=await supabase.rpc('organizer_roster_player',{p_tournament:activeEvent?.tournament_id,p_name:fullName,p_gender:gender}).single();
    if(error)throw error;return data;
  }
  const name=String(fullName||'').trim();
  if(!name) throw new Error('Tên VĐV không được để trống.');
  const {data:existing,error:findError}=await supabase.from('players').select('*').eq('full_name',name).limit(1);
  if(findError) throw findError;
  if(existing?.length){
    const player=existing[0];
    if(gender && gender!=='any' && !player.gender){
      const {data:updated,error:updateError}=await supabase.from('players').update({gender}).eq('id',player.id).select().single();
      if(updateError) throw updateError;
      return updated;
    }
    return player;
  }
  const payload={full_name:name};
  if(gender && gender!=='any') payload.gender=gender;
  const {data,error}=await supabase.from('players').insert(payload).select().single();
  if(error) throw error;
  return data;
}
async function boot(){if(new URLSearchParams(location.search).has('broadcaster')){const {renderBroadcaster}=await import('./video-ui.js');return renderBroadcaster(app,supabase)}const linked=linkedTournament(location.search);if(linked){const params=new URLSearchParams(location.search);if(['event','match','team'].some(key=>params.has(key)))return openPublicLink(location.search);return params.get('view')==='info'?publicTournamentInfo(linked):publicTournament(linked);}({data:{session}}=await supabase.auth.getSession()); if(session){const {data}=await supabase.from('profiles').select('*').eq('id',session.user.id).single();profile=data;return render()}if(await restoreRefereeSession())return;render()}
function render(){syncBudgetAccess(session);if(!session)return publicDashboard(); dashboard()}

const vietnamToday=()=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(p=>[p.type,p.value]));return `${parts.year}-${parts.month}-${parts.day}`};
const eventDate=date=>/^\d{4}-\d{2}-\d{2}$/.test(date||'')?date:String(date||'').slice(0,10);
const displayEventDate=date=>eventDate(date)?.split('-').reverse().join('/')||'—';
const eventCategory=(date,today)=>eventDate(date)>today?'upcoming':eventDate(date)<today?'completed':'live';
const eventType=t=>t.event_type==='minigame'?'MINIGAME':'GIẢI ĐẤU';
const eventFormat=t=>t.format==='mlp'?'Đồng đội / MLP':'Đánh đôi';
function discoveryCard(t,live=false,progress=''){
 const id=esc(t.id),status=live?'🟢 ĐANG DIỄN RA':eventCategory(t.start_date,vietnamToday())==='upcoming'?'📅 SẮP DIỄN RA':'🏆 ĐÃ KẾT THÚC';
 const poster=posterUrl(t.id,t.poster_path),registrationUrl=signupUrl(t.id,t.registration_url,t.signupOpen);
 const visual=poster?`<img class="discovery-poster-image" src="${esc(poster)}" alt="Poster giải ${esc(t.name)}" loading="lazy" decoding="async">`:`<div class="discovery-poster-placeholder"><span>THE PANTRY</span><strong>${esc(t.name)}</strong><small>PICKLEBALL TOURNAMENT</small></div>`;
 const mobilePoster=poster?`<img src="${esc(poster)}" alt="Poster ${esc(t.name)}" loading="lazy" decoding="async">`:`<span class="pantry-mini-poster">THE PANTRY</span>`;
 const mobile=`<div class="pantry-mobile-event"><div class="pantry-mobile-event-top"><div class="pantry-mobile-event-image">${mobilePoster}</div><div class="pantry-mobile-event-summary"><span class="pantry-mobile-event-status">${status}</span><h3>${esc(t.name)}</h3><p>📅 ${esc(displayEventDate(t.start_date))}${t.start_time?' · '+esc(t.start_time.slice(0,5)):''}</p><small>${eventType(t)} · ${eventFormat(t)}</small></div></div><div class="pantry-mobile-event-buttons">${registrationUrl?`<a href="${esc(registrationUrl)}" class="pantry-mobile-register" ${registrationUrl.startsWith('/')?'':'target="_blank" rel="noopener noreferrer"'}>ĐĂNG KÝ GIẢI ↗</a>`:''}<button class="secondary" data-info="${id}">Thông tin</button><button data-hub="${id}">${live?'Xem giải':'Chi tiết giải'} →</button></div></div>`;
 return `<article class="discovery-card ${live?'discovery-live':''}" data-enter-tournament="${id}" tabindex="0" role="link" aria-label="Vào giải ${esc(t.name)}">${mobile}<div class="discovery-poster">${visual}<span class="discovery-poster-status ${live?'live-status':''}">${status}</span></div><div class="discovery-card-body"><div class="discovery-card-top"><span class="pill">${eventType(t)} · ${eventFormat(t)}</span></div><h3>${esc(t.name)}</h3><p class="discovery-date">📆 ${esc(displayEventDate(t.start_date))}${t.start_time?' · '+esc(t.start_time.slice(0,5)):''}</p>${progress}${registrationUrl?`<a class="discovery-register" href="${esc(registrationUrl)}" ${registrationUrl.startsWith('/')?'':'target="_blank" rel="noopener noreferrer"'} aria-label="Đăng ký giải ${esc(t.name)}">ĐĂNG KÝ GIẢI ↗</a>`:'' }<div class="discovery-actions">${live?`<button data-hub="${id}">XEM GIẢI →</button><button class="secondary" data-info="${id}">Thông tin giải</button>`:`<button class="secondary" data-info="${id}">Thông tin giải</button><button data-hub="${id}">Chi tiết giải →</button>`}</div></div></article>`;
}
async function publicDashboard(selectedCategory=null){
 if(typeof history!=='undefined')history.replaceState(null,'',location.pathname);
 stopLive();const epoch=++renderEpoch;
 const [{data:t,error},openIds]=await Promise.all([
  supabase.from('tournaments').select('id,name,event_type,format,start_date,start_time').order('start_date'),
  openTournamentIds()
 ]);
 if(epoch!==renderEpoch)return;
 if(error){app.innerHTML=`<main class="wrap"><p>${esc(error.message)}</p><button id="retryDiscovery">Thử lại</button></main>`;document.querySelector('#retryDiscovery').onclick=()=>publicDashboard();return}
 const {data:posters,error:posterError}=await supabase.from('tournament_info').select('tournament_id,poster_path,registration_url').in('tournament_id',(t||[]).map(x=>x.id).length?(t||[]).map(x=>x.id):['00000000-0000-0000-0000-000000000000']);
 if(epoch!==renderEpoch)return;
 if(posterError)console.warn('Tournament posters unavailable:',posterError.message);
 const posterMap=new Map((posters||[]).map(x=>[x.tournament_id,x]));
 (t||[]).forEach(x=>{const info=posterMap.get(x.id);x.signupOpen=openIds.has(x.id);x.poster_path=info?.poster_path||null;x.registration_url=info?.registration_url||null});
 const today=vietnamToday(),all=t||[],live=all.filter(x=>eventCategory(x.start_date,today)==='live').sort((a,b)=>a.name.localeCompare(b.name,'vi')||a.id.localeCompare(b.id)),upcoming=all.filter(x=>eventCategory(x.start_date,today)==='upcoming').sort((a,b)=>eventDate(a.start_date).localeCompare(eventDate(b.start_date))||a.name.localeCompare(b.name,'vi')),completed=all.filter(x=>eventCategory(x.start_date,today)==='completed').sort((a,b)=>eventDate(b.start_date).localeCompare(eventDate(a.start_date))||a.name.localeCompare(b.name,'vi'));
 const category=selectedCategory==='completed'||selectedCategory==='upcoming'?selectedCategory:upcoming.length?'upcoming':'completed';
 if(epoch!==renderEpoch)return;
 const shown=category==='upcoming'?upcoming:completed;
 app.innerHTML=`<header class="public-header public-home-header"><div class="pantry-header-brand">${pantryLogoMarkup('pantry-logo-public')}<span>Tournament</span></div><div class="homepage-guide-actions" style="display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end"><a href="/athletes.html#list" class="ghost" style="display:inline-flex;align-items:center;white-space:nowrap;padding:9px 12px;border-radius:9px;background:#e8ebdf;color:#2d3924;text-decoration:none;font-weight:800;font-size:12px">Vận Động Viên</a><a href="/athletes.html#register" style="display:inline-flex;align-items:center;white-space:nowrap;padding:9px 12px;border-radius:9px;background:#2d3924;color:#fff;text-decoration:none;font-weight:800;font-size:12px">Đăng Ký VĐV</a><button class="ghost" id="adminLogin">Admin / Staff</button></div></header><main class="wrap discovery-home"><section id="homepageLive" class="discovery-live-section" aria-label="Đang LIVE" hidden><h2>🔴 ĐANG LIVE</h2><div class="discovery-grid"></div></section><div class="hero public-hero"><div><small>THE PANTRY · LIVE TOURNAMENT</small><h1>Pantry đang có gì diễn ra?</h1><p>Khám phá giải đấu, lịch thi đấu và kết quả của The Pantry.</p></div></div>${live.length?`<section class="discovery-live-section" aria-label="Đang diễn ra"><h2><span class="live-dot"></span> ĐANG DIỄN RA</h2><div class="discovery-grid">${live.map(x=>discoveryCard(x,true,`<div data-progress="${esc(x.id)}"></div>`)).join('')}</div></section>`:''}<section class="discovery-browse"><div class="discovery-tabs" role="tablist" aria-label="Danh sách giải"><button role="tab" aria-selected="${category==='upcoming'}" data-category="upcoming" class="${category==='upcoming'?'selected':''}">SẮP DIỄN RA <span>${upcoming.length}</span></button><button role="tab" aria-selected="${category==='completed'}" data-category="completed" class="${category==='completed'?'selected':''}">🏆 Giải đã kết thúc <span>${completed.length}</span></button></div><div class="discovery-grid" role="tabpanel">${shown.map(x=>discoveryCard(x)).join('')||`<p class="discovery-empty">${category==='upcoming'?'Chưa có giải sắp diễn ra.':'Chưa có giải đã kết thúc.'}</p>`}</div></section></main><div id="modal"></div>`;
 mountHomepageVideo(supabase);
 document.querySelector('#adminLogin').onclick=login;
 document.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>publicDashboard(b.dataset.category));
 document.querySelectorAll('[data-hub]').forEach(b=>b.onclick=e=>{e.stopPropagation();publicTournament(b.dataset.hub)});
 document.querySelectorAll('.discovery-register,.pantry-mobile-register').forEach(link=>link.onclick=e=>e.stopPropagation());
 document.querySelectorAll('[data-info]').forEach(b=>b.onclick=e=>{e.stopPropagation();publicTournamentInfo(b.dataset.info)});
 document.querySelectorAll('[data-enter-tournament]').forEach(card=>{card.onclick=()=>publicTournament(card.dataset.enterTournament);card.onkeydown=e=>{if(e.target===card&&(e.key==='Enter'||e.key===' ')){e.preventDefault();publicTournament(card.dataset.enterTournament)}}});
 for(const tournament of live)void (async()=>{
  const {data:events}=await supabase.from('tournament_events').select('id,tournament_id,name,format').eq('tournament_id',tournament.id);
  const rows=await Promise.all((events||[]).map(async event=>{
   const db=competitionClient(supabase,event);
   const [teams,groups,matches]=await Promise.all(['teams','groups','matches'].map(table=>db.from(table).select(table==='matches'?'id,status,team1_id,team2_id':'id').eq('tournament_id',tournament.id)));
   if(teams.error||groups.error||matches.error)return '';
   const valid=validMatches(matches.data||[],teams.data||[]);
   return `<p class="discovery-progress"><b>${esc(event.name)}</b><br>${esc(summaryText(teams.data||[],groups.data||[],valid,event.format))}</p>`;
  }));
  if(epoch!==renderEpoch)return;
  const host=app.querySelector('[data-progress="'+CSS.escape(tournament.id)+'"]');
  if(host)host.innerHTML=rows.join('');
 })().catch(error=>console.warn('Progress unavailable',error));

 discoveryTimer=setInterval(()=>{if(vietnamToday()!==today)publicDashboard(category)},60000);
}

const posterBucket='tournament-posters';
const posterPathValid=(tid,path)=>typeof path==='string'&&new RegExp(`^${tid}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(jpg|png|webp)$`).test(path);
function posterUrl(tid,path){return posterPathValid(tid,path)?supabase.storage.from(posterBucket).getPublicUrl(path).data.publicUrl:null}
async function publicTournamentInfo(tid){
 stopLive();const epoch=++renderEpoch;
 const [{data:t,error},{data:info},openIds]=await Promise.all([
  supabase.from('tournaments').select('id,name,event_type,format,start_date,start_time').eq('id',tid).single(),
  supabase.from('tournament_info').select('content,prize_information,rules,poster_path,registration_url').eq('tournament_id',tid).maybeSingle(),openTournamentIds()
 ]);
 if(epoch!==renderEpoch)return;
 if(error||!t)return publicDashboard();
 if(typeof history!=='undefined')history.replaceState(null,'','?tournament='+encodeURIComponent(t.id)+'&view=info');
 const image=posterUrl(t.id,info?.poster_path),registrationUrl=signupUrl(t.id,info?.registration_url,openIds.has(t.id));
 const section=(title,value)=>value?.trim()?`<section class="event-info-section"><h2>${title}</h2><p>${esc(value)}</p></section>`:'';
 app.innerHTML=`<header class="public-header public-home-header"><div class="pantry-header-brand">${pantryLogoMarkup('pantry-logo-public')}<span>Tournament</span></div><button class="ghost" id="infoBack">← Danh sách giải</button></header><main class="wrap event-info-page"><div class="event-info-hero">${image?`<div class="event-poster"><img src="${esc(image)}" alt="Poster ${esc(t.name)}" loading="eager"></div>`:''}<div class="event-info-identity"><small>${eventType(t)} · ${eventFormat(t)}</small><h1>${esc(t.name)}</h1><p>${esc(displayEventDate(t.start_date))}${t.start_time?' • '+esc(t.start_time.slice(0,5)):''}</p><div class="event-info-actions">${registrationUrl?`<a class="event-register" href="${esc(registrationUrl)}" ${registrationUrl.startsWith('/')?'':'target="_blank" rel="noopener noreferrer"'}>ĐĂNG KÝ NGAY →</a>`:''}<button class="secondary" id="infoToHub">XEM CHI TIẾT THI ĐẤU →</button><button id="infoShare">CHIA SẺ GIẢI</button><span id="infoShareFeedback" role="status" aria-live="polite"></span></div></div></div>${section('THÔNG TIN GIẢI',info?.content)}${section('GIẢI THƯỞNG',info?.prize_information)}${section('QUY ĐỊNH',info?.rules)}</main>`;
 const poster=app.querySelector('.event-poster img');if(poster)poster.onerror=()=>poster.parentElement.remove();
 document.querySelector('#infoBack').onclick=()=>publicDashboard();document.querySelector('#infoToHub').onclick=()=>publicTournament(tid);
 document.querySelector('#infoShare').onclick=async()=>{const feedback=document.querySelector('#infoShareFeedback');try{feedback.textContent=await shareTournament(t.id,t.name)}catch{feedback.textContent='Không thể chia sẻ liên kết. Vui lòng thử lại.'}};
}
function teamPosterUrl(path,teamId){return typeof path==='string'&&path.startsWith(teamId+'/')&&/^[a-f0-9-]{36}\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(path)?supabase.storage.from('pantry-team-posters').getPublicUrl(path).data.publicUrl:null}
async function publicTournament(tid,tab='overview',eventId=null,detail=null,recent=null){
 stopLive();const epoch=++renderEpoch;
 // Only reuse a successful snapshot for rapid tab clicks in this same event.
 const cached=recent && recent.tid===tid && recent.eventId===eventId && Date.now()-recent.time<10000 ? recent : null;
 const [{data:tournament},events]=cached?cached.header:await Promise.all([
  supabase.from('tournaments').select('*').eq('id',tid).single(),competitionEvents(tid)
 ]);
 if(epoch!==renderEpoch)return;if(!tournament)return publicDashboard();
 if(!await loadCompetitionEvents(tournament,eventId,epoch,events))return;
 if(eventId&&activeEvent.id!==eventId)return publicLinkError(tid);
 if(detail)return renderPublicDetail(tournament,{...activeEvent},detail,epoch);
 if(typeof history!=='undefined')history.replaceState(null,'',competitionURL(tid,activeEvent.id));
 const db=competitionClient(supabase,activeEvent);
 const [results,portraits,signupIds]=await Promise.all([
  cached?.results??Promise.all([
  Promise.resolve({data:{...tournament,format:activeEvent.format}}),
  db.from('groups').select('id,name,group_order').eq('tournament_id',tid).order('group_order'),
  db.from('teams').select('id,name,registration_order,poster_path').eq('tournament_id',tid).order('registration_order'),
  db.from('matches').select('id,group_id,stage,match_code,status,scheduled_order,team1_id,team2_id,team1_score,team2_score,court_number,team1_source_match_id,team2_source_match_id,winner_id').eq('tournament_id',tid).order('match_code'),
  db.from('group_teams').select('group_id,team_id'),
  db.from('tournament_awards').select('placement,placement_slot,team_id,team_name,player_names').eq('tournament_id',tid).order('placement').order('placement_slot'),
  supabase.rpc('public_event_roster',{p_event_id:db.event.id}),
  supabase.from('tournament_info').select('poster_path,registration_url').eq('tournament_id',tid).maybeSingle(),
  ]),
  tab==='teams'?(cached?.portraits??loadTeamProfiles(db.event.id)):cached?.portraits,
  tab==='overview'?(cached?.signupIds??openTournamentIds()):cached?.signupIds
 ]);
 const [{data:t},{data:groups,error:groupsError},{data:teams,error:teamsError},{data:matches,error:matchesError},{data:assignments,error:linkError},{data:awards},{data:roster,error:rosterError},{data:cupInfo}]=results;
 const snapshot=results.some(r=>r.error)?null:{
  tid,eventId:db.event.id,time:cached?.time??Date.now(),header:[{data:tournament},events],results,portraits,signupIds
 };
 const standings=rankStandings(groups,teams,assignments,(matches||[]).filter(m=>m.stage==='group'&&m.status==='completed'));
 if(epoch!==renderEpoch)return;
 if(!t)return publicDashboard();
 const links=(standings||[]).flatMap(item=>item.rows.map(row=>({group_id:item.group.id,team_id:row.id})));
 const teamMap=Object.fromEntries((teams||[]).map(x=>[x.id,x.name]));
 const members=Object.fromEntries((roster||[]).map(x=>[x.team_id,x.player_names||[]]));
 const [podium,seriesBPodium]=eventPodiums(matches||[],teams||[],members,awards||[]);
 const displayedAwards=podium.length?podium:awards||[];
 const consolationEvent=tournamentEvents.find(event=>event.consolation_of===db.event.id);
 const tabs=[['overview','Tổng quan'],['teams','VĐV / Đội'],['groups','Chia bảng'],['matches','Trận đấu'],['standings','BXH'],['knockout','Knockout'],['info','Thông tin giải'],...(displayedAwards.length||seriesBPodium.length||activeEvent.knockout_series||activeEvent.consolation_of||consolationEvent?[['awards','Vinh danh']]:[])];
 if(tab!=='video'&&!tabs.some(x=>x[0]===tab))tab='overview';
 const awardSections=tab==='awards'
  ? eventAwardSections(activeEvent,displayedAwards,seriesBPodium,await loadConsolationAwards(consolationEvent))
  : [];
 if(epoch!==renderEpoch)return;
 const teamOrder=Object.fromEntries((teams||[]).map((x,i)=>[x.id,i]));
 const context={t,eventName:activeEvent.name,bracket:(matches||[]).filter(m=>m.stage!=='group'),groups:groups||[],teams:teams||[],matches:validMatches(matches||[],teams||[]).map(m=>({...m,match_code:scheduledMatchCode(m,groups?.find(g=>g.id===m.group_id)?.name)})),standings:standings||[],awardSections,links,teamMap,members,portraits,teamOrder,rosterError,registeredPlayers:roster?.[0]?.registered_players};
 const displayDate=t.start_date?.split('-').reverse().join('/')||'—';
 const oldCup=app.querySelector('.guest-cup');
 const previous=oldCup?.dataset.scope===db.event.id?oldCup.querySelector('[data-group-choice][aria-pressed=true]')?.dataset.groupChoice:null;
 const same=oldCup?.dataset.scope===db.event.id&&oldCup.querySelector('.gc-tabs [aria-current]')?.dataset.publicTab===tab;
 const scroll=window.scrollY;
 const fixtures=['matches','video'].includes(tab)?guestFixtures(context,tab):[];
 app.innerHTML=cupView({c:context,events:tournamentEvents,event:activeEvent,tab,tabs,date:displayDate,
  poster:posterUrl(t.id,cupInfo?.poster_path),signup:signupUrl(t.id,cupInfo?.registration_url,signupIds?.has(tid)),
  fixtures,content:publicHubContent(tab,context),summary:summaryText(context.teams,context.groups,context.matches,t.format),
  state:!teamsError&&!matchesError?eventState(context.matches):'',problem:teamsError||groupsError||matchesError||linkError});
 bindCup(previous);
 if(tab==='teams')bindPortraitFallbacks(app);
 bindAwardExports(app,t.name,activeEvent.name,awardSections);


 document.querySelector('#publicBack').onclick=()=>publicDashboard();
 document.querySelector('#shareTournament').onclick=async()=>{const feedback=document.querySelector('#shareFeedback');try{feedback.textContent=await shareTournament(tid,tournament.name)}catch{feedback.textContent='Không thể chia sẻ liên kết. Vui lòng thử lại.'}};
 document.querySelectorAll('[data-public-event]').forEach(b=>b.onclick=()=>publicTournament(tid,tab,b.dataset.publicEvent));
 document.querySelector('#beReferee').onclick=async()=>{let saved;try{saved=JSON.parse(localStorage.getItem(`pantry_ref_${tid}`)||'null')}catch{}if(saved?.session_token){try{const row=await validRefereeSession(tid,saved.session_token);if(row){const {data:group}=await supabase.from('groups').select('event_id').eq('id',row.group_id).single();if(group?.event_id===db.event.id)return refereeConsole(tid,row.session_token,row);return refereeClaimModal(t,groups||[])}}catch(error){console.error('Referee session check:',error);return alert('Không thể kiểm tra phiên trọng tài. Thử lại sau.')}}clearRefereeSession(tid);refereeClaimModal(t,groups||[])};
 document.querySelectorAll('[data-enter-referee]').forEach(button=>button.onclick=()=>document.querySelector('#beReferee')?.click());
 document.querySelectorAll('[data-public-tab]').forEach(button=>button.onclick=()=>button.dataset.publicTab==='info'?publicTournamentInfo(tid):publicTournament(tid,button.dataset.publicTab,db.event.id,null,snapshot));
 document.querySelectorAll('[data-public-team]').forEach(button=>button.onclick=()=>publicTournament(tid,'teams',db.event.id,{team:button.dataset.publicTeam}));
 bindPublicMatchActions(tid,db.event.id,tournament.name);
 if(['overview','matches','standings','knockout'].includes(tab))startLive(`public:${tid}:${tab}`,()=>publicTournament(tid,tab,db.event.id),cached?Math.max(1000,15000-(Date.now()-cached.time)):15000);
 const renderNext=(streams=[],failed=false)=>{
  showVideoGames(streams,failed);
  const host=document.querySelector('#spectatorNext');if(!host)return;
  const next=nextMatch(context.matches,new Set(streams.map(s=>s.match_id)));
  host.innerHTML=next?`<section class="spectator-next"><h2>TRẬN TIẾP THEO</h2><b>${esc(next.match_code)}</b><div class="spectator-next-teams"><strong>${esc(teamMap[next.team1_id])}</strong><span>vs</span><strong>${esc(teamMap[next.team2_id])}</strong></div><small>${courtLabel(next.court_number)||'ĐANG CHỜ SÂN'}</small></section>`:'';
 };
 if(tab==="video")app.querySelectorAll(".public-hub-match-card").forEach(card=>card.hidden=true);
 else renderNext();
 mountPublicVideo({tournament_id:tid,event_id:db.event.id},renderNext,supabase);
 window.scrollTo(0,same?scroll:0);
}
function publicLinkError(tid){
 app.innerHTML=`<main class="wrap spectator-detail"><h1>Không tìm thấy nội dung</h1><p>Liên kết trận hoặc đội cần đúng nội dung thi đấu.</p><a href="${esc(competitionURL(tid))}">← XEM TOÀN BỘ GIẢI</a></main>`;
}
async function openPublicLink(search){
 const route=publicRoute(search);
 if(route.invalid)return publicLinkError(route.tournament);
 if(route.match||route.team)return publicTournament(route.tournament,'matches',route.event,{match:route.match,team:route.team});
 return route.info?publicTournamentInfo(route.tournament):publicTournament(route.tournament,'overview',route.event);
}
function bindPublicMatchActions(tid,eventId,title){
 bindPublicKnockoutReferee(supabase,eventId,()=>publicTournament(tid,'knockout',eventId));
 document.querySelectorAll('[data-open-match]').forEach(button=>button.onclick=()=>publicTournament(tid,'matches',eventId,{match:button.dataset.openMatch}));
 document.querySelectorAll('[data-share-match],[data-share-team]').forEach(button=>button.onclick=async()=>{
  const feedback=button.closest('article')?.querySelector('[data-share-feedback]')||document.querySelector('[data-share-feedback]');
  try{const result=button.dataset.shareMatch?await shareMatch(tid,eventId,button.dataset.shareMatch,title):await shareTeam(tid,eventId,button.dataset.shareTeam,title);if(feedback)feedback.textContent=result;}
  catch{if(feedback)feedback.textContent='Không thể chia sẻ liên kết. Vui lòng thử lại.';}
 });
}
async function renderPublicDetail(tournament,event,detail,epoch){
 const url=detail.match?matchURL(tournament.id,event.id,detail.match):teamURL(tournament.id,event.id,detail.team);
 if(typeof history!=='undefined')history.replaceState(null,'',url);
 let data;
 try{data=await loadSpectatorDetail(supabase,event);}
 catch{if(epoch===renderEpoch)app.innerHTML=`<main class="wrap spectator-detail"><p>Không thể tải dữ liệu thi đấu. Vui lòng thử lại.</p><button id="retryPublicDetail">Thử lại</button><a href="${esc(competitionURL(tournament.id,event.id))}">← XEM TOÀN BỘ GIẢI</a></main>`;
  if(epoch===renderEpoch)document.querySelector('#retryPublicDetail').onclick=()=>publicTournament(tournament.id,'matches',event.id,detail);return;}
 if(epoch!==renderEpoch)return;
 app.innerHTML=`<main class="wrap spectator-detail">${spectatorDetail({tournament,event,...data,matchId:detail.match,teamId:detail.team})}</main><div id="modal"></div>`;
 bindPublicMatchActions(tournament.id,event.id,tournament.name+' · '+event.name);
 startLive(`public:${tournament.id}:${event.id}:detail`,()=>publicTournament(tournament.id,'matches',event.id,detail));
 mountPublicVideo({tournament_id:tournament.id,event_id:event.id},undefined,supabase);
}
function scheduledMatchCode(match,groupName){
 return match.stage==='group'&&groupName&&Number.isInteger(match.scheduled_order)&&match.scheduled_order>0
  ?groupName+String(match.scheduled_order).padStart(2,'0')
  :match.match_code;
}
async function loadTeamProfiles(eventId){
 const args={p_event_id:eventId};
 let {data,error}=await supabase.rpc('approved_team_members',args,{get:true});
 if(error)({data,error}=await supabase.rpc('approved_team_avatars',args,{get:true}));
 const portraits=new Map();
 if(error)return portraits;
 for(const row of data||[]){
  if(!portraits.has(row.team_id))portraits.set(row.team_id,[]);
  portraits.get(row.team_id)[row.member_index-1]=row;
 }
 return portraits;
}

function rosterMembers(names,profiles,ratings,labels=names.map(esc)){
 return `<div class="roster-members">${names.map((name,index)=>{
  const entry=profiles[index];
  const initials=name.trim().split(/\s+/).slice(-2).map(word=>word[0]).join('').toLocaleUpperCase('vi');
  const photo=entry?.avatar_url?.startsWith('https://')
   ? `<img src="${esc(entry.avatar_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:'';
  return `<span class="roster-member"><span class="roster-portrait" aria-hidden="true">${esc(initials)}${photo}</span><span>${labels[index]}</span><span class="roster-rating">${rosterPoints(ratings[index])}</span></span>`;
 }).join('')}</div>`;
}

function rosterPoints(milli){
 return milli==null?'—':(milli/1000).toFixed(3);
}

function mlpRatingType(eventName,tournamentName){
 const normalize=value=>(value||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/đ/g,'d').replace(/[^a-z0-9]+/g,' ').trim();
 const event=normalize(eventName);
 const category=!event||event==='noi dung chinh'?normalize(tournamentName):event;
 return /\b(hon hop|mixed|mix|nam nu|nu nam)\b/.test(category)?'mixed':'doubles';
}

function rosterCard({team,index,format,names,portraits,labels,controls='',rosterError=false,eventName,tournamentName}){
 const number=String(index+1).padStart(2,'0');
 const kind=format==='mlp'?'Đội':'Cặp';
 const poster=teamPosterUrl(team.poster_path,team.id);
 const name=team.name?.trim()||names.join(' - ');
 const showName=name&&(format==='mlp'||!names.length||name.replace(/\s+[-–—/]\s+/g,' - ')!==names.join(' - '));
 const profiles=names.map((name,i)=>portraits?.[i]?.player_name===name?portraits[i]:null);
 const ratingType=format==='mlp'?mlpRatingType(eventName,tournamentName)
  :profiles.length===2?pairRatingType(profiles[0]?.directory_gender,profiles[1]?.directory_gender):null;
 const ratings=profiles.map(profile=>{
  const value=ratingType?profile?.[ratingType]:null;
  return value!=null&&value!==''&&Number.isFinite(Number(value))?Math.round(Number(value)*1000):null;
 });
 const total=ratings.length>=2&&ratings.every(value=>value!=null)?ratings.reduce((a,b)=>a+b,0):null;
 const content=names.length?rosterMembers(names,profiles,ratings,labels):rosterError?'':'<p class="roster-empty">Chưa có VĐV.</p>';
 return `<article class="roster-card">
  <div class="roster-band">
   <span class="roster-sequence">${kind} <b>${number}</b></span>
   <span class="roster-total">Tổng ${ratingType==='mixed'?'Mixed':ratingType==='doubles'?'Doubles':'điểm'} <b>${rosterPoints(total)}</b></span>
   ${controls?'':`<button type="button" class="roster-open" data-public-team="${esc(team.id)}" aria-label="Xem ${kind.toLowerCase()} ${number} · ${esc(name)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></button>`}
  </div>
  ${showName?`<div class="roster-title">${esc(name)}</div>`:''}
  ${poster?`<img class="roster-poster" src="${esc(poster)}" alt="Poster ${esc(name)}" loading="lazy">`:''}
  ${content}
  ${controls}
 </article>`;
}

function bindPortraitFallbacks(root){
 root.querySelectorAll('.roster-portrait img').forEach(image=>{
  image.addEventListener('error',()=>image.remove(),{once:true});
  if(image.complete&&!image.naturalWidth)image.remove();
 });
}

function publicTeamButton(id,name){
 return id?`<button class="public-hub-team-link" data-public-team="${id}">${esc(name||'TBD')}</button>`:`<span>${esc(name||'TBD')}</span>`;
}
function publicTeamDetail(id,context){
 const name=context.teamMap[id];if(!name)return;
 const names=context.members[id]||[];
 document.querySelector('#modal').innerHTML=`<div class="overlay"><section class="modal public-hub-team-modal" role="dialog" aria-modal="true" aria-label="Đội ${esc(name)}"><div class="modalhead"><div><small>VĐV / ĐỘI</small><h2>${esc(name)}</h2></div><button type="button" class="x" id="closePublicTeam" aria-label="Đóng">×</button></div>${context.rosterError?'<p>Không thể tải danh sách VĐV.</p>':names.length?`<ol>${names.map(n=>`<li>${esc(n)}</li>`).join('')}</ol>`:'<p>Chưa có VĐV.</p>'}</section></div>`;
 document.querySelector('#closePublicTeam').onclick=()=>document.querySelector('#modal').innerHTML='';
 document.querySelector('#modal .overlay').onclick=e=>{if(e.target.classList.contains('overlay'))document.querySelector('#modal').innerHTML=''};
}
function guestFixtures({groups,matches,teamMap},tab){
 const renderCard=m=>`<article class="public-hub-match-card"><div class="public-hub-match-code"><button class="public-match-link" data-open-match="${esc(m.id)}">${esc(m.match_code)}</button>${courtLabel(m.court_number)?`<small class="public-court">${courtLabel(m.court_number)}</small>`:''}</div><div class="public-hub-match-team">${publicTeamButton(m.team1_id,teamMap[m.team1_id])}</div><div class="public-hub-match-score ${m.status==='playing'?'public-hub-score-live':''}">${m.status==='playing'||m.status==='completed'?`${m.team1_score??0} — ${m.team2_score??0}`:'—'}</div><div class="public-hub-match-team">${publicTeamButton(m.team2_id,teamMap[m.team2_id])}</div><div data-match-state="${esc(m.id)}" data-base-status="${matchStatus(m)}" class="public-hub-match-state ${m.status==='playing'?'public-hub-state-live':''}">${matchStatus(m)}</div><div class="public-video-slot" data-public-video="${esc(m.id)}" data-video-label="${esc(m.match_code)}"></div><div class="public-match-actions"><button class="secondary" data-share-match="${esc(m.id)}">CHIA SẺ TRẬN</button><span data-share-feedback role="status" aria-live="polite"></span></div></article>`;
 const rounds=[...groups,...(matches.some(m=>m.stage!=='group')?[{id:null}]:[])];
 return rounds.map(group=>{
  const games=matches.filter(m=>group.id?m.group_id===group.id:m.stage!=='group');
  if(group.id)games.sort((a,b)=>(a.scheduled_order??Infinity)-(b.scheduled_order??Infinity)||a.match_code.localeCompare(b.match_code));
  return '<div class="public-hub-match-list">'+(games.map(renderCard).join('')||(tab==='video'?'':'<p>Chưa có lịch thi đấu.</p>'))+'</div>';
 });
}
function publicHubContent(tab,c){
 const {t,groups,teams,matches,standings,links,teamMap,members,teamOrder,rosterError}=c;
 const names=id=>members[id]||[];
 const rosterProblem=rosterError?'<div class="public-hub-note">Không thể tải danh sách VĐV lúc này.</div>':'';
 if(tab==='overview'){
  const completed=matches.filter(m=>m.status==='completed').length;
  return `<section class="public-hub-overview" aria-label="Thống kê nội dung"><div class="public-hub-stats"><div><strong>${teams.length}</strong><span>đội / cặp</span></div><div><strong>${rosterError?'—':c.registeredPlayers??0}</strong><span>VĐV</span></div><div><strong>${groups.length}</strong><span>bảng</span></div><div><strong>${completed} / ${matches.length}</strong><span>trận đã đấu</span></div></div>${rosterProblem}</section>`;
 }
 if(tab==='teams')return `${rosterProblem}<div class="roster-grid">${teams.map((team,index)=>rosterCard({
  team,index,format:t.format,eventName:c.eventName,tournamentName:t.name,names:names(team.id),portraits:c.portraits?.get(team.id),rosterError
 })).join('')||'<div class="public-hub-empty">Chưa có đội đăng ký.</div>'}</div>`;
 if(tab==='groups')return `${rosterProblem}<div class="public-hub-group-grid">${groups.map(group=>{const assigned=links.filter(x=>x.group_id===group.id).sort((a,b)=>(teamOrder[a.team_id]??9999)-(teamOrder[b.team_id]??9999));return `<section class="public-hub-group-card"><h2>Bảng ${esc(group.name)}</h2><ol>${assigned.map(link=>`<li><div>${publicTeamButton(link.team_id,teamMap[link.team_id])}</div>${rosterError?'':`<small>${names(link.team_id).map(esc).join(' · ')}</small>`}</li>`).join('')||'<li>Chưa có đội.</li>'}</ol></section>`}).join('')||'<div class="public-hub-empty">Chưa chia bảng.</div>'}</div>`;

 if(tab==='knockout')return c.bracket.length?publicBracket(c.bracket,teamMap):'<p>Chưa tạo nhánh Knockout.</p>';

 if(tab==='awards')return c.awardSections.map(awardShowcase).join('');
 return '';
}
function refereeClaimModal(t,groups){
 document.querySelector('#modal').innerHTML=`<div class="overlay"><div class="modal referee-claim"><form id="refClaim"><div class="modalhead"><div><small>${esc(t.name)} → ${esc(activeEvent.name)}</small><h2>⚖ Tôi là trọng tài</h2></div><button type="button" class="x">×</button></div><p>Nhập thông tin Admin đã cấp. Bạn chỉ được nhập điểm của bảng phụ trách.</p><label>Tên trọng tài<input name="name" required placeholder="VD: Minh"></label><label>Bảng phụ trách<select name="group">${groups.map(g=>`<option value="${g.id}">Bảng ${esc(g.name)}</option>`).join('')}</select></label><label>Mã trọng tài<input name="code" required inputmode="numeric" autocomplete="one-time-code" placeholder="Mã Admin cung cấp"></label><button class="wide" ${groups.length?'':'disabled'}>Vào bàn trọng tài</button><div id="refMsg"></div></form>${secondaryRefereeLoginMarkup()}</div></div>`;
 const f=document.querySelector('#refClaim');f.querySelector('.x').onclick=()=>document.querySelector('#modal').innerHTML='';f.onsubmit=async e=>{e.preventDefault();const fd=new FormData(f),btn=f.querySelector('.wide');btn.disabled=true;btn.textContent='Đang xác thực…';const {data,error}=await supabase.rpc('claim_referee_access',{p_tournament_id:t.id,p_group_id:fd.get('group'),p_referee_name:fd.get('name'),p_code:fd.get('code')});const row=data?.[0];if(error||!row){btn.disabled=false;btn.textContent='Vào bàn trọng tài';f.querySelector('#refMsg').textContent=error?.message||'Mã không hợp lệ hoặc tạm thời bị khóa.';return}localStorage.setItem(`pantry_ref_${t.id}`,JSON.stringify(row));localStorage.setItem('pantry_ref_active',t.id);document.querySelector('#modal').innerHTML='';refereeConsole(t.id,row.session_token,row)};
 bindSecondaryRefereeLogin(document.querySelector('#modal'),{client:supabase,tournamentId:t.id,onClaimed:row=>{
  localStorage.setItem(`pantry_ref_${t.id}`,JSON.stringify(row));localStorage.setItem('pantry_ref_active',t.id);
  document.querySelector('#modal').innerHTML='';return refereeConsole(t.id,row.session_token,row);
 }});
}
async function mountPrimarySecondaryControls(tid,token,groupId,epoch,context=null){
 const host=document.querySelector('#refSecondary');if(!host)return;
 const {data,error}=context||await supabase.rpc('referee_secondary_context',{p_session_token:token});
 if(epoch!==renderEpoch||!host.isConnected)return;
 if(error||data?.is_secondary!==false||data.group_id!==groupId){host.innerHTML='';return}
 host.innerHTML=secondaryRefereeControls(data,{groupId});
 bindSecondaryRefereeControls(host,{client:supabase,tournamentId:tid,sessionToken:token,onChanged:()=>mountPrimarySecondaryControls(tid,token,groupId,epoch)});
}
async function refereeConsole(tid,token,validated=null,showList=false){
 stopLive();const epoch=++renderEpoch;let saved=validated;
 if(!saved)try{saved=await validRefereeSession(tid,token)}catch(error){console.error('Referee session check:',error);return publicTournament(tid)}
 if(epoch!==renderEpoch)return;if(!saved||saved.session_token!==token){clearRefereeSession(tid);return publicTournament(tid)}
 localStorage.setItem(`pantry_ref_${tid}`,JSON.stringify(saved));
 const {data:refGroup}=await supabase.from('groups').select('event_id').eq('id',saved.group_id).eq('tournament_id',tid).single();
 if(epoch!==renderEpoch)return;
 if(!refGroup||!await loadCompetitionEvents({id:tid},refGroup.event_id,epoch))return;
 const db=competitionClient(supabase,activeEvent);
 const [{data:t},{data:g},{data:teams},{data:matches},{data:mlp},{data:slots},{data:active,error:activeError},standings,secondaryContext,ownership]=await Promise.all([
  supabase.from('tournaments').select('*').eq('id',tid).single(),
  db.from('groups').select('*').eq('id',saved.group_id).eq('tournament_id',tid).single(),
  db.from('teams').select('id,name').eq('tournament_id',tid),
  db.from('matches').select('*').eq('tournament_id',tid).eq('group_id',saved.group_id).eq('stage','group').order('scheduled_order',{nullsFirst:false}).order('match_code'),
  db.from('mlp_configs').select('style,members_per_team').eq('tournament_id',tid).maybeSingle(),
  db.from('mlp_slots').select('id').eq('tournament_id',tid),
  supabase.rpc('referee_live_state',{p_session_token:token}),standingsData(tid),
  supabase.rpc('referee_secondary_context',{p_session_token:token}),
  supabase.rpc('referee_match_ownership',{p_session_token:token})
 ]);
 if(epoch!==renderEpoch)return;
 if(activeError){console.error('Active match:',activeError);return publicTournament(tid)}
 if(ownership.error){console.error('Match ownership:',ownership.error);return publicTournament(tid)}
 if(secondaryContext.error||typeof secondaryContext.data?.is_secondary!=='boolean'){console.error('Referee session mode:',secondaryContext.error);return publicTournament(tid)}
 const isSecondary=secondaryContext.data?.is_secondary===true;
 saved={...saved,is_secondary:isSecondary};
 localStorage.setItem(`pantry_ref_${tid}`,JSON.stringify(saved));
 const controllers=Object.fromEntries((ownership.data||[]).map(row=>[row.match_id,row]));
 const maxPlaying=secondaryContext.data?.max_playing===2?2:1,playingCount=(matches||[]).filter(m=>m.status==='playing').length;
 if(isSecondary){
  const ownActive=(matches||[]).find(m=>m.status==='playing'&&controllers[m.id]?.can_control===true);
  if(ownActive)return loadScoreboard(tid,token,ownActive.id);
 }
 if(!isSecondary&&active?.can_control&&!showList&&maxPlaying===1)return renderScoreboard(tid,token,active);
 const tm=Object.fromEntries((teams||[]).map(x=>[x.id,x.name])),st=(standings||[]).find(x=>x.group.id===saved.group_id)?.rows||[],isMini=mlp?.style==='mini'||mlp?.members_per_team===3||slots?.length===3,isBasic=activeEvent.format==='mlp'&&!isMini;
 const listedMatches=isSecondary?(matches||[]).filter(m=>!isBasic&&m.status==='scheduled'&&!m.started_at&&!controllers[m.id]?.is_claimed&&m.team1_id&&m.team2_id&&playingCount<maxPlaying):(matches||[]);
 const cards=listedMatches.map(m=>{
  const team1=esc(tm[m.team1_id]||'TBD'),team2=esc(tm[m.team2_id]||'TBD'),code=esc(scheduledMatchCode(m,g?.name));
  const controller=controllers[m.id];
  if(isBasic&&!isSecondary)return `<article class="ref-match ${m.status==='completed'?'done':''}"><div class="ref-order"><span>${code}</span></div><div class="ref-teams"><b>${team1}</b><span>VS</span><b>${team2}</b></div><div class="series-result"><b>${m.team1_score??'–'}</b><span>:</span><b>${m.team2_score??'–'}</b></div><button data-ref-mlp="${m.id}">${m.status==='playing'&&!controller?.can_control?'Xem game MLP':'Nhập game MLP'}</button>${m.status==='playing'?`<p>ĐANG ĐÁNH${controller?.can_control?' · BẠN ĐANG BẮT':''} · TT: ${esc(controller?.controller_name||'Chưa có trọng tài')}</p>${!controller?.is_claimed?`<button data-ref-claim="${m.id}">TIẾP TỤC CHẤM ĐIỂM</button>`:''}`:''}</article>`;
  if(m.status==='completed')return `<article class="ref-match done ref-completed"><strong>${code} ✓</strong><span>${team1} <b>${m.team1_score}–${m.team2_score}</b> ${team2}</span><button class="ghost" data-ref-correct="${m.id}">Sửa kết quả</button></article>`;
  const playing=m.status==='playing',owned=controller?.can_control===true;
  return `<article class="ref-match ref-scheduled ${playing?'ref-playing':''}"><div class="ref-match-head"><b>${code}</b><span>${playing?`ĐANG ĐÁNH${owned?' · BẠN ĐANG BẮT':''}<small>TT: ${esc(controller?.controller_name||'Chưa có trọng tài')}</small>`:'CHƯA BẮT ĐẦU'}</span></div><div class="ref-match-teams">${team1} <span>vs</span> ${team2}</div>${playing?`<div class="ref-current-score">${m.team1_score??0}–${m.team2_score??0}</div>`:`<div class="ref-start-options"><label>Đích điểm<input type="number" inputmode="numeric" min="1" max="999" step="1" required data-ref-target="${m.id}" value="${m.score_target??11}"></label><label class="ref-win-two"><input type="checkbox" data-ref-win-two="${m.id}" ${m.started_at&&m.win_by_two!==false?'checked':''}> Thắng cách 2 điểm</label></div>`}<button class="ref-start-button" data-live-start="${m.id}" ${!playing&&playingCount>=maxPlaying?'disabled':''}>${owned?'TIẾP TỤC CHẤM ĐIỂM':playing?'XEM BẢNG ĐIỂM':isSecondary?'BẮT ĐẦU TRẬN':'BẮT ĐẦU TRẬN NÀY'}</button>${playing&&!controller?.is_claimed?`<button data-ref-claim="${m.id}">TIẾP TỤC CHẤM ĐIỂM</button>`:''}<div class="ref-target-error" role="alert" data-ref-target-error="${m.id}"></div></article>`;
 }).join('');
 app.innerHTML=isSecondary?`<header class="ref-header"><div><button class="ghost" id="leaveRef">← Rời bàn</button>${pantryLogoMarkup('pantry-logo-small')}<b>TRỌNG TÀI PHỤ · ${esc(saved.referee_name)}</b></div></header><main class="wrap referee-page"><h1>BẢNG ${esc(g?.name||saved.group_name)}</h1><h2>TRẬN CHƯA ĐÁNH</h2><div class="ref-match-list">${cards||'<div class="panel">Chưa có trận đủ điều kiện bắt đầu.</div>'}</div></main><div id="modal"></div>`:`<header class="ref-header"><div><button class="ghost" id="leaveRef">← Rời bàn</button>${pantryLogoMarkup('pantry-logo-small')}<b>⚖ Bảng ${esc(g?.name||saved.group_name)}</b></div><div class="ref-name">${esc(saved.referee_name)}</div></header><main class="wrap referee-page"><div class="referee-banner"><div><small>REFEREE MODE</small><h1>Bảng ${esc(g?.name||saved.group_name)}</h1><p>${esc(t?.name)} → ${esc(activeEvent.name)} · Chỉ nhập kết quả của bảng này.</p></div></div><div id="refSecondary"></div>${active?`<button class="ref-active-banner" id="resumeLive">🔴 Trận ${esc(active.match_code)} đang thi đấu · Tiếp tục</button>`:''}<div class="ref-layout"><section><div class="ref-match-list">${cards||'<div class="panel">Chưa có trận.</div>'}</div></section><aside class="ref-standing"><h3>BXH LIVE</h3><table><tr><th>#</th><th>Đội</th><th>W</th><th>+/-</th></tr>${st.map((r,i)=>`<tr class="${i<2?'qualify-row':''}"><td>${i+1}</td><td><b>${esc(r.name)}</b></td><td>${r.w}</td><td>${r.diff>0?'+':''}${r.diff}</td></tr>`).join('')}</table></aside></div></main><div id="modal"></div>`;
 mountPrimarySecondaryControls(tid,token,saved.group_id,epoch,secondaryContext);
 document.querySelector('#leaveRef').onclick=()=>publicTournament(tid);
 if(!isSecondary&&active)document.querySelector('#resumeLive').onclick=()=>loadScoreboard(tid,token,active.match_id);
 document.querySelectorAll('[data-ref-mlp]').forEach(b=>b.onclick=()=>refereeMlpModal(tid,token,(matches||[]).find(x=>x.id===b.dataset.refMlp),tm));
 document.querySelectorAll('[data-ref-correct]').forEach(b=>b.onclick=()=>{
  const m=(matches||[]).find(x=>x.id===b.dataset.refCorrect);
  document.querySelector('#modal').innerHTML=`<div class="overlay"><form class="modal" id="correctScore"><div class="modalhead"><h2>Sửa kết quả ${esc(scheduledMatchCode(m,g?.name))}</h2><button type="button" class="x">×</button></div><p>${esc(tm[m.team1_id])} vs ${esc(tm[m.team2_id])}</p><div class="twocol"><label>${esc(tm[m.team1_id])}<input name="score1" type="number" min="0" required value="${m.team1_score}"></label><label>${esc(tm[m.team2_id])}<input name="score2" type="number" min="0" required value="${m.team2_score}"></label></div><button class="wide">Lưu kết quả sửa</button><div id="correctMsg"></div></form></div>`;
  const f=document.querySelector('#correctScore');f.querySelector('.x').onclick=()=>document.querySelector('#modal').innerHTML='';
  f.onsubmit=async e=>{e.preventDefault();const fd=new FormData(f),a=+fd.get('score1'),c=+fd.get('score2');if(a===c)return f.querySelector('#correctMsg').textContent='Tỉ số không được hòa.';const save=f.querySelector('.wide');save.disabled=true;save.textContent='Đang lưu…';const {error}=await supabase.rpc('referee_submit_score',{p_session_token:token,p_match_id:m.id,p_team1_score:a,p_team2_score:c});if(error){save.disabled=false;save.textContent='Lưu kết quả sửa';return refereeWriteError(tid,token,error)}document.querySelector('#modal').innerHTML='';refereeConsole(tid,token,null,true)};
 });
 document.querySelectorAll('[data-live-start],[data-ref-claim]').forEach(b=>b.onclick=async()=>{
  const id=b.dataset.liveStart||b.dataset.refClaim,match=(matches||[]).find(m=>m.id===id);
  if(match?.status==='playing'&&!b.dataset.refClaim)return loadScoreboard(tid,token,id);
  if(b.dataset.refClaim){
   const {error}=await supabase.rpc('referee_continue_match',{p_session_token:token,p_match_id:id});
   if(error)await refereeWriteError(tid,token,error);
   return refereeConsole(tid,token,null,true);
  }
  const input=document.querySelector(`[data-ref-target="${id}"]`),raw=input?.value.trim(),target=match?.status==='playing'?match.score_target:Number(raw);
  if(match?.status!=='playing'&&(!raw||!/^[0-9]+$/.test(raw)||!Number.isInteger(target)||target<1||target>999)){
   document.querySelector(`[data-ref-target-error="${id}"]`).textContent='Đích điểm phải là số nguyên từ 1 đến 999.';input?.focus();return;
  }
  const startEpoch=renderEpoch;
  const openingServer=await chooseOpeningServer(match,tm,db.event.id);
  if(!openingServer||startEpoch!==renderEpoch)return;
  b.disabled=true;b.textContent='ĐANG MỞ…';stopLive();
  const winTwo=document.querySelector(`[data-ref-win-two="${id}"]`)?.checked??(match?.status==='playing'?match.win_by_two:false);
  const {error}=await supabase.rpc('referee_live_start',{p_session_token:token,p_match_id:id,p_score_target:target,p_win_by_two:winTwo});
  if(error){await refereeWriteError(tid,token,{...error,message:await courtConflictMessage(supabase,id,error)});return refereeConsole(tid,token,null,true)}
  try{sessionStorage.setItem('pantry_opening_server_'+id,JSON.stringify(openingServer))}catch{}
  return loadScoreboard(tid,token,id);
 });
 startLive(`ref:${tid}`,()=>refereeConsole(tid,token,null,showList));
}
async function loadScoreboard(tid,token,matchId){
 const epoch=renderEpoch,{data,error}=await supabase.rpc('referee_match_state',{p_session_token:token,p_match_id:matchId});
 if(epoch!==renderEpoch)return;
 if(error){await refereeWriteError(tid,token,error);return}
 if(!data)return refereeConsole(tid,token,null,true);
 if(typeof data.can_control!=='boolean'){
  const {data:ownership,error:ownershipError}=await supabase.rpc('referee_match_ownership',{p_session_token:token});
  if(epoch!==renderEpoch)return;
  if(ownershipError){await refereeWriteError(tid,token,ownershipError);return}
  const controller=ownership?.find(row=>row.match_id===matchId);
  if(controller)Object.assign(data,controller);
 }
 renderScoreboard(tid,token,data);
}
async function chooseOpeningServer(match,teamNames,eventId){
 const host=document.querySelector('#modal');
 const teamIds=[match.team1_id,match.team2_id];
 host.innerHTML=`<div class="overlay"><form class="modal" aria-label="Giao bóng trước"><div class="modalhead"><h2>Giao bóng trước</h2></div><p role="status">Đang tải danh sách VĐV…</p><label>Đội giao trước<select name="team" required disabled><option value="">Chọn đội</option>${teamIds.map(id=>`<option value="${esc(id)}">${esc(teamNames[id]||'')}</option>`).join('')}</select></label><label>Người giao bóng<select name="player" required disabled><option value="">Chọn VĐV</option></select></label><div class="actions"><button type="button" class="ghost">Hủy</button><button type="submit" disabled>Bắt đầu trận</button></div></form></div>`;
 return new Promise(resolve=>{
  const form=host.querySelector('form'),team=form.elements.team,player=form.elements.player;
  const submit=form.querySelector('[type=submit]'),status=form.querySelector('[role=status]');
  const close=value=>{host.innerHTML='';resolve(value)};
  form.querySelector('[type=button]').onclick=()=>close(null);
  form.onsubmit=e=>{
   e.preventDefault();
   if(team.value&&player.value)close({team:teamNames[team.value],player:player.selectedOptions[0].textContent});
  };
  supabase.rpc('public_event_roster',{p_event_id:eventId}).then(({data,error})=>{
   if(!form.isConnected)return;
   if(error){status.textContent='Không tải được danh sách VĐV. Hãy đóng và thử lại.';return}
   const roster=new Map((data||[]).map(row=>[row.team_id,row.player_names||[]]));
   team.disabled=false;status.textContent='';
   team.onchange=()=>{
    const names=roster.get(team.value)||[];
    player.replaceChildren(new Option('Chọn VĐV',''),...names.map((name,i)=>new Option(name,String(i+1))));
    player.disabled=!names.length;submit.disabled=true;
    status.textContent=team.value&&!names.length?'Đội này chưa có tên VĐV.':'';
   };
   player.onchange=()=>{submit.disabled=!player.value};
  });
 });
}
function secondaryRefereeSession(tid,token){
 try{const saved=JSON.parse(localStorage.getItem(`pantry_ref_${tid}`));return saved?.session_token===token&&saved.is_secondary===true?saved:null}catch{return null}
}
let scoreTapLockUntil=0;
function renderScoreboard(tid,token,state,message='',pulseTeam=0){
 const secondarySession=secondaryRefereeSession(tid,token);
 if(secondarySession&&(state.can_control!==true||state.status!=='playing'))return refereeConsole(tid,token,null,true);
 stopLive();renderEpoch++;
 let openingServer;
 try{openingServer=JSON.parse(sessionStorage.getItem('pantry_opening_server_'+state.match_id))}catch{}
 const canControl=state.can_control===true,s1=+state.team1_score,s2=+state.team2_score,ready=canControl&&state.can_finish===true;
 app.innerHTML=`<main class="scorekeeper-shell"><header class="scorekeeper-header">${secondarySession?`<b>TRỌNG TÀI PHỤ · ${esc(secondarySession.referee_name)}</b>`:'<button class="ghost" id="scoreBack">← Danh sách</button>'}<div><b>${esc(state.match_code)}</b><small>${esc(state.tournament_name)} → ${esc(state.event_name)} · Bảng ${esc(state.group_name)}</small></div>${pantryLogoMarkup('pantry-logo-scorekeeper')}<span class="scorekeeper-live">● LIVE</span></header><div class="scorekeeper-content"><div id="refSecondary"></div>${openingServer?`<p>Giao bóng trước · <b>${esc(openingServer.player)}</b> (${esc(openingServer.team)})</p>`:''}<p>ĐANG ĐÁNH${canControl?' · BẠN ĐANG BẮT':''} · TT: ${esc(state.controller_name||'Chưa có trọng tài')}</p>${!state.is_claimed?'<button id="claimRefMatch">TIẾP TỤC CHẤM ĐIỂM</button>':''}<div class="scorekeeper-rules"><span>ĐÍCH ${state.score_target} ĐIỂM</span><span>${state.win_by_two?'THẮNG CÁCH 2':'THẮNG CÁCH 1'}</span></div><div class="scorekeeper-teams">${[1,2].map(n=>`<section class="scorekeeper-team"><div class="scorekeeper-team-name">${esc(n===1?state.team1_name:state.team2_name)}</div><div class="scorekeeper-score ${pulseTeam===n?'scorekeeper-score-pulse':''}" data-score="${n}">${n===1?s1:s2}</div><div class="scorekeeper-actions"><button class="scorekeeper-plus" data-score-team="${n}" data-score-delta="1" ${canControl?'':'disabled'} aria-label="Cộng một điểm cho ${esc(n===1?state.team1_name:state.team2_name)}">＋</button><button class="scorekeeper-minus" data-score-team="${n}" data-score-delta="-1" ${!canControl||n===1&&s1===0||n===2&&s2===0?'disabled':''} aria-label="Trừ một điểm cho ${esc(n===1?state.team1_name:state.team2_name)}">− <span>Hoàn tác</span></button></div><button class="scorekeeper-timeout" data-timeout-team="${n}" disabled>⏱ TIME OUT · 59s</button></section>`).join('')}</div>${ready?'<button class="scorekeeper-finish" id="finishLive">🏁 KẾT THÚC TRẬN</button>':''}<div class="scorekeeper-feedback" id="scoreFeedback" role="status">${esc(message)}</div>${!canControl||ready?'':'<p class="scorekeeper-hint">Trận chỉ có thể kết thúc khi đạt đích điểm và đủ cách biệt.</p>'}</div><div id="modal"></div></main>`;
 mountRefereeTimeouts(supabase,token,state,app.querySelector('.scorekeeper-shell'));
 mountPrimarySecondaryControls(tid,token,state.group_id,renderEpoch);
 if(!secondarySession)document.querySelector('#scoreBack').onclick=()=>refereeConsole(tid,token,null,true);
 document.querySelector('#claimRefMatch')?.addEventListener('click',async()=>{
  const {error}=await supabase.rpc('referee_continue_match',{p_session_token:token,p_match_id:state.match_id});
  if(error)await refereeWriteError(tid,token,error);
  return loadScoreboard(tid,token,state.match_id);
 });
 document.querySelectorAll('[data-score-team]').forEach(b=>b.onclick=async()=>{
  if(!canControl||Date.now()<scoreTapLockUntil)return;scoreTapLockUntil=Date.now()+500;
  app.querySelectorAll('button').forEach(x=>x.disabled=true);
  const score=app.querySelector(`[data-score="${b.dataset.scoreTeam}"]`);score.classList.add('scorekeeper-score-pending');
  document.querySelector('#scoreFeedback').textContent='Đang lưu điểm…';stopLive();
  const {data,error}=await supabase.rpc('referee_live_adjust',{p_session_token:token,p_match_id:state.match_id,p_team:+b.dataset.scoreTeam,p_delta:+b.dataset.scoreDelta,p_expected_version:state.version,p_expected_team1_score:s1,p_expected_team2_score:s2,p_action_id:crypto.randomUUID()});
  if(error){if(await refereeWriteError(tid,token,error))return loadScoreboard(tid,token,state.match_id);return}
  if(!data||typeof data.can_control!=='boolean')return loadScoreboard(tid,token,state.match_id);
  if(!data.stale&&data[`team${b.dataset.scoreTeam}_score`]!==state[`team${b.dataset.scoreTeam}_score`]&&navigator.vibrate)navigator.vibrate(10);
  renderScoreboard(tid,token,data,data.stale?'Điểm đã đổi trên thiết bị khác. Kiểm tra rồi bấm lại.':'Đã lưu điểm',data.stale?0:+b.dataset.scoreTeam);
 });
 if(ready)document.querySelector('#finishLive').onclick=()=>{
  document.querySelector('#modal').innerHTML=`<div class="overlay"><div class="modal scorekeeper-confirm"><h2>🏁 KẾT THÚC TRẬN?</h2><p>Đội thắng: <b>${esc(state.winner_name)}</b></p><p>Tỉ số cuối: <strong>${s1}–${s2}</strong></p><div class="scorekeeper-confirm-actions"><button class="ghost" id="cancelFinish">Hủy</button><button id="confirmFinish">Xác nhận kết thúc</button></div><div id="finishMsg" role="status"></div></div></div>`;
  document.querySelector('#cancelFinish').onclick=()=>document.querySelector('#modal').innerHTML='';
  document.querySelector('#confirmFinish').onclick=async()=>{
   const confirmButton=document.querySelector('#confirmFinish');confirmButton.disabled=true;document.querySelector('#cancelFinish').disabled=true;document.querySelector('#finishMsg').textContent='Đang xác nhận…';stopLive();
   const {data,error}=await supabase.rpc('referee_live_finish',{p_session_token:token,p_match_id:state.match_id,p_expected_version:state.version,p_expected_team1_score:s1,p_expected_team2_score:s2});
   if(error){if(await refereeWriteError(tid,token,error))return loadScoreboard(tid,token,state.match_id);return}
   if(data.stale)return renderScoreboard(tid,token,data,'Điểm đã đổi trên thiết bị khác. Hãy xác nhận lại.');
   refereeConsole(tid,token,null,true);
  };
 };
 startLive(`score:${tid}`,()=>loadScoreboard(tid,token,state.match_id));
}

async function refereeMlpModal(tid,token,match,tm){const db=competitionClient(supabase,activeEvent);
 const epoch=renderEpoch;
 const {data:ownership,error:ownershipError}=await supabase.rpc('referee_match_ownership',{p_session_token:token});
 if(epoch!==renderEpoch)return;
 if(ownershipError)return refereeWriteError(tid,token,ownershipError);
 const controller=ownership?.find(row=>row.match_id===match.id),canEdit=match.status==='completed'||(match.status!=='playing'&&!controller?.is_claimed)||controller?.can_control===true;
 const {data:games}=await db.from('mlp_games').select('*').eq('match_id',match.id).order('game_order');if(epoch!==renderEpoch)return;const map=Object.fromEntries((games||[]).map(g=>[g.game_order,g])),types=[['women_doubles','Đôi nữ'],['men_doubles','Đôi nam'],['mixed_1','Mixed 1'],['mixed_2','Mixed 2']],a4=(games||[]).filter(g=>g.game_order<=4&&g.winner_team_id===match.team1_id).length,b4=(games||[]).filter(g=>g.game_order<=4&&g.winner_team_id===match.team2_id).length,needDB=((games||[]).filter(g=>g.game_order<=4).length===4&&a4===2&&b4===2),rows=[...types,...(needDB?[['dreambreaker','DreamBreaker']]:[])];
 document.querySelector('#modal').innerHTML=`<div class="overlay"><div class="modal mlp-match-modal"><div class="modalhead"><div><small>TRỌNG TÀI · ${esc(match.match_code)}</small><h2>${esc(tm[match.team1_id])} <span class="mlp-vs">vs</span> ${esc(tm[match.team2_id])}</h2></div><button class="x">×</button></div><div class="mlp-game-list">${rows.map(([type,label],i)=>{const n=i+1,g=map[n];return `<div class="mlp-game-row ${g?'game-done':''}"><div class="mlp-game-no">G${n}</div><div class="mlp-game-name"><b>${label}</b><small>${n===5?'Quyết định khi 2–2':'Game '+n}</small></div><div class="mlp-game-score"><input type="number" min="0" data-rg1="${n}" value="${g?.team1_score??''}"><span>:</span><input type="number" min="0" data-rg2="${n}" value="${g?.team2_score??''}"></div><button data-rg-save="${n}" data-type="${type}" class="${g?'saved-btn':''}">${g?'Sửa':'Lưu'}</button></div>`}).join('')}</div><div class="mlp-match-note">${needDB?'Đang hòa 2–2 · nhập DreamBreaker.':'Nhập lần lượt 4 game chính.'}</div></div></div>`;document.querySelector('#modal .x').onclick=()=>document.querySelector('#modal').innerHTML='';
 if(!canEdit)document.querySelectorAll('#modal input,[data-rg-save]').forEach(control=>control.disabled=true);
 document.querySelectorAll('[data-rg-save]').forEach(b=>b.onclick=async()=>{if(!canEdit)return;const n=+b.dataset.rgSave,a=document.querySelector(`[data-rg1="${n}"]`).value,c=document.querySelector(`[data-rg2="${n}"]`).value;if(a===''||c==='')return alert('Nhập đủ tỉ số.');if(+a===+c)return alert('Tỉ số không được hòa.');if(!confirm(`Xác nhận G${n}: ${a} – ${c}?`))return;const {error}=await supabase.rpc('referee_submit_mlp_game',{p_session_token:token,p_match_id:match.id,p_game_order:n,p_game_type:b.dataset.type,p_team1_score:+a,p_team2_score:+c});if(error)return refereeWriteError(tid,token,error);document.querySelector('#modal').innerHTML='';refereeConsole(tid,token)});
}

function login(){stopLive();renderEpoch++;app.innerHTML=`<main class="login"><section><button class="ghost public-login-back" id="loginBack">← Xem giải đấu</button><div class="brand">THE PANTRY</div><h1>Tournament Manager</h1><p>Vận hành giải đấu & minigame pickleball.</p><form id="login"><label>Tên đăng nhập<input name="username" type="text" required autocomplete="username" autocapitalize="none" spellcheck="false"></label><label>Mật khẩu<input name="password" type="password" required></label><button>Đăng nhập</button><div id="msg"></div></form></section></main>`;document.querySelector('#loginBack').onclick=publicDashboard;document.querySelector('#login').onsubmit=async e=>{e.preventDefault();let f=new FormData(e.target);let identifier;try{identifier=loginEmail(f.get('username'))}catch(error){document.querySelector('#msg').textContent=error.message;return}let {error}=await supabase.auth.signInWithPassword({email:identifier,password:f.get('password')});if(error)return document.querySelector('#msg').textContent=error.message;boot()}}
async function dashboard(){
 stopLive();const epoch=++renderEpoch;managementTournamentId=null;
 if(isOrganizer()){
  try{await loadOrganizerState();if(epoch!==renderEpoch)return;if(!organizerValid(organizerState))return organizerBlocked();}
  catch(error){return organizerBlocked(error.message)}
  watchOrganizerAccess();
 }
 let query=supabase.from('tournaments').select('*').order('start_date',{ascending:false});
 if(isOrganizer()){const ids=[...new Set([...organizerState.owned_ids,...organizerState.assigned_ids])];query=query.in('id',ids.length?ids:['00000000-0000-0000-0000-000000000000'])}
 const {data:t,error:dashboardError}=await query;if(epoch!==renderEpoch)return;
 if(dashboardError){
  if(isOrganizer())return organizerBlocked(dashboardError.message);
  app.innerHTML=`<main class="wrap"><h1>Không tải được danh sách giải</h1><p>Chưa thể kết nối hoặc phiên đăng nhập cần được làm mới. Vui lòng thử lại; thông báo này không có nghĩa là các giải đã bị xóa.</p><p role="alert">${esc(dashboardError.message)}</p><button id="dashboardRetry">Thử tải lại</button> <button class="ghost" id="dashboardRelogin">Đăng nhập lại</button></main>`;
  document.querySelector('#dashboardRetry').onclick=dashboard;
  document.querySelector('#dashboardRelogin').onclick=async()=>{await supabase.auth.signOut({scope:'local'});session=null;profile=null;login()};
  return;
 }
 const isAdmin=String(profile?.role||'').toLowerCase()==='admin';
 const creatorNames=new Map([[session.user.id,profile?.full_name?.trim()]]);
 const creatorIds=[...new Set((t||[]).map(row=>row.created_by).filter(Boolean))];
 if(isAdmin&&creatorIds.length){
  const {data:creators}=await supabase.from('profiles').select('id,full_name').in('id',creatorIds);
  if(epoch!==renderEpoch)return;
  for(const creator of creators||[])creatorNames.set(creator.id,creator.full_name?.trim());
 }
 app.innerHTML=`<header class="dashboard-header"><div class="pantry-header-brand">${pantryLogoMarkup('pantry-logo-dashboard')}<span>Tournament Manager</span></div><div class="dashboard-account">${esc(profile?.full_name)} · ${esc(profile?.role)} <button class="ghost" id="logout">Đăng xuất</button></div></header><main class="wrap"><div class="hero"><div><small>CONTROL CENTER</small><h1>${isOrganizer()?'GIẢI CỦA TÔI':'Giải đấu & Minigame'}</h1>${isOrganizer()?`<p>Quyền vận hành đến: ${esc(new Date(organizerState.account.expires_at).toLocaleString('vi-VN'))}</p>`:''}<p>Tạo giải, import VĐV, chia bảng và nhập kết quả tại một nơi.</p></div>${!isOrganizer()||organizerState.account.can_create_tournaments?'<button id="new" aria-haspopup="dialog">＋ Tạo</button>':''}</div><div id="dashboardMsg" class="dashboard-message" role="status"></div><div class="cards" id="tournamentCards">${(t||[]).map(x=>`<article class="card tournament-card" data-id="${x.id}"><div class="pill">${x.event_type==='minigame'?'MINIGAME':'GIẢI ĐẤU'}</div><h3>${esc(x.name)}</h3>${creatorNames.get(x.created_by)?`<p>Người tạo: ${esc(creatorNames.get(x.created_by))}</p>`:''}${isOrganizer()?`<small>${x.owner_user_id===session.user.id?'TỰ TẠO':'ĐƯỢC CHỈ ĐỊNH'}</small>`:''}<p>${x.format==='mlp'?'Đồng đội / MLP':'Đánh đôi'} · ${esc(x.start_date)}</p><strong>${esc(x.status)}</strong>${isAdmin?`<button class="tournament-delete" data-delete-tournament="${x.id}" aria-label="Xóa giải ${esc(x.name)}">Xóa giải</button>`:''}</article>`).join('')||'<div class="empty">Chưa có giải nào. Tạo giải đầu tiên để bắt đầu.</div>'}</div></main><div id="modal"></div>`;
 document.querySelector('#logout').onclick=async()=>{await supabase.auth.signOut();session=null;profile=null;organizerState=null;clearInterval(organizerTimer);render()};
 if(document.querySelector('#new'))document.querySelector('#new').onclick=createTypeMenu;
 if(isAdmin){const section=document.createElement('section');section.className='panel';document.querySelector('main').append(section);const {mountGuestAccounts}=await import('./organizer-ui.js');if(epoch===renderEpoch)await mountGuestAccounts(supabase,section)}
 document.querySelectorAll('.tournament-card').forEach(c=>c.onclick=()=>workspace(c.dataset.id));
 if(isAdmin)document.querySelectorAll('[data-delete-tournament]').forEach(b=>b.onclick=e=>{
  e.stopPropagation();
  const tournament=(t||[]).find(x=>x.id===b.dataset.deleteTournament);
  if(tournament)deleteTournamentModal(tournament);
 });
}
function deleteTournamentModal(tournament){
 const modal=document.querySelector('#modal');
 modal.innerHTML=`<div class="overlay"><div class="modal tournament-delete-modal" role="dialog" aria-modal="true" aria-labelledby="deleteTournamentTitle"><h2 id="deleteTournamentTitle">Xóa giải</h2><p>Bạn có chắc muốn xóa giải "<strong>${esc(tournament.name)}</strong>"?</p><p>Toàn bộ bảng đấu, trận đấu, tỉ số và dữ liệu của giải này sẽ bị xóa.</p><div class="tournament-delete-actions"><button class="ghost" id="cancelTournamentDelete">Hủy</button><button class="danger" id="confirmTournamentDelete">Xóa giải</button></div><div id="deleteTournamentMsg" role="alert"></div></div></div>`;
 const cancel=modal.querySelector('#cancelTournamentDelete'),confirm=modal.querySelector('#confirmTournamentDelete');
 cancel.onclick=()=>modal.innerHTML='';
 confirm.onclick=async()=>{
  confirm.disabled=true;cancel.disabled=true;confirm.textContent='Đang xóa…';
  let posterPath=null,posterLookupFailed=false;
  try{
   const {data:info,error:lookupError}=await supabase.from('tournament_info').select('poster_path').eq('tournament_id',tournament.id).maybeSingle();
   posterLookupFailed=!!lookupError;posterPath=info?.poster_path||null;
  }catch{posterLookupFailed=true}
  const {error}=await supabase.rpc('delete_tournament',{p_tournament_id:tournament.id});
  if(error){confirm.disabled=false;cancel.disabled=false;confirm.textContent='Xóa giải';modal.querySelector('#deleteTournamentMsg').textContent=error.message;return}
  modal.innerHTML='';
  document.querySelectorAll('.tournament-card').forEach(c=>{if(c.dataset.id===tournament.id)c.remove()});
  if(!document.querySelector('.tournament-card'))document.querySelector('#tournamentCards').innerHTML='<div class="empty">Chưa có giải nào. Tạo giải đầu tiên để bắt đầu.</div>';
  document.querySelector('#dashboardMsg').textContent='✓ Đã xóa giải';
  if(posterLookupFailed)document.querySelector('#dashboardMsg').textContent='✓ Đã xóa giải. Không thể kiểm tra poster cũ; Admin cần kiểm tra Storage.';
  else if(posterPathValid(tournament.id,posterPath)){
   try{
    const {error:posterError}=await supabase.storage.from(posterBucket).remove([posterPath]);
    if(posterError)throw posterError;
   }catch{document.querySelector('#dashboardMsg').textContent='✓ Đã xóa giải. Không thể dọn poster; Admin cần kiểm tra Storage.'}
  }
 };
}

function mlpStyleFields(){return `<div class="mlpbox"><p class="label">Style MLP</p><div class="formats mlp-styles"><label><input type="radio" name="mlp_style" value="basic" checked><span><b>MLP Cơ bản</b><small>4 VĐV · 2 Nam + 2 Nữ</small></span></label><label><input type="radio" name="mlp_style" value="mini"><span><b>MLP Mini</b><small>3 VĐV · Không phân giới tính</small></span></label></div><div class="mlp-style-note" id="mlpStyleNote">Excel: Tên đội · Nam 1 · Nam 2 · Nữ 1 · Nữ 2</div></div>`}
function createTypeMenu(){
 if(isOrganizer()&&(!organizerValid(organizerState)||!organizerState.account.can_create_tournaments))return organizerBlocked('Tài khoản chưa được phép tạo giải.');
 const modal=document.querySelector('#modal');
 modal.innerHTML=`<div class="overlay"><div class="modal create-type-menu" role="dialog" aria-modal="true" aria-labelledby="createTypeTitle"><div class="modalhead"><div><small>THE PANTRY</small><h2 id="createTypeTitle">Bạn muốn tạo gì?</h2></div><button type="button" class="x" id="closeCreateTypes" aria-label="Đóng">×</button></div><div class="create-type-list"><button type="button" data-create-type="tournament">🏆 Tạo Tournament</button><button type="button" data-create-type="minigame">🎯 Tạo Mini Tournament</button><button type="button" data-create-type="social">👥 Tạo Social <small>Chưa thiết lập</small></button><button type="button" data-create-type="roundrobin">🎲 Tạo Roundrobin</button><button type="button" data-create-type="arena">⚔️ Tạo Đấu Trường</button></div><p id="createTypeNote" class="muted" role="status">Đấu Trường mở phiên riêng để ghi trận, tiền sân và bảng xếp hạng trong ngày.</p></div></div>`;
 modal.querySelector('#closeCreateTypes').onclick=()=>modal.innerHTML='';
 modal.querySelector('.overlay').addEventListener('click',e=>{if(e.target.classList.contains('overlay'))modal.innerHTML=''});
 modal.querySelectorAll('[data-create-type]').forEach(b=>b.onclick=()=>{
  const type=b.dataset.createType;
  if(type==='tournament'||type==='minigame'){createModal(type);return}
  if(type==='roundrobin'){window.location.assign('/roundrobin.html');return}
  if(type==='arena'){window.location.assign('https://dautruongsua.xyz/private-arena/start');return}
  modal.querySelector('#createTypeNote').textContent=type==='social'?'Tạo Social: đang chờ bạn cung cấp cách vận hành.':'Tạo Đấu Trường: đang chờ bạn cung cấp cách vận hành.';
 });
}
function createModal(selectedType=null){
 if(isOrganizer()&&(!organizerValid(organizerState)||!organizerState.account.can_create_tournaments))return organizerBlocked(!organizerValid(organizerState)?ORGANIZER_EXPIRED:'Tài khoản chưa được phép tự tạo giải.');
 const epoch=renderEpoch;
 document.querySelector('#modal').innerHTML=`<div class="overlay"><form class="modal" id="create"><div class="modalhead"><div><small>TẠO WORKSPACE</small><h2>Tạo giải mới</h2>${profile?.full_name?.trim()?`<small>Người tạo: ${esc(profile.full_name.trim())}</small>`:''}</div><button type="button" class="x">×</button></div><label>Tên giải / Minigame<input name="name" required></label><div class="twocol"><label>Loại<select name="event_type"><option value="tournament" ${selectedType==='tournament'?'selected':''}>Giải đấu</option><option value="minigame" ${selectedType==='minigame'?'selected':''}>Minigame</option></select></label><label>Ngày bắt đầu<input name="start_date" type="date" required></label></div><label>Giờ bắt đầu giải<input name="start_time" type="time"></label><label>SỐ SÂN SỬ DỤNG<input name="court_count" type="number" min="1" step="1" value="6" required></label><p class="label">Format thi đấu</p><div class="formats"><label><input type="radio" name="format" value="doubles" checked><span><b>👥 Đánh đôi</b><small>2 VĐV / đội</small></span></label><label><input type="radio" name="format" value="mlp"><span><b>🛡 Đồng đội / MLP</b><small>Chọn style MLP</small></span></label></div><div id="mlp"></div><label id="seriesField"><span style="display:flex;align-items:center;gap:10px"><input type="checkbox" name="knockout_series" style="width:18px;height:18px;min-height:0;margin:0;padding:0;flex:0 0 18px"><span>Bật Knockout Seri A/B (4–8 bảng)</span></span></label><label><span id="expectedLabel">Số cặp VĐV dự kiến</span><input name="expected_team_count" type="number" min="1" step="1"></label><button class="wide">Tạo giải</button><div id="msg" role="alert"></div></form></div>`;
 const form=document.querySelector('#create');form.querySelector('.x').onclick=()=>document.querySelector('#modal').innerHTML='';
 const syncMlp=()=>{
  const mlp=form.querySelector('[name=format]:checked').value==='mlp';
  form.querySelector('#seriesField').hidden=mlp;
  form.elements.knockout_series.disabled=mlp;
  form.querySelector('#expectedLabel').textContent=mlp?'Số đội dự kiến':'Số cặp VĐV dự kiến';
  form.querySelector('#mlp').innerHTML=mlp?mlpStyleFields():'';
  form.querySelectorAll('[name=mlp_style]').forEach(r=>r.onchange=()=>{form.querySelector('#mlpStyleNote').textContent=r.value==='basic'?'Excel: Tên đội · Nam 1 · Nam 2 · Nữ 1 · Nữ 2':'Excel: Tên đội · VĐV 1 · VĐV 2 · VĐV 3'});
 };
 form.querySelectorAll('[name=format]').forEach(r=>r.onchange=syncMlp);
 form.onsubmit=async e=>{
  e.preventDefault();const f=new FormData(form),button=form.querySelector('.wide');button.disabled=true;
  const series=f.has('knockout_series');
  const {data,error}=await supabase.rpc(series?'create_competition_with_series':'create_competition_with_courts',{
   p_court_count:Number(f.get('court_count')),p_name:f.get('name').trim(),p_event_type:f.get('event_type'),p_start_date:f.get('start_date'),
   p_start_time:f.get('start_time')||null,p_format:f.get('format'),
   p_expected_team_count:f.get('expected_team_count')?Number(f.get('expected_team_count')):null,p_style:f.get('mlp_style')||'basic'
  });
  if(error){button.disabled=false;form.querySelector('#msg').textContent=error.message;return}
  if(epoch===renderEpoch)await workspace(data);
 };
}

function competitionEvents(tid){
 return supabase.from('tournament_events').select('*').eq('tournament_id',tid).order('sort_order').order('created_at');
}
async function loadCompetitionEvents(tournament,requestedId,epoch,result){
 const {data,error}=result??await competitionEvents(tournament.id);
 if(epoch!==renderEpoch)return false;
 if(error||!data?.length){
  app.innerHTML=`<main class="wrap"><div class="panel"><h1>Chưa tải được nội dung giải</h1><p>${esc(error?.message||'Chưa tìm thấy nội dung giải. Vui lòng thử lại hoặc liên hệ ban tổ chức.')}</p><button id="eventLoadBack">← Danh sách giải</button></div></main>`;
  document.querySelector('#eventLoadBack').onclick=render;return false;
 }
 const preferred=requestedId||(activeEvent?.tournament_id===tournament.id?activeEvent.id:null);
 tournamentEvents=data;activeEvent=data.find(e=>e.id===preferred)||data.find(e=>e.is_default)||data[0];
 return true;
}




function competitionEventCards(t){
 const canManage=canOperate(t.id);
 return `<section class="competition-events"><div class="toolbar"><div><h2>NỘI DUNG GIẢI</h2><p>${esc(displayEventDate(t.start_date))}${t.start_time?' • '+esc(t.start_time.slice(0,5)):''}</p></div>${canManage?'<button id="addCompetitionEvent">＋ Thêm nội dung</button>':''}</div><div class="competition-grid">${tournamentEvents.map(e=>`<article class="panel competition-card ${e.id===activeEvent.id?'competition-active':''}"><h3>${esc(e.name)}</h3><p>${e.start_time?esc(e.start_time.slice(0,5)):'Chưa có giờ dự kiến'} · ${eventFormat(e)}</p>${e.expected_team_count?`<p>${e.expected_team_count} ${e.format==='mlp'?'đội':'cặp'} dự kiến</p>`:''}<button data-open-event="${e.id}" class="${e.id===activeEvent.id?'':'secondary'}">${e.id===activeEvent.id?'Đang quản lý':'→ Quản lý nội dung'}</button>${canManage?`<div class="actions"><button class="ghost" data-edit-event="${e.id}">Sửa nội dung</button><button class="danger" data-delete-event="${e.id}" ${tournamentEvents.length===1?'disabled':''}>Xóa nội dung</button></div>`:''}</article>`).join('')}</div><p class="event-context">${esc(t.name)} → <strong>${esc(activeEvent.name)}</strong></p></section>`;
}
function bindCompetitionEvents(t,tab){
 const epoch=renderEpoch;
 document.querySelector('#addCompetitionEvent')?.addEventListener('click',()=>competitionEventModal(t));
 document.querySelectorAll('[data-open-event]').forEach(b=>b.onclick=()=>workspace(t.id,tab,b.dataset.openEvent));
 document.querySelectorAll('[data-edit-event]').forEach(b=>b.onclick=()=>competitionEventModal(t,tournamentEvents.find(e=>e.id===b.dataset.editEvent)));
 document.querySelectorAll('[data-delete-event]').forEach(b=>b.onclick=async()=>{
  const event=tournamentEvents.find(e=>e.id===b.dataset.deleteEvent);
  if(!confirm(`Xóa nội dung “${event.name}”? Chỉ có thể xóa nội dung chưa có dữ liệu thi đấu.`))return;
  b.disabled=true;const {error}=await supabase.rpc('delete_competition_event',{p_event_id:event.id});
  if(error){b.disabled=false;return alert(error.message)}
  if(epoch===renderEpoch)await workspace(t.id);
 });
}
function competitionEventModal(t,event=null){
 const epoch=renderEpoch;
 document.querySelector('#modal').innerHTML=`<div class="overlay"><form class="modal" id="competitionEventForm"><div class="modalhead"><h2>${event?'Sửa nội dung':'Thêm nội dung'}</h2><button type="button" class="x">×</button></div><label>Tên nội dung<input name="name" required maxlength="160" value="${esc(event?.name||'')}" placeholder="VD: Đôi hỗn hợp 4.8"></label><label>Giờ dự kiến bắt đầu<input name="start_time" type="time" value="${esc(event?.start_time?.slice(0,5)||'')}"></label><label>Format thi đấu<select name="format"><option value="doubles" ${event?.format==='mlp'?'':'selected'}>Đánh đôi</option><option value="mlp" ${event?.format==='mlp'?'selected':''}>Đồng đội / MLP</option></select></label><div id="eventMlpStyle"></div><label><span id="eventExpectedLabel"></span><input name="expected_team_count" type="number" min="1" step="1" value="${event?.expected_team_count??''}"></label><p>Số lượng dự kiến chỉ để lên kế hoạch, không giới hạn đăng ký. Format chỉ đổi được khi chưa có đội hoặc trận đấu.</p><button class="wide">Lưu nội dung</button><p id="eventFormError" role="alert"></p></form></div>`;
 const form=document.querySelector('#competitionEventForm');form.querySelector('.x').onclick=()=>document.querySelector('#modal').innerHTML='';
 const sync=()=>{const mlp=form.elements.format.value==='mlp';form.querySelector('#eventExpectedLabel').textContent=mlp?'Số đội dự kiến':'Số cặp VĐV dự kiến';form.querySelector('#eventMlpStyle').innerHTML=mlp&&event?.format!=='mlp'?'<label>Style MLP<select name="style"><option value="basic">MLP Cơ bản</option><option value="mini">MLP Mini</option></select></label>':''};sync();form.elements.format.onchange=sync;
 form.onsubmit=async e=>{
  e.preventDefault();const fd=new FormData(form),button=form.querySelector('.wide');button.disabled=true;
  const {data,error}=await supabase.rpc('save_competition_event',{p_tournament_id:t.id,p_event_id:event?.id||null,p_name:fd.get('name').trim(),p_start_time:fd.get('start_time')||null,p_format:fd.get('format'),p_expected_team_count:fd.get('expected_team_count')?Number(fd.get('expected_team_count')):null,p_style:fd.get('style')||'basic'});
  if(error){button.disabled=false;form.querySelector('#eventFormError').textContent=error.message;return}
  if(epoch!==renderEpoch)return;
  document.querySelector('#modal').innerHTML='';await workspace(t.id,'overview',data);
 };
}

async function workspace(id,tab='overview',eventId=null){
  if(['checkin','control'].includes(tab)&&!canOperate(id))return;
  stopLive();const epoch=++renderEpoch;
  if(isOrganizer()){
    try{await loadOrganizerState();if(epoch!==renderEpoch)return;
      if(!organizerValid(organizerState))return organizerBlocked();
      if(!organizerAccess(id))return organizerBlocked('Bạn không có quyền vận hành giải đấu này.');
    }catch(error){return organizerBlocked(error.message)}
    managementTournamentId=id;watchOrganizerAccess();
  }
  app.innerHTML='<main class="wrap"><p role="status">Đang tải nội dung giải…</p></main>';
  let {data:t}=await supabase.from('tournaments').select('*').eq('id',id).single(); if(epoch!==renderEpoch)return;if(!t)return dashboard();
  if(!await loadCompetitionEvents(t,eventId,epoch))return;
  const db=competitionClient(supabase,activeEvent);
  const tournament=t;t={...t,format:activeEvent.format,status:activeEvent.status,expected_team_count:activeEvent.expected_team_count};currentTournament=t;
  const {data:teams}=await db.from('teams').select('*').eq('tournament_id',id).order('registration_order');
  if(epoch!==renderEpoch)return;
  app.innerHTML=`<header class="workspace-header"><div><button class="ghost" id="back">← Dashboard</button>${pantryLogoMarkup('pantry-logo-small')}<b>${esc(t.name)} → ${esc(activeEvent.name)}</b></div><div>${t.format==='mlp'?'MLP':'ĐÁNH ĐÔI'} · ${esc(t.start_date)}</div></header><main class="wrap ${tab==='matches'?'match-control-page':''}">${competitionEventCards(tournament)}<div class="workspace"><aside>${navButton('overview','Tổng quan',tab)}${navButton('info','Thông tin giải',tab)}${navButton('teams','VĐV / Đội',tab)}${activeEvent.consolation_of?'':navButton('groups','Chia bảng',tab)}${canOperate(id)?navButton('checkin','CHECK-IN',tab)+navButton('control','ĐIỀU HÀNH',tab):''}${navButton('matches','Trận đấu',tab)}${navButton('standings','BXH',tab)}${navButton('referees','Trọng tài',tab)}${navButton('knockout','Knockout',tab)}${navButton('awards','🏆 Vinh danh',tab)}</aside><section id="workcontent"></section></div></main><div id="modal"></div>`;
  document.querySelector('#back').onclick=dashboard;
  bindCompetitionEvents(tournament,tab);
  document.querySelectorAll('aside button[data-tab]').forEach(b=>b.onclick=()=>workspace(id,b.dataset.tab));
  if(['checkin','control'].includes(tab))await mountOperations({
    client:supabase,event:{...activeEvent},tournament:t,tab,allowed:()=>canOperate(id),
    isCurrent:()=>epoch===renderEpoch,startLive,getPlayer:getOrCreatePlayer,
    openMatch:async match=>{
      if(epoch!==renderEpoch||!canOperate(id))return;
      const eventId=db.event.id;
      await workspace(id,match.stage==='group'?'matches':'knockout',eventId);
      if(activeEvent?.id!==eventId)return;
      const card=document.querySelector(`[data-match-row="${match.id}"], [data-group-court="${match.id}"], [data-knockout-match="${match.id}"]`);
      card?.scrollIntoView({block:'center',behavior:'smooth'});
      card?.querySelector('button,input,select')?.focus({preventScroll:true});
    }
  });
  if(tab==='overview')await renderOverview(t,teams||[]); if(tab==='info')await renderTournamentInfoEditor(tournament); if(tab==='teams')await renderTeams(t,teams||[]); if(tab==='groups')await showGroups(id); if(tab==='matches')await renderMatches(id); if(tab==='standings')await renderStandings(id); if(tab==='referees')await renderRefereeAdmin(id); if(tab==='knockout')await renderKnockout(id); if(tab==='awards')await renderAwards(id,teams||[]);
}
function navButton(k,label,active){return `<button data-tab="${k}" class="${k===active?'nav-active':''}">${label}</button>`}
const posterTypes={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
async function renderTournamentInfoEditor(t,{preserveOnError=false}={}){
 const epoch=renderEpoch,area=document.querySelector('#workcontent');
 const {data:info,error}=await supabase.from('tournament_info').select('content,prize_information,rules,poster_path,registration_url').eq('tournament_id',t.id).maybeSingle();
 if(epoch!==renderEpoch)return false;
 if(error){if(!preserveOnError)area.innerHTML=`<div class="panel">${esc(error.message)}</div>`;return false}
 const isAdmin=String(profile?.role||'').toLowerCase()==='admin'||organizerAccess(t.id),image=posterUrl(t.id,info?.poster_path);
 area.innerHTML=`<section class="info-editor"><div class="page-kicker">TRANG SỰ KIỆN CÔNG KHAI</div><h1>Thông tin giải</h1><p class="muted">Nội dung này xuất hiện trên trang Thông tin giải.</p><div class="panel"><h2>POSTER GIẢI</h2><div id="posterPreview" class="editor-poster">${image?`<img src="${esc(image)}" alt="Poster hiện tại">`:'<p>Chưa có poster.</p>'}</div>${isAdmin?'<label>Chọn poster mới<input id="posterUpload" type="file" accept="image/jpeg,image/png,image/webp"></label><button type="button" class="secondary" id="removePoster">Gỡ poster</button>':''}</div><div class="panel"><label>NỘI DUNG GIẢI<textarea id="eventContent" rows="7" ${isAdmin?'':'readonly'} placeholder="Giới thiệu và nội dung giải">${esc(info?.content||'')}</textarea></label><label>GIẢI THƯỞNG<textarea id="eventPrizes" rows="5" ${isAdmin?'':'readonly'} placeholder="Thông tin giải thưởng">${esc(info?.prize_information||'')}</textarea></label><label>QUY ĐỊNH<textarea id="eventRules" rows="7" ${isAdmin?'':'readonly'} placeholder="Thể lệ và quy định">${esc(info?.rules||'')}</textarea></label><label>LINK ĐĂNG KÝ<input id="eventRegistration" type="text" inputmode="url" ${isAdmin?'':'readonly'} value="${esc(info?.registration_url||'')}" placeholder="Dán link nhóm Zalo hoặc link đăng ký"></label><p class="info-registration-help">Khách sẽ được chuyển đến link này khi bấm Đăng ký ngay.</p>${isAdmin?'<button id="saveEventInfo">Lưu thông tin giải</button>':''}<p id="eventInfoMessage" role="status"></p></div></section>`;
 if(canOperate(t.id)){
  const settings=document.createElement('form');settings.className='panel';
  settings.innerHTML=`<label>Số sân sử dụng<input name="court_count" type="number" min="1" step="1" value="${t.court_count??6}" required></label><button>LƯU</button><p role="status"></p>`;
  area.querySelector('.info-editor').prepend(settings);
  settings.onsubmit=async e=>{
   e.preventDefault();const button=settings.querySelector('button'),message=settings.querySelector('[role=status]'),count=Number(settings.elements.court_count.value);
   if(!canOperate(t.id)||epoch!==renderEpoch)return;
   if(!Number.isInteger(count)||count<1){message.textContent='Số sân phải là số nguyên từ 1 trở lên.';return}
   button.disabled=true;
   try{const {data,error}=await supabase.from('tournaments').update({court_count:count}).eq('id',t.id).select('court_count').single();if(error)throw error;t.court_count=data.court_count;if(currentTournament?.id===t.id)currentTournament.court_count=data.court_count;message.textContent='✓ Đã lưu số sân.'}catch(error){message.textContent=error.message}finally{button.disabled=false}
  };
 }
 if(!isAdmin)return true;
 const savedInfo=info||{poster_path:null};
 let pendingPoster=null,removePoster=false;
 const preview=area.querySelector('#posterPreview'),fileInput=area.querySelector('#posterUpload'),message=area.querySelector('#eventInfoMessage');
 fileInput.onchange=()=>{
  const file=fileInput.files?.[0];pendingPoster=null;
  if(!file)return;
  if(!posterTypes[file.type]||file.size>5*1024*1024||file.size===0){fileInput.value='';message.textContent='Chỉ nhận JPEG, PNG hoặc WebP tối đa 5 MB.';return}
  pendingPoster=file;removePoster=false;message.textContent='Poster mới sẽ được tải lên khi lưu.';
  const url=URL.createObjectURL(file);preview.replaceChildren();const img=document.createElement('img');img.src=url;img.alt='Xem trước poster';img.onload=()=>URL.revokeObjectURL(url);preview.append(img);
 };
 area.querySelector('#removePoster').onclick=()=>{pendingPoster=null;removePoster=true;fileInput.value='';preview.innerHTML='<p>Poster sẽ được gỡ khi lưu.</p>';message.textContent='';};
 area.querySelector('#saveEventInfo').onclick=async()=>{
  const button=area.querySelector('#saveEventInfo');button.disabled=true;message.textContent='Đang lưu…';
  const enteredRegistration=area.querySelector('#eventRegistration').value.trim();
  const registrationUrl=registrationLink(enteredRegistration);
  if(enteredRegistration&&!registrationUrl){message.textContent='Link đăng ký không hợp lệ. Vui lòng nhập link https://...';button.disabled=false;return}
  const oldPath=savedInfo.poster_path;
  let nextPath=removePoster?null:oldPath,newPath=null,newPosterUploaded=false;
  // Phase A: upload a distinct object; a failed upload never owns that path.
  if(pendingPoster){
   try{
    const bytes=new Uint8Array(await pendingPoster.slice(0,12).arrayBuffer());
    const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
    const png=bytes.slice(0,8).join(',')==='137,80,78,71,13,10,26,10';
    const webp=String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';
    if(!(pendingPoster.type==='image/jpeg'&&jpeg||pendingPoster.type==='image/png'&&png||pendingPoster.type==='image/webp'&&webp))throw new Error('Nội dung tệp không đúng định dạng ảnh đã chọn.');
    const candidatePath=`${t.id}/${crypto.randomUUID()}.${posterTypes[pendingPoster.type]}`;
    const {error:uploadError}=await supabase.storage.from(posterBucket).upload(candidatePath,pendingPoster,{contentType:pendingPoster.type,upsert:false});
    if(uploadError)throw uploadError;
    newPath=candidatePath;newPosterUploaded=true;nextPath=newPath;
   }catch(err){message.textContent=err.message||'Không thể tải poster mới.';button.disabled=false;return}
  }
  // Phase B: only a confirmed database failure may roll back the new object.
  const payload={tournament_id:t.id,content:area.querySelector('#eventContent').value,prize_information:area.querySelector('#eventPrizes').value,rules:area.querySelector('#eventRules').value,registration_url:registrationUrl,poster_path:nextPath,updated_at:new Date().toISOString()};
  let saveError,saveOutcomeUnknown=false;
  try{({error:saveError}=await supabase.from('tournament_info').upsert(payload,{onConflict:'tournament_id'}))}
  catch(err){saveError=err;saveOutcomeUnknown=true}
  if(saveError){
   try{
    const {data:current,error:verifyError}=await supabase.from('tournament_info').select('poster_path').eq('tournament_id',t.id).maybeSingle();
    if(verifyError)throw verifyError;
    if(current&&current.poster_path===nextPath&&(newPosterUploaded||oldPath!==nextPath))saveError=null;
    else saveOutcomeUnknown=false;
   }catch{saveOutcomeUnknown=true}
  }
  if(saveError){
   let rollbackWarning='';
   if(newPosterUploaded&&!saveOutcomeUnknown){
    try{const {error:removeError}=await supabase.storage.from(posterBucket).remove([newPath]);if(removeError)throw removeError}
    catch{rollbackWarning=' Chưa xóa được file mới khỏi Storage.'}
   }
   if(saveOutcomeUnknown)rollbackWarning=' Không xác định được kết quả lưu; file mới được giữ để tránh làm hỏng poster đang hiển thị. Admin cần kiểm tra lại.';
   message.textContent=(saveError.message||'Không thể lưu thông tin giải.')+rollbackWarning;
   button.disabled=false;return;
  }
  // Phase C: the database now owns nextPath. Never roll it back below.
  savedInfo.poster_path=nextPath;pendingPoster=null;removePoster=false;fileInput.value='';
  let cleanupWarning='';
  if(oldPath&&oldPath!==nextPath&&posterPathValid(t.id,oldPath)){
   try{const {error:cleanupError}=await supabase.storage.from(posterBucket).remove([oldPath]);if(cleanupError)throw cleanupError}
   catch{cleanupWarning=nextPath?' Không thể xóa file poster cũ.':' Đã gỡ poster khỏi giải nhưng chưa xóa được file cũ.'}
  }
  try{
   const refreshed=await renderTournamentInfoEditor(t,{preserveOnError:true});
   if(refreshed){document.querySelector('#eventInfoMessage').textContent='✓ Đã lưu thông tin giải'+cleanupWarning;return}
  }catch{}
  if(message.isConnected)message.textContent='✓ Đã lưu thông tin giải'+cleanupWarning+' Không thể làm mới màn hình; hãy mở lại Thông tin giải.';
  button.disabled=false;
 };
 return true;
}
const awardLabels={1:'VÔ ĐỊCH',2:'Á QUÂN',3:'HẠNG BA'};
const awardMedals={1:'🥇',2:'🥈',3:'🥉'};
function eventPodiums(matches,teams,members,saved){
 const isSeriesB=match=>match.match_code?.startsWith('B-');
 return [knockoutPodium(matches.filter(match=>!isSeriesB(match)),teams,members,saved),
  knockoutPodium(matches.filter(isSeriesB),teams,members)];
}
const awardFields='placement,placement_slot,team_id,team_name,player_names';
const awardMatchFields='stage,status,match_code,team1_id,team2_id,winner_id';

async function loadConsolationAwards(event){
 if(!event)return null;
 const db=competitionClient(supabase,event);
 const [matches,teams,saved,roster]=await Promise.all([
  db.from('matches').select(awardMatchFields).neq('stage','group'),
  db.from('teams').select('id,name'),
  db.from('tournament_awards').select(awardFields).order('placement').order('placement_slot'),
  supabase.rpc('public_event_roster',{p_event_id:event.id})
 ]);
 if([matches,teams,saved].some(result=>result.error))return {error:true,awards:[]};
 const members=Object.fromEntries((roster.data||[]).map(row=>[row.team_id,row.player_names||[]]));
 const awards=knockoutPodium(matches.data||[],teams.data||[],members,saved.data||[]);
 return {awards:awards.length?awards:saved.data||[]};
}
function eventAwardSections(event,awards,seriesB,consolation){
 const name=event.consolation_of?'Giải phụ Seri A':event.knockout_series?'Seri A':'';
 const sections=[{name,awards}];
 if(event.knockout_series||seriesB.length)sections.push({name:'Seri B',awards:seriesB});
 if(consolation)sections.push({name:'Giải phụ Seri A',...consolation});
 return sections;
}
function bindAwardExports(root,title,event,sections){
 root.querySelectorAll('[data-export-awards]').forEach(button=>{
  const {name,awards}=sections[Number(button.dataset.exportAwards)];
  const subtitle=name&&event!==name?event+' · '+name:event;
  button.onclick=()=>downloadAwardsPoster({title,event:subtitle,awards});
 });
}
function awardShowcase({name,awards,error},index){
 const heading=name?'Vinh danh '+name:'Vinh danh';
 if(!awards.length)return name?`<section class="panel"><h2>${esc(heading)}</h2><p>${error?'Chưa tải được kết quả.':'Chưa có kết quả vinh danh.'}</p></section>`:'';
 const tied=awards.some(a=>a.placement===3&&a.placement_slot===2);
 return `<section class="awards-showcase" aria-label="${esc(heading)}"><div class="awards-showcase-heading"><small>THE PANTRY · HONORS</small><h2>${esc(heading)}</h2></div><div class="awards-podium ${tied?'awards-podium-tied':''}">${awards.map(a=>`<article class="awards-podium-card awards-podium-${a.placement}"><div class="awards-medal" aria-hidden="true">${awardMedals[a.placement]||''}</div><small>${awardLabels[a.placement]||''}</small>${a.team_name?`<h3>${esc(a.team_name)}</h3>`:''}${a.player_names?`<p>${esc(a.player_names)}</p>`:''}</article>`).join('')}</div><button type="button" class="secondary" data-export-awards="${index}">Xuất ảnh vinh danh PNG</button></section>`;
}
async function renderAwards(tid,teams,roster=null){const db=competitionClient(supabase,activeEvent);
 const epoch=renderEpoch;
 const awardsRequest=db.from('tournament_awards').select('placement,placement_slot,team_id,team_name,player_names').eq('tournament_id',tid).order('placement').order('placement_slot');
 const isAdmin=String(profile?.role||'').toLowerCase()==='admin'||organizerAccess(tid);
 const memberRequest=isAdmin&&!roster&&teams.length?db.from('team_members').select('team_id,player_id,slot_order').in('team_id',teams.map(t=>t.id)):Promise.resolve({data:[]});
 const matchesRequest=db.from('matches').select(awardMatchFields).neq('stage','group');
 const consolationEvent=tournamentEvents.find(event=>event.consolation_of===db.event.id);
 const [{data:awards,error},{data:members,error:memberError},{data:matches,error:matchesError},consolation]=await Promise.all([awardsRequest,memberRequest,matchesRequest,loadConsolationAwards(consolationEvent)]);
 if(epoch!==renderEpoch)return;
 const area=document.querySelector('#workcontent');
 if(error||memberError||matchesError){area.innerHTML=`<div class="panel">${esc((error||memberError||matchesError).message)}</div>`;return}
 if(isAdmin&&!roster){
  const ids=[...new Set((members||[]).map(m=>m.player_id))];
  const {data:players,error:playerError}=ids.length?await supabase.from('players').select('id,full_name').in('id',ids):{data:[]};
  if(epoch!==renderEpoch)return;
  if(playerError){area.innerHTML=`<div class="panel">${esc(playerError.message)}</div>`;return}
  const names=Object.fromEntries((players||[]).map(p=>[p.id,p.full_name]));
  roster=Object.fromEntries(teams.map(t=>[t.id,(members||[]).filter(m=>m.team_id===t.id).sort((a,b)=>a.slot_order-b.slot_order).map(m=>names[m.player_id]).filter(Boolean).join('\n')]));
 }
 const [podium,seriesBPodium]=eventPodiums(matches||[],teams,roster||{},awards||[]);
 const byKey=Object.fromEntries((awards||[]).map(a=>[`${a.placement}-${a.placement_slot}`,a]));
 const tied=!!byKey['3-2'];
 const positions=[[1,1],[2,1],[3,1],...(isAdmin||tied?[[3,2]]:[])];
 const card=(placement,slot)=>{
  const key=`${placement}-${slot}`,a=byKey[key],label=awardLabels[placement],manual=!!a&&!a.team_id;
  return `<article class="panel awards-editor-card" data-award-card="${key}" data-award-editing="${manual}" ${placement===3&&slot===2&&!tied?'hidden':''}><div class="awards-editor-title"><span aria-hidden="true">${awardMedals[placement]}</span><h2>${label}</h2></div>${isAdmin?`<div class="awards-team-picker"><label for="award-select-${key}">Chọn đội / cặp</label><div class="awards-picker-control"><input type="search" data-award-search="${key}" placeholder="Tìm đội / cặp…" aria-label="Tìm đội hoặc cặp"><select id="award-select-${key}" data-award-select="${key}"><option value="">Chọn đội / cặp</option>${teams.map(t=>`<option value="${t.id}" ${a?.team_id===t.id?'selected':''}>${esc(t.name)}</option>`).join('')}</select></div><button type="button" class="awards-manual" data-award-manual="${key}">+ Nhập thủ công</button></div><div class="awards-selected-summary" data-award-summary="${key}" ${a?.team_id?'':'hidden'}><div><strong data-award-summary-team="${key}">${esc(a?.team_name||'')}</strong><p data-award-summary-players="${key}">${esc((a?.player_names||'').split('\n').filter(Boolean).join(' · '))}</p></div><button type="button" data-award-edit="${key}">Chỉnh sửa</button></div><div class="awards-edit-fields" data-award-fields="${key}" ${manual?'':'hidden'}><label>Tên đội / Cặp<input data-award-team="${key}" value="${esc(a?.team_name||'')}" placeholder="Tên hiển thị"></label><label>Tên VĐV<textarea data-award-players="${key}" rows="3" placeholder="Mỗi VĐV một dòng">${esc(a?.player_names||'')}</textarea></label></div>${a?`<button class="awards-delete" data-award-delete="${key}">Xóa kết quả</button>`:''}`:`<div class="awards-view-team">${a?.team_name?esc(a.team_name):'Chưa có kết quả'}</div>${a?.player_names?`<p class="awards-view-players">${esc(a.player_names)}</p>`:''}`}</article>`;
 };
 const awardSections=eventAwardSections(activeEvent,podium.length?podium:awards||[],seriesBPodium,consolation);
 area.innerHTML=awardSections.map(awardShowcase).join('')+`<section class="awards-editor"><div class="page-kicker">THE PANTRY · HONORS</div><div class="match-page-title"><div><h1>🏆 Chỉnh vinh danh${awardSections[0].name?' '+esc(awardSections[0].name):''}</h1><p>${podium.length?'Thứ hạng tự lấy từ Knockout. Có thể lưu tên hiển thị cho đội ở đúng vị trí.':'Chọn từ danh sách thi đấu hoặc nhập tên hiển thị thủ công.'}</p></div></div><div class="awards-editor-grid">${positions.filter(([p])=>p<3).map(([p,s])=>card(p,s)).join('')}</div><div class="awards-third-heading"><h2>🥉 Hạng Ba</h2>${isAdmin?`<label><input type="checkbox" id="tiedThird" ${tied?'checked':''}> Đồng hạng Ba</label>`:tied?'<span>Đồng hạng Ba</span>':''}</div><div class="awards-editor-grid awards-third-grid ${tied?'awards-third-tied':''}">${positions.filter(([p])=>p===3).map(([p,s])=>card(p,s)).join('')}</div>${isAdmin?'<div class="awards-save-bar"><button id="saveAwards">Lưu vinh danh</button><span id="awardsMessage" role="status"></span></div>':''}</section>`;
 bindAwardExports(area,currentTournament.name,activeEvent.name,awardSections);
 if(!isAdmin)return;
 const message=area.querySelector('#awardsMessage');
 const syncCard=card=>{
  const key=card.dataset.awardCard,selected=!!card.querySelector('[data-award-select]').value,editing=card.dataset.awardEditing==='true';
  card.querySelector('[data-award-fields]').hidden=!editing;
  card.querySelector('[data-award-summary]').hidden=!selected||editing;
  card.querySelector('[data-award-manual]').hidden=selected||editing;
  if(selected){
   card.querySelector('[data-award-summary-team]').textContent=card.querySelector('[data-award-team]').value;
   card.querySelector('[data-award-summary-players]').textContent=card.querySelector('[data-award-players]').value.split('\n').filter(Boolean).join(' · ');
  }
 };
 const syncChoices=()=>{
  const selected=[...area.querySelectorAll('[data-award-select]')].filter(x=>!x.closest('[data-award-card]').hidden).map(x=>x.value).filter(Boolean);
  area.querySelectorAll('[data-award-select]').forEach(select=>{
   const query=area.querySelector(`[data-award-search="${select.dataset.awardSelect}"]`).value.trim().toLocaleLowerCase('vi');
   const current=select.value;
   select.replaceChildren(new Option('Chọn đội / cặp',''),...teams.filter(team=>!query||team.name.toLocaleLowerCase('vi').includes(query)||team.id===current).map(team=>{
    const option=new Option(team.name,team.id,false,team.id===current);
    option.disabled=team.id!==current&&selected.includes(team.id);
    return option;
   }));
  });
 };
 area.querySelectorAll('[data-award-search]').forEach(input=>input.oninput=syncChoices);
 area.querySelectorAll('[data-award-select]').forEach(select=>select.onchange=()=>{
  const card=select.closest('[data-award-card]');
  if(select.value){
   const team=teams.find(t=>t.id===select.value),key=select.dataset.awardSelect;
   area.querySelector(`[data-award-team="${key}"]`).value=team?.name||'';
   area.querySelector(`[data-award-players="${key}"]`).value=roster?.[select.value]||'';
  }
  card.dataset.awardEditing='false';syncCard(card);
  syncChoices();
 });
 area.querySelectorAll('[data-award-manual]').forEach(button=>button.onclick=()=>{
  const key=button.dataset.awardManual;
  area.querySelector(`[data-award-select="${key}"]`).value='';
  area.querySelector(`[data-award-search="${key}"]`).value='';
  const card=button.closest('[data-award-card]');card.dataset.awardEditing='true';syncCard(card);
  area.querySelector(`[data-award-team="${key}"]`).focus();
  syncChoices();
 });
 area.querySelectorAll('[data-award-edit]').forEach(button=>button.onclick=()=>{
  const card=button.closest('[data-award-card]');card.dataset.awardEditing='true';syncCard(card);
  card.querySelector('[data-award-team]').focus();
 });
 const toggle=area.querySelector('#tiedThird');
 toggle.onchange=async()=>{
  const second=area.querySelector('[data-award-card="3-2"]');
  if(toggle.checked){second.hidden=false;area.querySelector('.awards-third-grid').classList.add('awards-third-tied');syncCard(second);syncChoices();return}
  if(!confirm('Tắt Đồng hạng Ba sẽ xóa đội Hạng Ba thứ hai. Tiếp tục?')){toggle.checked=true;return}
  if(byKey['3-2']){
   const {error:deleteError}=await db.from('tournament_awards').delete().eq('tournament_id',tid).eq('placement',3).eq('placement_slot',2);
   if(deleteError){toggle.checked=true;message.textContent=deleteError.message;return}
   delete byKey['3-2'];second.querySelector('[data-award-delete]')?.remove();
  }
  second.hidden=true;second.querySelector('[data-award-select]').value='';second.querySelector('[data-award-team]').value='';second.querySelector('[data-award-players]').value='';
  second.dataset.awardEditing='false';syncCard(second);
  area.querySelector('.awards-third-grid').classList.remove('awards-third-tied');syncChoices();
 };
 area.querySelector('#saveAwards').onclick=async()=>{
  const changes=[...area.querySelectorAll('[data-award-card]')].filter(card=>!card.hidden).map(card=>{
   const key=card.dataset.awardCard,[placement,placement_slot]=key.split('-').map(Number);
   return {placement,placement_slot,team_id:card.querySelector('[data-award-select]').value||null,team_name:card.querySelector('[data-award-team]').value.trim(),player_names:card.querySelector('[data-award-players]').value.trim()};
  });
  if(changes.some(a=>byKey[`${a.placement}-${a.placement_slot}`]&&!a.team_name&&!a.player_names)){message.textContent='Dùng “Xóa kết quả” để xóa một vị trí.';return}
  const ids=changes.map(a=>a.team_id).filter(Boolean);
  if(new Set(ids).size!==ids.length){message.textContent='Một đội chỉ được chọn cho một vị trí.';return}
  const rows=changes.filter(a=>a.team_name||a.player_names).map(a=>({...a,tournament_id:tid,created_by:session.user.id,updated_at:new Date().toISOString()}));
  if(!rows.length){message.textContent='Hãy nhập ít nhất một kết quả.';return}
  const button=area.querySelector('#saveAwards');button.disabled=true;
  const {error:saveError}=await db.from('tournament_awards').upsert(rows,{onConflict:'event_id,placement,placement_slot'});
  if(saveError){button.disabled=false;message.textContent=saveError.message;return}
  if(epoch!==renderEpoch)return;
  await renderAwards(tid,teams,roster);
  document.querySelector('#awardsMessage')?.replaceChildren(document.createTextNode('✓ Đã lưu vinh danh'));
 };
 area.querySelectorAll('[data-award-delete]').forEach(button=>button.onclick=async()=>{
  const [placement,slot]=button.dataset.awardDelete.split('-').map(Number);
  if(!confirm(`Xóa kết quả ${placement===3&&slot===2?'Hạng Ba thứ hai':awardLabels[placement]}?`))return;
  button.disabled=true;
  const {error:deleteError}=await db.from('tournament_awards').delete().eq('tournament_id',tid).eq('placement',placement).eq('placement_slot',slot);
  if(deleteError){button.disabled=false;message.textContent=deleteError.message;return}
  if(epoch===renderEpoch)await renderAwards(tid,teams,roster);
 });
 area.querySelectorAll('[data-award-card]').forEach(syncCard);
 syncChoices();
}
async function renderOverview(t,teams){const db=competitionClient(supabase,activeEvent);const epoch=renderEpoch;let mlp=null,slots=[];if(t.format==='mlp'){({data:mlp}=await db.from('mlp_configs').select('*').eq('tournament_id',t.id).single());({data:slots}=await db.from('mlp_slots').select('*').eq('tournament_id',t.id).order('slot_order'));slots=slots||[]}const style=t.format==='mlp'?((mlp?.style==='mini'||mlp?.members_per_team===3)?'MLP Mini':'MLP Cơ bản'):null;const formatHelp=t.format==='mlp'?(mlp?.members_per_team===3?'File MLP Mini: Tên đội · VĐV 1 · VĐV 2 · VĐV 3':'File MLP Cơ bản: Tên đội · Nam 1 · Nam 2 · Nữ 1 · Nữ 2'):'File đánh đôi: Cặp VĐV hoặc VĐV 1 · VĐV 2';if(epoch!==renderEpoch)return;const el=document.querySelector('#workcontent');el.innerHTML=`<small>WORKSPACE</small><h1>${esc(t.name)}</h1><div class="stats"><div><b>${teams.length}</b><span>Đội</span></div><div><b>${t.expected_team_count??'—'}</b><span>${t.format==='mlp'?'Đội dự kiến':'Cặp dự kiến'}</span></div><div><b>${esc(t.status)}</b><span>Trạng thái</span></div></div>${t.format==='mlp'?`<div class="panel mlp-summary"><div><small>STYLE MLP</small><h2>${style}</h2><p>${mlp?.members_per_team||4} thành viên / đội · ${style==='MLP Mini'?'Không phân giới tính':'2 Nam + 2 Nữ'}</p></div><div class="slot-chips">${slots.map(x=>`<span>${esc(x.slot_name)}</span>`).join('')}</div></div>`:''}<div class="panel"><h2>${t.format==='mlp'?'Import đội MLP':'Danh sách thi đấu'}</h2><p>${formatHelp}</p><input id="excel" type="file" accept=".xlsx,.xls,.csv"><div id="preview"></div></div>${t.format==='mlp'?`<div class="panel"><h2>Cấu hình MLP</h2><p>Style được tạo sẵn theo giải; vẫn có thể chỉnh tên slot hoặc Max trình.</p><button id="slots">Cấu hình đội hình</button></div>`:''}`;document.querySelector('#excel').onchange=previewExcel;if(t.format==='mlp')document.querySelector('#slots').onclick=()=>slotsModal(t)}

async function previewExcel(e){
 const file=e.target.files?.[0];if(!file)return;
 const epoch=renderEpoch,event={...activeEvent},t={...currentTournament},db=competitionClient(supabase,event);
 const area=document.querySelector('#preview');
 try{
  const XLSX=await import('xlsx');
  const workbook=XLSX.read(await file.arrayBuffer(),{type:'array'});
  const {data:slots,error}=await db.from('mlp_slots').select('*').order('slot_order');if(error)throw error;
  if(epoch!==renderEpoch)return;
  const rows=parseRosterRows(XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]],{header:1,defval:''}),event.format,event.format==='mlp'?(slots?.length||4):2);
  area.innerHTML=`<p>${rows.length} ${event.format==='mlp'?'đội':'cặp'} → ${esc(event.name)}</p><ol>${rows.map(r=>`<li>${esc(r.name)} · ${r.names.map(esc).join(' / ')}</li>`).join('')}</ol><button id="confirmImport">Import vào nội dung này</button><p id="importMessage" role="status"></p>`;
  area.querySelector('#confirmImport').onclick=async()=>{
   const button=area.querySelector('#confirmImport'),message=area.querySelector('#importMessage');button.disabled=true;
   let completed=0;
   try{
    for(const row of rows){
     if(epoch!==renderEpoch)throw new Error('Đã đổi workspace. Import đã dừng.');
     const players=[];for(let i=0;i<row.names.length;i++)players.push(await getOrCreatePlayer(row.names[i],event.format==='mlp'?slots?.[i]?.gender:null));
     const {data:team,error:teamError}=await db.from('teams').insert({tournament_id:t.id,name:row.name}).select().single();if(teamError)throw teamError;
     const {error:memberError}=await db.from('team_members').insert(players.map((p,i)=>({team_id:team.id,player_id:p.id,slot_order:i+1})));
     if(memberError){const {error:cleanupError}=await db.from('teams').delete().eq('id',team.id);throw new Error(memberError.message+(cleanupError?' · Không thể xóa đội chưa đủ thành viên: '+cleanupError.message:''))}
     completed++;message.textContent=`Đã import ${completed}/${rows.length}.`;
    }
    if(epoch===renderEpoch)await workspace(t.id,'teams',event.id);
   }catch(error){message.textContent=`Đã import ${completed}/${rows.length}. ${error.message} Kiểm tra danh sách đội trước khi import phần còn lại.`}
  };
 }catch(error){if(epoch===renderEpoch)area.textContent=error.message}
}


function bindRosterFees(db,tournamentId,teams,epoch){
  const teamsById=new Map(teams.map(team=>[team.id,team]));
  document.querySelectorAll('#workcontent [data-roster-fee]').forEach(input=>{
    input.onchange=async()=>{
      const team=teamsById.get(input.dataset.rosterFee);
      if(!team)return;
      const previous=team.fee_paid===true;
      if(epoch!==renderEpoch||!canOperate(tournamentId)){
        input.checked=previous;
        return;
      }
      input.disabled=true;
      try{
        const {data,error}=await db.from('teams').update({fee_paid:input.checked})
          .eq('id',team.id).eq('tournament_id',tournamentId).select('fee_paid').single();
        if(error)throw error;
        team.fee_paid=data.fee_paid;
        input.checked=team.fee_paid===true;
      }catch(error){
        input.checked=previous;
        if(epoch===renderEpoch)alert('Không lưu được lệ phí: '+error.message);
      }finally{
        input.disabled=false;
      }
    };
  });
}

async function renderTeams(t,teams){
 const db=competitionClient(supabase,activeEvent),epoch=renderEpoch;
 const [{data:startState,error:startError},portraits,drawConfig]=await Promise.all([
  supabase.from('tournament_events').select('is_started').eq('id',db.event.id).single(),
  loadTeamProfiles(db.event.id),
  t.format==='mlp'?getMlpConfig(t.id):null
 ]);
 if(epoch!==renderEpoch)return;
 if(startError)throw startError;
 const isStarted=startState?.is_started===true;
 const mlpDraw=drawConfig?.style==='basic'&&drawConfig.members_per_team===4&&!isStarted;
 const {data:members}=await db.from('team_members').select('team_id,player_id,slot_order').in('team_id',teams.map(x=>x.id).length?teams.map(x=>x.id):['00000000-0000-0000-0000-000000000000']);const pids=[...new Set((members||[]).map(x=>x.player_id))];const {data:players}=pids.length?await supabase.from('players').select('id,full_name').in('id',pids):{data:[]};const pm=Object.fromEntries((players||[]).map(x=>[x.id,x]));const {data:flags}=pids.length?await supabase.from('player_flags').select('*').in('player_id',pids).eq('active',true):{data:[]};const fm={};(flags||[]).forEach(f=>(fm[f.player_id]??=[]).push(f));if(epoch!==renderEpoch)return;document.querySelector('#workcontent').innerHTML=`<small>VĐV / ĐỘI</small><h1>${esc(t.name)}</h1><div class="panel"><div class="toolbar"><button id="toggleEventStart" class="${isStarted?'danger':'secondary'}">${isStarted?'⏸ GIẢI ĐANG BẮT ĐẦU · TẮT':'▶ BẮT ĐẦU GIẢI'}</button><button id="addTeam">＋ Thêm đội</button>${(t.format!=='mlp'||mlpDraw)&&canOperate(t.id)?'<button class="secondary" id="blindDraw">Xé Túi Mù</button>':''}<button class="secondary" id="goImport">Import thêm Excel</button>${teams.length?`<button class="danger" id="clearAllTeams" ${isStarted?'disabled title="Giải đã bắt đầu"':''}>Xóa tất cả đội</button>`:''}</div><div class="roster-paste"><h3>Dán danh sách đội / VĐV</h3><p>${t.format==='mlp'?'Mỗi dòng: Tên đội [Tab] VĐV 1 [Tab] VĐV 2... (theo số thành viên MLP).':'Mỗi dòng một cặp: Nguyễn Văn A - Trần Văn B. Hoặc dán 2 cột từ Excel (cách nhau bằng Tab).'}</p><textarea id="pasteRoster" rows="6" placeholder="${t.format==='mlp'?'Đội A\\tVĐV 1\\tVĐV 2\\tVĐV 3\\tVĐV 4':'Nguyễn Văn A - Trần Văn B\\nLê Văn C - Phạm Văn D'}"></textarea><div class="roster-paste-actions"><button id="pastePreview">Xem trước danh sách</button></div><div id="pasteResult" role="status"></div></div><div class="roster-grid">${teams.map((team,i)=>{
  const ms=(members||[]).filter(m=>m.team_id===team.id).sort((a,b)=>a.slot_order-b.slot_order);
  const names=ms.map(m=>pm[m.player_id]?.full_name||'');
  const labels=ms.map(m=>{let fs=fm[m.player_id]||[];return `${esc(pm[m.player_id]?.full_name||'')} ${fs.map(f=>`<span class="badge flag-${f.level}" title="${esc(f.note)}">${f.level==='out_of_level'?'OUT TRÌNH':f.level==='warning'?'CẢNH BÁO':'THEO DÕI'}</span>`).join(' ')}`});
  const controls=`<div class="roster-controls">
   ${canOperate(t.id)?`<label class="ops-fee-toggle"><input type="checkbox" data-roster-fee="${esc(team.id)}" aria-label="Đã đóng lệ phí: ${esc(team.name)}" ${team.fee_paid?'checked':''}> Đã đóng lệ phí</label>`:''}
   <div class="roster-tools">
    <button class="secondary uploadteam" data-team="${team.id}">Poster</button>
    ${portraits.has(team.id) ? (profile?.role==='admin'?`<a class="pt-swap" href="/athletes.html#review/${team.id}">Đổi partner</a>`:'') : `<button class="secondary editteam" data-team="${team.id}">Sửa đội</button>`}
    <button class="secondary flagbtn" data-team="${team.id}">Ghi chú</button>
    <button class="danger delteam" data-id="${team.id}">Xóa</button>
   </div>
  </div>`;
  return rosterCard({team,index:i,format:t.format,eventName:activeEvent.name,tournamentName:t.name,names,portraits:portraits.get(team.id),labels,controls});
 }).join('')||'<p>Chưa có đội.</p>'}</div></div>`;
 bindPortraitFallbacks(document.querySelector('#workcontent'));
 if(profile?.role==='admin'&&!activeEvent.consolation_of)void mountLimits(document.querySelector('#workcontent'),supabase,db.event.id);
 bindRosterFees(db,t.id,teams,epoch);document.querySelector('#blindDraw')?.addEventListener('click',()=>mlpDraw?openMlpDraw({
  modal:document.querySelector('#modal'),db,client:supabase,teams,players:players||[],shuffle:shuffled,groupName,esc,
  done:()=>{if(epoch===renderEpoch)void workspace(t.id,'groups',db.event.id)}
 }):blindDrawModal(t,db,epoch,players||[]));document.querySelector('#toggleEventStart').onclick=async()=>{const b=document.querySelector('#toggleEventStart'),next=!isStarted;if(!confirm(next?'Bắt đầu giải? Hệ thống sẽ khóa xóa tất cả đội.':'Tắt trạng thái bắt đầu? Chỉ được tắt khi chưa có trận đấu hoặc kết quả.'))return;b.disabled=true;const {error}=await supabase.rpc('pantry_set_event_started',{p_event:activeEvent.id,p_started:next});if(error){alert(error.message);b.disabled=false;return}if(epoch===renderEpoch)await workspace(t.id,'teams')};document.querySelector('#goImport').onclick=()=>workspace(t.id,'overview');document.querySelector('#clearAllTeams')?.addEventListener('click',async()=>{

 if(!teams.length||isStarted)return;
 if(!confirm(`Xóa toàn bộ ${teams.length} đội, bảng và lịch chưa thi đấu của nội dung "${t.name}"? Không thể hoàn tác. Nếu có kết quả, hệ thống sẽ từ chối.`))return;
 const typed=prompt('Nhập XOA TAT CA để xác nhận xóa toàn bộ đội:');
 if(typed!=='XOA TAT CA')return;
 const button=document.querySelector('#clearAllTeams');button.disabled=true;button.textContent='Đang xóa…';
 const {data,error}=await supabase.rpc('pantry_clear_event_teams',{p_event:activeEvent.id}).setHeader('x-client-info',`pantry-event/${activeEvent.id}`);
 if(error){alert('Không thể xóa: '+error.message);button.disabled=false;button.textContent='Xóa tất cả đội';return}
 alert(`Đã xóa ${data} đội khỏi nội dung này.`);
 if(epoch===renderEpoch)await workspace(t.id,'teams');
});document.querySelector('#pastePreview').onclick=async()=>{
 const area=document.querySelector('#pasteResult'),button=document.querySelector('#pastePreview'),raw=document.querySelector('#pasteRoster').value.trim();
 area.textContent='';if(!raw){area.textContent='Vui lòng dán danh sách trước.';return}
 try{
  const lines=raw.split(/\r?\n/).filter(x=>x.trim()).map(line=>{const cleaned=line.replace(/^\s*(?:#\s*)?\d{1,4}\s*(?:[.)]|[-–—:]\s+|\t)\s*/, '').trim();return cleaned.includes('\t')?cleaned.split('\t'):t.format==='mlp'?cleaned.split(/\s*[,;|]\s*/):[cleaned]});
  const slots=t.format==='mlp'?await db.from('mlp_slots').select('slot_order,gender').order('slot_order'):{data:[]};
  if(slots.error)throw slots.error;
  const rows=parseRosterRows(lines,t.format,t.format==='mlp'?(slots.data?.length||4):2);
  if(rows.length>200)throw Error('Tối đa 200 đội mỗi lần dán.');
  area.innerHTML=`<p><b>${rows.length} ${t.format==='mlp'?'đội':'cặp'} sẽ được thêm:</b></p><ol>${rows.map(r=>`<li>${esc(r.name)} · ${r.names.map(esc).join(' / ')}</li>`).join('')}</ol><button id="pasteConfirm">XÁC NHẬN THÊM ${rows.length} ĐỘI</button><p id="pasteStatus"></p>`;
  area.querySelector('#pasteConfirm').onclick=async()=>{
   const confirmButton=area.querySelector('#pasteConfirm'),status=area.querySelector('#pasteStatus');confirmButton.disabled=true;button.disabled=true;
   let count=0;
   try{
    for(const row of rows){
     if(epoch!==renderEpoch)throw Error('Đã đổi trang, dừng import.');
     const players=[];for(let i=0;i<row.names.length;i++)players.push(await getOrCreatePlayer(row.names[i],t.format==='mlp'?slots.data?.[i]?.gender:null));
     await insertRosterTeam(db,row.name,players);
     count++;status.textContent=`Đã thêm ${count}/${rows.length} đội…`;
    }
    if(epoch===renderEpoch)await workspace(t.id,'teams');
   }catch(e){status.textContent=`Đã thêm ${count}/${rows.length}. Lỗi: ${e.message}. Kiểm tra danh sách trước khi thử lại.`;button.disabled=false}
  };
 }catch(e){area.textContent=e.message}
};document.querySelector('#addTeam').onclick=()=>addTeamModal(t);document.querySelectorAll('.uploadteam').forEach(b=>b.onclick=async()=>{const team=teams.find(x=>x.id===b.dataset.team);if(!team)return;const input=document.createElement('input');input.type='file';input.accept='image/jpeg,image/png,image/webp';input.onchange=async()=>{const file=input.files?.[0];if(!file)return;if(file.size>8*1024*1024)return alert('Poster tối đa 8 MB.');if(!['image/jpeg','image/png','image/webp'].includes(file.type))return alert('Chỉ hỗ trợ JPG, PNG, WebP.');b.disabled=true;b.textContent='Đang tải ảnh…';try{const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg';const path=team.id+'/'+crypto.randomUUID().replaceAll('-','')+'.'+ext;const {error:uploadError}=await supabase.storage.from('pantry-team-posters').upload(path,file,{contentType:file.type,upsert:false});if(uploadError)throw uploadError;const {error:saveError}=await supabase.rpc('pantry_set_team_poster',{p_team:team.id,p_path:path});if(saveError)throw saveError;if(epoch===renderEpoch)await workspace(t.id,'teams')}catch(error){alert('Không thể tải poster: '+error.message);b.disabled=false;b.textContent='Poster'}};input.click()});document.querySelectorAll('.delteam').forEach(b=>b.onclick=async()=>{if(confirm('Xóa đội này khỏi giải?')){const {error}=await db.from('teams').delete().eq('id',b.dataset.id);if(error)return alert(error.message);if(epoch===renderEpoch)await workspace(t.id,'teams')}});document.querySelectorAll('.editteam').forEach(b=>b.onclick=()=>editTeamModal(teams.find(team=>team.id===b.dataset.team),members||[],pm,t));document.querySelectorAll('.flagbtn').forEach(b=>b.onclick=()=>flagTeamModal(b.dataset.team,members||[],pm,t))}
async function insertRosterTeam(db,name,players){
 const {data:team,error}=await db.from('teams').insert({tournament_id:db.event.tournament_id,name}).select().single();
 if(error)throw error;
 const {error:memberError}=await db.from('team_members').insert(players.map((player,i)=>({
  team_id:team.id,player_id:player.id,slot_order:i+1
 })));
 if(memberError){
  await db.from('teams').delete().eq('id',team.id);
  throw memberError;
 }
}

function blindDrawModal(t,db,epoch,rosterPlayers){
 const modal=document.querySelector('#modal');
 modal.innerHTML=`<div class="overlay"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="blindDrawTitle">
  <div class="modalhead"><h2 id="blindDrawTitle">Xé Túi Mù</h2><button type="button" class="x" aria-label="Đóng">×</button></div>
  <div class="roster-paste">
   <label for="blindDrawNames">Danh sách VĐV</label>
   <p>Nhập hoặc dán mỗi dòng một tên. Cần số VĐV chẵn để ghép đủ cặp.</p>
   <textarea id="blindDrawNames" rows="5" placeholder="Nguyễn Văn A&#10;Trần Văn B"></textarea>
   <div class="roster-paste-actions"><button type="button" id="randomPairs">Random đội</button></div>
  </div>
  <div id="blindDrawPairs"></div>
  <p id="blindDrawStatus" role="status"></p>
  <button type="button" class="wide" id="saveBlindDraw" hidden></button>
 </section></div>`;
 const namesInput=modal.querySelector('#blindDrawNames');
 const randomButton=modal.querySelector('#randomPairs');
 const saveButton=modal.querySelector('#saveBlindDraw');
 const closeButton=modal.querySelector('.x');
 const preview=modal.querySelector('#blindDrawPairs');
 const status=modal.querySelector('#blindDrawStatus');
 const nameKey=name=>name.normalize('NFC').replace(/\s+/g,' ').toLocaleLowerCase('vi');
 const existingNames=new Set(rosterPlayers.map(player=>nameKey(player.full_name)));
 let names=[], selected=null, saved=0;

 const renderPairs=()=>{
  saveButton.hidden=!names.length;
  saveButton.textContent=`Lưu ${names.length/2} đội`;
  if(!names.length){preview.innerHTML='';return}
  const pairs=[];
  for(let i=0;i<names.length;i+=2){
   const playerButton=index=>`<button type="button" class="${selected===index?'':'secondary'}" data-player-slot="${index}" aria-pressed="${selected===index}">${esc(names[index])}</button>`;
   pairs.push(`<li><div class="actions">${playerButton(i)}${playerButton(i+1)}</div></li>`);
  }
  preview.innerHTML=`<h3>${names.length/2} cặp ${saved?'còn lại':'đã ghép'}</h3><p>Để đổi partner, chọn một VĐV rồi chọn VĐV ở cặp khác để hoán đổi.</p><ol>${pairs.join('')}</ol>`;
 };

 closeButton.onclick=()=>{
  modal.innerHTML='';
  document.querySelector('#blindDraw')?.focus();
  if(saved&&epoch===renderEpoch)void workspace(t.id,'teams',db.event.id);
 };
 namesInput.oninput=()=>{
  names=[];
  selected=null;
  status.textContent='';
  renderPairs();
 };
 randomButton.onclick=()=>{
  try{
   const entries=namesInput.value.split(/\r?\n/).map(name=>name.trim()).filter(Boolean);
   if(entries.length<2)throw Error('Nhập ít nhất 2 VĐV để ghép cặp.');
   if(entries.length%2)throw Error(`Có ${entries.length} VĐV. Thêm hoặc bỏ 1 tên để ghép đủ cặp.`);
   if(entries.length>400)throw Error('Mỗi lần ghép tối đa 400 VĐV.');
   const seen=new Set();
   for(const name of entries){
    const key=nameKey(name);
    if(seen.has(key))throw Error(`Tên “${name}” bị trùng. Nếu là hai người khác nhau, thêm biệt danh để phân biệt.`);
    if(existingNames.has(key))throw Error(`“${name}” đã có đội trong nội dung này.`);
    seen.add(key);
   }
   for(let i=entries.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [entries[i],entries[j]]=[entries[j],entries[i]];
   }
   names=entries;
   selected=null;
   status.textContent='';
   renderPairs();
  }catch(error){status.textContent=error.message}
 };
 preview.onclick=event=>{
  const button=event.target.closest('[data-player-slot]');
  if(!button||saveButton.disabled)return;
  const index=Number(button.dataset.playerSlot);
  if(index===selected){selected=null}
  else if(selected===null||Math.floor(selected/2)===Math.floor(index/2)){selected=index}
  else{
   [names[selected],names[index]]=[names[index],names[selected]];
   selected=null;
  }
  renderPairs();
  preview.querySelector(`[data-player-slot="${index}"]`).focus();
 };
 saveButton.onclick=async()=>{
  if(!names.length||saveButton.disabled)return;
  saveButton.disabled=randomButton.disabled=namesInput.disabled=closeButton.disabled=true;
  preview.querySelectorAll('button').forEach(button=>button.disabled=true);
  selected=null;
  const total=saved+names.length/2;
  status.textContent='Đang lưu các cặp…';
  try{
   const {data:members,error}=await db.from('team_members').select('player_id');
   if(error)throw error;
   const assigned=new Set(members.map(member=>member.player_id));
   const players=[];
   for(const name of names){
    if(epoch!==renderEpoch)return;
    const player=await getOrCreatePlayer(name);
    if(assigned.has(player.id))throw Error(`“${name}” đã có đội trong nội dung này.`);
    assigned.add(player.id);
    players.push(player);
   }
   for(let i=0;i<players.length;i+=2){
    if(epoch!==renderEpoch)return;
    const pair=players.slice(i,i+2);
    await insertRosterTeam(db,names.slice(0,2).join(' - '),pair);
    names.splice(0,2);
    saved++;
    status.textContent=`Đã lưu ${saved}/${total} đội…`;
   }
  }catch(error){
   status.textContent=`Đã lưu ${saved}/${total} đội. ${error.message}`;
   saveButton.disabled=closeButton.disabled=false;
   randomButton.disabled=namesInput.disabled=saved>0;
   renderPairs();
   return;
  }
  if(epoch===renderEpoch)await workspace(t.id,'teams',db.event.id);
 };
 namesInput.focus();
}

async function editTeamModal(team,members,pm,t){
 if(!team)return;
 const event={...activeEvent},db=competitionClient(supabase,event);
 const rows=members.filter(m=>m.team_id===team.id).sort((a,b)=>a.slot_order-b.slot_order);
 const mlp=t.format==='mlp',modal=document.querySelector('#modal');
 modal.innerHTML=`<div class="overlay"><form class="modal" id="editTeamForm"><div class="modalhead"><div><small>VĐV / ĐỘI</small><h2>Chỉnh sửa đội</h2></div><button type="button" class="x">×</button></div>
 ${mlp?`<label>Tên đội<input name="team_name" value="${esc(team.name)}" required maxlength="200"></label>`:'<p>Đổi tên VĐV hoặc thay partner. Tên cặp sẽ tự cập nhật theo hai VĐV.</p>'}
 ${rows.map((m,i)=>`<label>VĐV ${i+1}<input name="player${i}" value="${esc(pm[m.player_id]?.full_name||'')}" required maxlength="200"></label>`).join('')}
 <p role="alert" id="editTeamError"></p><div class="actions"><button type="button" class="secondary" data-cancel>Hủy</button><button type="submit">Lưu thay đổi</button></div></form></div>`;
 const form=modal.querySelector('form'),cancel=()=>{modal.innerHTML=''};
 form.querySelector('.x').onclick=cancel;form.querySelector('[data-cancel]').onclick=cancel;
 form.onsubmit=async e=>{
  e.preventDefault();const buttons=form.querySelectorAll('button'),errorBox=form.querySelector('#editTeamError');
  buttons.forEach(b=>b.disabled=true);errorBox.textContent='';
  try{
   if(!rows.length)throw Error('Đội chưa có VĐV để chỉnh sửa.');
   const names=rows.map((_,i)=>form.elements[`player${i}`].value.trim());
   if(names.some(n=>!n))throw Error('Nhập đầy đủ tên VĐV.');
   if(new Set(names.map(n=>n.toLocaleLowerCase('vi'))).size!==names.length)throw Error('Một VĐV không thể ở hai vị trí trong cùng đội.');
   const newName=mlp?form.elements.team_name.value.trim():names.join(' - ');
   if(!newName)throw Error('Tên đội không được để trống.');
   const replacements=[];
   for(let i=0;i<rows.length;i++){
    const m=rows[i],oldName=pm[m.player_id]?.full_name||'';
    const player=names[i]===oldName?{id:m.player_id}:await (async()=>{const {data,error}=await supabase.rpc('organizer_roster_player',{p_tournament:t.id,p_name:names[i],p_gender:null}).single();if(error)throw error;return data})();
    replacements.push({slot_order:m.slot_order,old_player_id:m.player_id,player_id:player.id});
   }
   const {error:memberError}=await supabase.rpc('pantry_replace_team_members',{p_event:event.id,p_team:team.id,p_members:replacements});
   if(memberError)throw memberError;
   if(mlp&&newName!==team.name){
    const {error:nameError}=await db.from('teams').update({name:newName}).eq('id',team.id).eq('tournament_id',t.id);
    if(nameError)throw nameError;
   }
   cancel();await workspace(t.id,'teams',event.id);
  }catch(error){errorBox.textContent=error.message||String(error);buttons.forEach(b=>b.disabled=false)}
 };
}
async function addTeamModal(t){const db=competitionClient(supabase,activeEvent);const epoch=renderEpoch;let slots=[];if(t.format==='mlp'){let {data,error}=await db.from('mlp_slots').select('*').eq('tournament_id',t.id).order('slot_order');if(error)return alert(error.message);slots=data||[];if(!slots.length){let {data:c}=await db.from('mlp_configs').select('*').eq('tournament_id',t.id).single();slots=Array.from({length:c?.members_per_team||4},(_,i)=>({slot_order:i+1,slot_name:`VĐV ${i+1}`,gender:'any'}))}}let isMlp=t.format==='mlp';let fields=isMlp?`<label>Tên đội<input name="team_name" required placeholder="VD: The Pantry"></label><div class="manual-roster"><p class="label">Đội hình</p>${slots.map((x,i)=>`<label>${esc(x.slot_name||`VĐV ${i+1}`)}${x.gender==='male'?'<small> · Nam</small>':x.gender==='female'?'<small> · Nữ</small>':''}<input name="p${i+1}" required placeholder="Tên VĐV"></label>`).join('')}</div>`:`<label>VĐV 1<input name="p1" required></label><label>VĐV 2<input name="p2" required></label>`;if(epoch!==renderEpoch)return;document.querySelector('#modal').innerHTML=`<div class="overlay"><form class="modal" id="addteam"><div class="modalhead"><div><small>${isMlp?'MLP · NHẬP BẰNG TAY':'ĐÁNH ĐÔI'}</small><h2>Thêm đội</h2></div><button type="button" class="x">×</button></div>${fields}<div id="addTeamMsg"></div><button class="wide">＋ Thêm đội</button></form></div>`;let f=document.querySelector('#addteam');f.querySelector('.x').onclick=()=>document.querySelector('#modal').innerHTML='';f.onsubmit=async e=>{e.preventDefault();let btn=f.querySelector('button.wide'),msg=f.querySelector('#addTeamMsg');btn.disabled=true;btn.textContent='Đang thêm…';msg.textContent='';try{let fd=new FormData(f),names=isMlp?slots.map((_,i)=>(fd.get(`p${i+1}`)||'').trim()):[(fd.get('p1')||'').trim(),(fd.get('p2')||'').trim()];if(names.some(x=>!x))throw new Error('Vui lòng nhập đủ tên VĐV.');let teamName=isMlp?(fd.get('team_name')||'').trim():names.join(' - ');if(!teamName)throw new Error('Vui lòng nhập tên đội.');let players=[];for(let i=0;i<names.length;i++)players.push(await getOrCreatePlayer(names[i],isMlp?slots[i]?.gender:null));let {data:team,error}=await db.from('teams').insert({tournament_id:t.id,name:teamName}).select().single();if(error)throw error;let {error:me}=await db.from('team_members').insert(players.map((p,i)=>({team_id:team.id,player_id:p.id,slot_order:i+1})));if(me){await db.from('teams').delete().eq('id',team.id);throw me}if(epoch!==renderEpoch)return;document.querySelector('#modal').innerHTML='';workspace(t.id,'teams')}catch(err){msg.textContent=err.message||String(err);btn.disabled=false;btn.textContent='＋ Thêm đội'}}}
function flagTeamModal(teamId,members,pm,t){let ms=members.filter(x=>x.team_id===teamId);document.querySelector('#modal').innerHTML=`<div class="overlay"><form class="modal" id="flagform"><div class="modalhead"><h2>Ghi chú VĐV</h2><button type="button" class="x">×</button></div><label>VĐV<select name="pid">${ms.map(m=>`<option value="${m.player_id}">${esc(pm[m.player_id]?.full_name)}</option>`).join('')}</select></label><label>Mức<select name="level"><option value="watch">Theo dõi</option><option value="warning">Cảnh báo</option><option value="out_of_level">Out trình</option></select></label><label>Ghi chú<textarea name="note" required rows="4"></textarea></label><button>Lưu cảnh báo</button></form></div>`;let f=document.querySelector('#flagform');f.querySelector('.x').onclick=()=>document.querySelector('#modal').innerHTML='';f.onsubmit=async e=>{e.preventDefault();let fd=new FormData(f);let {error}=await supabase.from('player_flags').insert({player_id:fd.get('pid'),tournament_id:t.id,level:fd.get('level'),note:fd.get('note'),created_by:session.user.id});if(error)return alert(error.message);document.querySelector('#modal').innerHTML='';workspace(t.id,'teams')}}

function groupName(i){
  let n=i+1,out='';
  while(n>0){n--;out=String.fromCharCode(65+(n%26))+out;n=Math.floor(n/26)}
  return out;
}
function shuffled(arr){
  const a=[...arr];
  for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}
  return a;
}
async function protectExistingCompetitionMatches(tid,operation){
 const db=competitionClient(supabase,activeEvent);
 const {data,error}=await db.from('matches').select('id,match_code,stage,status,team1_score,team2_score,winner_id,started_at,completed_at').eq('tournament_id',tid);
 if(error)throw error;
 const existing=data||[];
 const locked=existing.filter(m=>m.status!=='scheduled'||m.started_at||m.completed_at||m.winner_id||m.team1_score!==null||m.team2_score!==null);
 if(locked.length)throw new Error('Không thể '+operation+': đã có '+locked.length+' trận bắt đầu, có kết quả hoặc có trạng thái không còn chờ. Không được xóa dữ liệu thi đấu.');
 if(existing.some(m=>m.stage!=='group'))throw new Error('Không thể '+operation+': đã có nhánh Knockout. Vui lòng kiểm tra giải trước khi thay đổi bảng.');
}
async function saveGroupDistribution(tid,count,teamIds,doShuffle=true,empty=false){await protectExistingCompetitionMatches(tid,'chia lại bảng');const db=competitionClient(supabase,activeEvent);
  count=empty?Number(count):Math.max(1,Math.min(Number(count)||1,Math.max(1,teamIds.length)));
  const ids=doShuffle?shuffled(teamIds):[...teamIds];
  const {data:oldGroups,error:oldErr}=await db.from('groups').select('id').eq('tournament_id',tid);
  if(oldErr)throw oldErr;
  const oldIds=(oldGroups||[]).map(x=>x.id);
  if(oldIds.length){
    const {error:e1}=await db.from('group_teams').delete().in('group_id',oldIds);if(e1)throw e1;
  }
  const {error:e2}=await db.from('matches').delete().eq('tournament_id',tid).eq('stage','group');if(e2)throw e2;
  if(oldIds.length){const {error:e3}=await db.from('groups').delete().eq('tournament_id',tid);if(e3)throw e3}
  const rows=Array.from({length:count},(_,i)=>({tournament_id:tid,name:groupName(i),group_order:i+1}));
  const {data:groups,error:e4}=await db.from('groups').insert(rows).select('*');if(e4)throw e4;
  const links=(empty?[]:ids).map((teamId,i)=>({group_id:groups[i%count].id,team_id:teamId}));
  if(links.length){const {error:e5}=await db.from('group_teams').insert(links);if(e5)throw e5}
}
async function createGroupSchedule(tid){await protectExistingCompetitionMatches(tid,'tạo lại lịch');const db=competitionClient(supabase,activeEvent);
  const [{data:groups,error:ge},{data:links,error:le},{data:registered,error:re}]=await Promise.all([
    db.from('groups').select('*').eq('tournament_id',tid).order('group_order'),
    db.from('group_teams').select('*'),
    db.from('teams').select('id').eq('tournament_id',tid)
  ]);
  if(ge)throw ge;if(le)throw le;if(re)throw re;
  const gids=(groups||[]).map(g=>g.id), valid=(links||[]).filter(x=>gids.includes(x.group_id));
  if(!groups?.length)throw new Error('Chưa có bảng.');
  const missing=(registered||[]).filter(t=>!valid.some(l=>l.team_id===t.id));
  if(missing.length)throw new Error(`Vẫn còn ${missing.length} VĐV/đội chưa có bảng.`);
  const {error:deleteError}=await db.from('matches').delete().eq('tournament_id',tid).eq('stage','group');
  if(deleteError)throw deleteError;
  const rows=[];
  for(const g of groups){
    const ids=valid.filter(x=>x.group_id===g.id).map(x=>x.team_id);
    let raw=[];
    for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)raw.push({team1_id:ids[i],team2_id:ids[j]});
    const ordered=fairMatchOrder(raw);
    ordered.forEach((m,i)=>rows.push({tournament_id:tid,group_id:g.id,match_code:`${g.name}${String(i+1).padStart(2,'0')}`,stage:'group',team1_id:m.team1_id,team2_id:m.team2_id,status:'scheduled',scheduled_order:i+1}));
  }
  if(rows.length){const {error}=await db.from('matches').insert(rows);if(error)throw error}
  const {error:statusError}=await supabase.from('tournament_events').update({status:'group_stage'}).eq('id',db.event.id);
  if(statusError)throw statusError;
}
function showGroupResultPoster(tournamentName,eventName,groups,links,teams,unassigned){
 const modal=document.querySelector('#modal');
 const tm=new Map(teams.map(t=>[t.id,t.name||'Đội']));
 const columns=groups.map(g=>({name:g.name,teams:links.filter(l=>l.group_id===g.id).map(l=>tm.get(l.team_id)||'Đội')}));
 const missing=unassigned.length;
 const cols=Math.min(4,Math.max(1,columns.length));
 const rows=Math.ceil(columns.length/cols);
 const cardW=520,gap=26,margin=70,headerH=270,footerH=110;
 const cardHeaderH=91,numberX=26,teamX=78,teamLineH=32,teamPadding=12;
 const teamFont='700 24px system-ui,sans-serif';
 const width=Math.max(1080,margin*2+cols*cardW+(cols-1)*gap);
 const canvas=document.createElement('canvas');
 const ctx=canvas.getContext('2d');
 ctx.font=teamFont;
 const maxTeamWidth=cardW-teamX-26;
 const wrapTeamName=name=>{
  const lines=[];
  let line='';
  for(const word of String(name).trim().split(/\s+/)){
   const next=line?line+' '+word:word;
   if(ctx.measureText(next).width<=maxTeamWidth){
    line=next;
    continue;
   }
   if(line)lines.push(line);
   line='';
   for(const char of word){
    if(line&&ctx.measureText(line+char).width>maxTeamWidth){
     lines.push(line);
     line='';
    }
    line+=char;
   }
  }
  return [...lines,line];
 };
 const cards=columns.map(group=>({...group,names:group.teams.map(wrapTeamName)}));
 let nextY=headerH;
 const bands=Array.from({length:rows},(_,index)=>{
  const groupsInRow=cards.slice(index*cols,(index+1)*cols);
  const entryCount=Math.max(1,...groupsInRow.map(group=>group.names.length));
  const rowHeights=Array.from({length:entryCount},(_,i)=>{
   const lineCount=Math.max(1,...groupsInRow.map(group=>group.names[i]?.length||0));
   return lineCount*teamLineH+teamPadding*2;
  });
  const height=cardHeaderH+rowHeights.reduce((sum,value)=>sum+value,0)+16;
  const band={y:nextY,height,rowHeights};
  nextY+=height+gap;
  return band;
 });
 const height=nextY-(rows?gap:0)+footerH;
 const scale=1.5;canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
 ctx.scale(scale,scale);
 ctx.fillStyle='#142218';ctx.fillRect(0,0,width,height);
 ctx.fillStyle='#e5efce';ctx.fillRect(0,0,width,15);
 ctx.fillStyle='#a7bf84';ctx.font='700 28px system-ui,sans-serif';ctx.fillText('THE PANTRY  /  TOURNAMENT',margin,82);
 const title=String(tournamentName||'KẾT QUẢ CHIA BẢNG');
 const textWidth=width-margin*2;
 let titleSize=61;
 ctx.font='800 '+titleSize+'px system-ui,sans-serif';
 while(ctx.measureText(title).width>textWidth&&titleSize>27){
  titleSize-=2;
  ctx.font='800 '+titleSize+'px system-ui,sans-serif';
 }
 ctx.fillStyle='#ffffff';ctx.fillText(title,margin,158,textWidth);
 ctx.fillStyle='#c9d5ba';ctx.font='500 30px system-ui,sans-serif';ctx.fillText('KẾT QUẢ CHIA BẢNG  •  '+String(eventName||'').slice(0,65),margin,211,textWidth);
 cards.forEach((g,index)=>{
   const x=margin+(index%cols)*(cardW+gap);
   const {y,height:cardH,rowHeights}=bands[Math.floor(index/cols)];
   ctx.fillStyle='#f6f4e9';ctx.beginPath();ctx.roundRect(x,y,cardW,cardH,22);ctx.fill();
   ctx.fillStyle='#344a2e';ctx.beginPath();ctx.roundRect(x,y,cardW,cardHeaderH,[22,22,0,0]);ctx.fill();
   ctx.fillStyle='#ffffff';ctx.font='800 39px system-ui,sans-serif';ctx.fillText('BẢNG '+g.name,x+27,y+58,cardW-160);
   ctx.font='600 23px system-ui,sans-serif';ctx.textAlign='right';ctx.fillText(g.teams.length+' ĐỘI',x+cardW-25,y+55);ctx.textAlign='left';
   let rowY=y+cardHeaderH+8;
   g.names.forEach((lines,i)=>{
    if(i>0){
     ctx.fillStyle='#dfe3d5';
     ctx.fillRect(x+numberX,rowY,cardW-numberX*2,1);
    }
    const baseline=rowY+teamPadding+24;
    ctx.fillStyle='#6b7c5b';ctx.font='700 21px system-ui,sans-serif';
    ctx.fillText(String(i+1).padStart(2,'0'),x+numberX,baseline);
    ctx.fillStyle='#17251b';ctx.font=teamFont;
    lines.forEach((line,j)=>ctx.fillText(line,x+teamX,baseline+j*teamLineH));
    rowY+=rowHeights[i];
   });
   if(!g.teams.length){ctx.fillStyle='#667362';ctx.font='italic 24px system-ui,sans-serif';ctx.fillText('Chưa có đội',x+numberX,y+135)}
 });
 ctx.fillStyle='#b4c6a2';ctx.font='500 25px system-ui,sans-serif';ctx.fillText(columns.length+' bảng  •  '+teams.length+' đội'+(missing?'  •  '+missing+' đội chưa xếp bảng':''),margin,height-52);
 ctx.textAlign='right';ctx.fillText('giaipantry.com',width-margin,height-52);ctx.textAlign='left';
 const image=canvas.toDataURL('image/png');
 modal.innerHTML=`<div class="overlay"><div class="modal group-result-modal"><div class="modalhead"><div><small>CHIA BẢNG</small><h2>Ảnh kết quả chia bảng</h2></div><button type="button" class="x" aria-label="Đóng">×</button></div><p>Ảnh tổng hợp toàn bộ bảng và tên đội, sẵn sàng gửi cho VĐV.</p><img class="group-result-preview" alt="Ảnh kết quả chia bảng" src="${image}"><div class="actions"><button type="button" id="downloadGroupPoster">⬇ Tải ảnh PNG</button><button type="button" class="secondary" id="shareGroupPoster">Chia sẻ ảnh</button><button type="button" class="ghost" id="closeGroupPoster">Đóng</button></div><p id="groupPosterNotice" role="status"></p></div></div>`;
 const close=()=>modal.innerHTML='';
 modal.querySelector('.x').onclick=close;modal.querySelector('#closeGroupPoster').onclick=close;
 const fileName='pantry-chia-bang-'+new Date().toISOString().slice(0,10)+'.png';
 modal.querySelector('#downloadGroupPoster').onclick=()=>{const a=document.createElement('a');a.href=image;a.download=fileName;document.body.appendChild(a);a.click();a.remove()};
 modal.querySelector('#shareGroupPoster').onclick=async()=>{
  const note=modal.querySelector('#groupPosterNotice');
  try{
   if(!navigator.share||!navigator.canShare)throw Error('Thiết bị chưa hỗ trợ chia sẻ ảnh trực tiếp. Hãy bấm Tải ảnh PNG.');
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Không thể tạo ảnh.');
   const file=new File([blob],fileName,{type:'image/png'});
   if(!navigator.canShare({files:[file]}))throw Error('Thiết bị chưa hỗ trợ chia sẻ file ảnh. Hãy tải PNG.');
   await navigator.share({files:[file],title:'Kết quả chia bảng'});
  }catch(error){if(error.name!=='AbortError')note.textContent=error.message}
 };
}
async function showGroups(tid){const db=competitionClient(supabase,activeEvent);const epoch=renderEpoch;
  const [{data:teams,error:te},{data:groups,error:ge}]=await Promise.all([
    db.from('teams').select('*').eq('tournament_id',tid).order('registration_order'),
    db.from('groups').select('*').eq('tournament_id',tid).order('group_order')
  ]);
  if(epoch!==renderEpoch)return;
  if(te||ge){document.querySelector('#workcontent').innerHTML=`<div class="panel">${esc((te||ge).message)}</div>`;return}
  if((teams||[]).length && !(groups||[]).length){
    try{await saveGroupDistribution(tid,1,(teams||[]).map(x=>x.id),false);if(epoch===renderEpoch)return showGroups(tid)}catch(e){document.querySelector('#workcontent').innerHTML=`<div class="panel">${esc(e.message)}</div>`;return}
  }
  const freshGroups=(await db.from('groups').select('*').eq('tournament_id',tid).order('group_order')).data||[];
  const gids=freshGroups.map(g=>g.id);
  const {data:allLinks,error:linkError}=gids.length?await db.from('group_teams').select('*').in('group_id',gids):{data:[]};
  if(linkError)throw linkError;
  if(epoch!==renderEpoch)return;
  const links=allLinks||[], tm=Object.fromEntries((teams||[]).map(t=>[t.id,t]));
  const unassigned=(teams||[]).filter(t=>!links.some(l=>l.team_id===t.id));
  const counts=freshGroups.map(g=>links.filter(x=>x.group_id===g.id).length);
  const maxGroups=Math.max(1,(teams||[]).length);
  document.querySelector('#workcontent').innerHTML=`<div class="page-kicker">CHIA BẢNG</div><div class="groups-title"><div><h1>${esc(currentTournament.name)}</h1><p>${teams.length} đội · Chọn số bảng, hệ thống tự chia đều.</p></div></div>
  <div class="panel group-control"><div class="group-control-main"><label>Số bảng<input id="groupCount" type="number" min="1" max="${maxGroups}" value="${Math.max(1,freshGroups.length)}"></label><div class="balance-preview">Phân bổ hiện tại: <b>${counts.length?counts.join(' · '):teams.length}</b> đội</div></div><div class="group-actions"><button id="divideGroups">CHIA BẢNG TỰ ĐỘNG</button><button id="manualGroups">TỰ CHIA BẢNG</button><button class="ghost" id="reshuffleGroups">Xáo lại</button><button class="secondary" id="groupResultPoster">📷 KẾT QUẢ CHIA BẢNG</button><button id="lockGroups" ${unassigned.length?'disabled':''}>XÁC NHẬN CHIA BẢNG & TẠO TRẬN</button></div></div>
  <p>${teams.length} ĐỘI · ${freshGroups.length} BẢNG · ${teams.length-unassigned.length} ĐÃ XẾP · ${unassigned.length} CHƯA CÓ BẢNG</p>${unassigned.length?`<p role="alert">⚠️ CÒN ${unassigned.length} ĐỘI CHƯA CÓ BẢNG</p>`:''}
  <div class="group-board">${freshGroups.map(g=>{const gl=links.filter(x=>x.group_id===g.id);return `<section class="group-column"><div class="group-column-head"><div><small>BẢNG</small><h2>${esc(g.name)}</h2></div><span>${gl.length} đội ${readinessBadge(gl.map(x=>tm[x.team_id]).filter(Boolean))}</span></div><div class="group-team-list">${gl.map((x,i)=>`<div class="group-team"><span class="team-index">${i+1}</span><b>${esc(tm[x.team_id]?.name||'Đội')}</b><label style="grid-column:2;margin:0">CHUYỂN BẢNG<select data-move-team="${x.team_id}" data-from="${g.id}" title="CHUYỂN BẢNG" aria-label="CHUYỂN BẢNG · ${esc(tm[x.team_id]?.name||'')}"><option value="">ĐƯA RA CHƯA CÓ BẢNG</option>${freshGroups.map(dest=>`<option value="${dest.id}" ${dest.id===g.id?'selected':''}>Bảng ${esc(dest.name)}</option>`).join('')}</select></label></div>`).join('')||'<div class="group-empty">Chưa có đội</div>'}</div></section>`}).join('')}</div><section class="panel"><h2>VĐV / ĐỘI CHƯA CÓ BẢNG</h2>${unassigned.map(t=>`<div class="team-line"><b>${esc(t.name)}</b><select data-assign-team="${t.id}" aria-label="Chọn bảng cho ${esc(t.name)}"><option value="">CHỌN BẢNG ▼</option>${freshGroups.map(g=>`<option value="${g.id}">Bảng ${esc(g.name)}</option>`).join('')}</select></div>`).join('')||'<p>Tất cả đã có bảng.</p>'}</section>`;
  document.querySelector('#groupResultPoster').onclick=()=>showGroupResultPoster(currentTournament.name,activeEvent?.name||'',freshGroups,links,teams,unassigned);
  document.querySelector('#manualGroups').onclick=()=>{
    const modal=document.querySelector('#modal');
    modal.innerHTML=`<div class="overlay"><form class="modal"><h2>TẠO BẢNG THỦ CÔNG</h2><label>Số bảng cần tạo:<input name="count" type="number" min="1" step="1" value="5" required></label><p>Thay thế bảng hiện tại và lịch vòng bảng chưa thi đấu của nội dung này.</p><p role="alert"></p><div class="actions"><button type="button" class="secondary">HỦY</button><button type="submit">TẠO BẢNG</button></div></form></div>`;
    const form=modal.querySelector('form');form.querySelector('[type=button]').onclick=()=>{if(!form.querySelector('[type=submit]').disabled)modal.innerHTML=''};
    form.onsubmit=async e=>{
      e.preventDefault();if(epoch!==renderEpoch)return;
      const count=Number(form.elements.count.value),button=form.querySelector('[type=submit]');
      if(!Number.isInteger(count)||count<1){form.querySelector('[role=alert]').textContent='Nhập số bảng nguyên lớn hơn hoặc bằng 1.';return}
      button.disabled=true;
      try{
        const {data:existing,error}=await db.from('matches').select('id').or('status.neq.scheduled,stage.neq.group,started_at.not.is.null');if(error)throw error;
        if(existing?.length)throw Error('Nội dung đã có trận bắt đầu. Không thể tạo lại bảng.');
        await saveGroupDistribution(tid,count,teams.map(t=>t.id),false,true);
        modal.innerHTML='';if(epoch===renderEpoch)await showGroups(tid);
      }catch(error){form.querySelector('[role=alert]').textContent=error.message;button.disabled=false}
    };
  };
  document.querySelectorAll('[data-assign-team]').forEach(sel=>sel.onchange=async()=>{
    if(!sel.value||epoch!==renderEpoch)return;sel.disabled=true;
    const {error}=await db.from('group_teams').insert({group_id:sel.value,team_id:sel.dataset.assignTeam});
    if(error){alert(error.message);sel.disabled=false;return}if(epoch===renderEpoch)await showGroups(tid);
  });
  const run=async(shuffle=true)=>{const b=document.querySelector(shuffle?'#divideGroups':'#reshuffleGroups');try{b.disabled=true;b.textContent='Đang chia…';await saveGroupDistribution(tid,+document.querySelector('#groupCount').value,(teams||[]).map(x=>x.id),true);if(epoch===renderEpoch)await showGroups(tid)}catch(e){alert(e.message);b.disabled=false}};
  document.querySelector('#divideGroups').onclick=()=>run(true);
  document.querySelector('#reshuffleGroups').onclick=()=>run(false);
  document.querySelectorAll('[data-move-team]').forEach(sel=>sel.onchange=async()=>{const teamId=sel.dataset.moveTeam,from=sel.dataset.from,to=sel.value;if(from===to)return;sel.disabled=true;const query=to?db.from('group_teams').update({group_id:to}):db.from('group_teams').delete();const {error}=await query.eq('group_id',from).eq('team_id',teamId);if(error){sel.disabled=false;sel.value=from;return alert(error.message)}if(epoch===renderEpoch)await showGroups(tid)});
  document.querySelector('#lockGroups').onclick=async()=>{const b=document.querySelector('#lockGroups');try{b.disabled=true;if(unassigned.length)throw Error(`Vẫn còn ${unassigned.length} VĐV/đội chưa có bảng.`);if(!confirm('Xác nhận chia bảng & tạo trận cho nội dung này?')){b.disabled=false;return}b.textContent='Đang tạo lịch…';await createGroupSchedule(tid);if(epoch===renderEpoch)await workspace(tid,'matches')}catch(e){alert(e.message);b.disabled=false;b.textContent='XÁC NHẬN CHIA BẢNG & TẠO TRẬN'}};
}

function fairMatchOrder(matches){
  const left=[...matches]; const out=[]; let last=new Set();
  while(left.length){
    let best=0,bestScore=-999;
    for(let i=0;i<left.length;i++){
      const m=left[i]; const overlap=(last.has(m.team1_id)?1:0)+(last.has(m.team2_id)?1:0);
      const appearances=out.slice(-4).reduce((n,x)=>n+(x.team1_id===m.team1_id||x.team2_id===m.team1_id||x.team1_id===m.team2_id||x.team2_id===m.team2_id?1:0),0);
      const score=(2-overlap)*100-appearances*5-(m.scheduled_order||999)/1000;
      if(score>bestScore){bestScore=score;best=i}
    }
    const pick=left.splice(best,1)[0]; out.push(pick); last=new Set([pick.team1_id,pick.team2_id]);
  }
  return out;
}
async function getMlpConfig(tid){const db=competitionClient(supabase,activeEvent);
  if(currentTournament?.format!=='mlp') return null;
  const [{data:config,error},{data:slots}]=await Promise.all([
    db.from('mlp_configs').select('*').eq('tournament_id',tid).maybeSingle(),
    db.from('mlp_slots').select('slot_order').eq('tournament_id',tid).order('slot_order')
  ]);
  if(error){console.error('MLP config:',error);return null}
  if(!config)return null;
  // Old MLP Mini tournaments may have been backfilled as style=basic by the V2.5 migration.
  // members_per_team / actual slot count are authoritative for those existing tournaments.
  const slotCount=(slots||[]).length;
  const isMini=config.style==='mini' || Number(config.members_per_team)===3 || slotCount===3;
  const normalized={...config,style:isMini?'mini':'basic',members_per_team:isMini?3:(Number(config.members_per_team)||4)};
  return normalized;
}
function mlpGameLabel(type){return ({women_doubles:'Đôi nữ',men_doubles:'Đôi nam',mixed_1:'Mixed 1',mixed_2:'Mixed 2',dreambreaker:'DreamBreaker'})[type]||type}
async function openMlpMatch(match,tm,tid){const db=competitionClient(supabase,activeEvent);const epoch=renderEpoch;
  const {data:games,error}=await db.from('mlp_games').select('*').eq('match_id',match.id).order('game_order');
  if(error)return alert(error.message);
  const gameMap=Object.fromEntries((games||[]).map(g=>[g.game_order,g]));
  const firstFour=[['women_doubles','Đôi nữ'],['men_doubles','Đôi nam'],['mixed_1','Mixed 1'],['mixed_2','Mixed 2']];
  let wins1=0,wins2=0;
  for(let i=1;i<=4;i++){let g=gameMap[i];if(g?.winner_team_id===match.team1_id)wins1++;if(g?.winner_team_id===match.team2_id)wins2++}
  const needDream=(Object.keys(gameMap).filter(k=>+k<=4).length>=4 && wins1===2 && wins2===2) || !!gameMap[5];
  const rows=[...firstFour,...(needDream?[['dreambreaker','DreamBreaker']]:[])];
  if(epoch!==renderEpoch)return;document.querySelector('#modal').innerHTML=`<div class="overlay"><div class="modal mlp-match-modal"><div class="modalhead"><div><small>MLP CƠ BẢN · ${esc(match.match_code)}</small><h2>${esc(tm[match.team1_id])} <span class="mlp-vs">vs</span> ${esc(tm[match.team2_id])}</h2></div><button type="button" class="x">×</button></div><div class="mlp-series-score"><div><b id="series1">${wins1}</b><span>${esc(tm[match.team1_id])}</span></div><strong>:</strong><div><b id="series2">${wins2}</b><span>${esc(tm[match.team2_id])}</span></div></div><div class="mlp-game-list">${rows.map(([type,label],idx)=>{let n=idx+1,g=gameMap[n];return `<div class="mlp-game-row ${g?'game-done':''}" data-game-row="${n}"><div class="mlp-game-no">G${n}</div><div class="mlp-game-name"><b>${label}</b><small>${n===5?'Chỉ xuất hiện khi 2–2':'Game '+n}</small></div><div class="mlp-game-score"><input type="number" min="0" data-g1="${n}" value="${g?.team1_score??''}"><span>:</span><input type="number" min="0" data-g2="${n}" value="${g?.team2_score??''}"></div><button type="button" data-save-game="${n}" data-type="${type}" class="${g?'saved-btn':''}">${g?'✓ Đã lưu':'Lưu'}</button></div>`}).join('')}</div><div class="mlp-match-note" id="mlpMatchNote">${needDream?'Tỉ số 2–2 · DreamBreaker quyết định trận đấu.':'Nhập đủ 4 game để hệ thống xác định kết quả trận.'}</div></div></div>`;
  const modal=document.querySelector('#modal');modal.querySelector('.x').onclick=()=>modal.innerHTML='';
  modal.querySelectorAll('[data-save-game]').forEach(btn=>btn.onclick=async()=>{
    const n=+btn.dataset.saveGame,type=btn.dataset.type;
    let a=modal.querySelector(`[data-g1="${n}"]`).value,b=modal.querySelector(`[data-g2="${n}"]`).value;
    if(a===''||b==='')return alert('Nhập đủ tỉ số game.');a=+a;b=+b;if(a===b)return alert('Game không được hòa.');
    const winner=a>b?match.team1_id:match.team2_id;btn.disabled=true;btn.textContent='Đang lưu…';
    const old=gameMap[n];let err;
    if(old){({error:err}=await db.from('mlp_games').update({game_type:type,team1_score:a,team2_score:b,winner_team_id:winner}).eq('id',old.id))}
    else{({error:err}=await db.from('mlp_games').insert({match_id:match.id,game_order:n,game_type:type,team1_score:a,team2_score:b,winner_team_id:winner}))}
    if(err){btn.disabled=false;btn.textContent='Lưu lại';return alert(err.message)}
    const {data:fresh}=await db.from('mlp_games').select('*').eq('match_id',match.id).order('game_order');
    let w1=0,w2=0;for(const g of fresh||[]){if(g.winner_team_id===match.team1_id)w1++;else if(g.winner_team_id===match.team2_id)w2++}
    const first4=(fresh||[]).filter(g=>g.game_order<=4);
    let completed=false,matchWinner=null;
    if(first4.length===4){let a4=first4.filter(g=>g.winner_team_id===match.team1_id).length,b4=4-a4;if(a4!==b4){completed=true;matchWinner=a4>b4?match.team1_id:match.team2_id;w1=a4;w2=b4}else{const db=(fresh||[]).find(g=>g.game_order===5);if(db){completed=true;matchWinner=db.winner_team_id;w1=a4+(db.winner_team_id===match.team1_id?1:0);w2=b4+(db.winner_team_id===match.team2_id?1:0)}}}
    const payload={team1_score:w1,team2_score:w2,winner_id:completed?matchWinner:null,status:completed?'completed':'scheduled',completed_at:completed?new Date().toISOString():null};
    const {error:me}=await db.from('matches').update(payload).eq('id',match.id);if(me)return alert(me.message);
    if(epoch!==renderEpoch)return;
    await openMlpMatch({...match,...payload},tm,tid);
    if(completed){setTimeout(()=>{if(epoch!==renderEpoch)return;document.querySelector('#modal').innerHTML='';renderMatches(tid)},250)}
  });
}
function mountCourtSelect(host,match,db,tid){
 if(!match||!canOperate(tid))return;
 const select=document.createElement('select');select.className='match-court-select';
 select.setAttribute('aria-label',`Sân cho trận ${match.match_code}`);
 select.innerHTML='<option value="">Chưa xếp sân</option>'+courtOptions(match.court_number,currentTournament?.court_count).map(n=>`<option value="${n}">Sân ${n}</option>`).join('');
 if(match.court_number&&!courtOptions(null,currentTournament?.court_count).includes(match.court_number)){const previous=new Option(`Sân ${match.court_number} (ngoài số sân sử dụng)`,String(match.court_number));previous.disabled=true;select.add(previous)}
 select.value=String(match.court_number??'');host.append(select);
 select.onchange=async()=>{
  select.disabled=true;
  try{const saved=await assignCourt(db,tid,match.id,select.value);match.court_number=saved.court_number;}
  catch(error){select.value=String(match.court_number??'');alert(await courtConflictMessage(supabase,match.id,error));}
  finally{select.disabled=false;}
 };
}
function showGroupMatchSchedulePoster(groupName,matches,teamNames,tournamentName){
 if(!matches.length){alert('Bảng này chưa có lịch thi đấu.');return}
 const canvas=document.createElement('canvas'),width=1200,margin=70,rowH=104,headerH=340,footerH=125;
 const height=headerH+matches.length*rowH+footerH,scale=1.5;
 canvas.width=width*scale;canvas.height=height*scale;
 const c=canvas.getContext('2d');c.scale(scale,scale);
 c.fillStyle='#16261b';c.fillRect(0,0,width,height);
 c.fillStyle='#a6c48b';c.fillRect(0,0,width,13);
 c.fillStyle='#c0d6ac';c.font='700 28px system-ui,sans-serif';c.fillText('THE PANTRY  /  TOURNAMENT',margin,82);
 const fit=(value,max,size=46,min=22)=>{let n=size;while(n>min){c.font='800 '+n+'px system-ui,sans-serif';if(c.measureText(value).width<=max)break;n-=2}return n};
 const title=String(tournamentName||'GIẢI ĐẤU');
 c.fillStyle='#fff';fit(title,width-margin*2,52,25);c.fillText(title,margin,155);
 c.fillStyle='#e7f1d8';c.font='800 47px system-ui,sans-serif';c.fillText('LỊCH THI ĐẤU  •  BẢNG '+groupName,margin,230);
 c.fillStyle='#c0d6ac';c.font='500 25px system-ui,sans-serif';c.fillText('Thứ tự gọi trận dự kiến  •  '+matches.length+' trận',margin,282);
 const x=margin,w=width-2*margin;
 matches.forEach((m,i)=>{
  const y=headerH+i*rowH;
  c.fillStyle=i%2===0?'#f7f7ef':'#e9eee2';c.beginPath();c.roundRect(x,y,w,rowH-9,13);c.fill();
  c.fillStyle='#334b2e';c.beginPath();c.roundRect(x+16,y+15,61,62,11);c.fill();
  c.fillStyle='#fff';c.font='800 28px system-ui,sans-serif';c.textAlign='center';c.fillText(String(i+1).padStart(2,'0'),x+46,y+55);c.textAlign='left';
  c.fillStyle='#5a7050';c.font='700 20px system-ui,sans-serif';c.fillText(String(scheduledMatchCode(m,groupName)||''),x+94,y+35);
  const a=String(teamNames[m.team1_id]||'Chưa xác định'),b=String(teamNames[m.team2_id]||'Chưa xác định');
  c.fillStyle='#17271b';fit(a,380,29,17);c.fillText(a,x+94,y+70);
  c.fillStyle='#819078';c.font='700 23px system-ui,sans-serif';c.fillText('VS',x+492,y+66);
  c.fillStyle='#17271b';fit(b,410,29,17);c.fillText(b,x+552,y+70);
  const court=m.court_number!=null?'Sân '+m.court_number:'';
  if(court){c.fillStyle='#647a5a';c.font='600 19px system-ui,sans-serif';c.textAlign='right';c.fillText(court,x+w-22,y+35);c.textAlign='left'}
 });
 c.fillStyle='#b9d0a7';c.font='500 24px system-ui,sans-serif';c.fillText('Lịch có thể thay đổi theo điều hành của BTC',margin,height-66);
 c.textAlign='right';c.fillText('giaipantry.com',width-margin,height-66);c.textAlign='left';
 const image=canvas.toDataURL('image/png'),filename='pantry-lich-thi-dau-bang-'+String(groupName).replace(/[^a-zA-Z0-9-]/g,'')+'.png';
 const overlay=document.createElement('div');overlay.className='overlay';overlay.style.zIndex='10000';
 overlay.innerHTML=`<div class="modal" style="width:min(96vw,980px);max-height:94dvh;overflow:auto"><div class="modalhead"><div><small>TRẬN ĐẤU</small><h2>Lịch thi đấu bảng ${esc(groupName)}</h2></div><button class="x" type="button" aria-label="Đóng">×</button></div><p>Ảnh theo đúng thứ tự trận hiện tại. Có thể tải về hoặc chia sẻ cho VĐV.</p><img alt="Lịch thi đấu bảng ${esc(groupName)}" src="${image}" style="display:block;width:100%;max-height:65dvh;object-fit:contain;background:#16261b;border-radius:12px"><div class="actions" style="display:flex;flex-wrap:wrap;gap:10px;margin-top:15px"><button type="button" id="groupScheduleDownload">⬇ TẢI ẢNH PNG</button><button type="button" class="secondary" id="groupScheduleShare">CHIA SẺ ẢNH</button><button type="button" class="ghost" id="groupScheduleClose">Đóng</button></div><p id="groupScheduleError" role="status"></p></div>`;
 document.body.appendChild(overlay);
 const close=()=>overlay.remove();overlay.querySelector('.x').onclick=close;overlay.querySelector('#groupScheduleClose').onclick=close;
 overlay.querySelector('#groupScheduleDownload').onclick=()=>{const a=document.createElement('a');a.href=image;a.download=filename;document.body.appendChild(a);a.click();a.remove()};
 overlay.querySelector('#groupScheduleShare').onclick=async()=>{try{const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Không tạo được ảnh.');const file=new File([blob],filename,{type:'image/png'});if(!navigator.share||!navigator.canShare?.({files:[file]}))throw Error('Thiết bị chưa hỗ trợ chia sẻ ảnh trực tiếp. Hãy tải PNG.');await navigator.share({files:[file],title:'Lịch thi đấu bảng '+groupName})}catch(error){if(error.name!=='AbortError')overlay.querySelector('#groupScheduleError').textContent=error.message}};
}
async function renderMatches(tid){const db=competitionClient(supabase,activeEvent);
  const epoch=renderEpoch;
  const [{data:matches},{data:teams},{data:groups},standings,mlpConfig]=await Promise.all([
    db.from('matches').select('*').eq('tournament_id',tid).eq('stage','group').order('match_code'),
    db.from('teams').select('id,name').eq('tournament_id',tid),
    db.from('groups').select('*').eq('tournament_id',tid).order('group_order'),
    standingsData(tid),getMlpConfig(tid)
  ]);
  if(epoch!==renderEpoch)return;
  const isBasic=currentTournament?.format==='mlp' && mlpConfig?.style==='basic';
  const tm=Object.fromEntries((teams||[]).map(x=>[x.id,x.name]));
  const sm=Object.fromEntries((standings||[]).map(x=>[x.group.id,x]));
  const groupHtml=(groups||[]).map(g=>{
    const gm=(matches||[]).filter(m=>m.group_id===g.id).sort((a,b)=>(a.scheduled_order??9999)-(b.scheduled_order??9999)||a.match_code.localeCompare(b.match_code));
    const st=sm[g.id]?.rows||[];const done=gm.filter(m=>m.status==='completed').length;
    return `<section class="match-group"><div class="match-group-head"><div><small>VÒNG BẢNG</small><h2>Bảng ${esc(g.name)}</h2><button type="button" class="secondary" data-group-schedule="${esc(g.id)}">📷 CÁC TRẬN ĐẤU</button><p class="group-sub">${isBasic?'Mở từng cặp đấu để nhập 4 game MLP và DreamBreaker khi 2–2.':'BTC có thể điều chỉnh thứ tự gọi trận bằng nút ↑ ↓.'}</p></div><div class="progress-pill"><b>${done}</b> / ${gm.length} trận</div></div><div class="group-live-grid"><div class="group-matches"><div class="match-list-head"><span>Thứ tự</span><span>Trận đấu</span><span>Tỉ số</span><span>Trạng thái</span></div>${gm.map((m,idx)=>{const saved=m.status==='completed'&&m.team1_score!==null&&m.team2_score!==null;if(isBasic)return `<div class="match-card ${saved?'match-saved':''}"><div class="call-order" data-group-court="${esc(m.id)}"><span>${String(idx+1).padStart(2,'0')}</span>${canOperate(tid)?`<div class="match-reorder"><button type="button" data-reorder="${esc(m.id)}" data-direction="-1" title="Đưa trận lên" ${idx===0?'disabled':''}>↑</button><button type="button" data-reorder="${esc(m.id)}" data-direction="1" title="Đưa trận xuống" ${idx===gm.length-1?'disabled':''}>↓</button></div>`:''}<small>${esc(scheduledMatchCode(m,g.name))}${m.status==='playing'?' · 🔴 LIVE':''}</small></div><div class="versus"><span class="team-name">${esc(tm[m.team1_id]||'TBD')}</span><span class="vs">VS</span><span class="team-name">${esc(tm[m.team2_id]||'TBD')}</span></div><div class="series-result"><b>${m.team1_score??'–'}</b><span>:</span><b>${m.team2_score??'–'}</b></div><button class="open-mlp ${saved?'saved-btn':''}" data-open-mlp="${m.id}">${saved?'✓ '+m.team1_score+'–'+m.team2_score:'Nhập game'}</button></div>`;return `<div class="match-card ${saved?'match-saved':''}" data-match-row="${m.id}"><div class="call-order" data-group-court="${esc(m.id)}"><span>${String(idx+1).padStart(2,'0')}</span>${canOperate(tid)?`<div class="match-reorder"><button type="button" data-reorder="${esc(m.id)}" data-direction="-1" title="Đưa trận lên" ${idx===0?'disabled':''}>↑</button><button type="button" data-reorder="${esc(m.id)}" data-direction="1" title="Đưa trận xuống" ${idx===gm.length-1?'disabled':''}>↓</button></div>`:''}<small>${esc(scheduledMatchCode(m,g.name))}${m.status==='playing'?' · 🔴 LIVE':''}</small></div><div class="versus"><span class="team-name">${esc(tm[m.team1_id]||'TBD')}</span><span class="vs">VS</span><span class="team-name">${esc(tm[m.team2_id]||'TBD')}</span></div><div class="score-box"><input class="score-input" type="number" min="0" value="${m.team1_score??''}" data-s1="${m.id}" data-original="${m.team1_score??''}" ${m.status==='playing'?'disabled':''}><b>:</b><input class="score-input" type="number" min="0" value="${m.team2_score??''}" data-s2="${m.id}" data-original="${m.team2_score??''}" ${m.status==='playing'?'disabled':''}></div><button class="save-score ${saved?'saved-btn':''}" data-save="${m.id}" ${m.status==='playing'?'disabled':''}>${m.status==='playing'?'🔴 LIVE':saved?'✓ Đã lưu':'Lưu tỉ số'}</button></div>`}).join('')||'<p>Chưa có trận.</p>'}</div><div class="live-standing"><div class="standing-title"><div><small>LIVE TABLE</small><h3>BXH Bảng ${esc(g.name)}</h3></div><span>${done===gm.length&&gm.length?'Hoàn tất':'Đang diễn ra'}</span></div><table><thead><tr><th>#</th><th>Đội</th><th>Tr</th><th>W</th><th>L</th><th>+/-</th></tr></thead><tbody>${st.map((r,i)=>`<tr class="${i<2?'qualify-row':''}"><td><span class="rank rank-${i+1}">${i+1}</span></td><td><b>${esc(r.name)}</b></td><td>${r.p}</td><td>${r.w}</td><td>${r.l}</td><td class="diff ${r.diff>0?'positive':r.diff<0?'negative':''}">${r.diff>0?'+':''}${r.diff}</td></tr>`).join('')}</tbody></table><div class="standing-note"><span class="qual-dot"></span> Top 2 tạm thời</div></div></div></section>`;
  }).join('');
  document.querySelector('#workcontent').innerHTML=`<div class="page-kicker">TRẬN ĐẤU</div><div class="match-page-title"><div><h1>${esc(currentTournament.name)}</h1><p>${isBasic?'MLP Cơ bản · 4 game chính + DreamBreaker khi hòa 2–2':'Nhập tỉ số theo từng bảng · BXH cập nhật ngay sau khi lưu'}</p></div><div class="live-badge"><span></span> LIVE</div></div>${groupHtml||'<div class="panel">Chưa có lịch. Hãy chia bảng trước.</div>'}`;
  document.querySelectorAll('#workcontent [data-group-schedule]').forEach(button=>{button.onclick=()=>{
    const group=(groups||[]).find(g=>g.id===button.dataset.groupSchedule);if(!group)return;
    const ordered=(matches||[]).filter(m=>m.group_id===group.id).sort((a,b)=>(a.scheduled_order??9999)-(b.scheduled_order??9999)||a.match_code.localeCompare(b.match_code));
    showGroupMatchSchedulePoster(group.name,ordered,tm,currentTournament.name);
  }});
  document.querySelectorAll('#workcontent [data-group-court]').forEach(host=>{
    const match=(matches||[]).find(m=>String(m.id)===host.dataset.groupCourt);
    mountCourtSelect(host,match,db,tid);
  });
  if(canOperate(tid)){
    document.querySelectorAll('#workcontent [data-reorder]').forEach(button=>button.onclick=async()=>{
      const id=button.dataset.reorder,dir=Number(button.dataset.direction);
      const match=(matches||[]).find(m=>m.id===id);if(!match)return;
      const ordered=(matches||[]).filter(m=>m.group_id===match.group_id).sort((a,b)=>(a.scheduled_order??9999)-(b.scheduled_order??9999)||a.match_code.localeCompare(b.match_code));
      const index=ordered.findIndex(m=>m.id===id),other=ordered[index+dir];if(!other)return;
      document.querySelectorAll('#workcontent [data-reorder]').forEach(b=>b.disabled=true);
      try{
        // Persist the full ordering so it stays stable after refreshing.
        const reordered=[...ordered];[reordered[index],reordered[index+dir]]=[reordered[index+dir],reordered[index]];
        for(let i=0;i<reordered.length;i++){
          if(reordered[i].scheduled_order===i+1)continue;
          const {error}=await db.from('matches').update({scheduled_order:i+1}).eq('id',reordered[i].id).eq('group_id',match.group_id);
          if(error)throw error;
        }
        if(epoch===renderEpoch)await renderMatches(tid);
      }catch(error){alert('Không thể đổi thứ tự: '+error.message);if(epoch===renderEpoch)await renderMatches(tid)}
    });
  }
  if(canOperate(tid)){
    document.querySelectorAll('[data-save],[data-open-mlp]').forEach(control=>{
      const button=document.createElement('button');button.type='button';button.className='secondary video-enable';button.textContent='Bật LIVE';
      const matchId=control.dataset.save||control.dataset.openMlp;
      const tools=control.closest('.match-card').querySelector('.call-order');
      tools.append(button);
      button.onclick=async()=>{button.disabled=true;try{const {showBroadcasterQR}=await import('./video-ui.js');await showBroadcasterQR(supabase,matchId)}catch(error){alert(error.message)}finally{button.disabled=false}};
    });
  }
  if(canOperate(tid)){
    document.querySelectorAll('[data-save]').forEach(control=>{
      const match=(matches||[]).find(m=>m.id===control.dataset.save);
      if(!match||match.status!=='playing'||match.stage!=='group')return;
      const button=document.createElement('button');button.type='button';button.className='danger reset-live-match';button.textContent='↺ Hủy LIVE / Reset trận';
      control.closest('.match-card')?.querySelector('.call-order')?.append(button);
      button.onclick=async()=>{
        if(!confirm('RESET TRẬN '+match.match_code+'?\\n\\nXóa toàn bộ điểm thử, hủy LIVE, giải phóng sân và đưa trận về CHƯA BẮT ĐẦU. Không thể hoàn tác. Chỉ thực hiện nếu trận chưa có kết quả thật.'))return;
        button.disabled=true;button.textContent='Đang reset…';
        const {error}=await supabase.rpc('pantry_reset_live_match',{p_event:db.event.id,p_match:match.id}).setHeader('x-client-info',`pantry-event/${db.event.id}`);
        if(error){alert('Không thể reset: '+error.message);button.disabled=false;button.textContent='↺ Hủy LIVE / Reset trận';return}
        if(epoch===renderEpoch)await renderMatches(tid);
      };
    });
  }
  startLive(`admin:matches:${tid}`,()=>renderMatches(tid));
  if(String(profile?.role||'').toLowerCase()==='admin'&&!isBasic){
    document.querySelectorAll('[data-save]').forEach(save=>{
      const match=(matches||[]).find(row=>row.id===save.dataset.save);
      if(!match||match.stage!=='group'||match.status!=='scheduled'||match.winner_id||match.completed_at)return;
      const inputs=[document.querySelector(`[data-s1="${match.id}"]`),document.querySelector(`[data-s2="${match.id}"]`)];
      if(inputs.some(input=>!input||input.disabled||input.dataset.original!==''))return;
      const reset=document.createElement('button');
      reset.type='button';reset.className='secondary';reset.textContent='Xóa tỉ số nhập dở';reset.hidden=true;
      save.closest('.match-card')?.querySelector('.call-order')?.append(reset);
      const sync=()=>{reset.hidden=inputs.every(input=>input.value==='');};
      inputs.forEach(input=>input.addEventListener('input',sync));
      reset.onclick=()=>{
        if(save.disabled)return;
        inputs.forEach(input=>{input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));});
      };
      sync();
    });
  }
  if(isBasic){document.querySelectorAll('[data-open-mlp]').forEach(b=>b.onclick=()=>{const m=(matches||[]).find(x=>x.id===b.dataset.openMlp);openMlpMatch(m,tm,tid)});return}
  document.querySelectorAll('[data-save]').forEach(b=>{const id=b.dataset.save,i1=document.querySelector(`[data-s1="${id}"]`),i2=document.querySelector(`[data-s2="${id}"]`);const markChanged=()=>{const dirty=i1.value!==i1.dataset.original||i2.value!==i2.dataset.original;if(dirty){b.textContent='Lưu thay đổi';b.classList.remove('saved-btn')}else if(i1.dataset.original!==''&&i2.dataset.original!==''){b.textContent='✓ Đã lưu';b.classList.add('saved-btn')}else{b.textContent='Lưu tỉ số';b.classList.remove('saved-btn')}};i1.addEventListener('input',markChanged);i2.addEventListener('input',markChanged);b.onclick=async()=>{let s1=i1.value,s2=i2.value;if(s1===''||s2==='')return alert('Nhập đủ 2 tỉ số');s1=+s1;s2=+s2;if(s1===s2)return alert('Tỉ số không được hòa');let m=(matches||[]).find(x=>x.id===id),winner=s1>s2?m.team1_id:m.team2_id;b.disabled=true;b.textContent='Đang lưu…';let {error}=await db.from('matches').update({team1_score:s1,team2_score:s2,winner_id:winner,status:'completed',completed_at:new Date().toISOString()}).eq('id',id);if(error){b.disabled=false;b.textContent='Lưu lại';return alert(error.message)}if(epoch===renderEpoch)await renderMatches(tid)}});
}
async function standingsData(tid){const db=competitionClient(supabase,activeEvent);const {data:groups}=await db.from('groups').select('*').eq('tournament_id',tid).order('group_order');const {data:teams}=await db.from('teams').select('id,name').eq('tournament_id',tid);const {data:links}=await db.from('group_teams').select('*').in('group_id',(groups||[]).map(g=>g.id).length?(groups||[]).map(g=>g.id):['00000000-0000-0000-0000-000000000000']);const {data:matches}=await db.from('matches').select('*').eq('tournament_id',tid).eq('stage','group').eq('status','completed');return rankStandings(groups,teams,links,matches)}
function rankStandings(groups,teams,links,matches){let tm=Object.fromEntries((teams||[]).map(x=>[x.id,x.name]));let out=[];for(let g of groups||[]){let ids=(links||[]).filter(x=>x.group_id===g.id).map(x=>x.team_id),rows=ids.map(id=>({id,name:tm[id],p:0,w:0,l:0,pf:0,pa:0,diff:0})),map=Object.fromEntries(rows.map(r=>[r.id,r]));(matches||[]).filter(m=>m.group_id===g.id).forEach(m=>{let a=map[m.team1_id],b=map[m.team2_id];if(!a||!b)return;a.p++;b.p++;a.pf+=m.team1_score;a.pa+=m.team2_score;b.pf+=m.team2_score;b.pa+=m.team1_score;if(m.winner_id===a.id){a.w++;b.l++}else if(m.winner_id===b.id){b.w++;a.l++}else{a.p--;b.p--;a.pf-=m.team1_score;a.pa-=m.team2_score;b.pf-=m.team2_score;b.pa-=m.team1_score;console.warn('Bỏ qua trận thiếu người thắng hợp lệ:',m.id)}});rows.forEach(r=>r.diff=r.pf-r.pa);rankGroupRows(rows,(matches||[]).filter(m=>m.group_id===g.id));out.push({group:g,rows})}return out}

async function renderRefereeAdmin(tid){const db=competitionClient(supabase,activeEvent);
 const epoch=renderEpoch;
 const isAdmin=String(profile?.role||'').toLowerCase()==='admin'||organizerAccess(tid);
 const [{data:groups},{data:codes},{data:sessions},{data:logs},{data:matches},adminCodes,secondaryCodes]=await Promise.all([
  db.from('groups').select('id,name,group_order').eq('tournament_id',tid).order('group_order'),
  db.from('referee_access_codes').select('id,group_id,active,expires_at').eq('tournament_id',tid),
  db.from('referee_sessions').select('id,group_id,referee_name,active,expires_at').eq('tournament_id',tid),
  db.from('referee_score_logs').select('*').eq('tournament_id',tid).order('created_at',{ascending:false}).limit(30),
  db.from('matches').select('id,match_code').eq('tournament_id',tid),
  isAdmin?supabase.rpc('admin_event_referee_codes',{p_event_id:db.event.id}):Promise.resolve({data:[]}),
  String(profile?.role||'').toLowerCase()==='admin'?supabase.rpc('admin_event_secondary_referee_codes',{p_event_id:db.event.id}):Promise.resolve({data:[]})
 ]);
 if(epoch!==renderEpoch)return;
 startLive(`admin:referees:${tid}`,()=>renderRefereeAdmin(tid));
 const secondaryByGroup=Object.fromEntries((secondaryCodes.data||[]).map(x=>[x.group_id,x]));
 const readableCodes=Object.fromEntries((adminCodes.data||[]).map(x=>[x.group_id,x.readable_code]));
 const cm=Object.fromEntries((codes||[]).map(x=>[x.group_id,x])),gm=Object.fromEntries((groups||[]).map(x=>[x.id,x.name])),mm=Object.fromEntries((matches||[]).map(x=>[x.id,x.match_code])),active=(sessions||[]).filter(x=>x.active&&new Date(x.expires_at)>new Date()&&cm[x.group_id]?.active&&(!cm[x.group_id].expires_at||new Date(cm[x.group_id].expires_at)>new Date()));
 const score=(a,b)=>a==null||b==null?'—':`${a}–${b}`;const actionLabel={live_start:'Bắt đầu',live_takeover:'Nhận bàn',live_plus:'+1',live_minus:'−1',live_finish:'Kết thúc'};
 document.querySelector('#workcontent').innerHTML=`<div class="page-kicker">VẬN HÀNH</div><div class="match-page-title"><div><h1>Quản lý trọng tài</h1><p>Mỗi bảng có một mã riêng. Trọng tài không cần tài khoản.</p></div></div><div class="ref-admin-grid">${(groups||[]).map(g=>{const c=cm[g.id],ss=active.filter(x=>x.group_id===g.id),valid=c?.active&&(!c.expires_at||new Date(c.expires_at)>new Date());return `<div class="panel ref-admin-card"><div><small>BẢNG</small><h2>${esc(g.name)}</h2></div>${valid&&isAdmin?`<div class="ref-admin-code"><small>Mã chính:</small>${adminCodes.error?`<p>Không thể tải mã: ${esc(adminCodes.error.message)}</p>`:readableCodes[g.id]?`<div class="ref-admin-code-row"><strong>${esc(readableCodes[g.id])}</strong><button class="ghost" data-copy-code="${g.id}">Sao chép</button></div><span class="ref-copy-feedback" role="status" data-copy-feedback="${g.id}"></span>`:'<p>Mã cũ không thể hiển thị. Đổi code để xem và sao chép.</p>'}</div>`:''}${valid&&String(profile?.role||'').toLowerCase()==='admin'?secondaryRefereeControls(secondaryByGroup[g.id],{groupId:g.id,error:secondaryCodes.error}):''}<div class="ref-admin-status ${valid?'active':''}">${valid?'● Đang hoạt động':'○ Chưa có code hoạt động'}</div><p>${ss.length?`Đang đăng nhập: <b>${ss.map(x=>esc(x.referee_name)).join(', ')}</b>`:'Chưa có trọng tài đăng nhập.'}</p><div class="ref-admin-actions"><button data-new-code="${g.id}">${valid?'Đổi code':'Tạo code'}</button>${c?.active?`<button class="danger" data-revoke-code="${g.id}">Thu hồi</button>`:''}</div></div>`}).join('')||'<div class="panel">Hãy chia bảng trước.</div>'}</div><div class="panel ref-log"><h2>Nhật ký nhập điểm</h2>${(logs||[]).map(l=>`<div class="ref-log-row"><b>${esc(l.referee_name||'Trọng tài')}</b><span>Bảng ${esc(l.group_name||gm[l.group_id]||'—')} · ${esc(l.match_code||mm[l.match_id]||'Trận đã xóa')}${l.game_order?` · G${l.game_order} ${esc(mlpGameLabel(l.game_type))}`:''}${actionLabel[l.action]?` · ${actionLabel[l.action]}`:''}</span><span>${l.game_order?score(l.old_game_team1_score,l.old_game_team2_score)+' → '+score(l.new_game_team1_score,l.new_game_team2_score):score(l.old_team1_score,l.old_team2_score)+' → '+score(l.new_team1_score,l.new_team2_score)}</span><small>${new Date(l.created_at).toLocaleString('vi-VN')}</small></div>`).join('')||'<p>Chưa có hoạt động.</p>'}</div>`;
 document.querySelectorAll('[data-copy-code]').forEach(b=>b.onclick=async()=>{
  try{await navigator.clipboard.writeText(readableCodes[b.dataset.copyCode]);const feedback=document.querySelector(`[data-copy-feedback="${b.dataset.copyCode}"]`);feedback.textContent='✓ Đã sao chép';setTimeout(()=>{if(feedback.isConnected)feedback.textContent=''},2200)}
  catch{alert('Không thể sao chép. Vui lòng chọn và sao chép mã thủ công.')}
 });
 bindSecondaryRefereeControls(document.querySelector('#workcontent'),{client:supabase,tournamentId:tid,onChanged:()=>renderRefereeAdmin(tid)});
 document.querySelectorAll('[data-new-code]').forEach(b=>b.onclick=()=>refereeCodeModal(tid,(groups||[]).find(g=>g.id===b.dataset.newCode)));
 document.querySelectorAll('[data-revoke-code]').forEach(b=>b.onclick=async()=>{if(!confirm('Thu hồi code và đăng xuất trọng tài của bảng này?'))return;const {error}=await supabase.rpc('revoke_referee_code',{p_tournament_id:tid,p_group_id:b.dataset.revokeCode});if(error)return alert(error.message);if(epoch===renderEpoch)await renderRefereeAdmin(tid)});
}
function refereeCodeModal(tid,g){
 const epoch=renderEpoch;
 let code='';while(code.length<4){for(const byte of crypto.getRandomValues(new Uint8Array(4))){if(byte<250)code+=byte%10;if(code.length===4)break}}
 document.querySelector('#modal').innerHTML=`<div class="overlay"><form class="modal" id="codeForm"><div class="modalhead"><div><small>BẢNG ${esc(g.name)}</small><h2>Cấp mã trọng tài</h2><p>${esc(activeEvent.name)}</p></div><button type="button" class="x">×</button></div><p>Gửi mã này cho trọng tài phụ trách Bảng ${esc(g.name)}.</p><label>Mã code<input type="text" name="code" value="${code}" maxlength="4" pattern="[0-9]{4}" required inputmode="numeric"></label><div class="code-preview">${code}</div><button class="wide">Kích hoạt code</button><div id="codeMsg"></div></form></div>`;
 const f=document.querySelector('#codeForm'),input=f.querySelector('[name=code]'),preview=f.querySelector('.code-preview');
 f.querySelector('.x').onclick=()=>document.querySelector('#modal').innerHTML='';input.oninput=()=>preview.textContent=input.value;
 f.onsubmit=async e=>{e.preventDefault();const val=input.value.trim(),btn=f.querySelector('.wide');btn.disabled=true;const {error}=await supabase.rpc('set_referee_code',{p_tournament_id:tid,p_group_id:g.id,p_code:val,p_expires_at:null});if(error){btn.disabled=false;f.querySelector('#codeMsg').textContent=error.message;return}if(epoch!==renderEpoch)return;alert(`Code Bảng ${g.name}: ${val}\n\nHãy gửi code này cho trọng tài.`);document.querySelector('#modal').innerHTML='';renderRefereeAdmin(tid)};
}

async function renderStandings(tid){const epoch=renderEpoch;let data=await standingsData(tid);if(epoch!==renderEpoch)return;startLive(`admin:standings:${tid}`,()=>renderStandings(tid));document.querySelector('#workcontent').innerHTML=`<small>BXH</small><h1>${esc(currentTournament.name)}</h1>${data.map(x=>`<div class="panel standings"><h2>Bảng ${esc(x.group.name)}</h2><table><tr><th>#</th><th>Đội</th><th>Trận</th><th>W</th><th>L</th><th>+</th><th>-</th><th>+/-</th></tr>${x.rows.map((r,i)=>`<tr><td>${i+1}</td><td>${esc(r.name)}</td><td>${r.p}</td><td>${r.w}</td><td>${r.l}</td><td>${r.pf}</td><td>${r.pa}</td><td>${r.diff>0?'+':''}${r.diff}</td></tr>`).join('')}</table></div>`).join('')||'<div class="panel">Chưa chia bảng.</div>'}`}
function mountConsolation(host,event,isCurrent){
 const tid=event.tournament_id;
 if(!canOperate(tid)||event.format!=='doubles')return;
 const related=tournamentEvents.find(item=>event.consolation_of?item.id===event.consolation_of:item.consolation_of===event.id);
 if(related){
  host.innerHTML=`<div class="toolbar"><button type="button" class="secondary">${event.consolation_of?'Về nhánh chính':'Mở giải phụ'}</button></div>`;
  host.querySelector('button').onclick=()=>workspace(tid,'knockout',related.id);
  return;
 }
 if(event.consolation_of)return;
 host.innerHTML='<div class="toolbar"><button type="button" class="secondary">＋ Tạo giải phụ</button></div>';
 const trigger=host.querySelector('button');
 trigger.onclick=async()=>{
  const modal=document.querySelector('#modal');
  modal.innerHTML=`<div class="overlay"><form class="modal" role="dialog" aria-modal="true" aria-labelledby="consolationTitle">
   <div class="modalhead"><h2 id="consolationTitle">Tạo giải phụ</h2><button type="button" class="x" aria-label="Đóng">×</button></div>
   <label>Bắt đầu từ<select name="round"><option value="quarterfinal">Tứ kết · 8 đội</option><option value="semifinal">Bán kết · 4 đội</option></select></label>
   <p data-consolation-status role="status">Đang tải các đội đã bị loại…</p>
   <div data-consolation-pairs></div>
   <button class="wide" type="submit" disabled>Tạo giải phụ</button>
   <p role="alert"></p>
  </form></div>`;
  const form=modal.querySelector('form'),close=form.querySelector('.x');
  const round=form.elements.round,submit=form.querySelector('[type=submit]'),pairs=form.querySelector('[data-consolation-pairs]');
  const status=form.querySelector('[role=status]'),errorBox=form.querySelector('[role=alert]');
  const request=(name,args={})=>supabase.rpc(name,{p_event:event.id,...args}).setHeader('x-client-info',`pantry-event/${event.id}`);
  close.onclick=()=>{modal.innerHTML='';trigger.focus()};
  round.focus();
  try{
   const {data:teams,error}=await request('pantry_consolation_pool');
   if(!isCurrent()||!form.isConnected)return;
   if(error)throw error;
   const selected=()=>[...pairs.querySelectorAll('select')].map(select=>select.value);
   const validate=()=>{
    const ids=selected();
    for(const select of pairs.querySelectorAll('select')){
     for(const option of select.options)option.disabled=option.value!==''&&option.value!==select.value&&ids.includes(option.value);
    }
    submit.disabled=ids.length===0||ids.some(id=>!id)||new Set(ids).size!==ids.length;
   };
   const render=()=>{
    const count=round.value==='quarterfinal'?8:4;
    pairs.replaceChildren();
    errorBox.textContent='';
    status.textContent=teams.length>=count?`Có ${teams.length} đội đủ điều kiện. Chọn ${count} đội theo từng cặp đấu.`:
      `Hiện có ${teams.length}/${count} đội đã bị loại. Danh sách sẽ có thêm đội sau khi chốt nhánh chính hoặc ghi nhận kết quả Knockout.`;
    if(teams.length>=count){
     const options=teams.map(team=>`<option value="${esc(team.id)}">${esc(team.name)} · ${esc(team.reason)}</option>`).join('');
     pairs.innerHTML=Array.from({length:count/2},(_,i)=>`<fieldset><legend>${round.value==='quarterfinal'?'Tứ kết':'Bán kết'} ${i+1}</legend>
      ${[1,2].map(side=>`<label>Đội ${side}<select name="match${i}side${side}"><option value="">Chọn đội</option>${options}</select></label>`).join('')}</fieldset>`).join('');
    }
    validate();
   };
   round.onchange=render;pairs.onchange=validate;render();
   form.onsubmit=async e=>{
    e.preventDefault();
    if(!isCurrent()||submit.disabled)return;
    const teamIds=selected();
    const inputs=form.querySelectorAll('button,select');
    inputs.forEach(input=>input.disabled=true);
    errorBox.textContent='';
    try{
     const {data,error}=await request('pantry_create_consolation',{p_round:round.value,p_team_ids:teamIds});
     if(error)throw error;
     if(isCurrent()&&form.isConnected){modal.innerHTML='';await workspace(tid,'knockout',data)}
    }catch(error){errorBox.textContent=error.message;inputs.forEach(input=>input.disabled=false);validate()}
   };
  }catch(error){errorBox.textContent=error.message;status.textContent=''}
 };
}

async function renderKnockout(tid){const epoch=renderEpoch,event={...activeEvent};await renderManagedKnockout({client:supabase,event,canReplaceTeam:String(profile?.role||'').toLowerCase()==='admin',host:document.querySelector('#workcontent'),standingsData:()=>standingsData(tid),mountConsolation:host=>mountConsolation(host,event,()=>epoch===renderEpoch&&activeEvent?.id===event.id),isCurrent:()=>epoch===renderEpoch&&activeEvent?.id===event.id,mountCourt:(host,match,db)=>mountCourtSelect(host,match,db,tid),mountLive:matches=>{
  if(epoch!==renderEpoch||activeEvent?.id!==event.id)return;
  if(canOperate(tid))for(const match of matches){
    const card=document.querySelector(`#workcontent [data-knockout-match="${match.id}"]`);if(!card)continue;
    const button=document.createElement('button');button.type='button';button.className='secondary video-enable';button.textContent='Bật LIVE';
    card.append(button);
    button.onclick=async()=>{button.disabled=true;try{const {showBroadcasterQR}=await import('./video-ui.js');await showBroadcasterQR(supabase,match.id)}catch(error){alert(error.message)}finally{button.disabled=false}};
  }
  mountPublicVideo({tournament_id:tid,event_id:event.id},undefined,supabase);
}})}
function stageLabel(s){return ({playoff:'Playoff',round_of_16:'1/16',quarterfinal:'Tứ kết',semifinal:'Bán kết',final:'Chung kết'})[s]||s}
async function slotsModal(t){
 const db=competitionClient(supabase,activeEvent),epoch=renderEpoch;
 const [{data:c,error:configError},{data:slots,error:slotError}]=await Promise.all([
  db.from('mlp_configs').select('*').eq('tournament_id',t.id).single(),
  db.from('mlp_slots').select('*').eq('tournament_id',t.id).order('slot_order')
 ]);
 if(epoch!==renderEpoch)return;
 if(configError||slotError)return alert((configError||slotError).message);
 const n=c?.members_per_team||4;
 const rosterSlots=Array.from({length:n},(_,i)=>slots?.find(s=>s.slot_order===i+1)||{slot_order:i+1,slot_name:`VĐV ${i+1}`,gender:'any',max_rating:null});
 document.querySelector('#modal').innerHTML=`<div class="overlay"><form class="modal" id="slotform"><div class="modalhead"><h2>Đội hình MLP</h2><button type="button" class="x">×</button></div>${rosterSlots.map((slot,i)=>`<div class="slot"><input name="name${i}" value="${esc(slot.slot_name)}"><select name="gender${i}">${[['any','Không giới hạn'],['male','Nam'],['female','Nữ']].map(([value,label])=>`<option value="${value}" ${slot.gender===value?'selected':''}>${label}</option>`).join('')}</select><input name="rating${i}" type="number" step=".1" value="${esc(slot.max_rating??'')}" placeholder="Max trình"></div>`).join('')}<button class="wide">Lưu đội hình</button><p id="slotMessage" role="alert"></p></form></div>`;
 const form=document.querySelector('#slotform');form.querySelector('.x').onclick=()=>document.querySelector('#modal').innerHTML='';
 form.onsubmit=async e=>{
  e.preventDefault();const fd=new FormData(form),button=form.querySelector('.wide');button.disabled=true;
  const rows=rosterSlots.map((slot,i)=>({...(slot.id?{id:slot.id}:{}),tournament_id:t.id,slot_order:slot.slot_order,slot_name:fd.get('name'+i),gender:fd.get('gender'+i),max_rating:fd.get('rating'+i)?Number(fd.get('rating'+i)):null}));
  const {error}=await db.from('mlp_slots').upsert(rows,{onConflict:'event_id,slot_order'});
  if(epoch!==renderEpoch)return;
  if(error){button.disabled=false;form.querySelector('#slotMessage').textContent=error.message;return}
  document.querySelector('#modal').innerHTML='';
  await workspace(t.id,'overview',db.event.id);
 };
}
// Shared homepage action lives outside #app, which role-specific renders replace.
document.querySelector('#guideLineButton').onclick=async()=>{const {openGuideLine}=await import('./guide-line.js');openGuideLine()};
const budgetDialog = document.querySelector('#budgetDialog');
const budgetButton = document.querySelector('#budgetButton');
function syncBudgetAccess(current){
  const allowed = !!current?.user?.id && current.user.id === profile?.id && profile.role?.toLowerCase() === 'admin';
  budgetButton.hidden = !allowed;
  budgetButton.style.display = allowed ? '' : 'none';
  if (!allowed) {
    if (budgetDialog.open) budgetDialog.close();
    budgetDialog.querySelector('iframe').removeAttribute('src');
  }
  return allowed;
}
supabase.auth.onAuthStateChange((event,current) => {
  if (!current || current.user.id !== profile?.id) syncBudgetAccess(null);
});
budgetButton.addEventListener('click', () => {
  if (budgetButton.hidden || !syncBudgetAccess(session)) return;
  const frame = budgetDialog.querySelector('iframe');
  if (!frame.hasAttribute('src')) frame.src = frame.dataset.src;
  budgetDialog.showModal();
});
document.querySelector('#contactUsButton').onclick=async()=>{const {openContactUs}=await import('./contact-us.js');openContactUs()};
boot()