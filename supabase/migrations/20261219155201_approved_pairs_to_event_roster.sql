-- Link approval to the actual doubles roster (one team per approved pair).
alter table public.pantry_event_requests
  add column roster_team_id uuid unique references public.teams(id) on delete set null;

CREATE OR REPLACE FUNCTION public.pantry_admin_review_registration(p_kind text, p_id uuid, p_approve boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare profile jsonb; entry public.pantry_event_requests%rowtype; tid uuid; legacy uuid; partner_legacy uuid;
  event_format text; event_status text; tournament_status text; event_started boolean;
  first_name text; second_name text; first_key text; second_key text; roster_name text;
  roster_team uuid; existing_teams uuid[]; candidate_players uuid[]; roster_player uuid; roster_players uuid[] := array[]::uuid[];
  next_status text:=case when p_approve then 'approved' else 'rejected' end;
begin
  if auth.uid() is null or public.is_admin() is not true then
    raise exception 'Chỉ admin được duyệt đơn.' using errcode='42501';
  end if;
  if p_approve is null then raise exception 'Chọn duyệt hoặc từ chối.'; end if;
  if p_kind='profile' then
    select submitted_profile into profile from public.pantry_profile_requests where id=p_id and status='pending' for update;
    if not found then raise exception 'Hồ sơ đã được xử lý.'; end if;
    if p_approve then
      insert into public.pantry_athlete_profiles(id,full_name,nickname,pvna_phone,pvna_rating,other_system,other_rating,self_rating,portrait_url,gender)
      values(p_id,profile->>'full_name',profile->>'nickname',profile->>'pvna_phone',
        nullif(profile->>'pvna_rating','')::numeric,profile->>'other_system',nullif(profile->>'other_rating','')::numeric,
        nullif(profile->>'self_rating','')::numeric,profile->>'portrait_url',profile->>'gender');
      insert into public.pantry_ph_athletes(ph_id,display_name,avatar_url,source_rank,directory_gender)
      values(p_id,profile->>'full_name',profile->>'portrait_url',
        (select coalesce(max(source_rank),0)+1 from public.pantry_ph_athletes),
        case profile->>'gender' when 'Nam' then 'male' when 'Nữ' then 'female' end);
    end if;
    update public.pantry_profile_requests set status=next_status,reviewed_at=now(),reviewed_by=auth.uid() where id=p_id;
  elsif p_kind='event' then
    select * into entry from public.pantry_event_requests where id=p_id and status='pending' for update;
    if not found then raise exception 'Đơn đã được xử lý.'; end if;
    if p_approve then
      perform pg_advisory_xact_lock(hashtextextended(entry.event_id::text, 0));
      select e.tournament_id,e.format,e.status,t.status,e.is_started into tid,event_format,event_status,tournament_status,event_started
        from public.tournament_events e join public.tournaments t on t.id=e.tournament_id where e.id=entry.event_id for update of e;
      if not found then raise exception 'Không tìm thấy nội dung giải.'; end if;
      if entry.directory_id is not null and not exists(select 1 from public.pantry_ph_athletes where ph_id=entry.directory_id and removed_at is null) then
        raise exception 'Hồ sơ VĐV đã bị ẩn khỏi bảng.';
      end if;
      if entry.partner_directory_id is not null and not exists(select 1 from public.pantry_ph_athletes where ph_id=entry.partner_directory_id and removed_at is null) then
        raise exception 'Hồ sơ partner đã bị ẩn khỏi bảng.';
      end if;
      if exists(select 1 from public.pantry_athlete_entries e where e.event_id=entry.event_id
        and (e.athlete_id in (coalesce(entry.directory_id,entry.legacy_id),entry.partner_directory_id)
          or e.partner_id in (coalesce(entry.directory_id,entry.legacy_id),entry.partner_directory_id))) then
        raise exception 'VĐV hoặc partner đã có đăng ký nội dung này.';
      end if;
      -- Transfer a complete pair into the actual event roster, atomically with approval.
      if entry.partner_directory_id is not null and event_format='doubles' then
        select btrim(coalesce(d.custom_display_name,d.display_name,p.full_name))
          into first_name
        from (select coalesce(entry.directory_id,entry.legacy_id) as id) chosen
        left join public.pantry_ph_athletes d on d.ph_id=chosen.id and d.removed_at is null
        left join public.pantry_athlete_profiles p on p.id=chosen.id;
        select btrim(coalesce(custom_display_name,display_name)) into second_name
          from public.pantry_ph_athletes where ph_id=entry.partner_directory_id and removed_at is null;
        if nullif(first_name,'') is null or nullif(second_name,'') is null then
          raise exception 'Không tìm thấy tên đầy đủ của cả hai VĐV.';
        end if;
        first_key:=lower(btrim(normalize(first_name)));
        second_key:=lower(btrim(normalize(second_name)));
        if first_key=second_key then
          raise exception 'Hai VĐV trùng tên; cần phân biệt tên trên bảng điểm trước khi duyệt.';
        end if;

        -- If the pair was already imported manually, link to it rather than duplicating it.
        select array_agg(distinct tm.team_id) into existing_teams
          from public.team_members tm join public.players p on p.id=tm.player_id
          where tm.event_id=entry.event_id
            and lower(btrim(normalize(p.full_name))) in (first_key,second_key);
        if coalesce(cardinality(existing_teams),0)>0 then
          if cardinality(existing_teams)<>1 then
            raise exception 'Một trong hai VĐV đã thuộc đội khác của nội dung này.';
          end if;
          roster_team:=existing_teams[1];
          if (select count(*) from public.team_members where team_id=roster_team)<>2
            or (select count(distinct lower(btrim(normalize(p.full_name))))
                  from public.team_members tm join public.players p on p.id=tm.player_id
                  where tm.team_id=roster_team and lower(btrim(normalize(p.full_name))) in (first_key,second_key)
               )<>2 then
            raise exception 'Một trong hai VĐV đã thuộc đội khác của nội dung này.';
          end if;
        else
          if event_started or event_status<>'draft' or tournament_status<>'draft'
            or exists(select 1 from public.groups where event_id=entry.event_id)
            or exists(select 1 from public.matches where event_id=entry.event_id) then
            raise exception 'Nội dung đã chia bảng, lên lịch hoặc bắt đầu. Hãy xử lý danh sách đội trước khi duyệt.';
          end if;
          -- Reuse existing roster players by name; serialize new player creation across events.
          perform pg_advisory_xact_lock(hashtextextended('pantry-roster-player:'||least(first_key,second_key),0));
          perform pg_advisory_xact_lock(hashtextextended('pantry-roster-player:'||greatest(first_key,second_key),0));
          foreach roster_name in array array[first_name,second_name] loop
            select array_agg(id order by created_at,id) into candidate_players
              from public.players where lower(btrim(normalize(full_name)))=lower(btrim(normalize(roster_name)));
            if coalesce(cardinality(candidate_players),0)>1 then
              raise exception 'Có nhiều VĐV trùng tên % trong danh sách giải. Vui lòng kiểm tra trước khi duyệt.', roster_name;
            end if;
            if coalesce(cardinality(candidate_players),0)=0 then
              insert into public.players(full_name) values(roster_name) returning id into roster_player;
            else
              roster_player:=candidate_players[1];
            end if;
            roster_players:=array_append(roster_players,roster_player);
          end loop;
          insert into public.teams(tournament_id,event_id,name,registration_order)
            values(tid,entry.event_id,first_name||' - '||second_name,
              (select coalesce(max(registration_order),0)+1 from public.teams where event_id=entry.event_id))
            returning id into roster_team;
          insert into public.team_members(team_id,event_id,player_id,slot_order)
            values(roster_team,entry.event_id,roster_players[1],1),
                  (roster_team,entry.event_id,roster_players[2],2);
        end if;
        if exists(select 1 from public.pantry_event_requests where roster_team_id=roster_team and id<>entry.id) then
          raise exception 'Cặp này đã được duyệt vào nội dung.';
        end if;
      end if;
      select id into partner_legacy from public.pantry_athlete_profiles where id=entry.partner_directory_id;
      select id into legacy from public.pantry_athlete_profiles where id=coalesce(entry.legacy_id,entry.directory_id);
      if legacy is not null then
        insert into public.pantry_athlete_entries(tournament_id,event_id,athlete_id,partner_id)
        values(tid,entry.event_id,legacy,partner_legacy);
      elsif partner_legacy is not null then
        insert into public.pantry_athlete_entries(tournament_id,event_id,athlete_id)
        values(tid,entry.event_id,partner_legacy);
      end if;
    end if;
    update public.pantry_event_requests set status=next_status,reviewed_at=now(),reviewed_by=auth.uid(),roster_team_id=roster_team where id=p_id;
  else
    raise exception 'Loại đơn không hợp lệ.';
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.pantry_admin_registration_requests(p_status text DEFAULT 'pending'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or public.is_admin() is not true then
    raise exception 'Chỉ admin được xem đơn đăng ký.' using errcode='42501';
  end if;
  return jsonb_build_object(
    'profiles',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc)
      from (select id,submitted_profile,created_at from public.pantry_profile_requests
        where status=p_status order by created_at desc limit 200) r),'[]'::jsonb),
    'events',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc)
      from (select e.id,e.created_at,e.contact,t.name as tournament,te.name as event,t.start_date,te.format,e.roster_team_id,
          coalesce(d.custom_display_name,d.display_name,p.full_name) as name,
          coalesce(partner.custom_display_name,partner.display_name) as partner_name
        from public.pantry_event_requests e
        join public.tournament_events te on te.id=e.event_id join public.tournaments t on t.id=te.tournament_id
        left join public.pantry_ph_athletes d on d.ph_id=e.directory_id
        left join public.pantry_athlete_profiles p on p.id=e.legacy_id
        left join public.pantry_ph_athletes partner on partner.ph_id=e.partner_directory_id
        where e.status=p_status order by e.created_at desc limit 200) r),'[]'::jsonb)
  );
end $function$;

-- Preserve admin-only access; table is still private under existing RLS/grants.
revoke all on function public.pantry_admin_review_registration(text,uuid,boolean), public.pantry_admin_registration_requests(text) from public,anon,authenticated;
grant execute on function public.pantry_admin_review_registration(text,uuid,boolean), public.pantry_admin_registration_requests(text) to authenticated;
