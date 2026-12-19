import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../src.js',import.meta.url),'utf8');
const view=vm.createContext({esc:String,teamPosterUrl:()=>null});
vm.runInContext(source.slice(source.indexOf('function rosterMembers('),source.indexOf('function refereeClaimModal(')),view);
const names=['Minh An','Hoàng Hà'];
const team={id:'a',name:names.join(' - ')};

test('public cards use the displayed order, keep team links and only render matched photos',()=>{
 const portraits=new Map([['a',[
  {player_name:names[0],avatar_url:'https://example.com/a.jpg'},
  {player_name:'Other',avatar_url:'https://example.com/b.jpg'}
 ]]]);
 const data={t:{format:'doubles'},teams:[team,{id:'b',name:'Blue'}],members:{a:names},portraits};
 const html=view.publicHubContent('teams',data);
 assert.match(html,/Cặp <b>01<\/b>.*?data-public-team="a".*?Cặp <b>02<\/b>.*?data-public-team="b"/s);
 assert.match(html,/a\.jpg/);
 assert.doesNotMatch(html,/b\.jpg/);
 assert.match(html,/>HH<\/span>/);
 assert.match(html,/Blue/);
 assert.match(html,/Chưa có VĐV/);
 assert.match(view.publicHubContent('teams',{...data,teams:[]}),/Chưa có đội đăng ký/);
});

test('admin cards keep controls and MLP names without linking to the spectator view',()=>{
 const html=view.rosterCard({team:{id:'t',name:'Pantry'},index:99,format:'mlp',names,controls:'<button>Sửa đội</button>'});
 assert.match(html,/Đội <b>100<\/b>/);
 assert.match(html,/Pantry/);
 assert.match(html,/Sửa đội/);
 assert.doesNotMatch(html,/data-public-team/);
});

test('uses the event rating type and adds displayed Pantry points to three decimals',()=>{
 const portraits=names.map((player_name,i)=>({player_name,mixed:'3.200',doubles:i?3.201:3.4}));
 const data={t:{format:'doubles',name:'Mixed Cup'},eventName:'Hỗn Hợp 6.5',teams:[team],members:{a:names},portraits:new Map([['a',portraits]])};
 const mixed=view.publicHubContent('teams',data);
 assert.match(mixed,/Tổng Mixed <b>6\.400<\/b>/);
 assert.equal((mixed.match(/roster-rating">3\.200/g)||[]).length,2);
 assert.match(view.publicHubContent('teams',{...data,eventName:'Đôi nam'}),/Tổng Doubles <b>6\.601<\/b>/);
 assert.equal(view.rosterRatingType('Đôi Nam – Nữ 4.6'),'mixed');
 assert.equal(view.rosterRatingType('Nội dung chính','Mixed Cup'),'mixed');
});

test('unknown, unlinked or mismatched ratings never produce a partial total',()=>{
 const first={player_name:names[0],doubles:3.5};
 for(const second of [undefined,{player_name:names[1],doubles:null},{player_name:'Other',doubles:3}]){
  const html=view.rosterCard({team,index:0,names,portraits:[first,second],controls:'Admin'});
  assert.match(html,/roster-rating">3\.500/);
  assert.match(html,/roster-rating">—/);
  assert.match(html,/Tổng Doubles <b>—/);
 }
});
