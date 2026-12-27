import assert from 'node:assert/strict';
import {preview} from 'vite';
import {chromium,webkit} from 'playwright';

// No requests to production: the same API fixtures run on WebKit and Chromium.
const id=n=>'00000000-1111-4222-8333-'+String(n).padStart(12,'0');
const day=delta=>new Date(Date.now()+(7+24*delta)*3600000).toISOString().slice(0,10);
const tournaments=['MLP Lee Pick','Pantry First Step 2027 CUP','Đôi nam nữ 5.3','Getz Pharma Cup'].map((name,i)=>({
  id:id(i+1),name,start_time:i===0?'13:00':'09:00',start_date:day(i===3?-1:i),format:i===0?'mlp':'doubles'
}));
const tables={
  tournaments,tournament_info:[],tournament_events:[{id:id(10),name:'Nội dung chính',tournament_id:id(1),format:'mlp',is_default:true}],
  groups:[{id:id(11),name:'A',group_order:1}],group_teams:[1,2].map(i=>({group_id:id(11),team_id:id(11+i)})),
  teams:[{id:id(12),name:'Đội 1'},{id:id(13),name:'Đội 2'}],
  matches:[{id:id(14),event_id:id(10),tournament_id:id(1),team1_id:id(12),team2_id:id(13),status:'scheduled',stage:'group',scheduled_order:1,group_id:id(11),court_number:3,match_code:'A01'}],
  pantry_ph_athletes:[{ph_id:id(70),display_name:'Vận động viên thử',ph_doubles:3.2,ph_mixed:3.1,directory_gender:'male'}],
  pantry_open_registrations:[{tournament_id:id(1)}]
};
const server=await preview({mode:'ios',preview:{port:4968,host:'127.0.0.1'}});
const url=server.resolvedUrls.local[0];
const engine=process.env.GP_ENGINE==='webkit'?webkit:chromium;
const browser=await engine.launch(process.env.GP_BROWSER?{executablePath:process.env.GP_BROWSER}:{});
const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'vi-VN',timezoneId:'Asia/Ho_Chi_Minh'});
page.setDefaultTimeout(10000);
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.error('Page error',e.message);});
let streams=[];
await page.route('**/*',route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.pathname.startsWith('/.netlify/functions/'))return route.fulfill({json:{streams}});
  if(u.origin===new URL(url).origin) return route.continue();
  if(!u.pathname.startsWith('/rest/v1/'))return route.abort();
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{
    'access-control-allow-origin':'*','access-control-allow-methods':'GET,HEAD,POST,OPTIONS',
    'access-control-allow-headers':req.headers()['access-control-request-headers']||'*'
  }});
  const table=u.pathname.split('/').pop();
  let data=tables[table]||[];
  const lookup=u.searchParams.get('id');
  if(lookup?.startsWith('eq.'))data=data.filter(t=>t.id===lookup.slice(3));
  if(req.headers().accept?.includes('vnd.pgrst.object'))data=data[0]||null;
  return route.fulfill({json:data,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});
});
const click=s=>page.locator(s).first().click();
const show=s=>page.locator(s).first().waitFor({state:'visible'});
async function inspect(label){
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
  if(process.env.GP_CAPTURE)await page.screenshot({path:process.env.GP_CAPTURE+'/'+label+'.png'});
  assert.ok(overflow<2,label+' overflows by '+overflow+'px');
  console.log('OK '+label);
}
try{
  await page.goto(url);
  await show('.ip-feature');
  await inspect('home');
  await click('.ip-feature .ip-save');
  await click('[data-page=saved]');
  await show('.ip-row');
  await inspect('saved');
  await click('[data-page=home]');
  await show('.ip-feature');
  await click('.ip-action');
  await show('.guest-cup');
  await inspect('cup');
  await click('.gc-tabs [data-public-tab=video]');
  await show('.ip-all-live');
  await inspect('cup-live');
  await click('.gc-tabs [data-public-tab=matches]');
  await show('[data-open-match]');
  await inspect('matches');
  await click('[data-public-team]');
  await show('.ip-follow');
  await click('.ip-follow button');
  await show('.ip-call');
  assert.match(await page.locator('.ip-call').innerText(),/sân 3/);
  await click('.ip-call a');
  await show('.spectator-match-detail');
  await inspect('detail');
  assert.equal(await page.locator('.ip-call').count(),0);
  await click('[data-page=saved]');
  await show('.ip-watched');
  await click('.ip-watched button');
  await click('[data-page=rank]');
  await show('.ph-person');
  await inspect('rank');
  await click('#tabRegister');
  await show('#registerSection');
  await click('[data-page=ref]');
  await show('.ip-event');
  await click('.ip-event');
  await show('#refClaim');
  await inspect('ref');
  await click('#refClaim .x');
  await click('[data-page=live]');
  await show('.ip-state strong');
  streams=[{tournament_name:'Giải thử',event_name:'Đôi nam',match_code:'A01',team_a:'Đội 1',team_b:'Đội 2',court_number:3,match_id:id(14),event_id:id(10),tournament_id:id(1)}];
  await click('.ip-heading button');
  await show('.homepage-live-card');
  await inspect('live');
  await click('[data-page=home]');
  await show('.ip-feature');
  await page.setViewportSize({width:320,height:640});
  await inspect('compact');
  await page.fill('.ip-search input','doi nam nu');
  assert.equal(await page.locator('.ip-event').count(),1);
  await page.fill('.ip-search input','');
  await click('.ip-register');
  await show('#eventRegistrationDialog');
  assert.ok(page.url().includes('registerFor='+id(1)));
  assert.deepEqual(errors,[]);
  console.log('OK registration and all navigation');

  // Exercise the native service calls with simulated permissions and local state.
  await page.evaluate(()=>localStorage.clear());
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(()=>{
    window.CapacitorCustomPlatform={name:'ios'};
    const plugins={App:['addListener','getLaunchUrl'],LocalNotifications:['addListener','getPending','schedule','cancel','checkPermissions','requestPermissions'],Share:['share'],Haptics:['impact','selectionChanged'],CapacitorHttp:['request'],CourtDisplay:['setActive'],Browser:['open']};
    window.historyLog=[];
    window.Capacitor={
      PluginHeaders:Object.entries(plugins).map(([name,methods])=>({name, methods:methods.map(name=>({name,rtype:name==='addListener'?'callback':'promise'}))})),
      nativeCallback:()=>1,
      nativePromise:async(plugin,method,options)=>{
        window.historyLog.push({plugin,method,options});
        if(method==='request')return {status:200,data:{streams:[]}};
        if(method==='checkPermissions')return {display:'prompt'};
        if(method==='requestPermissions')return {display:'granted'};
        if(method==='getPending')return {notifications:JSON.parse(localStorage.getItem('gp_mock_notice')||'[]')};
        if(method==='schedule')localStorage.setItem('gp_mock_notice',JSON.stringify(options.notifications));
        if(method==='cancel')localStorage.setItem('gp_mock_notice','[]');
        return {};
      }
    };
  });
  tables.groups[0].event_id=id(10);
  tables.claim_referee_access=[{session_token:'fixture',referee_name:'Kiểm thử',group_id:id(11)}];
  tables.referee_live_state={can_control:true,match_id:id(14),version:1,status:'playing',is_claimed:true,team1_score:4,team2_score:2,score_target:11,tournament_name:'MLP Lee Pick',event_name:'Nội dung chính',match_code:'A01',group_name:'A',team1_name:'Pantry 1',team2_name:'Pantry 2',controller_name:'Kiểm thử',group_id:id(11)};
  tables.referee_live_adjust={...tables.referee_live_state,team1_score:5,version:2};
  tables.referee_secondary_context={is_secondary:false,group_id:id(11)};
  tables.referee_match_timeouts={server_now:new Date().toISOString(),timeouts:[]};
  await page.goto(url);
  await show('.ip-feature');

  await click('.ip-row .ip-save');
  await click('[data-page=saved]');
  await show('.ip-remind');
  await click('.ip-remind');
  await show('.ip-remind[aria-pressed=true]');
  const scheduled=await page.evaluate(()=>JSON.parse(localStorage.getItem('gp_mock_notice')));
  assert.equal(scheduled[0].extra.tournament,id(2));
  assert.equal(scheduled[0].schedule.at,new Date(tournaments[1].start_date+'T01:30:00Z').toISOString());
  await click('.ip-row .ip-save');
  await show('.ip-state');
  assert.equal(await page.evaluate(()=>localStorage.getItem('gp_mock_notice')),'[]');
  console.log('OK authorize, schedule in Vietnam time, and cancel on removal');
  await click('[data-page=home]');
  await click('.ip-action');
  await click('#shareTournament');
  await show('#shareFeedback');
  const shared=await page.evaluate(()=>historyLog.find(e=>e.plugin==='Share'));
  assert.equal(shared.options.url,'https://giaipantry.com/?tournament='+id(1)+'&view=info');
  console.log('OK open native share with public URL');
  await click('[data-page=ref]');
  await click('.ip-event');
  await show('#refClaim');
  await page.fill('#refClaim [name=name]','Kiểm thử');
  await page.fill('#refClaim [name=code]','0000');
  await click('#refClaim .wide');
  await show('.scorekeeper-shell');
  await click('.scorekeeper-plus');
  await show('.scorekeeper-score-pulse');
  await show('.scorekeeper-timeout:enabled');
  await inspect('score');
  assert.equal(await page.locator('[data-score="1"]').innerText(),'5');
  assert.equal(await page.locator('.ip-dock').isVisible(),false);
  assert.ok(await page.evaluate(()=>historyLog.some(e=>e.plugin==='CourtDisplay'&&e.options.active)));
  assert.ok(await page.evaluate(()=>historyLog.some(e=>e.plugin==='Haptics'&&e.method==='impact')));
  await page.setViewportSize({width:844,height:390});
  await inspect('scorelandscape');
  const buttons=page.locator('.scorekeeper-plus');
  const a=await buttons.first().boundingBox(),b=await buttons.last().boundingBox();
  assert.ok(a && b && Math.abs(a.y-b.y)<2 && b.x>a.x && b.y+b.height<370);
  assert.equal(await page.locator('.scorekeeper-timeout').last().isEnabled(),true);
  assert.deepEqual(errors,[]);
  console.log('OK score adjusted with haptics, idle timer and hidden navigation');
} catch (e) {
  console.error(page.url(), (await page.locator('body').innerText()).slice(0,370));
  if(process.env.GP_CAPTURE)await page.screenshot({path:process.env.GP_CAPTURE+'/issue.png'});
  throw e;
} finally {
  await browser.close();
  await server.close();
}
