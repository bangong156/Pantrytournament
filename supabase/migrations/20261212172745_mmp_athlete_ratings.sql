alter table public.pantry_ph_athletes
  add column mmp_id text unique,
  add column mmp_score numeric(6,3) check (mmp_score between 0 and 10),
  add column pantry_doubles_reference numeric(6,3)
    generated always as ((ph_doubles + mmp_score) / 2) stored,
  add column pantry_mixed_reference numeric(6,3)
    generated always as ((ph_mixed + mmp_score) / 2) stored;
