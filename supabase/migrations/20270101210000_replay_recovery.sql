-- The same session keeps its original score track and R2 path across retries.
-- These columns inherit the existing service-only grants and RLS.
set local lock_timeout = '3s';
alter table public.match_video_recordings
  add column if not exists failure_code text,
  add column if not exists attempt_started_at timestamptz,
  add column if not exists prior_uids text[] not null default '{}',
  add column if not exists repaired_by uuid,
  add column if not exists repair_tag text;
notify pgrst, 'reload schema';
