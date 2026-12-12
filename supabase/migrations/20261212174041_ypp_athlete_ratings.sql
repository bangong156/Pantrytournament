alter table public.pantry_ph_athletes
  add column ypp_id text unique,
  add column ypp_score numeric(6,3) check (ypp_score between 0 and 10),
  add column directory_gender text check (directory_gender in ('male','female'));
