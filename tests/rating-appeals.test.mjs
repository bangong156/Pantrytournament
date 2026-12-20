import {PGlite} from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

test('Visitors can submit once, only main admin can read appeals',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 const id='00000000-0000-4000-8000-000000000001';
 await db.exec(`create role anon; create role authenticated; create schema pantry_access;
 create function public.is_admin() returns boolean language sql stable as $$select current_setting('test.admin',true)='yes'$$;
 create table pantry_access.directory_cards(ph_id uuid,code text,display_name text,doubles numeric,mixed numeric);
 insert into pantry_access.directory_cards values ('${id}','PT-1','An',3.7,3.8);`);
 await db.exec(await readFile('supabase/migrations/20261220120000_rating_appeals.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20261220160000_hide_rating_appeals.sql','utf8'));
 const archive=()=>db.query('select public.pantry_rating_page(0,true) as items');
 const hide=(key,value)=>db.query('select public.pantry_set_rating_hidden($1,$2)',[key,value]);
 await db.exec('set role anon');
 const submit=(phone='090 000 0000',reason='Điểm đôi')=>db.query('select public.pantry_submit_rating_appeal($1,$2,$3,$4)',[id,'Bình',phone,reason]);
 const inbox=()=>db.query('select public.pantry_rating_inbox(0) as items');
 await submit();
 await submit();
 await assert.rejects(submit('123'));
 await assert.rejects(submit('0900000000',' '));
 for(const role of ['anon','authenticated']){
  await db.exec("reset role; set role "+role+"; set test.admin='no'");
  await assert.rejects(archive(),{code:'42501'});
  await assert.rejects(hide(id,true),{code:'42501'});
  await assert.rejects(inbox(),{code:'42501'});
  await assert.rejects(db.query('select * from pantry_access.rating_appeals'),{code:'42501'});
 }
 await db.exec("set test.admin='yes'");
 const {items}= (await inbox()).rows[0];
 assert.equal(items.length,1);
 assert.equal(items[0].phone,'0900000000');
 assert.equal(items[0].reporter,'Bình');
 assert.equal(items[0].athlete_id,id);
 assert.equal(items[0].mixed,3.8);
 assert.equal(items[0].reason,'Điểm đôi');
 await hide(items[0].id,true);
 assert.deepEqual((await inbox()).rows[0].items,[]);
 assert.equal((await archive()).rows[0].items[0].id,items[0].id);
 await hide(items[0].id,false);
 assert.deepEqual((await archive()).rows[0].items,[]);
 assert.deepEqual((await inbox()).rows[0].items,items);
});
