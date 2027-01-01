import test from 'node:test';
import assert from 'node:assert/strict';
import {bindLiveShade} from '../live-shade.js';

function fixture(t,native=true) {
  t.mock.timers.enable({apis:['setTimeout']});
  const doc = new EventTarget(), button = {}, option = {checked:true};
  const dialog = {
    ownerDocument:doc, isConnected:true, open:false,
    querySelector:() => button,
    showModal(){assert.equal(this.open,false);this.open=true},
    close(){this.open=false}
  };
  if (!native) {
    delete dialog.showModal;
    delete dialog.close;
    const attrs = new Set();
    dialog.hasAttribute = key => attrs.has(key);
    dialog.setAttribute = key => attrs.add(key);
    dialog.removeAttribute = key => attrs.delete(key);
  }
  const setLive = bindLiveShade(dialog,option);
  return {setLive, dialog, option, button, doc, tick:ms=>t.mock.timers.tick(ms)};
}

test('phones without native dialogs can show, dismiss and stop the local shade', t => {
  const {setLive,dialog,tick,button} = fixture(t,false);
  setLive(true);
  tick(29_999);
  assert.equal(dialog.hasAttribute('open'),false);
  tick(1);
  assert.equal(dialog.hasAttribute('open'),true);
  button.onclick();
  assert.equal(dialog.hasAttribute('open'),false);
  tick(30_000);
  assert.equal(dialog.hasAttribute('open'),true);
  setLive(false);
  assert.equal(dialog.hasAttribute('open'),false);
});

test('dark screen starts 30 seconds into confirmed LIVE, even with repeated heartbeats', t => {
  const {setLive,dialog,tick,button} = fixture(t);
  setLive(false);
  tick(60_000);
  assert.equal(dialog.open,false);
  for(let i=0;i<10;i++){setLive(true);tick(3000);}
  assert.equal(dialog.open,true);
  setLive(true);
  assert.equal(dialog.open,true);
  button.onclick();
  tick(29_999);
  assert.equal(dialog.open,false);
  tick(1);
  assert.equal(dialog.open,true);
  setLive(false);
  assert.equal(dialog.open,false);
});

test('stopping or losing LIVE clears stale timers and gives the next session a full 30 seconds', t => {
  const {setLive,dialog,tick} = fixture(t);
  setLive(true);
  tick(28_000);
  setLive(false);
  tick(1000);
  setLive(true);
  tick(29_999);
  assert.equal(dialog.open,false);
  tick(1);
  assert.equal(dialog.open,true);
  setLive(false);
  tick(60_000);
  assert.equal(dialog.open,false);
});

test('manual opt-out and tab visibility take precedence over the countdown', t => {
  const {setLive,dialog,tick,option,doc} = fixture(t);
  setLive(true);
  option.checked=false;
  option.onchange();
  tick(60_000);
  assert.equal(dialog.open,false);
  option.checked=true;
  option.onchange();
  tick(30_000);
  assert.equal(dialog.open,true);
  doc.hidden=true;
  doc.dispatchEvent(new Event('visibilitychange'));
  tick(60_000);
  assert.equal(dialog.open,false);
  doc.hidden=false;
  doc.dispatchEvent(new Event('visibilitychange'));
  tick(30_000);
  assert.equal(dialog.open,true);
  dialog.oncancel({preventDefault(){}});
  assert.equal(dialog.open,false);
  dialog.isConnected=false;
  tick(30_000);
  assert.equal(dialog.open,false);
});
