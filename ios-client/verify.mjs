import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';

const root='ios/App/App';
const read=path=>readFileSync(join(root,path),'utf8');
const config=JSON.parse(read('capacitor.config.json'));
assert.equal(config.appId,'com.thepantry.tournament');
assert.ok(!config.server?.url,'The app must start from bundled assets');
for(const name of ['AppPlugin','CAPBrowserPlugin','HapticsPlugin','LocalNotificationsPlugin','SharePlugin']){
  assert.ok(config.packageClassList.includes(name),'Missing iPhone plugin '+name);
}
for(const page of ['index','athletes']){
  const html=read('public/'+page+'.html');
  assert.match(html,/<html[^>]*data-iphone/);
  assert.match(html,/viewport-fit=cover/);
  assert.doesNotMatch(html,/src="[^"]*pwa\.js"/);
  const js=[...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+\.js)"/g)];
  assert.ok(js.length>0);
  const source=js.map(([,asset])=>read('public/'+asset)).join('\n');
  for(const feature of ['ip-dock','CourtDisplay','giaipantry.com','localNotificationActionPerformed']){
    assert.ok(source.includes(feature),page+' missing '+feature);
  }
}
assert.ok(!existsSync(join(root,'public/arena-authorize.html')));
const info=read('Info.plist');
for(const key of ['NSCameraUsageDescription','NSMicrophoneUsageDescription','NSPhotoLibraryUsageDescription','UIApplicationSceneManifest']){
  assert.ok(info.includes('<key>'+key+'</key>'),key);
}
assert.match(read('Base.lproj/Main.storyboard'),/customClass="CourtViewController"/);
const icon=readFileSync(join(root,'Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'));
assert.deepEqual([icon.readUInt32BE(16),icon.readUInt32BE(20)],[1024,1024]);
assert.ok([2,3].includes(icon[25]),'Expected an RGB or indexed icon without an alpha channel');
for(let offset=8;offset+12<=icon.length;offset+=12+icon.readUInt32BE(offset)){
  assert.notEqual(icon.toString('ascii',offset+4,offset+8),'tRNS','App icon contains transparency');
}
console.log('Verified native plugins, iOS entry points, app icon and local bundle.');
