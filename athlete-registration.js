import {key,esc,fmt,full,capacity,person,preview,scorePair,duplicate,picker,matches} from './registration-tools.js';

const get = id => document.getElementById(id);
export const partnerSearchKey=key;
export function findRegistrationPartners(rows,currentId,query) {
  const q=key(query);
  const name=r=>r.custom_display_name??r.display_name;
  return q ? rows.filter(r=>r.ph_id!==currentId&&matches(r,q))
    .sort((a,b)=>name(a).localeCompare(name(b),'vi')||a.ph_id.localeCompare(b.ph_id)).slice(0,15) : [];
}
async function call(db,name,args) {
  const {data,error}=await db.rpc(name,args);
  if(error)throw error;
  return data;
}
const catalog=db=>call(db,'pantry_directory_cards');

export function bindAthleteRegistration(db,onProfileApproved) {
  const dialog=get('eventRegistrationDialog'),form=get('eventRegistrationForm');
  const tournament=get('registrationTournament'),event=get('registrationEvent');
  const status=get('eventRegistrationMessage'),send=form.querySelector('[type=submit]');
  const zone=form.querySelector('.registration-partner'), summary=get('registrationLimits');
  let selected,events=[],rows=[],partner,rules,opening=0,changing=0,sending=false;
  function update() {
    send.disabled=sending||!rules||(!zone.hidden&&!partner&&Boolean(get('registrationPartnerSearch').value.trim()));
    send.textContent=full(rules)?'Vào danh sách chờ':'Gửi đăng ký';
  }
  zone.addEventListener('input',update);
  async function choose() {
    const turn=++changing;
    partner=rules=null;
    zone.hidden=true;
    summary.textContent='';
    update();
    if(!event.value)return;
    status.textContent='Đang kiểm tra suất đăng ký…';
    try {
      const info=await call(db,'pantry_registration_info',{p_event:event.value});
      if(turn!==changing)return;
      const busy=new Set(info.busy);
      summary.textContent=capacity(info.rules);
      if(info.rules.locked||info.rules.closed||!info.rules.openDate)throw Error('Nội dung đã đóng đăng ký.');
      if(busy.has(selected.id))throw Error('Bạn đã có đơn hoặc có tên trong một đội ở nội dung này.');
      rules=info.rules;
      status.textContent='';
      if(events.find(r=>r.event_id===event.value).format==='doubles') {
        zone.hidden=false;
        const first=rows.find(r=>r.ph_id===selected.id)??{ph_id:selected.id,display_name:selected.name,directory_gender:selected.gender};
        picker(zone,rows,first,rules,busy,value=>{partner=value;update()});
      }
      update();
    }catch(e){if(turn===changing)status.textContent=e.message}
  }
  function updateEvents() {
    event.replaceChildren(new Option('Chọn nội dung',''));
    for(const item of events.filter(r=>r.tournament_id===tournament.value))
      event.add(new Option(item.event+(full(item.rules)?' · Chờ suất':''),item.event_id));
    event.disabled=!tournament.value;
    void choose();
  }
  tournament.onchange=()=>{status.textContent='';updateEvents()};
  event.onchange=choose;
  get('eventRegistrationClose').onclick=()=>dialog.close();
  async function open(athlete) {
    const turn=++opening;
    selected=athlete;
    events=[];
    form.reset();
    sending=false;
    form.inert=false;
    get('eventRegistrationAthlete').textContent=athlete.name;
    tournament.replaceChildren(new Option('Chọn giải',''));
    tournament.disabled=true;
    updateEvents();
    status.textContent='Đang tải các giải mở đăng ký…';
    if(!dialog.open)dialog.showModal();
    try {
      const [openList,cards]=await Promise.all([call(db,'pantry_open_registrations'),catalog(db)]);
      if(opening!==turn||!dialog.open)return;
      rows=cards;
      const target=location.hash==='#join'?new URLSearchParams(location.search).get('registerFor'):null;
      events=target?openList.filter(r=>r.tournament_id===target):openList;
      for(const [id,item] of new Map(events.map(item=>[item.tournament_id,item])))
        tournament.add(new Option([item.tournament,item.date].filter(Boolean).join(' · '),id));
      tournament.disabled=!events.length;
      status.textContent=events.length?'':target?'Giải này hiện không mở đăng ký.':'Hiện chưa có giải mở đăng ký.';
      if(target&&events.length){
        tournament.value=target;
        updateEvents();
        if(events.length===1){event.value=events[0].event_id;void choose()}
        else event.focus();
      }
    }catch(e){if(opening===turn)status.textContent=e.message}
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    if(send.disabled||!selected)return;
    const turn=opening;
    sending=form.inert=true;
    update();
    status.textContent='Đang gửi đăng ký…';
    const {error}=await db.rpc('pantry_request_event_with_partner',{p_athlete:selected.id,p_directory:selected.directory,
      p_event:event.value,p_contact:form.elements.contact.value.trim(),p_partner:partner?.ph_id??null});
    if(turn!==opening)return;
    sending=form.inert=false;
    status.textContent=error?.message??(full(rules)?'Đã gửi đơn chờ suất. Admin sẽ duyệt khi có chỗ.':'Đã gửi đăng ký. Chờ admin duyệt.');
    if(!error){form.reset();if(location.hash==='#join'&&events.length)tournament.value=events[0].tournament_id;updateEvents()}
    update();
  };

  const filter=get('registrationReviewFilter'),message=get('registrationReviewMessage');
  let reviewing=0;
  function reviewCard(entry,profile,people,state) {
    const box=document.createElement('article');
    box.className='pt-review';
    const pending=['pending','waiting'].includes(state);
    const active=pending||state==='approved';
    const first=people.get(entry.first_id)??{ph_id:entry.first_id,display_name:entry.name||'Hồ sơ cũ'};
    const partner=entry.partner_id && (people.get(entry.partner_id)??{display_name:entry.partner_name||'Hồ sơ cũ'});
    const s=scorePair(first,partner,entry.rules);
    const warning=partner&&['over','unknown'].includes(s.flag);
    const actions=document.createElement('div');
    actions.className='tabs';
    const feedback=document.createElement('div');
    feedback.setAttribute('role','status');
    async function submit(action,data={}) {
      if(box.inert)return;
      box.inert=true;
      feedback.textContent='Đang lưu…';
      try{
        if(action==='reject')await call(db,'pantry_admin_review_registration',{p_kind:profile?'profile':'event',p_id:entry.id,p_approve:false});
        else await call(db,'pantry_review_action',{p_id:entry.id,p_action:action,p_data:{previous:entry.partner_id,...data}});
        if(action==='profile')void onProfileApproved();
        await loadReview();
        message.textContent=({swap:'Đã đổi partner.',fee:'Đã cập nhật lệ phí.',reject:'Đã từ chối.',profile:'Đã duyệt hồ sơ.',approve:partner&&entry.format==='doubles'?'Đã duyệt và đưa cặp vào danh sách đội.':'Đã duyệt đơn.'})[action];
      }catch(e){feedback.textContent=e.message;box.inert=false}
    }
    function button(label,fn,cls='secondary') {
      const b=document.createElement('button');
      b.type='button';b.className=cls;b.textContent=label;b.onclick=fn;actions.append(b);return b;
    }
    if(profile) {
      const same=duplicate([...people.values()],profile.full_name,entry.id);
      box.innerHTML=person({display_name:profile.full_name,avatar_url:profile.portrait_url,nickname:profile.nickname},profile.self_rating)+
        '<small>'+esc(profile.gender)+' · '+esc(profile.pvna_phone)+' · Tự chấm '+fmt(profile.self_rating)+'</small>'+
        (same?'<p class="pt-tag near">Trùng tên với '+esc(same.code)+' · Kiểm tra trước khi duyệt.</p>':'');
      if(pending){
        const fields=document.createElement('div');
        fields.className='fields';
        fields.innerHTML=['Doubles','Mixed'].map(k=>'<label>'+k+'<input type="number" required min="0" max="10" step="0.001" value="'+esc(profile.self_rating)+'"></label>').join('');
        box.append(fields);
        button('Duyệt hồ sơ',()=>{
          const [d,m]=fields.querySelectorAll('input');
          if(d.reportValidity()&&m.reportValidity()&&(!same||confirm('Đã kiểm tra đây là hai người khác nhau?')))
            void submit('profile',{doubles:d.value,mixed:m.value});
        },'');
      }
    }else{
      const r=entry.rules,snap=entry.approval_rating;
      box.innerHTML='<b>'+esc(entry.tournament)+' · '+esc(entry.event)+'</b><small>'+esc(capacity(r))+'</small>'+
        (state==='waiting'?'<b>Chờ suất #'+Number(entry.position)+'</b>':'')+
        preview(first,partner,r)+(!partner&&entry.format==='doubles'?'<small>Chưa có partner · Chưa tạo đội</small>':'')+
        '<small>'+esc(entry.contact)+' · '+(entry.paid?'Đã đóng phí':'Chưa đóng phí')+'</small>'+
        (snap?'<details><summary>Khi duyệt · '+fmt(snap.total)+'</summary>'+esc(snap.name1)+' '+fmt(snap.a)+' + '+esc(snap.name2)+' '+fmt(snap.b)+' · '+esc(snap.type)+' · Trần '+fmt(snap.ceiling)+' · Dung sai '+fmt(snap.allowance)+'</details>':'');
      if(active) {
        if(pending&&r.locked)box.insertAdjacentHTML('beforeend','<small>Đã khóa duyệt vì nội dung đã chia bảng, lên lịch hoặc bắt đầu.</small>');
        if(pending&&!r.locked&&!full(r))button(warning?'Duyệt ngoại lệ':partner?'Duyệt & thêm đội':'Duyệt',()=>{
          if(!warning||confirm(s.label+'. Vẫn duyệt cặp này?'))void submit('approve');
        },'');
        button(entry.paid?'Bỏ đánh dấu đã đóng':'Đánh dấu đã đóng phí',()=>submit('fee',{paid:!entry.paid}));
        if(entry.format==='doubles'&&!r.locked) {
          const panel=document.createElement('div');
          panel.hidden=true;
          box.append(panel);
          const swap=button(partner?'Đổi partner':'Ghép partner',async()=>{
            if(!panel.hidden){panel.hidden=true;return}
            swap.disabled=true;
            try{
              const info=await call(db,'pantry_registration_info',{p_event:entry.event_id});
              panel.hidden=false;
              panel.innerHTML='<input aria-label="Tìm partner mới" placeholder="Tên, biệt danh hoặc PT-…"><small></small><div class="pt-options" data-options></div><div data-chosen></div><button type="button">Xác nhận partner</button>';
              const save=panel.lastElementChild;
              picker(panel,[...people.values()],first,info.rules,new Set(info.busy),row=>{
                save.disabled=!row;
                save.onclick=()=>{
                  const check=scorePair(first,row,info.rules);
                  if(confirm('Ghép với '+row.display_name+' · '+check.label+'?'))void submit('swap',{partner:row.ph_id});
                };
              });
              panel.querySelector('input').focus();
            }catch(e){feedback.textContent=e.message}
            finally{swap.disabled=false}
          });
          swap.dataset.swap='true';
        }
      }
    }
    if(pending)button('Từ chối',()=>{if(confirm('Từ chối đơn này?'))void submit('reject')});
    box.append(actions,feedback);
    return box;
  }

  async function loadReview(){
    const turn=++reviewing,state=filter.value;
    const profiles=get('profileReviewList'),entries=get('eventReviewList');
    profiles.replaceChildren();entries.replaceChildren();
    message.textContent='Đang tải đơn…';
    try{
      const [data,rows]=await Promise.all([call(db,'pantry_review_board',{p_state:state==='waiting'?'pending':state}),catalog(db)]);
      if(turn!==reviewing)return;
      const people=new Map(rows.map(r=>[r.ph_id,r]));
      if(state!=='waiting')for(const p of data.profiles)profiles.append(reviewCard(p,p.submitted_profile,people,state));
      if(['pending','waiting'].includes(state)){
        const waiting=data.events.filter(e=>full(e.rules)).length;
        filter.querySelector('[value=waiting]').textContent='Danh sách chờ ('+waiting+')';
        filter.querySelector('[value=pending]').textContent='Chờ duyệt ('+(data.events.length-waiting+data.profiles.length)+')';
      }
      const focus=location.hash.startsWith('#review/')?location.hash.slice(8):null;
      let target;
      for(const entry of data.events){
        if(['pending','waiting'].includes(state)&&full(entry.rules)!==(state==='waiting'))continue;
        const card=reviewCard(entry,null,people,state);
        entries.append(card);
        if(entry.roster_team_id===focus&&focus)target=card;
      }
      message.textContent=profiles.childElementCount+' hồ sơ · '+entries.childElementCount+' đơn thi đấu';
      if(!profiles.childElementCount)profiles.textContent='Không có hồ sơ.';
      if(!entries.childElementCount)entries.textContent='Không có đơn thi đấu.';
      if(focus){
        history.replaceState(null,'',location.pathname+location.search);
        if(target){target.scrollIntoView({block:'center'});target.querySelector('[data-swap]')?.click()}
        else message.textContent='Đội này chưa có đơn được duyệt.';
      }
    }catch(e){if(turn===reviewing)message.textContent=e.message}
  }
  filter.onchange=loadReview;
  get('refreshRegistrationReview').onclick=loadReview;
  return {open,loadReview};
}
