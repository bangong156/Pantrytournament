create function pantry_camera.ko_start(p_code text,p_event uuid,p_match uuid,p_revision bigint,p_version bigint,p_court integer,p_previous integer,p_target integer,p_two boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if p_target is null or p_target not between 1 and 999 or p_two is null or p_court is null or p_court<1 then raise exception 'Kiểm tra sân và đích điểm.';end if;
 result:=pantry_camera.knockout_step(p_code,p_event,p_match,p_revision,p_version,p_court,p_previous,null,null);
 update public.matches set score_target=p_target,win_by_two=p_two where id=p_match and event_id=p_event;
 return result||jsonb_build_object('score_target',p_target,'win_by_two',p_two);
end $$;
create function public.pantry_ko_start(p_code text,p_event uuid,p_match uuid,p_revision bigint,p_version bigint,p_court integer,p_previous integer,p_target integer,p_two boolean)
returns jsonb language sql set search_path='' as $$
 select pantry_camera.ko_start($1,$2,$3,$4,$5,$6,$7,$8,$9)
$$;
create function pantry_camera.ko_camera(p_code text,p_event uuid,p_match uuid,p_court integer)
returns text language plpgsql security definer set search_path='' as $$
declare m public.matches; d public.match_video_devices;
begin
 perform public.pantry_knockout_referee_state(p_code,p_event,p_match);
 select * into strict m from public.matches where id=p_match and event_id=p_event;
 if m.status='completed' then return 'ended';end if;
 if m.status='playing' then
   p_court:=m.court_number;
   if exists(select from public.match_video_sessions s where s.match_id=m.id and s.status='live' and s.lease_expires_at>now() and s.hard_expires_at>now()) then return 'live';end if;
 end if;
 if p_court is null then return 'choose';end if;
 if exists(select from public.matches x where x.tournament_id=m.tournament_id and x.id<>m.id and x.court_number=p_court and x.status='playing') then return 'busy';end if;
 select * into d from public.match_video_devices where tournament_id=m.tournament_id and court_number=p_court and expires_at>now() order by last_seen_at desc nulls last limit 1;
 if not found then return 'missing';end if;
 if d.last_seen_at is null or d.last_seen_at<=now()-interval '25 seconds' then return 'offline';end if;
 if d.armed is not true then return 'disarmed';end if;
 if m.status='scheduled' then return 'ready';end if;
 if exists(select from public.match_video_auto_target v where v.device_id=d.id and v.id=m.id and v.paused) then return 'paused';end if;
 return 'waiting';
end $$;
create function public.pantry_ko_camera(p_code text,p_event uuid,p_match uuid,p_court integer)
returns text language sql set search_path='' as $$select pantry_camera.ko_camera($1,$2,$3,$4)$$;
revoke all on function pantry_camera.ko_start from public;
grant execute on function pantry_camera.ko_start to anon,authenticated;
revoke all on function public.pantry_ko_start from public;
grant execute on function public.pantry_ko_start to anon,authenticated;
revoke all on function pantry_camera.ko_camera from public;
grant execute on function pantry_camera.ko_camera to anon,authenticated;
revoke all on function public.pantry_ko_camera from public;
grant execute on function public.pantry_ko_camera to anon,authenticated;
