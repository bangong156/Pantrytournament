create table public.pantry_ph_athletes (
  ph_id uuid primary key,
  display_name text not null check (length(btrim(display_name)) > 0),
  avatar_url text check (avatar_url like 'https://%'),
  source_rank integer not null check (source_rank > 0),
  ph_doubles numeric(6,3) check (ph_doubles between 0 and 10),
  ph_mixed numeric(6,3) check (ph_mixed between 0 and 10),
  doubles_1 numeric(6,3) check (doubles_1 between 0 and 10),
  doubles_2 numeric(6,3) check (doubles_2 between 0 and 10),
  mixed_1 numeric(6,3) check (mixed_1 between 0 and 10),
  mixed_2 numeric(6,3) check (mixed_2 between 0 and 10),
  imported_at timestamptz not null default now()
);

create index pantry_ph_athletes_order on public.pantry_ph_athletes(source_rank, ph_id);

alter table public.pantry_ph_athletes enable row level security;
revoke all on public.pantry_ph_athletes from public, anon, authenticated;
grant select on public.pantry_ph_athletes to anon, authenticated;
grant update (doubles_1, doubles_2, mixed_1, mixed_2) on public.pantry_ph_athletes to authenticated;

create policy pantry_ph_athletes_public_read on public.pantry_ph_athletes
  for select to anon, authenticated using (true);
create policy pantry_ph_athletes_admin_rating_update on public.pantry_ph_athletes
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
