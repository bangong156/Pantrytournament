import {Capacitor, CapacitorHttp, registerPlugin} from '@capacitor/core';
import {App} from '@capacitor/app';
import {LocalNotifications} from '@capacitor/local-notifications';
import {Share} from '@capacitor/share';
import {Haptics, ImpactStyle} from '@capacitor/haptics';
import {Browser} from '@capacitor/browser';
import {device} from '../platform.js';
import {site,linkPath,isID,watchList,storedList,callsFor,nativeRequest} from './pantry.js';
import {navigation,views,toast,icon} from './ui.js';
import './iphone.css';

const native=Capacitor.getPlatform()==='ios';
const select=navigation();
const sections=['home','saved','live','ref'];
const section=()=>{
  const query=new URLSearchParams(location.search);
  const key=query.get('section');
  if(sections.includes(key))return key;
  return query.has('tournament')?'home':document.querySelector('.ip-main')?.dataset.section||'home';
};
select(document.body.classList.contains('athletes-page')?'rank':section());
const tap=()=>{if(native)void Haptics.selectionChanged().catch(()=>{});};
const scoring='.scorekeeper-shell,[data-public-ko-score],.referee-page';
const occupied=()=>document.querySelector(scoring+',.overlay,dialog[open],.broadcaster,form:focus-within');
const notifications=native?LocalNotifications:null;

// Only query assigned, scheduled matches for explicitly followed teams while open.
let client, request, timer, seen=new Set();
const dismissedKey='gp:dismissed:1';
const dismissed=new Set(storedList(sessionStorage,dismissedKey));
function storeDismissals(){
  try {sessionStorage.setItem(dismissedKey,JSON.stringify([...dismissed]));} catch {}
}
async function checkCourts() {
  clearTimeout(timer);
  request?.abort();
  const teams=watchList(localStorage);
  if(!client || !teams.length || document.hidden || !navigator.onLine)return;
  const controller=new AbortController();
  request=controller;
  const ids=teams.map(t=>t.id).join(',');
  try{
    const {data,error}=await client.from('matches')
      .select('id,event_id,tournament_id,match_code,court_number,status,team1_id,team2_id')
      .eq('status','scheduled').not('court_number','is',null)
      .in('event_id',[...new Set(teams.map(t=>t.event))])
      .or('team1_id.in.('+ids+'),team2_id.in.('+ids+')').abortSignal(controller.signal);
    if(error || !data || controller.signal.aborted || occupied())return;
    const calls=callsFor(teams,data);
    const fresh=calls.filter(c=>!seen.has(c.key)&&!dismissed.has(c.key));
    seen=new Set(calls.map(c=>c.key));
    for(const key of dismissed)if(!seen.has(key))dismissed.delete(key);
    storeDismissals();
    for(const item of document.querySelectorAll('.ip-call'))if(!seen.has(item.dataset.key))item.remove();
    for(const call of fresh) {
      const item=document.createElement('div');
      item.className='ip-call';
      item.dataset.key=call.key;
      item.setAttribute('role','alert');
      const a=document.createElement('a'),b=document.createElement('button');
      a.textContent='Mời ra sân '+call.court+' · '+call.code+' · '+call.team.name;
      a.href=call.href;
      const dismiss=()=>{dismissed.add(call.key);storeDismissals();item.remove();};
      a.onclick=dismiss;
      b.innerHTML=icon('close');b.setAttribute('aria-label','Đóng thông báo');b.onclick=dismiss;
      item.append(a,b);
      alerts.append(item);
      tap();
    }
  } catch {
    // A transient connection error should not stop the next poll.
  } finally {if(!controller.signal.aborted)timer=setTimeout(checkCourts,15000);}
}
const alerts=document.createElement('aside');
alerts.className='ip-alerts';
document.body.append(alerts);
Object.assign(device,views({select,tap,notifications,watchChanged:()=>{
  alerts.replaceChildren();seen.clear();if(!watchList(localStorage).length){dismissed.clear();storeDismissals();}void checkCourts();
}}),{
  section,origin:site,
  wantsDashboard:()=>sections.includes(new URLSearchParams(location.search).get('section')),
  watch:db=>{client=db;void checkCourts();},
});
document.addEventListener('visibilitychange',checkCourts);
window.addEventListener('online',checkCourts);
const offline=document.createElement('div');
offline.setAttribute('role','status');
offline.className='ip-offline';
offline.textContent='Mất kết nối · Dữ liệu có thể chưa cập nhật';
document.body.append(offline);
const connection=()=>{
  offline.hidden=navigator.onLine;
  if(!navigator.onLine){request?.abort();clearTimeout(timer);alerts.replaceChildren();seen.clear();}
};
window.addEventListener('online',connection);
window.addEventListener('offline',connection);
connection();

if(native) {
  device.request=nativeRequest(options=>CapacitorHttp.request(options));
  device.share=async options=>{
    try {await Share.share(options);return 'Đã chia sẻ';}
    catch(e){if(/cancel/i.test(e.message))return ''; throw e;}
  };
  device.scored=()=>void Haptics.impact({style:ImpactStyle.Medium}).catch(()=>{});
  const display=registerPlugin('CourtDisplay');
  let previous;
  function syncScreen(force=false){
    const active=!document.hidden&&!!document.querySelector('.scorekeeper-shell,[data-public-ko-score],.public-video-player,.broadcaster');
    if(!force && previous===active)return;
    previous=active;
    void display.setActive({active}).catch(()=>{previous=undefined;});
  }
  new MutationObserver(()=>syncScreen()).observe(document.body,{childList:true,subtree:true});
  void App.addListener('appStateChange',()=>syncScreen(true));
  window.addEventListener('pagehide',()=>{void display.setActive({active:false}).catch(()=>{});});
  window.addEventListener('pageshow',()=>syncScreen(true));

  function openRoute(path) {
    if(!path || path===location.pathname+location.search)return;
    if(occupied() && !confirm('Rời màn hình hiện tại để xem giải đấu?')) return;
    location.assign(path);
  }
  void LocalNotifications.addListener('localNotificationActionPerformed',({notification})=>{
    const id=notification.extra?.tournament;
    if(isID(id))openRoute('/?tournament='+id);
  });
  void App.addListener('appUrlOpen',({url})=>openRoute(linkPath(url)));
  // App.getLaunchUrl retains its previous result across document navigations.
  if(!sessionStorage.getItem('gp:started')){
    sessionStorage.setItem('gp:started','1');
    void App.getLaunchUrl().then(value=>{if(value?.url)openRoute(linkPath(value.url));}).catch(()=>{});
  }
  document.addEventListener('click',event=>{
    const a=event.target.closest('a[href]');
    if(!a || a.hasAttribute('download') || event.defaultPrevented)return;
    if(a.protocol==='https:' && !a.username && !a.password){
      event.preventDefault();
      if(a.origin===site && a.pathname==='/' && new URL(a.href).searchParams.has('tournament')) {
        const path=linkPath('giaipantry://open'+a.search);
        if(path){openRoute(path);return;}
      }
      void Browser.open({url:a.href}).catch(()=>toast('Chưa mở được liên kết.'));
    }
  });
}
