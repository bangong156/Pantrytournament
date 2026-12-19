import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const html=read('athletes.html'), source=read('athletes.js');
const fields=vm.runInNewContext(source.slice(source.indexOf('function profileFields('),source.indexOf("$('registerForm').onsubmit"))+'\nprofileFields');
const form=(rating,phone='0901 234 567')=>{
 const values={full_name:'VĐV thử',nickname:'',gender:'Nữ',phone,self_rating:rating};
 return {elements:{namedItem:key=>({value:values[key]})}};
};

test('registration and admin editing only ask for self rating and contact phone',()=>{
 for(const id of ['registerForm','adminAthleteEdit']){
  const body=html.split('<form id="'+id+'"')[1].split('</form>')[0];
  assert.doesNotMatch(body,/pvna|other_system|other_rating|hệ thống khác/i);
  for(const name of ['phone','self_rating']) assert.match(body,new RegExp('name="'+name+'"[^>]*required'));
  assert.doesNotMatch(body,/name="nickname"[^>]*required/);
 }
 assert.doesNotMatch(source,/pvna-phone-search|no_pvna/);
});

test('self rating accepts local decimals and does not include external scores',()=>{
 for(const input of ['3,250','3.250']){
  const profile=fields(form(input));
  assert.equal(profile.self_rating,'3.250');
  assert.equal(profile.nickname,'');
  assert.equal(profile.pvna_phone,'0901234567');
  assert.deepEqual(Object.keys(profile).sort(),['full_name','gender','nickname','pvna_phone','self_rating']);
 }
 for(const input of ['', '  ', 'abc', '-1', '10.001']) assert.throws(()=>fields(form(input)),/Điểm tự chấm/);
 assert.throws(()=>fields(form('3.2','')),/số điện thoại/);
});
