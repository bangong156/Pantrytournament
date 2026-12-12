import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('PH profiles have one row per provider ID and only admins can edit independent Pantry ratings', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create function public.is_admin() returns boolean language sql stable as $$
        select current_setting('test.admin', true) = 'yes'
      $$;
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20261212171301_ph_athlete_ratings.sql', import.meta.url), 'utf8'));
    await db.exec(`
      insert into public.pantry_ph_athletes (ph_id, display_name, source_rank, ph_doubles, ph_mixed)
      values ('10000000-0000-4000-8000-000000000001','Hồ sơ thử',1,3.425,3.200),
             ('10000000-0000-4000-8000-000000000002','Hồ sơ thử',2,2.500,null);
    `);
    const first = "where source_rank=1";
    await assert.rejects(db.exec("insert into public.pantry_ph_athletes (ph_id, display_name, source_rank) values ('10000000-0000-4000-8000-000000000001','Trùng mã',3)"), {code: '23505'});
    await db.exec('set role anon');
    assert.equal((await db.query('select * from public.pantry_ph_athletes')).rows.length, 2);
    await assert.rejects(db.exec('update public.pantry_ph_athletes set doubles_1=3'), {code: '42501'});
    await db.exec("reset role; set role authenticated; set test.admin='no'");
    assert.deepEqual((await db.query('update public.pantry_ph_athletes set doubles_1=3 returning ph_id')).rows, []);
    await db.exec("set test.admin='yes'");
    await db.exec('update public.pantry_ph_athletes set doubles_1=3.125, doubles_2=3.5, mixed_1=3.7, mixed_2=4.025 ' + first);
    await db.exec('update public.pantry_ph_athletes set doubles_2=null ' + first);
    await assert.rejects(db.exec('update public.pantry_ph_athletes set ph_doubles=4 ' + first), {code: '42501'});
    await assert.rejects(db.exec('update public.pantry_ph_athletes set mixed_2=11 ' + first), {code: '23514'});
    const {rows: [row]} = await db.query('select * from public.pantry_ph_athletes ' + first);
    assert.deepEqual([row.doubles_1, row.doubles_2, row.mixed_1, row.mixed_2], ['3.125', null, '3.700', '4.025']);
    assert.deepEqual([row.ph_doubles, row.ph_mixed], ['3.425', '3.200']);
  } finally {
    await db.close();
  }
});
