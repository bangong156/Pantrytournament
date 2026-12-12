alter table public.pantry_ph_athletes
  add column lg_id text unique,
  add column lg_score numeric(6,3) check (lg_score between 0 and 10),
  add column custom_avatar_url text check (custom_avatar_url like 'https://%'),
  add column removed_at timestamptz;

grant update (custom_avatar_url, removed_at) on public.pantry_ph_athletes to authenticated;

alter policy pantry_ph_athletes_public_read on public.pantry_ph_athletes
  using (removed_at is null);

create policy pantry_ph_athletes_admin_read on public.pantry_ph_athletes
  for select to authenticated using ((select public.is_admin()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pantry-directory-avatars','pantry-directory-avatars',true,3145728,array['image/jpeg','image/png','image/webp']);

create policy pantry_directory_avatar_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'pantry-directory-avatars' and (select public.is_admin()));
