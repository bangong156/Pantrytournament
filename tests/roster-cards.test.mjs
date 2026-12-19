import { pairRatingType } from '../pair-rating.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../src.js',import.meta.url),'utf8');
const view=vm.createContext({pairRatingType,esc:String,teamPosterUrl:()=>null});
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

function pair(genders){
 return names.map((player_name,i)=>({player_name,directory_gender:genders[i],mixed:i?'3.125':'3.200',doubles:i?3.2:3.4}));
}
for(const [first,second,expected] of [
 ['male','female','Mixed'],['female','male','Mixed'],['male','male','Doubles'],['female','female','Doubles']
]){
 test(`${first} + ${second} uses ${expected} on both cards regardless of event name`,()=>{
  const portraits=pair([first,second]);
  const eventName=expected==='Mixed'?'Đôi nam':'Hỗn Hợp 6.5';
  const data={t:{format:'doubles',name:eventName},eventName,teams:[team],members:{a:names},portraits:new Map([['a',portraits]])};
  const guest=view.publicHubContent('teams',data);
  const admin=view.rosterCard({team,index:0,format:'doubles',names,portraits,controls:'Admin',eventName});
  for(const html of [guest,admin]){
   const scores=expected==='Mixed'?['3.200','3.125','6.325']:['3.400','3.200','6.600'];
   assert.ok(html.includes(`Tổng ${expected} <b>${scores[2]}</b>`));
   for(const value of scores.slice(0,2))assert.ok(html.includes(`roster-rating">${value}</span>`));
  }
 });
}

test('missing or mismatched profiles do not guess a column from the tournament',()=>{
 const first=pair(['male','female'])[0];
 for(const second of [undefined,{player_name:names[1],directory_gender:null,doubles:3.5},{player_name:'Other',directory_gender:'female',mixed:3}]){
  const html=view.rosterCard({team,index:0,names,portraits:[first,second],eventName:'Mixed Cup'});
  assert.match(html,/Tổng điểm <b>—/);
  assert.equal((html.match(/roster-rating">—/g)||[]).length,2);
 }
});

test('missing individual score never falls back to the other column or adds a partial total',()=>{
 const portraits=pair(['female','male']);
 portraits[1].mixed=null;
 const html=view.rosterCard({team,index:0,names,portraits,controls:'Admin'});
 assert.match(html,/roster-rating">3\.200/);
 assert.match(html,/roster-rating">—/);
 assert.match(html,/Tổng Mixed <b>—/);
});
