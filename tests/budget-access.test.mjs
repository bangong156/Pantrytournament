import test from 'node:test';
import assert from 'node:assert/strict';
import {budgetStorageKey} from '../organizer-access.js';

const session = id => ({user:{id}});
const guest = (id, overrides={}) => ({
  valid:true, owned_ids:[], assigned_ids:['cup'],
  account:{user_id:id,is_active:true,can_create_tournaments:false,
    expires_at:new Date(Date.now()+3600000).toISOString(),...overrides}
});
const key = (id,state=guest(id)) => budgetStorageKey(session(id),{id,role:'organizer'},state);

test('assigned organizers and creators can plan costs independently on the same browser',()=>{
  const a=key('a'), b=key('b',guest('b',{can_create_tournaments:true}));
  assert.ok(a && b);
  assert.notEqual(a,b);
  assert.equal(a,key('a',guest('a',{can_create_tournaments:true})));
  const admin=budgetStorageKey(session('admin'),{id:'admin',role:'Admin'},null);
  assert.equal(admin,'pantry-tournament-costs');
  assert.notEqual(a,admin);
});

test('guests need their own confirmed active account, including on relogin',()=>{
  for(const state of [null,guest('b'),{...guest('a'),valid:false},guest('a',{is_active:false}),
    guest('a',{expires_at:new Date(0).toISOString()}),guest('a',{expires_at:null})]){
    assert.equal(key('a',state),null);
  }
  for(const role of ['organizer','admin']){
    assert.equal(budgetStorageKey(null,{id:'a',role},guest('a')),null);
    assert.equal(budgetStorageKey(session('b'),{id:'a',role},guest('a')),null);
  }
});

test('public visitors, staff and referees keep their existing access',()=>{
  assert.equal(budgetStorageKey(null,null,null),null);
  assert.equal(budgetStorageKey(session('a'),null,guest('a')),null);
  for(const role of ['staff','referee','public','']){
    assert.equal(budgetStorageKey(session('a'),{id:'a',role},guest('a')),null);
  }
});
