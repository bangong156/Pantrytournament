import {key,esc,fmt,full,capacity,person,preview,scorePair,duplicate,picker,matches,options} from './registration-tools.js';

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
  const summary=get('registrationLimits'), slots=[get('slotOne'),get('slotTwo')];
  const search=get('pairSearch'), list=get('pairList'), finder=get('pairFinder');
  const viewer=get('avatarPreview'), large=viewer.querySelector('img');
  viewer.querySelector('button').onclick=()=>viewer.close();
  viewer.onclick=e=>{if(e.target===viewer)viewer.close()};
  viewer.onclose=()=>large.removeAttribute('src');
  function enablePhoto(button,row){
    const img=button.querySelector('img');
    if(!img)return;
    const label='Xem ảnh lớn của '+row.display_name;
    img.title=label;
    const openPhoto=e=>{
      e.stopPropagation();
      e.preventDefault();
      get('avatarCaption').textContent=row.display_name;
      large.alt=row.display_name;
      large.src=img.currentSrc||img.src;
      viewer.showModal();
    };
    img.onclick=openPhoto;
    button.setAttribute('aria-keyshortcuts','Shift+Enter');
    button.onkeydown=e=>{if(e.shiftKey&&e.key==='Enter')openPhoto(e)};
    img.onerror=()=>{
      img.remove();
      button.onkeydown=null;
      button.removeAttribute('aria-keyshortcuts');
    };
  }
  const pair=[null,null];
  let events=[],rows=[],rules,opening=0,changing=0,sending=false,index=0;
  let busy=new Set(),loading=false,solo=false;
  const conflict=()=>pair.some(p=>p&&busy.has(p.ph_id));
  const phone=get('pairPhone'), check=get('contactCheck');
  let checkedPair='',checking=false;
  function requireContact(required){
    get('pairContact').hidden=!required;
    phone.disabled=!required;
    phone.required=required;
    phone.setCustomValidity('');
    if(!required)phone.value='';
  }
  phone.oninput=()=>phone.setCustomValidity('');
  function syncContact(){
    const ids=pair.every(Boolean)?pair.map(p=>p.ph_id).join('/'):''; 
    if(checkedPair===ids)return;
    checkedPair=ids;
    requireContact(false);
    checking=Boolean(ids);
    check.textContent=checking?'Đang kiểm tra thông tin liên hệ…':'';
    if(!ids)return;
    const turn=opening;
    call(db,'pantry_pair_needs_contact',{p_first:pair[0].ph_id,p_second:pair[1].ph_id})
      .catch(()=>null).then(needed=>{
        if(turn!==opening||checkedPair!==ids)return;
        checking=false;
        check.textContent='';
        // If the check fails, the server still enforces the rule on submission.
        requireContact(needed===true);
        update();
      });
  }
  function update(){
    syncContact();
    const score=pair.every(Boolean)?scorePair(...pair,rules||{}):null;
    slots.forEach((btn,i)=>{
      const p=pair[i], title='Vận động viên '+(i+1);
      const value=i?score?.b:score?.a;
      btn.hidden=i===1&&solo;
      btn.classList.toggle('filled',Boolean(p));
      btn.disabled=sending;
      btn.setAttribute('aria-label',p?'Đổi '+title+' · '+p.display_name:'Chọn '+title);
      const photo=p?.avatar_url?.startsWith('https://')?'<img src="'+esc(p.avatar_url)+'" alt="" referrerpolicy="no-referrer">':'';
      btn.innerHTML='<span class="slot-face">'+(p?esc(p.display_name.trim().split(/\s+/).pop()[0]||''):'+')+photo+'</span>'+
        '<span class="slot-label">'+title+'</span>'+(p?'<strong>'+esc(p.display_name)+'</strong><small>'+esc(p.code)+'</small>'+
        (score?(score.adjusted?'<small>'+score.sources[i]+'</small>':'')+'<b>'+fmt(value)+'</b>':'<small>Doubles '+fmt(p.doubles)+'<br>Mixed '+fmt(p.mixed)+'</small>')+
        (busy.has(p.ph_id)?'<em>Đã đăng ký · Chọn lại</em>':'<span class="slot-edit">Đổi</span>'):'');
      btn.onkeydown=null;
      btn.removeAttribute('aria-keyshortcuts');
      enablePhoto(btn,p);
    });
    const total=get('pairTotal');
    total.className=score?'pt-tag '+score.flag:'muted';
    total.textContent=score?[(score.type||'Cặp')+' · Tổng '+fmt(score.total),rules||score.total==null?score.label:''].filter(Boolean).join(' · '):
      solo?'Chọn VĐV để đăng ký.':pair[0]?'Có thể gửi đơn cá nhân nếu bạn chưa có partner.':'Bấm dấu + để tìm và chọn VĐV.';
    send.disabled=sending||checking||!rules||!pair[0]||conflict();
    send.textContent=full(rules)?'Vào danh sách chờ':pair[0]&&!pair[1]&&!solo?'Gửi đơn cá nhân':'Gửi đăng ký';
  }
  function draw(){
    const other=pair[1-index], q=key(search.value);
    const available=rows.filter(p=>p.ph_id!==other?.ph_id&&!busy.has(p.ph_id));
    const suggested=other&&!q&&rules?.ceiling!=null;
    const picks=suggested?options(available,other,'',rules,busy).map(x=>x.row):[];
    const found=q?available.filter(p=>matches(p,q)):available;
    const shown=picks.length?picks:found.slice(0,40);
    get('finderHint').textContent=loading?'Đang tải danh sách…':!shown.length?'Không tìm thấy VĐV còn trống.':
      picks.length?'Gợi ý gần trần điểm · Gõ tên để tìm thêm':suggested?'Chưa có gợi ý trong dung sai. Bạn vẫn có thể tìm theo tên.':
      found.length>40?'Hiển thị 40 trong '+found.length+' VĐV · Gõ thêm để thu hẹp danh sách.':'Chọn một VĐV trong danh sách.';
    list.replaceChildren();
    for(const row of shown){
      const b=document.createElement('button');
      b.type='button';
      const s=other?scorePair(other,row,rules||{}):null;
      b.innerHTML=person(row,s?s.b:row.doubles,s?.adjusted?s.sources[1]:'')+'<small>'+(s?
        [s.type,'Tổng '+fmt(s.total),rules?s.label:''].filter(Boolean).join(' · '):
        'Doubles '+fmt(row.doubles)+' · Mixed '+fmt(row.mixed))+'</small>';
      enablePhoto(b,row);
      b.onclick=()=>{
        pair[index]=row;
        finder.close();
        update();
        slots[index].focus();
      };
      list.append(b);
    }
    list.scrollTop=0;
  }
  slots.forEach((btn,i)=>btn.onclick=()=>{
    index=i;
    get('finderTitle').textContent='Vận động viên '+(i+1);
    search.value='';
    get('removeSlot').hidden=!pair[i];
    draw();
    finder.showModal();
    search.focus();
  });
  search.oninput=draw;
  get('closeFinder').onclick=()=>finder.close();
  get('removeSlot').onclick=()=>{pair[index]=null;finder.close();update()};
  async function choose(){
    const turn=++changing;
    busy=new Set();
    rules=null;
    solo=Boolean(event.value)&&events.find(r=>r.event_id===event.value)?.format!=='doubles';
    if(solo)pair[1]=null;
    summary.textContent='';
    update();
    if(!event.value)return;
    status.textContent='Đang kiểm tra suất đăng ký…';
    try{
      const info=await call(db,'pantry_registration_info',{p_event:event.value});
      if(turn!==changing)return;
      busy=new Set(info.busy);
      summary.textContent=capacity(info.rules);
      if(info.rules.locked||info.rules.closed||!info.rules.openDate)throw Error('Nội dung đã đóng đăng ký.');
      rules=info.rules;
      status.textContent='';
    }catch(e){if(turn===changing)status.textContent=e.message}
    if(turn===changing){update();if(finder.open)draw()}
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
    checkedPair='';
    checking=false;
    check.textContent='';
    requireContact(false);
    pair[0]=athlete?{ph_id:athlete.id,display_name:athlete.name,directory_gender:athlete.gender,legacy:!athlete.directory}:null;
    pair[1]=null;
    rows=[];
    loading=true;
    events=[];
    form.reset();
    sending=false;
    form.inert=false;

    tournament.replaceChildren(new Option('Chọn giải',''));
    tournament.disabled=true;
    updateEvents();
    status.textContent='Đang tải các giải mở đăng ký…';
    if(!dialog.open)dialog.showModal();
    try {
      const [openList,cards]=await Promise.all([call(db,'pantry_open_registrations'),catalog(db)]);
      if(opening!==turn||!dialog.open)return;
      rows=cards;
      loading=false;
      if(pair[0])pair[0]=cards.find(p=>p.ph_id===pair[0].ph_id)??pair[0];
      update();
      if(finder.open)draw();
      const target=location.hash==='#join'?new URLSearchParams(location.search).get('registerFor'):null;
      events=target?openList.filter(r=>r.tournament_id===target):openList;
      for(const [id,item] of new Map(events.map(item=>[item.tournament_id,item])))
        tournament.add(new Option([item.tournament,item.date].filter(Boolean).join(' · '),id));
      tournament.disabled=!events.length;
      status.textContent=events.length?'':target?'Giải này hiện không mở đăng ký.':'Hiện chưa có giải mở đăng ký.';
      if(events.length&&tournament.options.length===2){
        tournament.value=events[0].tournament_id;
        updateEvents();
        if(events.length===1){event.value=events[0].event_id;void choose()}

      }
    }catch(e){if(opening===turn){loading=false;if(finder.open)finder.close();status.textContent=e.message}}
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    if(send.disabled||!pair[0])return;
    const turn=opening;
    const contact=phone.disabled?null:phone.value.replace(/[\s().-]/g,'');
    if(contact!==null&&!/^[+]?[0-9]{8,15}$/.test(contact)){
      phone.setCustomValidity('Vui lòng nhập số điện thoại hợp lệ từ 8 đến 15 chữ số.');
      phone.reportValidity();
      return;
    }
    sending=form.inert=true;
    update();
    status.textContent='Đang gửi đăng ký…';
    const {error}=await db.rpc('pantry_request_event_with_partner',{p_athlete:pair[0].ph_id,p_directory:!pair[0].legacy,
      p_event:event.value,p_contact:contact,p_partner:pair[1]?.ph_id??null});
    if(turn!==opening)return;
    sending=form.inert=false;
    if(error?.code==='PT422'){requireContact(true);phone.focus()}
    status.textContent=error?.message??(full(rules)?'Đã gửi đơn chờ suất. Admin sẽ duyệt khi có chỗ.':'Đã gửi đăng ký. Chờ admin duyệt.');
    if(!error){pair.fill(null);form.reset();if(location.hash==='#join'&&events.length)tournament.value=events[0].tournament_id;updateEvents()}
    update();
  };

  const loadReview=bindReview(document.getElementById('adminReviewPanel'),db,onProfileApproved);
  return {open,loadReview};
}

export function mountEventReview(root,db,event,focusTeam){
  root.innerHTML=`<section class="panel event-review">
    <div class="page-kicker">ĐƠN ĐĂNG KÝ THI ĐẤU</div><h2>${esc(event.name)}</h2>
    <div class="review-tools">
    <label>Trạng thái<select id="registrationReviewFilter">
      <option value="pending">Chờ duyệt</option><option value="waiting">Chờ suất</option>
      <option value="approved">Đã duyệt</option><option value="rejected">Đã từ chối</option>
      <option value="withdrawn">Đã rút đội</option>
    </select></label>
    <label>Tìm VĐV<input type="search" placeholder="Tên, biệt danh hoặc mã PT"></label>
    <button id="refreshRegistrationReview" type="button" class="secondary">Làm mới</button></div>
    <p id="registrationReviewMessage" role="status"></p><div id="eventReviewList"></div></section>`;
  return bindReview(root,db,null,event.id,focusTeam)();
}

function bindReview(root,db,onProfileApproved,eventId=null,focus=null){
  const get=id=>root.querySelector('#'+id);
  const filter=get('registrationReviewFilter'),message=get('registrationReviewMessage');
  const list=get(eventId?'eventReviewList':'profileReviewList');
  const search=root.querySelector('input[type=search]');
  if(focus)filter.value='approved';
  const labels=new Map([...filter.options].map(o=>[o.value,o.textContent]));
  let board,people;
  function drawEntries(){
    if(!board)return;
    const state=filter.value,q=key(search.value);
    const buckets=board.map(e=>e.review_state==='pending'&&full(e.rules)?'waiting':e.review_state);
    for(const option of filter.options){
      const count=buckets.filter(v=>v===option.value).length;
      option.textContent=labels.get(option.value)+' ('+count+')';
    }
    list.replaceChildren();
    let target;
    board.forEach((entry,i)=>{
      if(buckets[i]!==state)return;
      if(q&&![entry.first_id,entry.partner_id].some(id=>people.has(id)&&matches(people.get(id),q))&&
        !key([entry.name,entry.partner_name].join(' ')).includes(q))return;
      const card=reviewCard(entry,null,people,state);
      list.append(card);
      if(focus&&entry.roster_team_id===focus)target=card;
    });
    message.textContent=list.childElementCount+' đơn · '+labels.get(state);
    if(!list.childElementCount)list.textContent=q?'Không tìm thấy VĐV trong danh sách này.':'Không có đơn ở trạng thái này.';
    if(focus){
      focus=null;
      if(target){
        target.scrollIntoView({block:'center'});
        const swap=target.querySelector('[data-swap]');
        if(swap)swap.click();
        else message.textContent='Đơn này đã khóa đổi partner.';
      }else message.textContent='Đội này chưa có đơn được duyệt.';
    }
  }
  let reviewing=0;
  function reviewCard(entry,profile,people,state) {
    const box=document.createElement('article');
    box.className='pt-review';
    const pending=['pending','waiting'].includes(state);
    const active=pending||state==='approved';
    const first=people.get(entry.first_id)??{ph_id:entry.first_id,display_name:entry.name||'Hồ sơ cũ'};
    const partner=entry.partner_id && (people.get(entry.partner_id)??{ph_id:entry.partner_id,display_name:entry.partner_name||'Hồ sơ cũ'});
    const s=scorePair(first,partner,entry.rules);
    const warning=partner&&['over','unknown'].includes(s.flag);
    const actions=document.createElement('div');
    actions.className='tabs';
    const feedback=document.createElement('div');
    feedback.setAttribute('role','status');
    async function submit(action,data={}) {
      if(box.inert||!box.isConnected)return;
      box.inert=true;
      feedback.textContent='Đang lưu…';
      try{
        if(action==='reject')await call(db,'pantry_admin_review_registration',{p_kind:profile?'profile':'event',p_id:entry.id,p_approve:false});
        else await call(db,'pantry_review_action',{p_id:entry.id,p_action:action,p_data:{previous:entry.partner_id,previous_first:entry.first_id,...data}});
        if(action==='profile')void onProfileApproved();
        if(!root.isConnected)return;
        await loadReview();
        if(!people||(!board&&eventId))return;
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
        '<small>'+(entry.contact?esc(entry.contact)+' · ':'')+(entry.paid?'Đã đóng phí':'Chưa đóng phí')+'</small>'+
        (snap?'<details><summary>Khi duyệt · '+fmt(snap.total)+'</summary>'+esc(snap.name1)+' '+fmt(snap.a)+' + '+esc(snap.name2)+' '+fmt(snap.b)+' · '+esc(snap.source1 && snap.source1!==snap.source2 ? snap.source1+' + '+snap.source2 : snap.type)+' · Trần '+fmt(snap.ceiling)+' · Dung sai '+fmt(snap.allowance)+'</details>':'');
      if(active) {
        if(pending&&r.locked)box.insertAdjacentHTML('beforeend','<small>Đã khóa duyệt vì đã có lịch đấu hoặc giải không còn ở trạng thái nháp.</small>');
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
              panel.replaceChildren();
              const choices=document.createElement('div'),searchBox=document.createElement('div');
              const busy=new Set([...info.busy,entry.first_id,entry.partner_id]);
              const label=row=>[row.custom_display_name??row.display_name,row.code].filter(Boolean).join(' · ');
              function replace(slot){
                const kept=slot===1?partner:first,removed=slot===1?first:partner;
                for(const b of choices.children){
                  const selected=Number(b.dataset.slot)===slot;
                  b.className=selected?'':'secondary';
                  b.setAttribute('aria-pressed',String(selected));
                }
                searchBox.innerHTML='<p>Giữ lại <b>'+esc(label(kept))+'</b></p>'+
                  '<input aria-label="Tìm partner mới" placeholder="Tên, biệt danh hoặc PT-…"><small></small><div class="pt-options" data-options></div><div data-chosen></div><button type="button">Xác nhận '+(removed?'thay VĐV':'ghép partner')+'</button>';
                const save=searchBox.lastElementChild;
                picker(searchBox,[...people.values()],kept,info.rules,busy,row=>{
                  save.disabled=!row;
                  save.onclick=()=>{
                    const check=scorePair(kept,row,info.rules);
                    const question=removed?'Thay '+label(removed)+' bằng '+label(row)+'?':'Ghép với '+label(row)+'?';
                    if(confirm([question,'Giữ lại '+label(kept),check.type+' · Tổng '+fmt(check.total)+' · '+check.label].join('\n')))
                      void submit('swap',{partner:row.ph_id,slot});
                  };
                });
                searchBox.querySelector('input').focus();
              }
              if(partner){
                const title=document.createElement('b');
                title.textContent='Chọn VĐV cần thay';
                choices.className='tabs';
                for(const [index,row] of [first,partner].entries()){
                  const b=document.createElement('button');
                  b.type='button';b.className='secondary';b.dataset.slot=index+1;
                  b.textContent='Thay '+label(row);
                  b.onclick=()=>replace(index+1);
                  choices.append(b);
                }
                panel.append(title,choices,searchBox);
              }else{
                panel.append(searchBox);
                replace(2);
              }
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
    board=null;
    list.replaceChildren();
    message.textContent=eventId?'Đang tải đơn…':'Đang tải hồ sơ…';
    try{
      const [data,rows]=await Promise.all([
        call(db,'pantry_scoped_review',{p_state:state,p_event:eventId}),catalog(db)
      ]);
      if(turn!==reviewing||!root.isConnected)return;
      people=new Map(rows.map(r=>[r.ph_id,r]));
      if(eventId){
        board=data.events.filter(e=>e.event_id===eventId);
        drawEntries();
      }else{
        for(const p of data.profiles)list.append(reviewCard(p,p.submitted_profile,people,state));
        filter.selectedOptions[0].textContent=labels.get(state)+' ('+data.profiles.length+')';
        message.textContent=data.profiles.length+' hồ sơ · '+labels.get(state);
        if(!data.profiles.length)list.textContent='Không có hồ sơ ở trạng thái này.';
      }
    }catch(e){if(turn===reviewing)message.textContent=e.message}
  }
  if(eventId)search.oninput=drawEntries;
  filter.onchange=()=>eventId&&board?drawEntries():loadReview();
  get('refreshRegistrationReview').onclick=loadReview;
  return loadReview;
}
