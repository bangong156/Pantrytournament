import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../src.js',import.meta.url),'utf8');
const draw=source.slice(source.indexOf('async function showGroups('),source.indexOf('function fairMatchOrder('));
test('Opening the draw is read-only and a real single group remains visible',async()=>{
 for(const assigned of [false,true]){
  const data={teams:[{id:'t',name:'Pair'}],groups:assigned?[{id:'g',name:'A'}]:[],group_teams:[{group_id:'g',team_id:'t'}]};
  const nodes={};
  const querySelector=id=>nodes[id]??={};
  const context={supabase:{},document:{querySelector,querySelectorAll:()=>[]},renderEpoch:1,activeEvent:{},currentTournament:{name:'Cup'},
   esc:String,readinessBadge:()=>'',
   competitionClient:()=>({from:table=>({select(){return this},eq(){return this},order(){return {data:data[table]}},in(){return {data:data[table]}}})}),
   saveGroupDistribution:()=>assert.fail('Unexpected draw')
  };
  await vm.runInNewContext(draw+";showGroups('cup')",context,{timeout:1000});
  const html=nodes['#workcontent'].innerHTML;
  assert.ok(html.includes('Pair'));
  assert.equal(html.includes('Chưa chia bảng'),!assigned);
  assert.equal(html.includes('<h2>A</h2>'),assigned);
  if(!assigned)assert.match(html,/id="lockGroups" disabled/);
 }
});
