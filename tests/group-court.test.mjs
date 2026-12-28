import test from 'node:test';
import assert from 'node:assert/strict';
import {refereeCourtPicker} from '../match-courts.js';
import {suggestMatches} from '../smart-calling.js';

const m={stage:'group',id:'a',group_id:'g',status:'scheduled',team1_id:1,team2_id:2,default_court_number:2};
test('referee picker inherits the group court without changing the previous call',()=>{
  assert.match(refereeCourtPicker(m,3),/value="2" selected/);
  assert.equal(m.court_number,undefined);
  assert.match(refereeCourtPicker({...m,court_number:1},3),/value="1" selected/);
  assert.match(refereeCourtPicker(m,1),/Chọn sân/);
});
test('calling respects preferred courts, occupancy and clearing',()=>{
  const plan=(court,occupancy=[])=>suggestMatches({matches:[m],teams:[1,2].map(id=>({id,checked_in:true})),groups:[{id:'g',default_court_number:court}],courtCount:2,occupancy}).suggestions;
  assert.deepEqual([...plan(2).keys()],[2]);
  for(const status of ['playing','scheduled'])assert.equal(plan(2,[{status,court_number:2}]).size,0);
  assert.deepEqual([...plan(null).keys()],[1]);
});
