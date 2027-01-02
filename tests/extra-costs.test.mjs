import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseExtraAmount, readExtraCosts} from '../public/extra-costs.js';

test('extra expenses accept whole đồng amounts and grouped thousands', () => {
  for (const entry of ['1250000', '1.250.000', '1,250,000', ' 1 250 000 ', '1\u00a0250\u00a0000']) {
    assert.equal(parseExtraAmount(entry), 1250000);
  }
  assert.equal(parseExtraAmount('0'), 0);
  for (const entry of ['', '   ', '0.5', '5,5', '1.000,00', '-2000', '1e6', 'NaN', '9007199254740992']) {
    assert.equal(parseExtraAmount(entry), null);
  }
});

test('stored expenses preserve individual rows and exclude bad data', () => {
  const entries = [{name:'Ảnh',amount:500000}, {name:'Ảnh',amount:200000}];
  for (const raw of [null, 'not json', '{}']) assert.deepEqual(readExtraCosts(raw), []);
  const mixed = [...entries, null, {name:' ',amount:2}, {name:'Bóng',amount:-1}, {name:1,amount:0}, {name:'a',amount:2.5}];
  assert.deepEqual(readExtraCosts(JSON.stringify(mixed)), entries);
});

test('the calculator charges extras once for the tournament and subtracts them from the prize budget', () => {
  const page = readFileSync(new URL('../public/chi-phi.html', import.meta.url), 'utf8');
  const inputs = {fee:450000,pairs:20,events:2,refereeCount:5,refereeRate:70000,courtCost:1500000,medalsCost:1000000,foodCost:500000};
  const extras = {total:0};
  const context = {extras, value:key=>inputs[key], el:key=>({valueAsNumber:key==='eventHours'?5:inputs[key]})};
  const calculate = vm.runInNewContext(page.slice(page.indexOf('function budget()'),page.indexOf('function render()'))+';budget', context);
  const original = calculate();
  assert.equal(original.cost,9000000);
  extras.total = 1750000;
  const result = calculate();
  assert.equal(result.revenue,original.revenue);
  assert.equal(result.cost,10750000);
  assert.equal(result.balance,25250000);
  extras.total = 0;
  assert.equal(calculate().balance,original.balance);
});
