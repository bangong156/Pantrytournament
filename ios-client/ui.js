import {bookmarksKey,storedList,isID,teamKey,watchList,teamPath,reminderAt,clock,shortDate,nextNotice} from './pantry.js';
import logo from '../assets/the-pantry-logo.png';

const shapes = {
  calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18M8 14h2m4 0h2m-8 3h2',
  live:'M8 6a8 8 0 0 0 0 12m8-12a8 8 0 0 1 0 12M5 3a12 12 0 0 0 0 18M19 3a12 12 0 0 1 0 18M9.5 9l5 3-5 3Z',
  rank:'M3 20V10h6v10zM9 20V4h6v16zM15 20v-7h6v7z',
  bookmark:'M7 3h10a2 2 0 0 1 2 2v16l-7-4.5L5 21V5a2 2 0 0 1 2-2Z',
  ref:'M11 5h11v4l-7 1a7 7 0 1 1-7-3h3zM8 11a3 3 0 1 0 .1 6A3 3 0 1 0 8 11Zm7-6v2',
  next:'m9 5 7 7-7 7',close:'M6 6l12 12M6 18 18 6',search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  menu:'M4 6h16M4 12h16M4 18h16',bell:'M5 11a7 7 0 1 1 14 0v3l2 3H3l2-3ZM10 20q2 2 4 0',
  arrow:'M4 12h16m-7-7 7 7-7 7', check:'m4 12 5 5L20 6', refresh:'M20 10a8 8 0 1 0-1 7M20 4v6h-6',
  court:'M3 4h18v16H3zM3 12h18M12 4v5m0 6v5M3 9h18M3 15h18',
};
export const icon = key => '<svg viewBox="0 0 24 24" aria-hidden="true" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+shapes[key]+'"/></svg>';
const el = (tag, cls, title) => {
  const node=document.createElement(tag);
  node.className=cls;
  if(title!=null)node.textContent=title;
  return node;
};
export function toast(message) {
  document.querySelector('.ip-toast')?.remove();
  const status=el('div','ip-toast',message);
  status.setAttribute('role','status');
  document.body.append(status);
  setTimeout(()=>status.remove(),3500);
}
const saved = () => new Set(storedList(localStorage,bookmarksKey).filter(isID));
const format = t => t.format==='mlp' ? 'Đồng đội MLP' : t.event_type==='minigame' ? 'Minigame' : 'Đánh đôi';
const dateLine = t => [shortDate(t),clock(t)].filter(Boolean).join(' · ');
const keyOf = text => String(text).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replaceAll('đ','d').trim();

export function navigation() {
  const dock=el('nav','ip-dock');
  dock.setAttribute('aria-label','Giaipantry');
  for(const [page,label,symbol] of [['home','Giải đấu','calendar'],['live','Trực tiếp','live'],['rank','Xếp hạng','rank'],['saved','Đã lưu','bookmark'],['ref','Trọng tài','ref']]){
    const a=el('a','ip-link');
    a.innerHTML=icon(symbol)+label;
    a.href=page==='rank'?'/athletes.html#list':'/?section='+page;
    a.dataset.page=page;
    dock.append(a);
  }
  document.body.append(dock);
  return function select(page) {
    for(const a of dock.children) {
      if(a.dataset.page===page)a.setAttribute('aria-current','page');
      else a.removeAttribute('aria-current');
    }
  };
}

export function views({select,tap,notifications,watchChanged}) {
  let active = null;
  const byID = id => document.getElementById(id);
  function paintBookmarks() {
    const items=saved();
    document.querySelectorAll('[data-ip-save]').forEach(button=>{
      const on=items.has(button.dataset.ipSave);
      button.setAttribute('aria-pressed',String(on));
      button.setAttribute('aria-label',(on?'Bỏ lưu ':'Lưu ')+button.title);
    });
  }
  async function removeReminder(t) {
    if(!notifications)return;
    const {notifications:list}=await notifications.getPending();
    const matches=list.filter(n=>n.extra?.tournament===t.id).map(({id})=>({id}));
    if(matches.length)await notifications.cancel({notifications:matches});
  }
  function bookmark(t) {
    const b=el('button','ip-save');
    b.dataset.ipSave=t.id;
    b.title=t.name;
    b.innerHTML=icon('bookmark');
    b.onclick=async()=>{
      const items=saved(), remove=items.has(t.id);
      b.disabled=true;
      try {
        if(remove){await removeReminder(t);items.delete(t.id);}
        else items.add(t.id);
        localStorage.setItem(bookmarksKey,JSON.stringify([...items]));
        tap();paintBookmarks();
        if(active?.section==='saved' && active.main.isConnected)active.draw();
        toast(remove?'Đã bỏ lưu giải và hủy nhắc giờ.':'Đã lưu giải trên iPhone.');
      } catch {toast('Chưa lưu được thay đổi. Vui lòng thử lại.');}
      finally {b.disabled=false;}
    };
    return b;
  }

  function reminder(t) {
    const at=reminderAt(t);
    if(!Number.isFinite(at) || at<=Date.now())return null;
    const b=el('button','ip-remind');
    const set=on=>{
      b.innerHTML=icon(on?'check':'bell')+(on?'Đã đặt nhắc · Hủy':'Nhắc trước 30 phút');
      b.setAttribute('aria-pressed',String(on));
    };
    set(false);
    if(notifications){
      b.disabled=true;
      notifications.getPending().then(({notifications:list})=>set(list.some(n=>n.extra?.tournament===t.id)))
        .catch(()=>{}).finally(()=>{b.disabled=false;});
    }
    b.onclick=async()=>{
      if(!notifications)return toast('Có thể đặt lịch nhắc khi chạy trên iPhone.');
      b.disabled=true;
      try {
        const {notifications:list}=await notifications.getPending();
        if(list.some(n=>n.extra?.tournament===t.id)){
          await removeReminder(t);set(false);toast('Đã hủy nhắc giờ.');return;
        }
        const notice=nextNotice(list,t);
        if(!notice)return toast('Đã qua thời điểm nhắc.');
        let {display}=await notifications.checkPermissions();
        if(display==='prompt')({display}=await notifications.requestPermissions());
        if(display!=='granted')return toast('Cho phép Giaipantry gửi thông báo trong Cài đặt iPhone để nhận nhắc giờ.');
        if(!saved().has(t.id))return;
        await notifications.schedule({notifications:[notice]});
        set(true);tap();toast('Sẽ nhắc trước giờ diễn ra giải 30 phút.');
      }catch{toast('Chưa đặt được lịch nhắc. Hãy thử lại.');}
      finally {b.disabled=false;}
    };
    return b;
  }

  function menu({login}) {
    const dialog=el('dialog','ip-sheet');
    dialog.innerHTML='<div class="ip-line"><h2>Giaipantry</h2><button class="ip-circle" aria-label="Đóng">'+icon('close')+'</button></div>';
    dialog.querySelector('button').onclick=()=>dialog.close();
    const options=[
      ['Tạo hồ sơ VĐV',()=>location.assign('/athletes.html#register')],
      ['Đăng ký thi đấu',()=>location.assign('/athletes.html#join')],
      ['Hướng dẫn',()=>byID('guideLineButton').click()],
      ['Liên hệ The Pantry',()=>byID('contactUsButton').click()],
      ['Ban tổ chức',login],
    ];
    for(const [label,action] of options){
      const b=el('button','ip-option',label);
      b.insertAdjacentHTML('beforeend',icon('next'));
      b.onclick=()=>{dialog.close();action();};
      dialog.append(b);
    }
    dialog.onclose=()=>dialog.remove();
    dialog.onclick=e=>{if(e.target===dialog)dialog.close();};
    document.body.append(dialog);dialog.showModal();
  }

  function watchToggle(team,after) {
    const b=el('button','ip-remind');
    const paint=()=>{
      const on=watchList(localStorage).some(it=>it.id===team.id);
      b.setAttribute('aria-pressed',String(on));
      b.innerHTML=icon(on?'check':'bell')+(on?'Đang theo dõi · Bỏ theo dõi':'Theo dõi gọi sân');
    };
    paint();
    b.onclick=()=>{
      const items=watchList(localStorage),exists=items.some(it=>it.id===team.id);
      if(!exists && items.length>=10)return toast('Bạn đã theo dõi 10 đội. Bỏ theo dõi một đội để thêm đội mới.');
      try{
        const next=exists?items.filter(it=>it.id!==team.id):[team,...items];
        localStorage.setItem(teamKey,JSON.stringify(next));
        tap();paint();after?.();watchChanged();
        toast(exists?'Đã bỏ theo dõi đội.':'Sẽ báo khi đội được gọi sân trong lúc bạn mở app.');
      }catch{toast('Không lưu được đội trên thiết bị này.');}
    };
    return b;
  }
  function journey({root,tournament,event,teamId,teams}) {
    select('home');
    const team=teams.find(t=>t.id===teamId);
    if(!team || !root.querySelector('[data-share-team]'))return;
    const tools=el('div','ip-follow');
    tools.append(watchToggle({id:team.id,name:team.name,tournament:tournament.id,event:event.id,label:event.name+' · '+tournament.name}));
    tools.append(el('small','','Báo khi đội được xếp sân trong lúc bạn mở app.'));
    root.querySelector('h1').after(tools);
  }
  function cup({root,tournament,tab}) {
    select(tab==='video'?'live':'home');
    root.querySelector('.gc-tools').prepend(bookmark(tournament));
    paintBookmarks();
    if(tab==='video'){
      const a=el('a','ip-all-live','Xem trực tiếp ở tất cả các giải');
      a.href='/?section=live';
      root.querySelector('.gc-content').prepend(a);
    }
  }

  function home(ctx) {
    const {app,section,live,upcoming,completed,today,open,info,posterUrl,signupUrl,loadVideo,refresh}=ctx;
    const all=[...live,...upcoming,...completed];
    const isRef=section==='ref',isSaved=section==='saved',isLive=section==='live';
    const title=({ref:'Bàn trọng tài',saved:'Đã lưu',live:'Trực tiếp'})[section]||'Giải đấu';
    const weekday = new Intl.DateTimeFormat('vi-VN',{weekday:'long',day:'numeric',month:innerWidth < 355 ? '2-digit' : 'long',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(today+'T05:00:00Z'));
    const main=el('main','ip-main');
    main.dataset.section=section;
    main.innerHTML='<div class="ip-line ip-top"><img alt="The Pantry" src="'+logo+'"><span class="ip-day"></span><button class="ip-circle" aria-label="Menu">'+icon('menu')+'</button></div>'+
      '<div class="ip-line ip-heading"><h1>'+title+'</h1><button class="ip-circle" aria-label="Làm mới">'+icon('refresh')+'</button></div>';
    main.querySelector('.ip-day').textContent=weekday;
    main.querySelector('.ip-top button').onclick=()=>menu(ctx);
    main.querySelector('.ip-heading button').onclick=()=>{tap();refresh();};
    app.replaceChildren(main,Object.assign(el('div',''),{id:'modal'}));
    select(section);
    window.scrollTo(0,0);
    if(isLive){
      const note=el('div','ip-state','Đang tìm sân phát trực tiếp…');
      const streams=el('section','ip-streams');
      streams.id='homepageLive';
      streams.hidden=true;
      streams.append(el('div','discovery-grid'));
      main.append(streams,note);
      loadVideo((count,failed)=>{
        note.hidden=count>0;
        note.innerHTML=icon('live')+(failed?'<strong>Chưa kết nối được video</strong>App sẽ tự thử lại sau ít giây.':'<strong>Chưa có sân nào đang phát</strong>Video sẽ tự xuất hiện khi ban tổ chức bật LIVE.');
      });
      if(live.length) main.append(el('h2','ip-heading-small','Giải hôm nay'));
    }
    if(isRef)main.append(el('p','ip-hint','Chọn giải để vào bàn. Bạn có thể đổi nội dung thi đấu trên trang giải.'));
    if(isSaved) main.append(el('p','ip-hint','Lịch nhắc theo giờ Việt Nam. Các giải và đội được lưu trên thiết bị này.'));
    const filter=el('div','ip-filters');
    filter.innerHTML='<label class="ip-search">'+icon('search')+'<input type="search" placeholder="Tìm tên giải" aria-label="Tìm tên giải"></label>';
    const search=filter.querySelector('input');
    const tabs=el('div','ip-segments');
    const list=el('div','ip-list');
    if(!isLive&&!isSaved){
      main.append(filter,tabs);
      search.oninput=()=>draw();
    }
    main.append(list);
    let segment='all';
    const segments=[['all','Tất cả'],['today','Hôm nay'],['next','Sắp tới'],['past','Đã qua']];
    for(const [key,name] of segments){
      const b=el('button','ip-segment',name);
      b.dataset.tab=key;
      b.onclick=()=>{segment=key;tap();draw();};
      tabs.append(b);
    }
    function addPoster(host,t) {
      const url=posterUrl(t.id,t.poster_path);
      if(url){
        const img=el('img','ip-photo');
        img.src=url;img.alt='Poster '+t.name;img.loading='lazy';
        img.onerror=()=>img.remove();
        host.append(img);
      }
    }
    function feature(t) {
      const feature=el('article','ip-feature');
      const today=t.start_date===ctx.today;
      const hero=el('div','ip-feature-info');
      const meta=el('span','ip-chip',today?'Hôm nay':'Sắp diễn ra');
      hero.append(meta,el('h2','',t.name),el('p','',format(t)),el('strong','',dateLine(t)));
      const button=el('button','ip-action',today?'Vào giải':'Xem giải');
      button.insertAdjacentHTML('beforeend',icon('arrow'));
      button.onclick=()=>open(t.id);
      hero.append(button);
      const poster=el('button','ip-poster');
      poster.setAttribute('aria-label','Thông tin '+t.name);
      poster.innerHTML=icon('court');
      addPoster(poster,t);
      poster.onclick=()=>info(t.id);
      feature.append(hero,poster);
      const row=el('div','ip-utilities');
      row.append(bookmark(t));
      const about=el('button','ip-about','Thông tin giải');
      about.onclick=()=>info(t.id);
      row.append(about);
      const signup=signupUrl(t.id,t.registration_url,t.signupOpen);
      if(signup){
        const a=el('a','ip-register','Đăng ký giải');
        a.href=signup;
        a.insertAdjacentHTML('beforeend',icon('next'));
        row.append(a);
      }
      feature.append(row);
      list.append(feature);
    }
    async function enter(t,b) {
      if(!isRef)return open(t.id,isLive?'video':'overview');
      b.disabled=true;
      try{
        await open(t.id,'overview');
        const picker=app.querySelector('.gc-picker');
        if(!picker)return;
        if(picker.querySelectorAll('[data-public-event]').length===1)byID('beReferee')?.click();
        else {picker.open=true;toast('Chọn nội dung rồi nhấn Trọng tài.');}
      }finally{b.disabled=false;}
    }
    function row(t) {
      const item=el('article','ip-row');
      const b=el('button','ip-event');
      const date=el('span','ip-stamp');
      if(t.start_date===ctx.today)date.classList.add('is-today');
      date.append(el('strong','',t.start_date?.slice(8,10)||'–'),el('small','','THG '+(t.start_date?.slice(5,7)||'–')));
      const title=el('span','ip-name');
      title.append(el('b','',t.name),el('small','',[clock(t),format(t),t.start_date?.slice(0,4)].filter(Boolean).join(' · ')));
      b.append(date,title);
      b.insertAdjacentHTML('beforeend',icon('next'));
      b.onclick=()=>enter(t,b);
      item.append(b);
      if(!isRef&&!isLive)item.append(bookmark(t));
      if(isSaved){
        const alarm=reminder(t);
        if(alarm)item.append(alarm);
      }
      list.append(item);
    }
    function draw(){
      list.replaceChildren();
      tabs.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===segment)));
      const query=keyOf(search.value);
      const items=saved();
      const teams=isSaved?watchList(localStorage):[];
      if(teams.length){
        list.append(el('h2','ip-heading-small','Đội đang theo dõi'));
        for(const team of teams){
          const item=el('article','ip-watched');
          const a=el('a','ip-name');
          a.append(el('b','',team.name),el('small','',team.label));
          a.href=teamPath(team);
          item.append(a,watchToggle(team,draw));list.append(item);
        }
      }
      let rows=isLive?live:isSaved?all.filter(t=>items.has(t.id)):({today:live,next:upcoming,past:completed,all})[segment];
      rows=rows.filter(t=>keyOf(t.name).includes(query));
      if(!rows.length){
        if(!isLive&&!teams.length){
          const empty=el('div','ip-state');
          empty.innerHTML=icon(isSaved?'bookmark':'calendar');
          empty.append(el('strong','',isSaved?'Chưa lưu giải nào':'Không tìm thấy giải'),el('span','',isSaved?'Chạm biểu tượng lưu bên cạnh tên giải để xem lại tại đây.':'Thử đổi bộ lọc hoặc tìm theo tên khác.'));
          list.append(empty);
        }
        return;
      }
      if(section==='home' && segment!=='past' && !query && rows[0].start_date>=today) {
        feature(rows[0]);
        rows=rows.slice(1);
      }
      let previous='';
      for(const t of rows) {
        const group=t.start_date===today?'Hôm nay':t.start_date>today?'Sắp diễn ra':'Đã kết thúc';
        if(group!==previous&&!isLive)list.append(el('h2','ip-heading-small',group));
        previous=group;
        row(t);
      }
      paintBookmarks();
    }
    active={main,section,draw};
    draw();
  }
  return {home,cup,journey};
}
