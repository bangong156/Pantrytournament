alter table public.match_video_recordings
  add column archived_at timestamptz,
  add column archive_bytes bigint check (archive_bytes > 0),
  add column archive_retry_at timestamptz not null default now(),
  add column archive_status text;
notify pgrst,'reload schema';
