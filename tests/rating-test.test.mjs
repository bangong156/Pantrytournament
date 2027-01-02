import test from 'node:test';
import assert from 'node:assert/strict';
import {scales, proposedScore, findPlayers, playerLabel} from '../rating-test.js';

const friend={display_name:'Đỗ Hà',nickname:'Gạo',code:'PT-0101',doubles:'3.225',mixed:'2.865'};

test('the self slider depends on gender and is used when there is no known athlete',()=>{
  assert.deepEqual([scales.Nam.min,scales.Nam.max],[2.5,5]);
  assert.deepEqual([scales['Nữ'].min,scales['Nữ'].max],[2,4]);
  for (const n of [2,2.5,2.9,4,5]) assert.equal(proposedScore(n,null),n);
});

test('each comparison starts from Doubles, preserving three decimals and ignoring self score',()=>{
  for (const [dir,large,expected] of [[0,false,3.225],[1,false,3.325],[1,true,3.625],[-1,false,3.125],[-1,true,2.825]]) {
    assert.equal(proposedScore(4.9,friend,dir,large),expected);
  }
  assert.equal(proposedScore(2.5,{doubles:2.5},-1,true),2.1);
});

test('Mixed is only a fallback and an athlete without a rating cannot become a reference',()=>{
  for (const doubles of [null,undefined,'',0,'invalid']) {
    assert.equal(proposedScore(3,{...friend,doubles},-1,false),2.765);
  }
  assert.equal(proposedScore(3,{}),null);
  assert.deepEqual(findPlayers([{...friend,doubles:null,mixed:null}],'do'),[]);
});

test('search by Vietnamese name, nickname or code, with no rating in the choice markup',()=>{
  const rows=[{...friend,display_name:'Đỗ Hà An',code:'PT-0999',nickname:null},friend];
  assert.deepEqual(findPlayers(rows,' '),[]);
  for (const q of ['do  ha','Đỗ Hà','gao','pt-0101']) assert.equal(findPlayers(rows,q)[0],friend);
  const html=playerLabel({...friend,nickname:'<a>',avatar_url:'javascript:alert(1)'});
  assert.ok(html.includes('Đỗ Hà') && html.includes('PT-0101'));
  assert.doesNotMatch(html,/3\.225|2\.865|doubles|mixed|<a>|javascript:/i);
});
