import './registration.css';
import {duplicate,fmt} from './registration-tools.js';
import './athlete-workspace.css';
import {bindAthleteRegistration} from './athlete-registration.js';
import {createPhAthleteDirectory} from './ph-athlete-directory.js';
import { loginEmail } from './account-login.js';
import {createClient} from '@supabase/supabase-js';
const db=createClient('https://duuklzzxpegptsarcbqq.supabase.co','sb_publishable_FmGKX67AD3M4QvCuL3dSyg_w0X5vIX9');
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[c]));
let athletes=[];
let linkedDirectory=new Map();
let listRead=0;
let profileRead=0;
const searchKey=value=>String(value??'').toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d').trim();
const nameOf=profile=>linkedDirectory.get(profile.id)?.name ?? profile.name;
const portraitOf=profile=>linkedDirectory.get(profile.id)?.portrait ?? profile.portrait;
const displayNickname=profile=>profile.nickname && profile.nickname!==nameOf(profile) ? profile.nickname : '';
const registration=bindAthleteRegistration(db,async()=>{await load();await phDirectory.refresh()});
const phDirectory=createPhAthleteDirectory(db,$('phDirectory'),registration.open,async()=>{await load();if(adminAthletes.length)await loadAdminAthletes()});
function tab(type){
 $('profileSection').classList.add('hidden');
 $('adminAthleteSection').classList.toggle('hidden',type!=='admin');
 $('phDirectory').classList.toggle('hidden',type!=='ph');
 $('listSection').classList.toggle('hidden',type!=='list');
 $('registerSection').classList.toggle('hidden',type!=='register');
 for(const [id,key] of [['tabPh','ph'],['tabList','list'],['tabRegister','register'],['adminAthleteToggle','admin']]){
  $(id).classList.toggle('secondary',key!==type);
  $(id).setAttribute('aria-pressed',String(key===type));
 }
 if(type==='ph')void phDirectory.load();
 if(type==='list')void load();
}
$('tabPh').onclick=()=>{location.hash='list';tab('ph')};
$('tabList').onclick=()=>{location.hash='registered';tab('list')};
$('tabRegister').onclick=()=>{location.hash='register';tab('register')};
$('tabEventRegistration').onclick=()=>{
 location.hash='list';
 tab('ph');
 $('directoryRegistrationHint').classList.remove('hidden');
 $('phSearch').focus();
 $('phSearch').scrollIntoView({block:'nearest'});
};
async function load(){
 const request=++listRead;
 const {data,error}=await db.rpc('pantry_athlete_public_list');
 if(request!==listRead)return;
 if(error){$('athleteListCount').textContent='Không tải được hồ sơ: '+error.message;return}
 const profiles=data??[];
 const linked=new Map();
 for(let i=0;i<profiles.length;i+=100){
  const ids=profiles.slice(i,i+100).map(profile=>profile.id);
  const {data:rows}=await db.from('pantry_ph_athletes')
   .select('ph_id,display_name,custom_display_name,avatar_url,custom_avatar_url')
   .is('removed_at',null).in('ph_id',ids);
  if(request!==listRead)return;
  for(const row of rows??[]){
   linked.set(row.ph_id,{name:row.custom_display_name??row.display_name,portrait:row.custom_avatar_url??row.avatar_url});
  }
 }
 athletes=profiles;
 linkedDirectory=linked;
 renderAthletes();
 if(adminAthletes.length)renderAdminAthletes();
}
function renderAthletes(){
 const query=searchKey($('search').value);
 const items=athletes.filter(profile=>searchKey(nameOf(profile)+' '+profile.nickname).includes(query));
 items.sort((a,b)=>nameOf(a).localeCompare(nameOf(b),'vi'));
 $('athleteListCount').textContent=items.length.toLocaleString('vi')+' hồ sơ';
 $('athleteList').innerHTML=items.length?items.map(profile=>{
  const name=nameOf(profile),nickname=displayNickname(profile),count=profile.events?.length??0;
  return `<button type="button" class="athlete-workspace-card" data-athlete-id="${esc(profile.id)}">
    <img loading="lazy" src="${esc(portraitOf(profile))}" alt="">
    <span><strong>${esc(name)}</strong>${nickname?`<small>${esc(nickname)}</small>`:''}
    <small>${count} nội dung đã đăng ký</small></span>
  </button>`;
 }).join(''):'<p class="muted">Chưa có hồ sơ phù hợp.</p>';
}
$('search').oninput=renderAthletes;
$('athleteList').addEventListener('click',e=>{
 const row=e.target.closest('[data-athlete-id]');
 if(row)void showAthleteProfile(row.dataset.athleteId);
});
$('profileBack').onclick=()=>{if(location.hash.startsWith('#player/')){location.hash='list';return}location.hash='registered';tab('list')};
async function showAthleteProfile(id){
 const request=++profileRead;
 $('phDirectory').classList.add('hidden');
 $('profileSection').classList.remove('hidden');$('listSection').classList.add('hidden');$('registerSection').classList.add('hidden');$('adminAthleteSection').classList.add('hidden');
 $('profileContent').textContent='Đang tải hồ sơ…';
 const {data:p,error}=await db.rpc('pantry_athlete_public_profile',{p_athlete_id:id});
 if(request!==profileRead||$('profileSection').classList.contains('hidden'))return;
 if(error||!p){$('profileContent').textContent='Không tải được hồ sơ VĐV: '+(error?.message||'Không tìm thấy');return}
 const {data:linked}=await db.from('pantry_ph_athletes')
  .select('ph_id,display_name,custom_display_name,avatar_url,custom_avatar_url,directory_gender')
  .is('removed_at',null).eq('ph_id',p.id).maybeSingle();
 if(request!==profileRead||$('profileSection').classList.contains('hidden'))return;
 const name=linked?.custom_display_name??linked?.display_name??p.name;
 const portrait=linked?.custom_avatar_url??linked?.avatar_url??p.portrait;
 const gender=linked ? ({male:'Nam',female:'Nữ'})[linked.directory_gender] : p.gender;
 const events=p.events??[];
 const eventHtml=events.length?'<ul class="profile-events">'+events.map(ev=>'<li><b>'+esc(ev.tournament)+'</b> · '+esc(ev.event||'Nội dung chính')+'<small>'+esc(ev.date||'')+' · '+esc(ev.status||'')+(ev.partner?' · Partner: '+esc(ev.partner):'')+'</small></li>').join('')+'</ul>':'<p class="muted">Chưa đăng ký giải nào tại hệ thống.</p>';
 $('profileContent').innerHTML=`<div class="profile-hero">
   <img class="profile-portrait" src="${esc(portrait)}" alt="">
   <div><h2>${esc(name)}</h2><p class="muted">${[p.nickname!==name?p.nickname:'',gender].filter(Boolean).map(esc).join(' · ')}</p></div>
 </div>
 <div class="tabs" id="profileActions"></div>
 ${p.self_rating!=null&&p.self_rating!==''?`<p class="profile-stat">Điểm tự chấm <b>${esc(p.self_rating)}</b></p>`:''}
 <h3>Giải đã đăng ký</h3>${eventHtml}`;
 const register=document.createElement('button');
 register.type='button';
 register.textContent='Đăng ký giải';
 register.onclick=()=>void registration.open({id:p.id,name,directory:Boolean(linked),gender:({'Nam':'male','Nữ':'female'})[gender]});
 $('profileActions').append(register);
 if(linked){
  const stats=document.createElement('a');
  stats.className='pt-link';
  stats.href='#player/'+p.id;
  stats.textContent='Điểm Pantry & thành tích →';
  $('profileActions').append(stats);
 }
 location.hash='profile/'+encodeURIComponent(id);
 $('profileSection').scrollIntoView({behavior:'smooth',block:'start'});
}

async function upload(file){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>3145728)throw Error('Ảnh phải là JPG, PNG hoặc WEBP và không quá 3MB.');
 const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg';
 const path=crypto.randomUUID()+'.'+ext;
 const {error}=await db.storage.from('pantry-athlete-portraits').upload(path,file,{contentType:file.type,upsert:false});
 if(error)throw error;
 return db.storage.from('pantry-athlete-portraits').getPublicUrl(path).data.publicUrl;
}
function profileFields(form){
 const field=key=>form.elements.namedItem(key).value.trim();
 const full_name=field('full_name');
 if(full_name.length<2)throw Error('Vui lòng nhập họ và tên thật.');
 const phone=field('phone').replace(/[\s().-]/g,'');
 if(!/^[+]?[0-9]{8,15}$/.test(phone))throw Error('Vui lòng nhập số điện thoại hợp lệ.');
 const self_rating=field('self_rating').replace(',','.');
 if(!/^\d+(?:\.\d{1,3})?$/.test(self_rating)||Number(self_rating)>10)
  throw Error('Điểm tự chấm từ 0 đến 10, tối đa 3 chữ số sau dấu thập phân.');
 // The existing registration API stores the contact number under this legacy key.
 return {full_name,nickname:field('nickname'),gender:field('gender'),pvna_phone:phone,self_rating};
}
$('registerForm').onsubmit=async ev=>{
 ev.preventDefault();
 const form=ev.currentTarget,button=$('submitRegistration'),message=$('message');
 message.textContent='';
 button.disabled=true;
 button.textContent='Đang gửi…';
 try{
  const profile=profileFields(form);
  profile.portrait_url=await upload(form.elements.portrait.files[0]);
  const {error}=await db.rpc('pantry_register_athlete',{p_profile:profile,p_entries:[]});
  if(error)throw error;
  form.reset();
  message.style.color='#2c7335';
  message.textContent='Đã gửi hồ sơ. Hồ sơ sẽ lên bảng sau khi admin duyệt.';
 }catch(error){
  message.style.color='#ad382e';
  message.textContent='Đăng ký thất bại: '+error.message;
 }finally{
  button.disabled=false;
  button.textContent='Gửi hồ sơ';
 }
};

let adminAthletes=[];
const adminMessage=text=>{$('adminAthleteMessage').textContent=text};
async function loadAdminAthletes(){
 const {data,error}=await db.rpc('pantry_admin_athletes');
 if(error){adminMessage('Không tải được hồ sơ: '+error.message);return}
 adminAthletes=data||[];$('adminAthleteWorkspace').classList.remove('hidden');$('adminAthleteLogin').classList.add('hidden');renderAdminAthletes();void registration.loadReview();
}
function renderAdminAthletes(){
 const q=searchKey($('adminAthleteSearch').value);
 const items=adminAthletes.filter(a=>searchKey(nameOf({...a,name:a.full_name})+' '+a.nickname).includes(q));
 const list=$('adminAthleteList');list.replaceChildren();
 if(!items.length)list.textContent='Chưa có hồ sơ phù hợp.';
 for(const a of items){
  const row=document.createElement('button');
  row.type='button';
  row.className='athlete-workspace-card';
  const image=document.createElement('img');
  image.alt='';
  image.loading='lazy';
  image.src=linkedDirectory.get(a.id)?.portrait??a.portrait_url;
  const label=document.createElement('strong');
  label.textContent=nameOf({...a,name:a.full_name});
  row.append(image,label);
  row.onclick=()=>openAdminAthlete(a.id);
  list.append(row);
 }
}
function openAdminAthlete(id){
 const a=adminAthletes.find(x=>x.id===id);if(!a)return;
 const form=$('adminAthleteEdit');
 for(const key of ['id','full_name','nickname','gender','self_rating'])form.elements.namedItem(key).value=a[key]??'';
 form.elements.namedItem('phone').value=a.pvna_phone??'';
 form.elements.namedItem('portrait').value='';
 const linked=linkedDirectory.get(a.id),editDirectory=$('adminLinkedEdit');
 for(const key of ['full_name','gender','portrait']){
  form.elements.namedItem(key).closest('div').classList.toggle('hidden',Boolean(linked));
 }
 editDirectory.classList.toggle('hidden',!linked);
 editDirectory.onclick=()=>{
  if(!linked)return;
  location.hash='list';
  tab('ph');
  $('phGender').value='all';
  const search=$('phSearch');
  search.value=linked.name;
  search.dispatchEvent(new Event('input'));
  search.focus();
 };
 form.classList.remove('hidden');form.scrollIntoView({behavior:'smooth',block:'nearest'});adminMessage('');
}
function adminTab(review){
 $('adminReviewPanel').classList.toggle('hidden',!review);
 $('adminProfilesPanel').classList.toggle('hidden',review);
 $('adminReviewTab').classList.toggle('secondary',!review);
 $('adminProfilesTab').classList.toggle('secondary',review);
 $('adminReviewTab').setAttribute('aria-pressed',String(review));
 $('adminProfilesTab').setAttribute('aria-pressed',String(!review));
 if(review&&!$('adminAthleteWorkspace').classList.contains('hidden'))void registration.loadReview();
 else renderAdminAthletes();
}
$('adminReviewTab').onclick=()=>adminTab(true);
$('adminProfilesTab').onclick=()=>adminTab(false);
$('adminDirectory').onclick=()=>{
 location.hash='list';
 tab('ph');
 $('phSearch').focus();
};
$('adminAthleteToggle').onclick=async()=>{
 if(!$('adminAthleteSection').classList.contains('hidden')){location.hash='list';tab('ph');return}
 tab('admin');
 adminTab(true);
 const {data}=await db.auth.getUser();
 if(data?.user)await loadAdminAthletes();
};
$('adminAthleteSignIn').onclick=async()=>{
 adminMessage('Đang xác thực…');
 let identifier;try{identifier=loginEmail($('adminAthleteEmail').value)}catch(error){adminMessage(error.message);return}
 const {error}=await db.auth.signInWithPassword({email:identifier,password:$('adminAthletePassword').value});
 if(error){adminMessage('Đăng nhập thất bại: '+error.message);return}
 $('adminAthletePassword').value='';await loadAdminAthletes();
};
$('adminAthleteSearch').oninput=renderAdminAthletes;
$('adminAthleteCancel').onclick=()=>{$('adminAthleteEdit').classList.add('hidden');adminMessage('')};
$('adminAthleteEdit').onsubmit=async e=>{
 e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type=submit]');button.disabled=true;adminMessage('Đang lưu…');
 try{
  const original=adminAthletes.find(a=>a.id===form.elements.namedItem('id').value);
  if(!original)throw Error('Vui lòng mở lại hồ sơ.');
  // The update RPC replaces all columns. Preserve historical values on existing profiles.
  const {pvna_rating,other_system,other_rating}=original;
  const payload={...profileFields(form),pvna_rating,other_system,other_rating};
  const photo=form.elements.namedItem('portrait').files[0];if(photo)payload.portrait_url=await upload(photo);
  const {error}=await db.rpc('pantry_admin_update_athlete',{p_id:form.elements.namedItem('id').value,p_data:payload});if(error)throw error;
  adminMessage('Đã lưu chỉnh sửa thành công.');form.classList.add('hidden');await loadAdminAthletes();await load();
 }catch(err){adminMessage('Không lưu được: '+err.message)}
 finally{button.disabled=false}
};
let directoryRead;
$('registerName').addEventListener('input',async()=>{
 directoryRead??=db.rpc('pantry_directory_cards').then(({data})=>data??[]);
 const same=duplicate(await directoryRead,$('registerName').value);
 const warning=$('ptDuplicate');
 warning.replaceChildren();
 if(same){
  const a=document.createElement('a');
  a.href='#player/'+same.ph_id;
  a.textContent='Đã có tên này trên bảng điểm. Kiểm tra hồ sơ '+same.code+' trước khi gửi.';
  warning.append(a);
 }
});

async function showRecord(id){
 const request=++profileRead;
 tab('player');
 $('profileSection').classList.remove('hidden');
 const root=$('profileContent');
 root.textContent='Đang tải thành tích…';
 const {data,error}=await db.rpc('pantry_player_record',{p_id:id});
 if(request!==profileRead||$('profileSection').classList.contains('hidden'))return;
 if(error||!data?.player){root.textContent='Hồ sơ không còn trên bảng điểm.';return}
 const p=data.player;
 const stat=(title,value)=>'<div class="profile-stat">'+title+'<strong>'+value+'</strong></div>';
 const list=(title,rows,render)=>'<h3>'+title+'</h3>'+(rows.length?'<ul class="profile-events">'+rows.map(r=>
   '<li><b>'+esc(r.tournament)+' · '+esc(r.event)+'</b><small>'+esc(r.start_date)+'</small>'+render(r)+'</li>').join('')+'</ul>':'<p class="muted">Chưa có dữ liệu.</p>');
 root.innerHTML=`<div class="profile-hero">${p.avatar_url?'<img class="profile-portrait" alt="" referrerpolicy="no-referrer" src="'+esc(p.avatar_url)+'">':''}
   <div><small>${esc(p.code)} · ${({male:'Nam',female:'Nữ'})[p.directory_gender]||'Chưa rõ'}</small>
   <h2>${esc(p.display_name)}</h2><p>${esc(p.nickname)}</p></div></div>
   <button id="recordRegister">Đăng ký giải</button>
   <div class="profile-details">${stat('Doubles',fmt(p.doubles))}${stat('Mixed',fmt(p.mixed))}
   ${stat('Tỷ lệ thắng',data.played?Math.round(100*data.wins/data.played)+'%':'—')}
   ${stat('Đã đấu',data.played)}${stat('Thắng',data.wins)}${stat('Thua',data.played-data.wins)}</div>
   ${list('Giải sắp tới',data.upcoming,r=>esc(r.team))}
   ${list('Danh hiệu',data.awards,r=>(r.serie_b?'Seri B · ':'')+(['','Vô địch','Á quân','Hạng ba'][r.placement]||''))}
   ${list('Lịch sử thi đấu',data.games,r=>'<span>'+esc(r.match_code)+' · '+(r.won?'Thắng':'Thua')+' '+esc(r.own)+' – '+esc(r.other)+'</span>'+esc(r.team)+' gặp '+esc(r.opponent))}
   <small class="muted">Chỉ tính kết quả các đội đã liên kết với hồ sơ này.</small>`;
 $('recordRegister').onclick=()=>registration.open({id:p.ph_id,name:p.display_name,directory:true});
 $('profileSection').scrollIntoView({block:'start'});
}
function routeRecord(){
 if(location.hash!=='#join')$('directoryRegistrationHint').textContent='Tìm tên của bạn rồi mở hồ sơ để đăng ký giải.';
 if(location.hash==='#join'){
  tab('ph');
  const hint=$('directoryRegistrationHint');
  hint.textContent='Tìm và chọn tên của bạn để đăng ký giải.';
  hint.classList.remove('hidden');
  $('phSearch').focus();
  $('phSearch').scrollIntoView({block:'center'});
  const target=new URLSearchParams(location.search).get('registerFor');
  db.rpc('pantry_open_registrations').then(({data,error})=>{
   if(location.hash!=='#join'||error)return;
   const row=data?.find(r=>r.tournament_id===target);
   hint.textContent=row?'Đăng ký '+row.tournament+' · Tìm và chọn tên của bạn.':'Giải này hiện không mở đăng ký.';
  });
 }else if(location.hash.startsWith('#player/'))void showRecord(location.hash.slice(8));
 else if(location.hash.startsWith('#review/')){
   $('registrationReviewFilter').value='approved';
   $('adminAthleteToggle').click();
 }else if(!location.hash||location.hash==='#list')tab('ph');
 else if(location.hash==='#register')tab('register');
 else if(location.hash==='#registered')tab('list');
 else if(location.hash.startsWith('#profile/')&&$('profileSection').classList.contains('hidden'))void showAthleteProfile(location.hash.slice(9));
}
window.addEventListener('hashchange',routeRecord);
if(location.hash.startsWith('#profile/'))void showAthleteProfile(decodeURIComponent(location.hash.slice(9)));
else routeRecord();
load();
