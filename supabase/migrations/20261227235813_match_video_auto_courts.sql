-- Keep the association on the actual paired phone, never on its reusable slot.
alter table public.match_video_devices
  add column court_number integer,
  add column bound_by uuid,
  add column bound_at timestamptz,
  add constraint video_court_binding check (
    (court_number is null and bound_by is null and bound_at is null)
    or (court_number is not null and court_number>0 and bound_by is not null and bound_at is not null));
create unique index match_video_one_phone_per_court on public.match_video_devices(tournament_id,court_number)
  where court_number is not null;
alter table public.match_video_sessions
  add column auto_court integer,
  add column auto_started_at timestamptz,
  add column manual_stop boolean not null default false,
  add constraint video_auto_origin check (auto_court is null or (auto_court>0 and device_id is not null));
create index match_video_manual_stops on public.match_video_sessions(device_id,match_id,created_at) where manual_stop;
grant select (court_count) on public.tournaments to service_role;
grant select (started_at) on public.matches to service_role;

-- Bind/rebind under the same lock used by the insert guard and unpair RPC.
create function public.match_video_bind_court(p_id uuid,p_tournament uuid,p_court integer,p_user uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.match_video_devices where id=p_id and tournament_id=p_tournament
    and expires_at>now() for update;
  if not found or p_user is null then return false; end if;
  if exists(select 1 from public.match_video_sessions where device_id=p_id and status<>'ended') then return false; end if;
  if p_court is not null and not exists(select 1 from public.tournaments where id=p_tournament
      and p_court between 1 and court_count) then return false; end if;
  update public.match_video_devices set court_number=p_court,
    bound_by=case when p_court is not null then p_user end,
    bound_at=case when p_court is not null then clock_timestamp() end
  where id=p_id;
  return true;
end $$;
revoke all on function public.match_video_bind_court(uuid,uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.match_video_bind_court(uuid,uuid,integer,uuid) to service_role;

-- matches_playing_court_unique gives at most one game across all events.
-- A deliberate stop suppresses this start only. Saving the binding again resumes it.
create view public.match_video_auto_target with (security_invoker=true) as
select d.id device_id,d.bound_by,m.id,m.event_id,m.tournament_id,m.match_code,m.status,m.court_number,
       m.started_at,m.team1_id,m.team2_id,
       exists(select 1 from public.match_video_sessions s where s.device_id=d.id and s.match_id=m.id
         and s.auto_started_at is not distinct from m.started_at and s.manual_stop and s.created_at>=d.bound_at) paused
from public.match_video_devices d
join public.matches m on m.tournament_id=d.tournament_id and m.court_number=d.court_number and m.status='playing'
where d.armed and d.expires_at>now() and d.last_seen_at>now()-interval '25 seconds'
  and m.team1_id<>m.team2_id and m.event_id is not null
  and not exists(select 1 from public.match_video_sessions s where s.match_id=m.id and s.status<>'ended'
    and s.cleanup_after>now() and s.hard_expires_at>now());
revoke all on public.match_video_auto_target from public,anon,authenticated;
grant select on public.match_video_auto_target to service_role;

create or replace function public.match_video_check_device() returns trigger
language plpgsql security invoker set search_path='' as $$
declare pinned integer;
begin
  if new.device_id is null then return new; end if;
  select court_number into pinned from public.match_video_devices
    where id=new.device_id and tournament_id=new.tournament_id and armed
      and expires_at>now() and last_seen_at>now()-interval '25 seconds' for update;
  if not found or pinned is distinct from new.auto_court then
    raise exception 'Camera unavailable' using errcode='P0001';
  end if;
  if pinned is not null and not exists(select 1 from public.match_video_auto_target v
    where v.device_id=new.device_id and v.id=new.match_id and v.event_id=new.event_id
      and v.bound_by=new.created_by and not v.paused
      and v.started_at is not distinct from new.auto_started_at) then
    raise exception 'Camera assignment changed' using errcode='P0001';
  end if;
  return new;
end $$;

-- Restrict discovery immediately if an operator cancels, resets or moves a game.
create or replace view public.match_video_listing with (security_invoker=true) as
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
  and (m.status<>'completed' or m.completed_at is null or m.completed_at>now()-interval '5 seconds')
  and (s.auto_court is null or (m.status in ('playing','completed') and s.auto_court=m.court_number
    and s.auto_started_at is not distinct from m.started_at));

create schema if not exists pantry_camera;
revoke all on schema pantry_camera from public,anon,authenticated;
grant usage on schema pantry_camera to anon,authenticated,service_role;

-- A fresh recording has an independent clock and scoreboard, including when a
-- match resumes midway. No names/tokens of referees are copied into replays.
create table public.match_video_score_tracks (
  session_id uuid primary key references public.match_video_sessions(id) on delete cascade,
  started_at timestamptz not null,
  match_code text,
  court_number integer,
  team_a text,
  team_b text,
  frames jsonb not null
);
alter table public.match_video_score_tracks enable row level security;
revoke all on public.match_video_score_tracks from public,anon,authenticated;
grant select,insert on public.match_video_score_tracks to service_role;
create policy video_tracks_read on public.match_video_score_tracks for select to service_role using(true);
create policy video_tracks_insert on public.match_video_score_tracks for insert to service_role with check(true);

-- First acknowledged media heartbeat is the same event that starts MediaRecorder.
create function pantry_camera.begin_track() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  insert into public.match_video_score_tracks(session_id,started_at,match_code,court_number,team_a,team_b,frames)
    select new.id,clock_timestamp(),m.match_code,m.court_number,a.name,b.name,
      jsonb_build_array(jsonb_build_array(0,coalesce(m.team1_score,0),coalesce(m.team2_score,0),m.status='completed'))
    from public.matches m
    left join public.teams a on a.id=m.team1_id and a.event_id=m.event_id and a.tournament_id=m.tournament_id
    left join public.teams b on b.id=m.team2_id and b.event_id=m.event_id and b.tournament_id=m.tournament_id
    where m.id=new.match_id and m.event_id=new.event_id and m.tournament_id=new.tournament_id
    on conflict (session_id) do nothing;
  return new;
end $$;
revoke all on function pantry_camera.begin_track() from public,anon,authenticated;
grant execute on function pantry_camera.begin_track() to service_role;
create trigger match_video_begin_track after update of status on public.match_video_sessions
  for each row when (new.recording and new.status='live' and old.status='connecting')
  execute function pantry_camera.begin_track();

-- Capture every committed score (including corrections between heartbeats).
-- The only privileged write is a trigger confined to the matching live session.
create function pantry_camera.capture_point() returns trigger
language plpgsql security definer set search_path='' as $$
declare at_time timestamptz:=clock_timestamp();
begin
  update public.match_video_score_tracks t set frames=t.frames || jsonb_build_array(
    jsonb_build_array(greatest(0,floor(extract(epoch from at_time-t.started_at)*1000)::bigint),
      coalesce(new.team1_score,0),coalesce(new.team2_score,0),new.status='completed'))
  from public.match_video_sessions s
  where s.id=t.session_id and s.match_id=new.id and s.tournament_id=new.tournament_id and s.event_id=new.event_id
    and s.status='live' and s.recording and s.lease_expires_at>at_time and s.hard_expires_at>at_time
    and (s.auto_court is null or (s.auto_court=new.court_number and s.auto_started_at is not distinct from new.started_at))
    and new.status in ('playing','completed');
  return new;
exception when others then
  -- A recording failure must never roll back a referee's score.
  raise warning 'Replay point not saved (%)',sqlstate;
  return new;
end $$;
revoke all on function pantry_camera.capture_point() from public,anon,authenticated;
create trigger match_video_capture_point after update of team1_score,team2_score,status on public.matches
  for each row when (old.team1_score is distinct from new.team1_score or old.team2_score is distinct from new.team2_score
    or old.status is distinct from new.status)
  execute function pantry_camera.capture_point();

-- Referee court selection and existing ownership/start checks commit atomically.
-- Anonymous scorekeepers authenticate by the existing scoped session, not an auth user.
create function pantry_camera.start_group(p_session_token uuid,p_match_id uuid,p_score_target integer,
  p_win_by_two boolean,p_court integer,p_previous integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid; current_court integer; current_status text;
begin
  select s.group_id into gid from public.get_referee_session(p_session_token) s;
  if gid is null then raise exception 'Referee access expired or revoked' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(gid::text,71513));
  select m.court_number,m.status into current_court,current_status
    from public.matches m join public.get_referee_session(p_session_token) s
      on s.tournament_id=m.tournament_id and s.group_id=m.group_id
    join public.referee_sessions r on r.id=s.session_token and r.event_id=m.event_id
    where m.id=p_match_id and m.stage='group' for update of m;
  if not found then raise exception 'You do not have permission for this match' using errcode='42501'; end if;
  if current_status<>'scheduled' or current_court is distinct from p_previous or (current_court is not null and p_court is null) then
    raise exception 'Trận hoặc sân đã thay đổi. Vui lòng tải lại.' using errcode='PT409';
  end if;
  if current_court is distinct from p_court then
    update public.matches set court_number=p_court where id=p_match_id;
  end if;
  if p_score_target is null and p_win_by_two is null then
    -- Basic MLP is scored per game rather than one rally at a time.
    if not exists(
      select 1 from public.matches m
      join public.tournament_events e on e.id=m.event_id and e.tournament_id=m.tournament_id
      join public.mlp_configs c on c.event_id=m.event_id
      join public.referee_sessions r on r.id=p_session_token and not r.is_secondary
      where m.id=p_match_id and m.team1_id<>m.team2_id and e.format='mlp'
        and c.style='basic' and c.members_per_team<>3
        and (select count(*) from public.mlp_slots x where x.event_id=e.id)<>3
    ) then raise exception 'Không thể bắt đầu trận MLP này.' using errcode='42501'; end if;
    perform public._referee_match_controller(p_session_token,p_match_id,true);
    update public.matches set status='playing',started_at=clock_timestamp(),completed_at=null,
      team1_score=coalesce(team1_score,0),team2_score=coalesce(team2_score,0),score_version=score_version+1
      where id=p_match_id;
    return jsonb_build_object('match_id',p_match_id,'status','playing','court_number',p_court);
  end if;
  return public.referee_live_start(p_session_token,p_match_id,p_score_target,p_win_by_two);
end $$;
create function public.referee_start_on_court(p_session_token uuid,p_match_id uuid,p_score_target integer,
  p_win_by_two boolean,p_court integer,p_previous integer)
returns jsonb language sql security invoker set search_path='' as $$
  select pantry_camera.start_group($1,$2,$3,$4,$5,$6)
$$;
revoke all on function pantry_camera.start_group(uuid,uuid,integer,boolean,integer,integer),
  public.referee_start_on_court(uuid,uuid,integer,boolean,integer,integer) from public;
grant execute on function pantry_camera.start_group(uuid,uuid,integer,boolean,integer,integer),
  public.referee_start_on_court(uuid,uuid,integer,boolean,integer,integer) to anon,authenticated;

-- The legacy game routine sets incomplete ties to scheduled. Keep an explicitly
-- started match playing in that same transaction, including at 2-2.
create function pantry_camera.save_live_game(p_session_token uuid,p_match_id uuid,p_game_order integer,
  p_game_type text,p_team1_score integer,p_team2_score integer)
returns void language plpgsql security definer set search_path='' as $$
declare gid uuid;
begin
  select s.group_id into gid from public.get_referee_session(p_session_token) s;
  if gid is null then raise exception 'Referee access expired or revoked' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(gid::text,71513));
  perform public._referee_match_controller(p_session_token,p_match_id,false);
  if not exists(select 1 from public.matches where id=p_match_id and status='playing') then
    raise exception 'Trận đã thay đổi. Vui lòng mở lại.' using errcode='PT409';
  end if;
  perform public.referee_submit_mlp_game(p_session_token,p_match_id,p_game_order,p_game_type,p_team1_score,p_team2_score);
  update public.matches set status='playing' where id=p_match_id and status='scheduled';
end $$;
create function public.referee_live_mlp_game(p_session_token uuid,p_match_id uuid,p_game_order integer,
  p_game_type text,p_team1_score integer,p_team2_score integer)
returns void language sql security invoker set search_path='' as $$
  select pantry_camera.save_live_game($1,$2,$3,$4,$5,$6)
$$;
revoke all on function pantry_camera.save_live_game(uuid,uuid,integer,text,integer,integer),
  public.referee_live_mlp_game(uuid,uuid,integer,text,integer,integer) from public;
grant execute on function pantry_camera.save_live_game(uuid,uuid,integer,text,integer,integer),
  public.referee_live_mlp_game(uuid,uuid,integer,text,integer,integer) to anon,authenticated;

-- Knockout used to keep points in the browser until the final whistle.
-- Reuse the existing PIN, supported formats, revision and graph guards.
create function pantry_camera.knockout_step(p_code text,p_event uuid,p_match uuid,p_revision bigint,p_version bigint,
  p_court integer,p_previous integer,p_team integer,p_delta integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.matches%rowtype; snap jsonb;
begin
  perform public.pantry_knockout_referee_state(p_code,p_event,p_match);
  perform pantry_knockout.lock_event(p_event);
  perform pantry_knockout.require_supported_scoring(p_event);
  snap:=public.pantry_knockout_referee_state(p_code,p_event,p_match);
  select * into m from public.matches where id=p_match and event_id=p_event and stage<>'group' for update;
  if not found or (snap->>'revision')::bigint is distinct from p_revision
    or m.score_version is distinct from p_version or m.court_number is distinct from p_previous then
    raise exception 'Trận hoặc sân đã thay đổi. Vui lòng mở lại.' using errcode='PT409';
  end if;
  if m.team1_id is null or m.team2_id is null or m.team1_id=m.team2_id then raise exception 'Chưa đủ hai đội.'; end if;
  if p_team is null and p_delta is null and m.status='scheduled' then
    if m.court_number is not null and p_court is null then raise exception 'Hãy chọn sân.'; end if;
    if p_court is distinct from m.court_number then
      update public.matches set court_number=p_court where id=p_match;
    end if;
    update public.matches set status='playing',started_at=clock_timestamp(),completed_at=null,
      team1_score=coalesce(team1_score,0),team2_score=coalesce(team2_score,0),score_version=score_version+1
      where id=p_match returning * into m;
  elsif m.status='playing' and p_team in (1,2) and p_delta in (-1,1) then
    update public.matches set team1_score=coalesce(team1_score,0)+case when p_team=1 then p_delta else 0 end,
      team2_score=coalesce(team2_score,0)+case when p_team=2 then p_delta else 0 end,score_version=score_version+1
      where id=p_match returning * into m;
    if least(m.team1_score,m.team2_score)<0 then raise exception 'Điểm không được âm.'; end if;
  else raise exception 'Không thể thao tác trên trận này.' using errcode='PT409';
  end if;
  return jsonb_build_object('status',m.status,'court_number',m.court_number,'score_version',m.score_version,
    'team1_score',m.team1_score,'team2_score',m.team2_score);
end $$;
create function public.pantry_knockout_referee_live(p_code text,p_event uuid,p_match uuid,p_revision bigint,p_version bigint,
  p_court integer,p_previous integer,p_team integer,p_delta integer)
returns jsonb language sql security invoker set search_path='' as $$
  select pantry_camera.knockout_step($1,$2,$3,$4,$5,$6,$7,$8,$9)
$$;
revoke all on function pantry_camera.knockout_step(text,uuid,uuid,bigint,bigint,integer,integer,integer,integer),
  public.pantry_knockout_referee_live(text,uuid,uuid,bigint,bigint,integer,integer,integer,integer) from public;
grant execute on function pantry_camera.knockout_step(text,uuid,uuid,bigint,bigint,integer,integer,integer,integer),
  public.pantry_knockout_referee_live(text,uuid,uuid,bigint,bigint,integer,integer,integer,integer) to anon,authenticated;
notify pgrst,'reload schema';
