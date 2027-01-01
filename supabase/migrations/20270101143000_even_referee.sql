create function pantry_access.even_group_match(m public.matches) returns boolean language sql immutable set search_path='' as $$
 select m.stage='group' and case when m.scheduled_order>0 then mod(m.scheduled_order,2)=0 else coalesce(m.match_code ~ '[02468]$',false) end
$$;
revoke all on function pantry_access.even_group_match(public.matches) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION pantry_access.check_match_scope(token uuid, mid uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if exists(select from public.referee_sessions s where s.id=token and s.is_secondary and not exists(
 select from public.matches m where m.id=mid and m.group_id=s.group_id and m.event_id=s.event_id and pantry_access.even_group_match(m)))
 then raise exception 'Trọng tài phụ chỉ bắt trận số chẵn.' using errcode='42501'; end if;
 if token is not null and exists(select from public.referee_sessions s where s.id=token
  and s.single_match_id is not null and s.single_match_id is distinct from mid)
 then raise exception 'Mã này chỉ dùng cho trận đã chọn.' using errcode='42501'; end if;
end $function$
;
CREATE OR REPLACE FUNCTION public._ownership_original_referee_live_state(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_session public.referee_sessions%rowtype; v_match_id uuid;
begin
  select s.* into v_session from public.referee_sessions s
  join public.referee_access_codes c on c.id = s.access_code_id
    and c.tournament_id = s.tournament_id and c.group_id = s.group_id and c.event_id = s.event_id
  where s.id = p_session_token and s.active and s.expires_at > now()
    and c.active and (c.expires_at is null or c.expires_at > now());
  if v_session.id is null then raise exception 'Referee access expired or revoked'; end if;
  select m.id into v_match_id from public.matches m
  where m.status = 'playing' and m.tournament_id = v_session.tournament_id and m.event_id = v_session.event_id
    and m.group_id = v_session.group_id
    and m.stage = 'group' and public._referee_event_live_allowed(m.event_id) and (not v_session.is_secondary or pantry_access.even_group_match(m)) and (v_session.single_match_id is null or m.id=v_session.single_match_id) order by exists(select 1 from public.referee_match_controllers k where k.match_id=m.id and k.referee_session_id=p_session_token) desc limit 1;
  if v_match_id is null then return null; end if;
  return public._referee_live_snapshot(v_match_id);
end;
$function$
;
CREATE OR REPLACE FUNCTION public._referee_group_playing_capacity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare max_playing integer;
begin
  if new.status is distinct from 'playing' or new.stage is distinct from 'group'
    or new.group_id is null then return new; end if;
  if tg_op='UPDATE' then
    if old.status='playing' and old.stage='group'
      and old.tournament_id=new.tournament_id and old.event_id=new.event_id
      and old.group_id=new.group_id then return new; end if;
  end if;
  -- Same transaction lock/key already used by referee_live_start.
  perform pg_advisory_xact_lock(hashtextextended(new.group_id::text,71513));
  select case when c.secondary_enabled or exists(select from pantry_access.match_passes k where k.access_id=c.id) then 2 else 1 end into max_playing
    from public.referee_access_codes c where c.tournament_id=new.tournament_id
      and c.event_id=new.event_id and c.group_id=new.group_id;
  if (select count(*) from public.matches m where m.tournament_id=new.tournament_id
    and m.event_id=new.event_id and m.group_id=new.group_id
    and m.status='playing' and m.stage='group' and m.id<>new.id)>=coalesce(max_playing,1) then
    raise exception 'Bảng đã đạt giới hạn % trận đang đánh.',coalesce(max_playing,1);
  end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public._ownership_original_referee_live_start(p_session_token uuid, p_match_id uuid, p_score_target integer, p_win_by_two boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_session public.referee_sessions%rowtype;
  v_match public.matches%rowtype;
  v_group_name text;
begin
  if p_score_target is null or p_score_target < 1 or p_score_target > 999 or p_win_by_two is null then
    raise exception 'Đích điểm phải là số nguyên từ 1 đến 999.';
  end if;
  select s.* into v_session from public.referee_sessions s
  join public.referee_access_codes c on c.id = s.access_code_id
    and c.tournament_id = s.tournament_id and c.group_id = s.group_id and c.event_id = s.event_id
  where s.id = p_session_token and s.active and s.expires_at > now()
    and c.active and (c.expires_at is null or c.expires_at > now());
  if v_session.id is null then raise exception 'Referee access expired or revoked'; end if;
  -- Serialize starts in the group, including starts from different devices.
  perform pg_advisory_xact_lock(hashtextextended(v_session.group_id::text, 71513));
  if not exists (
    select 1 from public.referee_sessions s
    join public.referee_access_codes c on c.id = s.access_code_id
      and c.tournament_id = s.tournament_id and c.group_id = s.group_id and c.event_id = s.event_id
    where s.id = v_session.id and s.active and s.expires_at > now()
      and c.active and (c.expires_at is null or c.expires_at > now())
  ) then raise exception 'Referee access expired or revoked'; end if;
  if (select count(*) from public.matches m
      where m.tournament_id=v_session.tournament_id and m.event_id=v_session.event_id
        and m.group_id=v_session.group_id and m.stage='group'
        and m.status='playing' and m.id<>p_match_id)>=coalesce((
      select case when c.secondary_enabled or exists(select from pantry_access.match_passes k where k.access_id=c.id) then 2 else 1 end
        from public.referee_access_codes c where c.id=v_session.access_code_id),1) then
    raise exception 'Bảng đã đạt giới hạn trận đang đánh.';
  end if;
  select m.* into v_match from public.matches m
  where m.id = p_match_id and m.tournament_id = v_session.tournament_id and m.event_id = v_session.event_id
    and m.group_id = v_session.group_id and m.stage = 'group'
  for update;
  if v_match.id is null then raise exception 'You do not have permission for this match'; end if;
  if not public._referee_event_live_allowed(v_match.event_id) then
    raise exception 'Scorekeeper is only for Doubles and MLP Mini';
  end if;
  if v_match.status = 'completed' then raise exception 'This match is already completed'; end if;
  if v_match.status = 'playing' then
    return public._referee_live_snapshot(v_match.id);
  end if;
  if v_match.status = 'scheduled' then
    if coalesce(v_match.team1_score,0) < 0 or coalesce(v_match.team2_score,0) < 0 then
      raise exception 'Existing score cannot be negative';
    end if;
    update public.matches set status = 'playing', started_at = now(),
      team1_score = coalesce(team1_score,0), team2_score = coalesce(team2_score,0),
      score_target = p_score_target, win_by_two = p_win_by_two,
      winner_id = null, completed_at = null, score_version = score_version + 1
    where id = v_match.id;
  else
    raise exception 'This match cannot be started';
  end if;
  select g.name into v_group_name from public.groups g where g.id = v_session.group_id;
  insert into public.referee_score_logs
    (referee_session_id, tournament_id, group_id, group_name, match_id, match_code,
     referee_name, action, old_team1_score, old_team2_score,
     new_team1_score, new_team2_score)
  values (v_session.id, v_session.tournament_id, v_session.group_id, v_group_name,
          v_match.id, v_match.match_code, v_session.referee_name, 'live_start',
          v_match.team1_score, v_match.team2_score,
          coalesce(v_match.team1_score,0), coalesce(v_match.team2_score,0));
  update public.referee_sessions set last_used_at = now() where id = v_session.id;
  return public._referee_live_snapshot(v_match.id);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.referee_desk(p_token uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select jsonb_build_object('match_id',s.single_match_id,'secondary',s.is_secondary,'even_matches',case when s.is_secondary then
 (select coalesce(jsonb_agg(m.id),'[]'::jsonb) from public.matches m where m.group_id=s.group_id and m.event_id=s.event_id and pantry_access.even_group_match(m)) end,
 'max_playing',case when exists(select from public.referee_access_codes c where c.id=s.access_code_id and c.secondary_enabled) or exists(
 select from pantry_access.match_passes k where k.access_id=s.access_code_id) then 2 else 1 end)
 from public.get_referee_session(p_token) v join public.referee_sessions s on s.id=v.session_token
$function$
;
CREATE OR REPLACE FUNCTION public.referee_secondary_context(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
  select jsonb_build_object('group_id',s.group_id,'is_secondary',s.is_secondary,
    'max_playing',case when c.secondary_enabled then 2 else 1 end,
    'enabled',case when s.is_secondary then false else c.secondary_enabled end,
    'code',case when not s.is_secondary and s.single_match_id is null and c.secondary_enabled then c.secondary_code else null end)
  into result
  from public.get_referee_session(p_session_token) valid
  join public.referee_sessions s on s.id=valid.session_token
  join public.referee_access_codes c on c.id=s.access_code_id
    and c.tournament_id=s.tournament_id and c.event_id=s.event_id and c.group_id=s.group_id;
  if result is null then raise exception 'Referee access expired or revoked'; end if;
  return result;
end $function$
;
CREATE OR REPLACE FUNCTION public.set_referee_code(p_tournament_id uuid, p_group_id uuid, p_code text, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare v_id uuid;
begin
  if auth.uid() is null or not pantry_access.can_operate(p_tournament_id) then
    raise exception 'Staff permission required';
  end if;
  if p_code is null or trim(p_code) !~ '^[0-9]{4}$' then
    raise exception 'New primary referee code must contain exactly 4 numeric digits';
  end if;
  p_expires_at := least(p_expires_at, now() + interval '5 hours');
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'Referee code expiry must be in the future';
  end if;
  if not exists (select 1 from public.groups g
                 where g.id = p_group_id and g.tournament_id = p_tournament_id) then
    raise exception 'Group does not belong to this tournament';
  end if;
  insert into public.referee_access_codes
    (tournament_id, group_id, code_hash, readable_code, active, expires_at, created_by,
     updated_at, failed_attempts, locked_until)
  values
    (p_tournament_id, p_group_id, crypt(trim(p_code), gen_salt('bf')), trim(p_code),
     true, p_expires_at, auth.uid(), now(), 0, null)
  on conflict (tournament_id, group_id) do update set
    secondary_enabled=false, secondary_code=null, secondary_code_hash=null, code_hash = excluded.code_hash, readable_code = excluded.readable_code, active = true,
    expires_at = excluded.expires_at, created_by = auth.uid(),
    updated_at = now(), failed_attempts = 0, locked_until = null
  returning id into v_id;
  update public.referee_sessions set active = false
  where tournament_id = p_tournament_id and group_id = p_group_id;
  return v_id;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.manage_secondary_referee_code(p_tournament_id uuid, p_group_id uuid, p_action text, p_session_token uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare eid uuid; assignment public.referee_access_codes%rowtype;
  candidate text; random_bytes bytea; random_value integer; attempts integer:=0;
begin
  eid := public._secondary_referee_authorize(p_tournament_id,p_group_id,p_session_token);
  if p_action is null or p_action not in ('activate','regenerate','disable') then
    raise exception 'Invalid secondary referee action';
  end if;
  -- Serialize code generation and claims across this tournament. The 5-digit
  -- namespace is tournament-scoped, independent of the existing LIVE locks.
  perform pg_advisory_xact_lock(hashtextextended(p_tournament_id::text,73521));
  -- Serialize enabled-state changes with starts using the existing group lock.
  perform pg_advisory_xact_lock(hashtextextended(p_group_id::text,71513));
  select c.* into assignment from public.referee_access_codes c
    where c.tournament_id=p_tournament_id and c.group_id=p_group_id and c.event_id=eid
    for update;
  -- Recheck session validity after acquiring the lock (primary may be revoked).
  perform public._secondary_referee_authorize(p_tournament_id,p_group_id,p_session_token);
  if assignment.id is null or not assignment.active
    or assignment.expires_at is null or assignment.expires_at <= now() then raise exception 'An active primary referee code is required'; end if;
  if p_action in ('disable','regenerate') then
    perform public.referee_logout(s.id) from public.referee_sessions s where s.access_code_id=assignment.id and s.is_secondary and s.active;
  end if;
  if p_action='disable' then
    -- Never stop/delete a match to reduce the limit. Finish one before switching OFF.
    if (select count(*) from public.matches m where m.tournament_id=p_tournament_id
      and m.event_id=eid and m.group_id=p_group_id and m.stage='group' and m.status='playing')>1 then
      raise exception 'Hãy kết thúc một trận trước khi tắt trọng tài phụ.';
    end if;
    update public.referee_access_codes set secondary_enabled=false where id=assignment.id;
    return jsonb_build_object('enabled',false,'code',null);
  end if;
  if p_action='activate' and assignment.secondary_enabled then
    return jsonb_build_object('enabled',true,'code',assignment.secondary_code);
  end if;
  loop
    attempts := attempts+1;
    if attempts>1000 then raise exception 'Could not allocate a distinct secondary code'; end if;
    random_bytes := extensions.gen_random_bytes(3);
    random_value := get_byte(random_bytes,0)*65536+get_byte(random_bytes,1)*256+get_byte(random_bytes,2);
    -- Rejection sampling gives an unbiased cryptographically random 10000..99999.
    if random_value>=16740000 then continue; end if;
    candidate := (10000+random_value%90000)::text;
    if candidate=assignment.secondary_code then continue; end if;
    if extensions.crypt(candidate,assignment.code_hash)=assignment.code_hash then continue; end if;
    if not exists(select 1 from public.referee_access_codes c
      where c.tournament_id=p_tournament_id and c.secondary_code=candidate) then exit; end if;
  end loop;
  update public.referee_access_codes set secondary_code=candidate,
    secondary_code_hash=extensions.crypt(candidate,extensions.gen_salt('bf')),
    secondary_enabled=true,secondary_failed_attempts=0,secondary_locked_until=null
    where id=assignment.id;
  return jsonb_build_object('enabled',true,'code',candidate);
end $function$
;
CREATE OR REPLACE FUNCTION pantry_camera.start_group(p_session_token uuid, p_match_id uuid, p_score_target integer, p_win_by_two boolean, p_court integer, p_previous integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare gid uuid; current_court integer; current_status text;
begin perform pantry_access.check_match_scope(p_session_token,p_match_id);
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
      join public.referee_sessions r on r.id=p_session_token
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
end $function$
;
grant execute on function public.admin_event_secondary_referee_codes(uuid),public.manage_secondary_referee_code(uuid,uuid,text,uuid) to authenticated;
grant execute on function public.claim_secondary_referee_access(uuid,text,text) to anon,authenticated;

CREATE OR REPLACE FUNCTION public._secondary_referee_authorize(p_tournament_id uuid, p_group_id uuid, p_session_token uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare eid uuid;
begin
  select g.event_id into eid from public.groups g
    where g.id=p_group_id and g.tournament_id=p_tournament_id;
  if eid is null then raise exception 'Group does not belong to this tournament'; end if;
  if p_session_token is not null then
    if not exists (
      select 1 from public.get_referee_session(p_session_token) valid
      join public.referee_sessions s on s.id=valid.session_token
      where valid.tournament_id=p_tournament_id and valid.group_id=p_group_id
        and s.event_id=eid and not s.is_secondary and s.single_match_id is null
    ) then raise exception 'Primary referee permission required' using errcode='42501'; end if;
  elsif auth.uid() is null or not exists (
    select 1 from public.profiles p where p.id=auth.uid() and lower(p.role::text)='admin'
  ) then raise exception 'Admin permission required' using errcode='42501';
  end if;
  return eid;
end $function$
;
CREATE OR REPLACE FUNCTION public._claim_secondary_referee_access(p_tournament_id uuid, p_code text)
 RETURNS TABLE(session_token uuid, tournament_id uuid, group_id uuid, group_name text, referee_name text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare assignment public.referee_access_codes%rowtype;
  claimed public.referee_sessions%rowtype; group_label text;
begin
  if p_code is null or trim(p_code) !~ '^[0-9]{5}$' then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tournament_id::text,73521));
  -- Limit tournament-wide code guessing separately from PRIMARY-code counters.
  -- No anonymous code/group enumeration is exposed. A bad guess records a failure
  -- for enabled secondary assignments only; primary access is never locked.
  if exists(select 1 from public.referee_access_codes c where c.tournament_id=p_tournament_id
    and c.secondary_enabled and c.active and c.expires_at>now()
    and c.secondary_locked_until>now()) then return; end if;
  select c.* into assignment from public.referee_access_codes c
    join public.groups g on g.id=c.group_id and g.tournament_id=c.tournament_id and g.event_id=c.event_id
    where c.tournament_id=p_tournament_id and c.secondary_enabled and c.active
      and c.expires_at>now() and c.secondary_code=trim(p_code)
    for update of c;
  if assignment.id is null or
    extensions.crypt(trim(p_code),assignment.secondary_code_hash)<>assignment.secondary_code_hash then
    update public.referee_access_codes c set
      secondary_failed_attempts=case when c.secondary_locked_until<=now() then 1 else c.secondary_failed_attempts+1 end,
      secondary_locked_until=case when (case when c.secondary_locked_until<=now() then 1 else c.secondary_failed_attempts+1 end)>=10
        then now()+interval '5 minutes' else null end
    where c.tournament_id=p_tournament_id and c.secondary_enabled and c.active
      and c.expires_at>now();
    return;
  end if;
  select g.name into group_label from public.groups g
    where g.id=assignment.group_id and g.tournament_id=assignment.tournament_id and g.event_id=assignment.event_id;
  update public.referee_access_codes set secondary_failed_attempts=0,secondary_locked_until=null
    where id=assignment.id;
  insert into public.referee_sessions(access_code_id,tournament_id,event_id,group_id,referee_name,is_secondary)
    values(assignment.id,assignment.tournament_id,assignment.event_id,assignment.group_id,'Trọng tài phụ',true)
    returning * into claimed;
  return query select claimed.id,claimed.tournament_id,claimed.group_id,
    group_label,claimed.referee_name,claimed.expires_at;
end $function$
;

