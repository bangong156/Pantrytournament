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
