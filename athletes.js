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
$('profileBack').onclick=()=>{location.hash='registered';tab('list')};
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
 const scores=[['PVNA',p.pvna_rating],[p.other_system,p.other_rating],['Tự chấm',p.self_rating]]
  .filter(([label,value])=>label&&label!=='Không có'&&value!=null);
 const eventHtml=events.length?'<ul class="profile-events">'+events.map(ev=>'<li><b>'+esc(ev.tournament)+'</b> · '+esc(ev.event||'Nội dung chính')+'<small>'+esc(ev.date||'')+' · '+esc(ev.status||'')+(ev.partner?' · Partner: '+esc(ev.partner):'')+'</small></li>').join('')+'</ul>':'<p class="muted">Chưa đăng ký giải nào tại hệ thống.</p>';
 $('profileContent').innerHTML=`<div class="profile-hero">
   <img class="profile-portrait" src="${esc(portrait)}" alt="">
   <div><h2>${esc(name)}</h2><p class="muted">${[p.nickname!==name?p.nickname:'',gender].filter(Boolean).map(esc).join(' · ')}</p></div>
 </div>
 <div class="tabs" id="profileActions"></div>
 ${scores.length?`<h3>Điểm trên hồ sơ</h3><div class="profile-details">${scores.map(([label,value])=>`<div class="profile-stat"><small>${esc(label)}</small><strong>${esc(value)}</strong></div>`).join('')}</div>`:''}
 <h3>Giải đã đăng ký</h3>${eventHtml}`;
 const register=document.createElement('button');
 register.type='button';
 register.textContent='Đăng ký giải';
 register.onclick=()=>void registration.open({id:p.id,name,directory:Boolean(linked)});
 $('profileActions').append(register);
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
function bindRating(){
 const form=$('registerForm'),name=k=>form.elements.namedItem(k);
 const select=name('other_system'),rating=name('other_rating'),noPvna=name('no_pvna'),pvna=name('pvna_rating');
 const updateSystem=()=>{const absent=select.value==='Không có';rating.disabled=absent;rating.required=!absent;if(absent)rating.value='';rating.placeholder=absent?'Không áp dụng':'Nhập điểm *'};
 const updatePvna=()=>{pvna.disabled=noPvna.checked;if(noPvna.checked)pvna.value=''};
 select.addEventListener('change',updateSystem);noPvna.addEventListener('change',updatePvna);updateSystem();updatePvna();
}
bindRating();
const PVNA_ENDPOINT='https://duuklzzxpegptsarcbqq.supabase.co/functions/v1/pvna-phone-search';
const PVNA_KEY='sb_publishable_FmGKX67AD3M4QvCuL3dSyg_w0X5vIX9';
function setupPvnaLookup(){
 const form=$('registerForm'),phone=form.elements.namedItem('pvna_phone'),rating=form.elements.namedItem('pvna_rating'),noPvna=form.elements.namedItem('no_pvna'),status=$('pvnaLookupStatus');
 let timer,sequence=0;
 const normalized=v=>{let n=String(v||'').replace(/[\s().-]/g,'');if(n.startsWith('+84'))n='0'+n.slice(3);else if(n.startsWith('84')&&n.length===11)n='0'+n.slice(2);return n};
 const run=async()=>{
  const id=++sequence,num=normalized(phone.value);
  rating.value='';
  if(noPvna.checked){status.textContent='Đã chọn Chưa có PVNA.';return}
  if(!/^0[35789]\d{8}$/.test(num)){status.textContent='Nhập đủ 10 số để tra cứu PVNA.';return}
  status.textContent='Đang tra cứu PVNA…';
  try{
   const response=await fetch(PVNA_ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json','apikey':PVNA_KEY},body:JSON.stringify({phone:num})});
   const result=await response.json();if(id!==sequence)return;
   if(!response.ok)throw Error(result.error||'Không kết nối được PVNA');
   const players=result.players||[];
   if(players.length!==1){status.textContent=players.length?'Có nhiều hồ sơ trùng SĐT; vui lòng kiểm tra.':'Không tìm thấy hồ sơ PVNA khớp SĐT.';return}
   const player=players[0],score=player.doubleScore;
   if(score!=null&&Number.isFinite(Number(score))){const truncated=(Math.trunc(Number(score)*100)/100).toFixed(2);rating.value=truncated;status.textContent='✓ PVNA: '+player.name+' · Điểm đôi: '+truncated}
   else status.textContent='Tìm thấy '+player.name+' nhưng chưa có điểm PVNA.';
  }catch(e){if(id===sequence)status.textContent='Không tra cứu được: '+e.message}
 };
 phone.addEventListener('input',()=>{clearTimeout(timer);sequence++;rating.value='';status.textContent='Đang chờ nhập đủ SĐT…';timer=setTimeout(run,550)});
 phone.addEventListener('blur',()=>{clearTimeout(timer);void run()});
 noPvna.addEventListener('change',()=>{clearTimeout(timer);sequence++;rating.value='';status.textContent=noPvna.checked?'Đã chọn Chưa có PVNA.':'Nhập SĐT để tự động tra cứu PVNA.'});
}
setupPvnaLookup();
$('registerForm').onsubmit=async ev=>{
 ev.preventDefault();
 const form=ev.currentTarget,button=$('submitRegistration'),message=$('message');
 message.textContent='';
 button.disabled=true;
 button.textContent='Đang gửi…';
 try{
  const keys=['full_name','nickname','gender','pvna_phone','pvna_rating','other_system','other_rating','self_rating'];
  const profile=Object.fromEntries(keys.map(key=>[key,form.elements.namedItem(key).value.trim()]));
  profile.pvna_phone=profile.pvna_phone.replace(/[\s().-]/g,'');
  if(!/^[+]?[0-9]{8,15}$/.test(profile.pvna_phone))throw Error('Vui lòng nhập số điện thoại hợp lệ.');
  profile.portrait_url=await upload(form.elements.portrait.files[0]);
  const {error}=await db.rpc('pantry_register_athlete',{p_profile:profile,p_entries:[]});
  if(error)throw error;
  form.reset();
  form.elements.no_pvna.dispatchEvent(new Event('change'));
  form.elements.other_system.dispatchEvent(new Event('change'));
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
 for(const key of ['id','full_name','nickname','gender','pvna_phone','pvna_rating','other_system','other_rating','self_rating'])form.elements.namedItem(key).value=a[key]??'';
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
  const payload={};for(const key of ['full_name','nickname','gender','pvna_phone','pvna_rating','other_system','other_rating','self_rating'])payload[key]=form.elements.namedItem(key).value.trim();
  const photo=form.elements.namedItem('portrait').files[0];if(photo)payload.portrait_url=await upload(photo);
  const {error}=await db.rpc('pantry_admin_update_athlete',{p_id:form.elements.namedItem('id').value,p_data:payload});if(error)throw error;
  adminMessage('Đã lưu chỉnh sửa thành công.');form.classList.add('hidden');await loadAdminAthletes();await load();
 }catch(err){adminMessage('Không lưu được: '+err.message)}
 finally{button.disabled=false}
};
if(location.hash==='#register')tab('register');
else if(location.hash.startsWith('#profile/'))void showAthleteProfile(decodeURIComponent(location.hash.slice(9)));
else tab(location.hash==='#registered'?'list':'ph');
load();
