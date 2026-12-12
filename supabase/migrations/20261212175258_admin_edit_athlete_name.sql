alter table public.pantry_ph_athletes
  add column custom_display_name text check (length(btrim(custom_display_name)) between 1 and 160);

grant update (custom_display_name) on public.pantry_ph_athletes to authenticated;
