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
    await db.exec(await readFile(new URL('../supabase/migrations/20261212172745_mmp_athlete_ratings.sql', import.meta.url), 'utf8'));
    await db.exec("update public.pantry_ph_athletes set mmp_id='mmp-first', mmp_score=3.2 " + first);
    await db.exec("update public.pantry_ph_athletes set mmp_id='mmp-second', mmp_score=3 where source_rank=2");
    await db.exec('set role anon');
    assert.equal((await db.query('select * from public.pantry_ph_athletes')).rows.length, 2);
    await assert.rejects(db.exec('update public.pantry_ph_athletes set doubles_1=3'), {code: '42501'});
    await db.exec("reset role; set role authenticated; set test.admin='no'");
    assert.deepEqual((await db.query('update public.pantry_ph_athletes set doubles_1=3 returning ph_id')).rows, []);
    await db.exec("set test.admin='yes'");
    await db.exec('update public.pantry_ph_athletes set doubles_1=3.125, doubles_2=3.5, mixed_1=3.7, mixed_2=4.025 ' + first);
    await db.exec('update public.pantry_ph_athletes set doubles_2=null ' + first);
    await assert.rejects(db.exec('update public.pantry_ph_athletes set ph_doubles=4 ' + first), {code: '42501'});
    await assert.rejects(db.exec('update public.pantry_ph_athletes set mmp_score=4 ' + first), {code: '42501'});
    await assert.rejects(db.exec('update public.pantry_ph_athletes set mixed_2=11 ' + first), {code: '23514'});
    const {rows: [row]} = await db.query('select * from public.pantry_ph_athletes ' + first);
    assert.deepEqual([row.doubles_1, row.doubles_2, row.mixed_1, row.mixed_2], ['3.125', null, '3.700', '4.025']);
    assert.deepEqual([row.ph_doubles, row.ph_mixed], ['3.425', '3.200']);
    assert.deepEqual([row.pantry_doubles_reference, row.pantry_mixed_reference], ['3.313', '3.200']);
    const {rows: [second]} = await db.query('select pantry_mixed_reference from public.pantry_ph_athletes where source_rank=2');
    assert.equal(second.pantry_mixed_reference, null);
    await db.exec(`
      reset role;
      create schema storage;
      create table storage.buckets (id text, name text, public boolean, file_size_limit integer, allowed_mime_types text[]);
      create table storage.objects (bucket_id text);
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated;
      grant insert on storage.objects to authenticated;
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20261212173603_lg_and_athlete_moderation.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/20261212174041_ypp_athlete_ratings.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/20261212174606_admin_edit_athlete_gender.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/20261212175258_admin_edit_athlete_name.sql', import.meta.url), 'utf8'));
    await db.exec("set role authenticated; set test.admin='no'");
    assert.deepEqual((await db.query("update public.pantry_ph_athletes set removed_at=now() returning ph_id")).rows, []);
    assert.deepEqual((await db.query("update public.pantry_ph_athletes set directory_gender='female' returning ph_id")).rows, []);
    assert.deepEqual((await db.query("update public.pantry_ph_athletes set custom_display_name='Tên mới' returning ph_id")).rows, []);
    await assert.rejects(db.exec("insert into storage.objects values ('pantry-directory-avatars')"), {code: '42501'});
    await db.exec("set test.admin='yes'");
    await db.exec("insert into storage.objects values ('pantry-directory-avatars')");
    const {rows: [renamed]} = await db.query("update public.pantry_ph_athletes set custom_display_name='Tên mới' " + first + ' returning display_name, custom_display_name');
    assert.deepEqual(renamed, {display_name: 'Hồ sơ thử', custom_display_name: 'Tên mới'});
    await assert.rejects(db.exec("update public.pantry_ph_athletes set custom_display_name=' ' " + first), {code: '23514'});
    assert.equal((await db.query("update public.pantry_ph_athletes set directory_gender='female' " + first + ' returning directory_gender')).rows[0].directory_gender, 'female');
    await assert.rejects(db.exec("update public.pantry_ph_athletes set directory_gender='invalid' " + first), {code: '23514'});
    assert.equal((await db.query("update public.pantry_ph_athletes set directory_gender=null " + first + ' returning directory_gender')).rows[0].directory_gender, null);
    await db.exec("update public.pantry_ph_athletes set custom_avatar_url='https://example.com/avatar.jpg',removed_at=now() " + first);
    assert.equal((await db.query('select count(*)::int as total from public.pantry_ph_athletes')).rows[0].total, 2);
    await db.exec('reset role; set role anon');
    assert.equal((await db.query('select count(*)::int as total from public.pantry_ph_athletes')).rows[0].total, 1);

  } finally {
    await db.close();
  }
});
