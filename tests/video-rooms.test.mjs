import test from 'node:test';
import assert from 'node:assert/strict';
import {cameraRooms} from '../live-rooms.js';

const first={id:'a',name:'Giải A',date:'2027-01-01'};
const second={id:'b',name:'Giải B'};
const settle=()=>new Promise(resolve=>setImmediate(resolve));

function fixture(t,preferred=null) {
  t.mock.timers.enable({apis:['setTimeout']});
  const win=new EventTarget(),doc=new EventTarget(),calls=[];
  win.Option=class { constructor(text,value){this.text=text;this.value=value;} };
  doc.defaultView=win;
  const select={value:'',replaceChildren(...options){this.options=options;this.value=options[0].value;}};
  const submit={},refresh={},hint={textContent:'Camera LIVE'};
  const form={ownerDocument:doc,isConnected:true,elements:{tournament:select},
    querySelector:key=>({'[type=submit]':submit,'[data-refresh]':refresh,'[data-room-info]':hint})[key]};
  const watch=cameraRooms(form,preferred,signal=>new Promise((resolve,reject)=>{
    calls.push({signal,resolve,reject});
  }));
  watch.start();
  return {win,doc,select,submit,refresh,hint,calls,watch,tick:ms=>t.mock.timers.tick(ms)};
}

test('open before staff creates a code, then discover the new camera room without a reload',async t=>{
  const h=fixture(t);
  h.calls[0].resolve([]);await settle();
  assert.equal(h.submit.disabled,true);
  h.tick(4999);assert.equal(h.calls.length,1);
  h.tick(1);h.calls[1].resolve([first]);await settle();
  assert.equal(h.select.value,first.id);
  assert.equal(h.select.options[0].text,'Giải A · 01/01/2027');
  assert.equal(h.submit.disabled,false);
  assert.equal(h.hint.textContent,'Camera LIVE');
  h.tick(29999);assert.equal(h.calls.length,2);
  h.tick(1);h.calls[2].resolve([second,first]);await settle();
  assert.equal(h.select.value,first.id);
});

test('a tournament link never pairs with a different room, and preserves an explicit selection',async t=>{
  const h=fixture(t,second.id);
  h.calls[0].resolve([first]);await settle();
  assert.equal(h.select.value,'');assert.equal(h.submit.disabled,true);
  h.tick(5000);h.calls[1].resolve([first,second]);await settle();
  assert.equal(h.select.value,second.id);
  h.select.value=first.id;h.select.onchange();
  h.refresh.onclick();h.calls[2].resolve([second,first]);await settle();
  assert.equal(h.select.value,first.id);
  h.tick(30000);h.calls[3].resolve([second]);await settle();
  assert.equal(h.select.value,'');assert.equal(h.submit.disabled,true);
});

test('fallback after a network error, foreground refresh, and ignoring stale replies during pairing',async t=>{
  const h=fixture(t);
  h.calls[0].reject(new Error('offline'));await settle();
  assert.equal(h.submit.disabled,true);
  h.win.dispatchEvent(new Event('online'));
  h.calls[1].resolve([first]);await settle();
  h.tick(30000);h.calls[2].reject(new Error('offline'));await settle();
  assert.equal(h.select.value,first.id);assert.equal(h.submit.disabled,false);
  h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));
  h.tick(60000);assert.equal(h.calls.length,3);
  h.doc.hidden=false;h.doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(h.calls.length,4);
  h.watch.stop();
  assert.equal(h.calls[3].signal.aborted,true);
  h.calls[3].resolve([]);await settle();
  h.win.dispatchEvent(new Event('online'));h.tick(60000);
  assert.equal(h.calls.length,4);assert.equal(h.select.value,first.id);
  h.watch.start();assert.equal(h.calls.length,5);
});

test('manual retry supersedes a slow request and the bfcache restores the pairing form',async t=>{
  const h=fixture(t);
  h.refresh.onclick();
  assert.equal(h.calls[0].signal.aborted,true);
  h.calls[1].resolve([first]);await settle();
  h.calls[0].resolve([]);await settle();
  assert.equal(h.select.value,first.id);
  h.win.dispatchEvent(new Event('pagehide'));
  h.tick(60000);assert.equal(h.calls.length,2);
  h.win.dispatchEvent(Object.assign(new Event('pageshow'),{persisted:true}));
  assert.equal(h.calls.length,3);
  h.tick(12000);assert.equal(h.calls[2].signal.aborted,true);
  h.calls[2].reject(new Error('timeout'));await settle();
  h.tick(5000);assert.equal(h.calls.length,4);
});
