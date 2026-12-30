import test from 'node:test';
import assert from 'node:assert/strict';
import {scorePair,options} from '../registration-tools.js';

const high={ph_id:'a',directory_gender:'male',doubles:3.1,mixed:3.25};
const low={ph_id:'b',directory_gender:'male',doubles:2.6,mixed:2.4};
const rules={ceiling:5.7,allowance:0.1,mixedAllowance:0.2};

test('0.500 switches only the higher Doubles athlete, in either order',()=>{
 for(const [a,b] of [[high,low],[low,high]]){
  const s=scorePair(a,b,rules);
  assert.equal(s.total,5.85);
  assert.equal(s.a,a===high?3.25:2.6);
  assert.equal(s.flag,'over');
  assert.equal(options([b],a,'',rules,new Set()).length,0);
 }
 assert.equal(scorePair({...high,directory_gender:'female',doubles:3.2},{...low,directory_gender:'female'}).total,5.85);
});
test('0.499 stays Doubles, mixed pairs keep both Mixed ratings',()=>{
 assert.equal(scorePair({...high,doubles:3.099},low).total,5.699);
 assert.equal(scorePair(high,{...low,directory_gender:'female'}).total,5.65);
 assert.equal(scorePair({...high,mixed:null},low).total,null);
 assert.equal(scorePair({...high,doubles:null},low).total,null);
 assert.equal(scorePair({...high,directory_gender:null},low).total,null);
});
