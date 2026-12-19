import test from 'node:test';
import assert from 'node:assert/strict';
import {findRegistrationPartners} from '../athlete-registration.js';

test('partner search ignores Vietnamese accents, uses display name and excludes current athlete', () => {
  const rows = [
    {ph_id:'1',display_name:'Kiên Phạm'},
    {ph_id:'2',display_name:'Đặng Minh'},
    {ph_id:'3',display_name:'Nguyễn Thịnh',custom_display_name:'Đặng Thịnh'}
  ];
  assert.deepEqual(findRegistrationPartners(rows,'1','dang').map(row=>row.ph_id),['2','3']);
  assert.equal(findRegistrationPartners(rows,'1','kien').length,0);
  assert.equal(findRegistrationPartners(rows,'1','nguyen').length,0);
  assert.equal(findRegistrationPartners(rows,'1','').length,0);
});
