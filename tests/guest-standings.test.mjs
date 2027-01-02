import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cupView} from '../guest-cup.js';

const group={id:'g',name:'B'};
const rows=[
 {id:'one',name:'An - Bình',w:3,l:1,diff:-4},
 {id:'two',name:'Chi - Duy',w:3,l:1,diff:13},
 {id:'three',name:'Đội <A>',w:1,l:3,diff:-9}
];
function render(profiles,played=true){
 const c={
  t:{name:'Cup'},bracket:[],groups:[group],standings:[{group,rows}],
  matches:[{group_id:'g',status:played?'completed':'scheduled',court_number:2}],
  members:{one:['An','Bình'],two:['Chi','Duy']},portraits:new Map([['one',profiles]])
 };
 return cupView({c,tab:'matches',tabs:[],events:[],event:{id:'event'},fixtures:[]});
}

test('standings keep the supplied order, team links and both matching portraits',()=>{
 const html=render([{player_name:'An',avatar_url:'https://test/a.jpg'},{player_name:'Bình',avatar_url:'https://test/b.jpg'}]);
 assert.match(html,/1\/1 trận · Sân 2/);
 assert.match(html,/data-rank="1" data-public-team="one".*a\.jpg.*b\.jpg.*data-rank="2" data-public-team="two".*\+13.*data-rank="3" data-public-team="three"/s);
 assert.equal(html.match(/<img /g).length,2);
 assert.ok(html.includes('Đội &#60;A&#62;'));
});

test('missing, stale or unsafe portraits fall back independently, without guessing by name',()=>{
 const html=render([{player_name:'Bình',avatar_url:'https://test/stale.jpg'},{player_name:'Bình',avatar_url:'javascript:bad'}]);
 assert.doesNotMatch(html,/<img |stale\.jpg|javascript:/);
 assert.match(html,/roster-portrait">A<\/span><span class="roster-portrait">B</);
 const secondOnly=render([null,{player_name:'Bình',avatar_url:'https://test/b.jpg'}]);
 assert.match(secondOnly,/roster-portrait">A<\/span><span class="roster-portrait">B<img src="https:\/\/test\/b\.jpg"/);
});

test('unplayed groups have no first or second place highlight',()=>{
 const html=render([],false);
 assert.doesNotMatch(html,/data-rank="[12]"/);
 assert.equal(html.match(/data-rank="–"/g).length,3);
});
