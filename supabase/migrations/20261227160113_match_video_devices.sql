-- Separate from tournament scoring. Only the server can pair cameras and issue uploads.
create table public.match_video_rooms (
  tournament_id uuid primary key references public.tournaments(id) on delete cascade,
  code_hash text not null check (length(code_hash)=64),
  code_ciphertext text not null,
  expires_at timestamptz not null
);
create table public.match_video_devices (
  id uuid primary key,
  tournament_id uuid not null references public.match_video_rooms(tournament_id) on delete cascade,
  slot smallint not null check (slot between 1 and 10),
  token_hash text not null check (length(token_hash)=64),
  armed boolean not null default false,
  recording boolean not null default false,
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique (tournament_id,slot)
);
-- Soft associations preserve provider cleanup and replay history after a camera leaves.
alter table public.match_video_sessions add column device_id uuid,
  add column recording boolean not null default false;
create unique index match_video_one_active_device on public.match_video_sessions(device_id)
  where device_id is not null and status <> 'ended';
create index match_video_active_tournament on public.match_video_sessions(tournament_id) where status <> 'ended';

-- Serialize publishing with removal. A stale dashboard may never bind a replacement phone.
create function public.match_video_check_device() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.device_id is not null then
    perform 1 from public.match_video_devices
    where id=new.device_id and tournament_id=new.tournament_id and armed
      and expires_at>now() and last_seen_at>now()-interval '25 seconds' for update;
    if not found then raise exception 'Camera unavailable' using errcode='P0001'; end if;
  end if;
  return new;
end $$;
create trigger match_video_check_device before insert on public.match_video_sessions
  for each row when (new.device_id is not null) execute function public.match_video_check_device();

create function public.match_video_unpair(p_id uuid,p_tournament uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.match_video_devices where id=p_id and tournament_id=p_tournament for update;
  if not found then return true; end if;
  if exists(select 1 from public.match_video_sessions where device_id=p_id and status<>'ended') then
    return false;
  end if;
  delete from public.match_video_devices where id=p_id and tournament_id=p_tournament;
  return true;
end $$;

create table public.match_video_recordings (
  session_id uuid primary key references public.match_video_sessions(id),
  tournament_id uuid not null,
  event_id uuid not null,
  match_id uuid not null,
  status text not null default 'reserved' check (status in ('reserved','uploading','ready','failed')),
  uid text unique check (uid ~ '^[0-9a-f]{32}$'),
  upload_ciphertext text,
  player_origin text,
  bytes bigint not null check (bytes>0),
  created_at timestamptz not null default now(),
  next_check_at timestamptz not null default now()
);
create index match_video_recordings_scope on public.match_video_recordings(event_id,tournament_id,match_id);
alter table public.match_video_rooms enable row level security;
alter table public.match_video_devices enable row level security;
alter table public.match_video_recordings enable row level security;
create policy video_rooms_server on public.match_video_rooms for all to service_role using (true) with check (true);
create policy video_devices_server on public.match_video_devices for all to service_role using (true) with check (true);
create policy video_recordings_server on public.match_video_recordings for all to service_role using (true) with check (true);
revoke all on public.match_video_rooms, public.match_video_devices, public.match_video_recordings from public,anon,authenticated;
grant select,insert,update,delete on public.match_video_rooms, public.match_video_devices, public.match_video_recordings to service_role;
revoke all on function public.match_video_check_device(),public.match_video_unpair(uuid,uuid) from public,anon,authenticated;
grant execute on function public.match_video_check_device(),public.match_video_unpair(uuid,uuid) to service_role;

-- The production service role has column-level competition grants only.
grant select (id,tournament_id,event_id,match_code,status,team1_id,team2_id,team1_score,team2_score,court_number,scheduled_order,completed_at)
  on public.matches to service_role;
grant select (id,tournament_id,event_id,name) on public.teams to service_role;
grant select (id,tournament_id,name) on public.tournament_events to service_role;
grant select (id,name,start_date) on public.tournaments to service_role;

-- Revalidate all candidate sessions, team names, and scopes in a single snapshot.
-- No invitation, upload link, credentials, or recording data are in the view.
create view public.match_video_listing with (security_invoker=true) as
select s.id,s.match_id,s.event_id,s.tournament_id,s.input_uid,s.playback_url,s.status,s.lease_expires_at,s.hard_expires_at,
       m.status as match_status,m.completed_at,m.court_number,m.match_code,t.name as tournament_name,e.name as event_name,
       coalesce(a.name,'TBD') as team_a,coalesce(b.name,'TBD') as team_b
from public.match_video_sessions s
join public.matches m on m.id=s.match_id and m.event_id=s.event_id and m.tournament_id=s.tournament_id
join public.tournaments t on t.id=s.tournament_id
join public.tournament_events e on e.id=s.event_id and e.tournament_id=s.tournament_id
left join public.teams a on a.id=m.team1_id and a.event_id=s.event_id and a.tournament_id=s.tournament_id
left join public.teams b on b.id=m.team2_id and b.event_id=s.event_id and b.tournament_id=s.tournament_id
where s.status='live' and s.lease_expires_at>now() and s.hard_expires_at>now()
  and (m.status<>'completed' or m.completed_at is null or m.completed_at>now()-interval '5 seconds');
revoke all on public.match_video_listing from public,anon,authenticated;
grant select on public.match_video_listing to service_role;
notify pgrst,'reload schema';
