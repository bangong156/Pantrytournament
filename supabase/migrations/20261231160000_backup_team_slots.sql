alter table public.teams add column backup_revision integer not null default 0;

-- A pre-approved replacement occupies an existing slot, even after the draw.
-- Ordinary applications still go through both registration checks.
drop trigger check_registration on public.pantry_event_requests;
create trigger check_registration before insert on public.pantry_event_requests
 for each row when (new.status <> 'approved' or new.roster_team_id is null or not public.is_admin())
 execute function pantry_access.check_registration();
drop trigger require_pair_contact on public.pantry_event_requests;
create trigger require_pair_contact before insert on public.pantry_event_requests
 for each row when (new.partner_directory_id is not null and
 (new.status <> 'approved' or new.roster_team_id is null or not public.is_admin()))
 execute function pantry_access.require_pair_contact();

create function public.pantry_backup_team(p_team uuid,p_event uuid,p_revision integer,p_name text,p_first uuid,p_second uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
 t public.teams%rowtype;
 athlete uuid; player uuid; pname text; a uuid; b uuid;
 team_label text:='BACKUP'; pos integer:=0;
begin
 if public.is_admin() is not true then raise exception 'Chỉ admin chính được thay đội.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_event::text,0));
 select * into t from public.teams where id=p_team and event_id=p_event for update;
 if not found or t.backup_revision is distinct from p_revision or t.name is distinct from p_name
 then raise exception 'Đội đã thay đổi. Hãy tải lại danh sách.'; end if;
 if not exists(select from public.tournament_events where id=p_event and format='doubles')
 or (p_first is null) <> (p_second is null) or p_first=p_second or (p_first is not null and p_revision=0)
 then raise exception 'Cần chọn hai VĐV khác nhau cho suất BACKUP.'; end if;
 perform 1 from public.matches where p_team in (team1_id,team2_id) order by id for update;
 if exists(select from public.matches where p_team in (team1_id,team2_id)
   and (status is distinct from 'scheduled' or started_at is not null or completed_at is not null
   or winner_id is not null or team1_score is not null or team2_score is not null))
 then raise exception 'Đội đã thi đấu, không thể thay BACKUP.'; end if;

 -- entry_state_changed archives the old request and releases the athletes.
 update public.pantry_event_requests set roster_team_id=null where roster_team_id=p_team;
 delete from public.team_members where team_id=p_team;
 if p_first is not null then
   if exists(select from pantry_access.busy_players(p_event,null) where id in (p_first,p_second))
   then raise exception 'VĐV đã có đơn hoặc đội ở nội dung này.'; end if;
   perform pg_advisory_xact_lock(hashtextextended('pantry-roster-identity:'||least(p_first,p_second)::text,0));
   perform pg_advisory_xact_lock(hashtextextended('pantry-roster-identity:'||greatest(p_first,p_second)::text,0));
   foreach athlete in array array[p_first,p_second] loop
     pos:=pos+1;
     select display_name into pname from pantry_access.directory_cards where ph_id=athlete;
     if pname is null then raise exception 'Không tìm thấy hồ sơ VĐV.'; end if;
     select player_id into player from pantry_access.athlete_roster_players where athlete_id=athlete;
     if player is null then
       insert into public.players(full_name) values(pname) returning id into player;
       insert into pantry_access.athlete_roster_players(athlete_id,player_id) values(athlete,player);
     end if;
     if exists(select from public.team_members m join public.players p on p.id=m.player_id
       left join pantry_access.athlete_roster_players l on l.player_id=p.id
       where m.event_id=p_event and (m.player_id=player or
        (l.athlete_id is null and lower(btrim(normalize(p.full_name)))=lower(btrim(normalize(pname))))))
     then raise exception 'VĐV đã có tên trong đội khác.'; end if;
     insert into public.team_members(team_id,event_id,slot_order,player_id) values(p_team,p_event,pos,player);
   end loop;
   select string_agg(p.full_name,' - ' order by m.slot_order) into team_label
    from public.team_members m join public.players p on p.id=m.player_id where m.team_id=p_team;
   insert into public.pantry_event_requests(event_id,directory_id,partner_directory_id,roster_team_id,
    contact,status,reviewed_by,reviewed_at,registration_paid,approval_rating)
    values(p_event,p_first,p_second,p_team,pantry_access.pair_phone(p_first,p_second),'approved',auth.uid(),now(),
     t.fee_paid,pantry_access.pair_snapshot(p_first,p_second,p_event));
   select id into a from public.pantry_athlete_profiles where id=p_first;
   select id into b from public.pantry_athlete_profiles where id=p_second;
   if coalesce(a,b) is not null then
     insert into public.pantry_athlete_entries(tournament_id,event_id,athlete_id,partner_id)
     values(t.tournament_id,p_event,coalesce(a,b),case when a is not null then b end);
   end if;
 end if;
 update public.teams set name=team_label,backup_revision=backup_revision+1,
   checked_in=false,checked_in_at=null,poster_path=null where id=p_team;
end $$;
revoke all on function public.pantry_backup_team(uuid,uuid,integer,text,uuid,uuid) from public,anon;
grant execute on function public.pantry_backup_team(uuid,uuid,integer,text,uuid,uuid) to authenticated;
