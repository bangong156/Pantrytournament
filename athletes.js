import {teamURL} from './public-links.js'
import './registration.css';
import {duplicate,fmt} from './registration-tools.js';
import {openRatingTest} from './rating-test.js';
import './rating-test.css';
import './athlete-workspace.css';
import {bindAthleteRegistration} from './athlete-registration.js';
import {createPhAthleteDirectory,bindPortraitZoom,showGreenTick} from './ph-athlete-directory.js';
import { loginEmail } from './account-login.js';
import {createClient} from '@supabase/supabase-js';
const db=createClient('https://duuklzzxpegptsarcbqq.supabase.co','sb_publishable_FmGKX67AD3M4QvCuL3dSyg_w0X5vIX9');
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[c]));
let linkedDirectory=new Map();
let listRead=0;
let profileRead=0;
const searchKey=value=>String(value??'').toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d').trim();
const nameOf=profile=>linkedDirectory.get(profile.id)?.name ?? profile.name;
const registration=bindAthleteRegistration(db,async()=>{await phDirectory.refresh();await loadAdminAthletes()});
const phDirectory=createPhAthleteDirectory(db,$('phDirectory'),registration.open,async()=>{if(adminAthletes.length)await loadAdminAthletes()});
function tab(type){
 if(type!=='admin')clearInbox();
 $('profileSection').classList.add('hidden');
 $('adminAthleteSection').classList.toggle('hidden',type!=='admin');
 $('phDirectory').classList.toggle('hidden',type!=='ph');
 $('registerSection').classList.toggle('hidden',type!=='register');
 for(const [id,key] of [['tabPh','ph'],['tabRegister','register'],['adminAthleteToggle','admin']]){
  $(id).classList.toggle('secondary',key!==type);
  $(id).setAttribute('aria-pressed',String(key===type));
 }
 if(type==='ph')void phDirectory.load();
}
$('tabPh').onclick=()=>{location.hash='list';tab('ph')};
$('tabRegister').onclick=()=>{location.hash='register';tab('register')};
$('tabEventRegistration').onclick=()=>registration.open();
$('profileBack').onclick=()=>{location.hash='list'};
async function showAthleteProfile(id){
 const request=++profileRead;
 $('phDirectory').classList.add('hidden');
 $('profileSection').classList.remove('hidden');$('registerSection').classList.add('hidden');$('adminAthleteSection').classList.add('hidden');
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
 bindPortraitZoom($('profileContent'));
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
function profileFields(form,preset={}){
 const field=key=>(preset[key]??form.elements.namedItem(key).value).trim();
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
async function submitProfile(form,preset){
 const profile=profileFields(form,preset);
 profile.portrait_url=await upload(form.elements.portrait.files[0]);
 const {error}=await db.rpc('pantry_register_athlete',{p_profile:profile,p_entries:[]});
 if(error)throw error;
}
$('registerForm').onsubmit=async ev=>{
 ev.preventDefault();
 const form=ev.currentTarget,button=$('submitRegistration'),message=$('message');
 message.textContent='';
 button.disabled=true;
 button.textContent='Đang gửi…';
 try{
  await submitProfile(form);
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
 const request=++listRead;
 const {data,error}=await db.rpc('pantry_admin_athletes');
 if(request!==listRead)return;
 if(error){adminMessage('Không tải được hồ sơ: '+error.message);return}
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
 linkedDirectory=linked;
 adminAthletes=profiles;$('adminAthleteWorkspace').classList.remove('hidden');$('adminAthleteLogin').classList.add('hidden');renderAdminAthletes();void registration.loadReview();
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
let inboxTurn=0;
function clearInbox(){
 ++inboxTurn;
 $('appealInbox').replaceChildren();
 $('appealInbox').classList.add('hidden');
 $('appealTab').classList.add('secondary');
 $('appealTab').setAttribute('aria-pressed','false');
}
db.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT')clearInbox()});
async function showInbox(offset=0,hidden=false){
 const turn=++inboxTurn, root=$('appealInbox');
 for(const id of ['adminReviewPanel','adminProfilesPanel'])$(id).classList.add('hidden');
 for(const id of ['adminReviewTab','adminProfilesTab','appealTab']){
  $(id).classList.toggle('secondary',id!=='appealTab');
  $(id).setAttribute('aria-pressed',String(id==='appealTab'));
 }
 root.classList.remove('hidden');
 root.textContent='Đang tải khiếu nại…';
 const {data,error}=await db.rpc('pantry_rating_page',{p_offset:offset,p_hidden:hidden});
 if(turn!==inboxTurn)return;
 if(error){root.textContent='Không thể tải khiếu nại. Chỉ admin chính được xem.';return}
 if(offset && !data.length)return showInbox(offset-20,hidden);
 root.innerHTML='<h3>'+(hidden?'Khiếu nại đã ẩn':'Khiếu nại điểm')+'</h3>'+
  '<button type="button" class="secondary">'+(hidden?'Quay lại khiếu nại':'Xem khiếu nại đã ẩn')+'</button>'+(data.slice(0,20).map(a=>
  '<article class="pt-review"><b>'+(a.pair_id?'Khiếu nại cặp · ':'')+esc(a.athlete_name)+' · '+esc(a.code)+'</b><small>'+(a.pair_id?'':'Doubles '+fmt(a.doubles)+' · Mixed '+fmt(a.mixed)+' · ')+esc(new Date(a.created_at).toLocaleString('vi-VN'))+'</small><p>Người gửi · '+esc(a.reporter)+' · '+esc(a.phone)+'</p><div class="appeal-reason">'+esc(a.reason)+'</div></article>'
 ).join('')||'<p>Chưa có khiếu nại.</p>');
 root.querySelector('button').onclick=()=>showInbox(0,!hidden);
 root.querySelectorAll('article').forEach((card,index)=>{
  const appeal=data[index], actions=document.createElement('div'), status=document.createElement('div');
  actions.className='tabs';
  status.setAttribute('role','status');
  const process=document.createElement('button'), toggle=document.createElement('button');
  process.type=toggle.type='button';
  process.textContent='Xử lý khiếu nại';
  toggle.textContent=hidden?'Khôi phục':'Ẩn khiếu nại';
  toggle.className='secondary';
  actions.append(process,toggle);
  card.append(actions,status);
  const current=()=>turn===inboxTurn && card.isConnected;
  async function run(action){
   process.disabled=toggle.disabled=true;
   status.textContent='';
   try{await action()}
   catch{status.textContent='Thao tác chưa thành công. Vui lòng thử lại.'}
   finally{process.disabled=toggle.disabled=false}
  }
  process.onclick=()=>run(async()=>{
   if(await phDirectory.openForAppeal(appeal,current)===false)status.textContent='Hồ sơ này không còn trên bảng điểm.';
  });
  if(appeal.pair_id){
   process.textContent='Xem cặp trong giải';
   process.onclick=()=>window.open(teamURL(appeal.tournament_id,appeal.event_id,appeal.pair_id),'_blank','noopener');
  }
  toggle.onclick=()=>run(async()=>{
   const {error}=await db.rpc('pantry_set_rating_hidden',{p_id:appeal.id,p_hidden:!hidden});
   if(error)throw error;
   if(current())await showInbox(offset,hidden);
  });
 });
 for(const [label,next] of [['Trang trước',offset-20],['Trang sau',offset+20]]){
  if(next<0||(next>offset&&data.length<=20))continue;
  const b=document.createElement('button');
  b.textContent=label;b.onclick=()=>showInbox(next,hidden);root.append(b);
 }
}
$('appealTab').onclick=()=>showInbox();
function adminTab(review){
 clearInbox();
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
  adminMessage('Đã lưu chỉnh sửa thành công.');form.classList.add('hidden');await loadAdminAthletes();
 }catch(err){adminMessage('Không lưu được: '+err.message)}
 finally{button.disabled=false}
};
let directoryRead;
function readDirectory(){
 return directoryRead??=db.rpc('pantry_directory_cards').then(({data,error})=>{
  if(error)throw error;
  return data??[];
 }).catch(error=>{directoryRead=null;throw error});
}
$('registerName').addEventListener('input',async()=>{
 const same=duplicate(await readDirectory().catch(()=>[]),$('registerName').value);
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
 showGreenTick(root.querySelector('h2'),p);
 bindPortraitZoom(root);
 $('recordRegister').onclick=()=>registration.open({id:p.ph_id,name:p.display_name,directory:true});
 $('profileSection').scrollIntoView({block:'start'});
}
$('startRatingTest').onclick=()=>openRatingTest(readDirectory,submitProfile);
function routeRecord(){
 if(location.hash==='#test'){
  tab('test');
  openRatingTest(readDirectory,submitProfile,()=>{
   if(location.hash==='#test'){
    history.replaceState(null,'',location.pathname+location.search+'#list');
    tab('ph');
   }
  });
 }else if(location.hash==='#join'){
  tab('ph');
  void registration.open();
  $('eventRegistrationDialog').addEventListener('close',()=>{
   if(location.hash==='#join')history.replaceState(null,'',location.pathname+'#list');
  },{once:true});
 }else if(location.hash.startsWith('#player/'))void showRecord(location.hash.slice(8));
 else if(location.hash.startsWith('#review/')){
   history.replaceState(null,'',location.pathname+'#list');
   alert('Đơn thi đấu đã chuyển sang Quản lý giải → Đơn đăng ký.');
   $('adminAthleteToggle').click();
 }else if(!location.hash||location.hash==='#list')tab('ph');
 else if(location.hash==='#register')tab('register');
 else if(location.hash==='#registered'){history.replaceState(null,'',location.pathname+location.search+'#list');tab('ph')}
 else if(location.hash.startsWith('#profile/')&&$('profileSection').classList.contains('hidden'))void showAthleteProfile(location.hash.slice(9));
}
window.addEventListener('hashchange',routeRecord);
if(location.hash.startsWith('#profile/'))void showAthleteProfile(decodeURIComponent(location.hash.slice(9)));
else routeRecord();
