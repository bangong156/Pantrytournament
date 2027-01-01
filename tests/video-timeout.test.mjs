import test from 'node:test';
import assert from 'node:assert/strict';
import {withVideoTimeout} from '../video-timeout.js';
import {uploadRecording} from '../video-recorder.js';

test('the deadline aborts a pending video request and reports a readable timeout', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  let signal;
  const pending = withVideoTimeout(25000, s => new Promise((resolve,reject) => {
    signal = s;
    s.addEventListener('abort', () => reject(new Error('aborted')));
  }));
  t.mock.timers.tick(24999);
  assert.equal(signal.aborted,false);
  t.mock.timers.tick(1);
  assert.equal(signal.aborted,true);
  await assert.rejects(pending, /Kết nối quá chậm/);
});

test('clears deadlines on success and preserves pairing errors and status codes', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  let good,bad;
  const error = Object.assign(new Error('Mã không đúng'),{status:403});
  assert.equal(await withVideoTimeout(5, async s => {good=s;return 'ok'}),'ok');
  await assert.rejects(withVideoTimeout(5, async s => {bad=s;throw error}), e => e === error);
  t.mock.timers.tick(10);
  assert.equal(good.aborted,false);
  assert.equal(bad.aborted,false);
});

test('replay upload can resume and finish without AbortSignal.timeout', async t => {
  const original = Object.getOwnPropertyDescriptor(AbortSignal,'timeout');
  if (original) {
    Object.defineProperty(AbortSignal,'timeout',{value:undefined,configurable:true});
    t.after(() => Object.defineProperty(AbortSignal,'timeout',original));
  }
  const methods=[], progress=[];
  const request=async (url,{method,signal,body}) => {
    methods.push(method);
    assert.equal(signal.aborted,false);
    if (method==='PATCH') assert.equal(await body.text(),'st');
    return {ok:true,headers:{get:()=>method==='HEAD'?'2':'4'}};
  };
  await uploadRecording('https://example.invalid/',new Blob(['test']),n=>progress.push(n),request,async()=>{});
  assert.deepEqual(methods,['HEAD','PATCH']);
  assert.deepEqual(progress,[100]);
});
