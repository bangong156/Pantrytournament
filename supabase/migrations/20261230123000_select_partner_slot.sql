CREATE OR REPLACE FUNCTION pantry_access.pantry_review_action(p_id uuid, p_action text, p_data jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 r public.pantry_event_requests%rowtype; eid uuid; first_id uuid; replacement uuid;
 replace_first boolean; retained uuid; old_partner uuid; a uuid; b uuid; d numeric; m numeric; paid boolean; athlete uuid;
 roster_player uuid; slot smallint; pname text; orig_name text; rules jsonb; team_name text;
begin
 if public.is_admin() is not true then raise exception 'Chỉ admin chính được xử lý đơn.'; end if;
 if p_action='profile' then
   d:=(p_data->>'doubles')::numeric; m:=(p_data->>'mixed')::numeric;
   if d is null or m is null or d not between 0 and 10 or m not between 0 and 10 then raise exception 'Điểm phải từ 0 đến 10.'; end if;
   perform public.pantry_admin_review_registration('profile',p_id,true);
   update public.pantry_ph_athletes set doubles_1=d,doubles_2=d,mixed_1=m,mixed_2=m where ph_id=p_id;
   return;
 end if;
 select event_id into eid from public.pantry_event_requests where id=p_id;
 if eid is null then raise exception 'Không tìm thấy đơn.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(eid::text,0));
 select * into r from public.pantry_event_requests where id=p_id and event_id=eid for update;
 if not found or r.status not in ('pending','approved') then raise exception 'Đơn đã thay đổi. Hãy tải lại.'; end if;
 first_id:=coalesce(r.directory_id,r.legacy_id);
 if p_action='fee' then
   paid:=(p_data->>'paid')::boolean;
   update public.pantry_event_requests set registration_paid=paid where id=p_id;
   update public.teams set fee_paid=paid where id=r.roster_team_id;
   return;
 end if;
 if r.partner_directory_id is distinct from (p_data->>'previous')::uuid then raise exception 'Partner đã thay đổi, vui lòng tải lại.'; end if;
 if p_data ? 'previous_first' and first_id is distinct from (p_data->>'previous_first')::uuid then
   raise exception 'Cặp đã thay đổi, vui lòng tải lại.';
 end if;
 if p_action='approve' then
   if r.status<>'pending' then raise exception 'Đơn đã xử lý.'; end if;
   perform public.pantry_admin_review_registration('event',p_id,true);
   return;
 end if;
 if p_action is distinct from 'swap' then raise exception 'Thao tác không hợp lệ.'; end if;
 replacement:=(p_data->>'partner')::uuid;
 if replacement is null or replacement=first_id or replacement=r.partner_directory_id then raise exception 'Vui lòng chọn partner khác.'; end if;
 if r.withdrawn or not exists(select from public.tournament_events where id=eid and format='doubles') then raise exception 'Không thể đổi VĐV ở đơn này.'; end if;
 replace_first:=coalesce(p_data->>'slot','2')='1';
 if coalesce(p_data->>'slot','2') not in ('1','2') or
    (replace_first and (r.partner_directory_id is null or not (p_data ? 'previous_first') or (r.status='approved' and r.roster_team_id is null))) then
   raise exception 'Vui lòng chọn lại VĐV cần đổi.';
 end if;
 old_partner:=case when replace_first then first_id else r.partner_directory_id end;
 retained:=case when replace_first then r.partner_directory_id else first_id end;
 select * into rules from pantry_access.registration_state(eid);
 if (rules->>'locked')::boolean then raise exception 'Đã có lịch đấu hoặc giải không còn ở trạng thái nháp. Không thể đổi partner ở đơn này.'; end if;
 perform 1 from public.pantry_ph_athletes where ph_id in (first_id,r.partner_directory_id,replacement) order by ph_id for share;
 if not exists(select 1 from pantry_access.directory_cards where ph_id=replacement)
    or exists(select 1 from pantry_access.busy_players(eid,p_id) where id=replacement) then
   raise exception 'Partner không còn khả dụng trong nội dung này.'; end if;
 if r.status='approved' then
   if not exists(select 1 from public.tournament_events where id=eid and format='doubles') then raise exception 'Chỉ áp dụng cho đánh đôi.'; end if;
   -- An approved solo request can acquire its first partner through the same roster approval path.
   if r.roster_team_id is null then
     delete from public.pantry_athlete_entries where event_id=eid and athlete_id=first_id and partner_id is null;
     update public.pantry_event_requests set status='pending',partner_directory_id=replacement where id=p_id;
     perform public.pantry_admin_review_registration('event',p_id,true);
     return;
   end if;
   perform 1 from public.teams where id=r.roster_team_id and event_id=eid for update;

   select display_name into orig_name from pantry_access.directory_cards where ph_id=old_partner;
   select display_name into pname from pantry_access.directory_cards where ph_id=replacement;
   if lower(btrim(pname))=(select lower(btrim(display_name)) from pantry_access.directory_cards where ph_id=retained)
     then raise exception 'Cần phân biệt tên hai VĐV trước khi ghép cặp.'; end if;
   select tm.slot_order into strict slot from public.team_members tm
    join public.players p on p.id=tm.player_id
    left join pantry_access.athlete_roster_players l on l.player_id=p.id
    left join public.pantry_ph_athletes alias on alias.ph_id=l.athlete_id
    where tm.team_id=r.roster_team_id and tm.event_id=eid
    and (coalesce(alias.merged_into,l.athlete_id)=old_partner or
      (l.athlete_id is null and lower(btrim(normalize(p.full_name)))=lower(btrim(normalize(orig_name)))));
   perform pg_advisory_xact_lock(hashtextextended('pantry-roster-identity:'||replacement::text,0));
   select player_id into roster_player from pantry_access.athlete_roster_players where athlete_id=replacement;
   if roster_player is null then
     insert into public.players(full_name) values(pname) returning id into roster_player;
     insert into pantry_access.athlete_roster_players(athlete_id,player_id) values(replacement,roster_player);
   end if;
   if exists(select 1 from public.team_members tm join public.players p on p.id=tm.player_id
      left join pantry_access.athlete_roster_players l on l.player_id=p.id
      where tm.event_id=eid and (tm.player_id=roster_player or (l.athlete_id is null and lower(btrim(normalize(p.full_name)))=lower(btrim(normalize(pname))))))
    then raise exception 'Partner đã có tên trong đội của nội dung này.'; end if;
   if replace_first then
     update public.pantry_event_requests set directory_id=replacement,legacy_id=null where id=p_id;
   else
     update public.pantry_event_requests set partner_directory_id=replacement where id=p_id;
   end if;
   update public.team_members set player_id=roster_player where team_id=r.roster_team_id and slot_order=slot;
   select string_agg(p.full_name,' - ' order by tm.slot_order) into team_name from public.team_members tm join public.players p on p.id=tm.player_id where tm.team_id=r.roster_team_id;
   update public.teams set name=team_name where id=r.roster_team_id;
   delete from public.pantry_athlete_entries where event_id=eid
     and ((athlete_id=first_id and (partner_id is null or partner_id=r.partner_directory_id))
       or (athlete_id=r.partner_directory_id and (partner_id is null or partner_id=first_id)));
   select id into a from public.pantry_athlete_profiles where id=case when replace_first then replacement else first_id end;
   select id into b from public.pantry_athlete_profiles where id=case when replace_first then retained else replacement end;
   if coalesce(a,b) is not null then
    insert into public.pantry_athlete_entries(tournament_id,event_id,athlete_id,partner_id)
      select tournament_id,eid,coalesce(a,b),case when a is not null then b end from public.tournament_events where id=eid;
   end if;
 else
   if replace_first then
     update public.pantry_event_requests set directory_id=replacement,legacy_id=null where id=p_id;
   else
     update public.pantry_event_requests set partner_directory_id=replacement where id=p_id;
   end if;
 end if;
end $function$
;

