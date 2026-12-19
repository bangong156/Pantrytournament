-- Integrate merged directory IDs with the stable roster identity mapping.
CREATE OR REPLACE FUNCTION public.pantry_admin_merge_athletes(p_keep uuid, p_merge uuid, p_expected jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.pantry_ph_athletes%rowtype; b public.pantry_ph_athletes%rowtype;
  ad numeric; am numeric; bd numeric; bm numeric; doubles numeric; mixed numeric;
  expected jsonb; result jsonb;
begin
  if auth.uid() is null or public.is_admin() is not true then
    raise exception 'Chỉ admin chính được gộp VĐV.' using errcode='42501';
  end if;
  if p_keep is null or p_merge is null or p_keep=p_merge then
    raise exception 'Vui lòng chọn hai hồ sơ khác nhau.';
  end if;
  perform 1 from public.pantry_ph_athletes where ph_id in (p_keep,p_merge) order by ph_id for update;
  select * into a from public.pantry_ph_athletes where ph_id=p_keep and removed_at is null;
  if not found then raise exception 'Hồ sơ chính không còn trên bảng điểm.'; end if;
  select * into b from public.pantry_ph_athletes where ph_id=p_merge and removed_at is null;
  if not found then raise exception 'Hồ sơ cần gộp không còn trên bảng điểm.'; end if;
  ad:=pantry_access.directory_display_rating(a.doubles_1,a.doubles_2,a.ph_doubles,a.mmp_score,a.lg_score,a.ypp_score);
  am:=pantry_access.directory_display_rating(a.mixed_1,a.mixed_2,a.ph_mixed,a.mmp_score,a.lg_score,a.ypp_score);
  bd:=pantry_access.directory_display_rating(b.doubles_1,b.doubles_2,b.ph_doubles,b.mmp_score,b.lg_score,b.ypp_score);
  bm:=pantry_access.directory_display_rating(b.mixed_1,b.mixed_2,b.ph_mixed,b.mmp_score,b.lg_score,b.ypp_score);
  expected:=jsonb_build_object('keep_name',coalesce(a.custom_display_name,a.display_name),'merge_name',coalesce(b.custom_display_name,b.display_name),'keep_doubles',ad,'keep_mixed',am,'merge_doubles',bd,'merge_mixed',bm);
  if p_expected is distinct from expected then
    raise exception 'Tên hoặc điểm đã thay đổi. Tải lại bảng điểm và xem lại trước khi gộp.';
  end if;
  doubles:=(select round(avg(v),3) from unnest(array[ad,bd]) v);
  mixed:=(select round(avg(v),3) from unnest(array[am,bm]) v);

  -- Retain registration history without collapsing a pair or two entries in one event.
  perform 1 from public.pantry_event_requests r
    where coalesce(r.directory_id,r.legacy_id) in (p_keep,p_merge) or r.partner_directory_id in (p_keep,p_merge)
    order by r.id for update;
  perform 1 from public.pantry_athlete_entries e
    where e.athlete_id in (p_keep,p_merge) or e.partner_id in (p_keep,p_merge)
    order by e.id for update;
  if exists(select 1 from public.pantry_event_requests r where r.status in ('pending','approved')
    and coalesce(r.directory_id,r.legacy_id) in (p_keep,p_merge) and r.partner_directory_id in (p_keep,p_merge))
    or exists(select 1 from public.pantry_event_requests r where r.status in ('pending','approved')
      and (coalesce(r.directory_id,r.legacy_id) in (p_keep,p_merge) or r.partner_directory_id in (p_keep,p_merge))
      group by r.event_id having count(*)>1)
    or exists(select 1 from public.pantry_athlete_entries e where e.athlete_id in (p_keep,p_merge) and e.partner_id in (p_keep,p_merge))
    or exists(select 1 from public.pantry_athlete_entries e where e.athlete_id in (p_keep,p_merge) or e.partner_id in (p_keep,p_merge)
      group by e.tournament_id,e.event_id having count(*)>1) then
    raise exception 'Hai hồ sơ có đăng ký trùng nội dung hoặc đang là đồng đội. Hãy xử lý các đơn/đội liên quan trước khi gộp.';
  end if;

  -- Preserve the stable roster link for future approvals. Existing match/roster
  -- records remain unchanged, and links for both IDs remain when both already exist.
  perform pg_advisory_xact_lock(hashtextextended('pantry-roster-identity:'||least(p_keep,p_merge)::text,0));
  perform pg_advisory_xact_lock(hashtextextended('pantry-roster-identity:'||greatest(p_keep,p_merge)::text,0));
  update pantry_access.athlete_roster_players set athlete_id=p_keep
    where athlete_id=p_merge and not exists(select 1 from pantry_access.athlete_roster_players where athlete_id=p_keep);

  -- Keep the selected directory identity. Copy the legacy profile only if it
  -- exists solely on the duplicate; never delete the original personal data.
  insert into public.pantry_athlete_profiles(id,full_name,nickname,pvna_phone,pvna_rating,other_system,other_rating,self_rating,portrait_url,gender,created_at)
    select p_keep,full_name,nickname,pvna_phone,pvna_rating,other_system,other_rating,self_rating,portrait_url,gender,created_at
      from public.pantry_athlete_profiles where id=p_merge
    on conflict(id) do nothing;
  update public.pantry_athlete_entries set
    athlete_id=case when athlete_id=p_merge then p_keep else athlete_id end,
    partner_id=case when partner_id=p_merge then p_keep else partner_id end
    where athlete_id=p_merge or partner_id=p_merge;
  update public.pantry_event_requests set
    directory_id=case when coalesce(directory_id,legacy_id)=p_merge then p_keep else directory_id end,
    legacy_id=case when legacy_id=p_merge then null else legacy_id end,
    partner_directory_id=case when partner_directory_id=p_merge then p_keep else partner_directory_id end
    where status in ('pending','approved')
      and (coalesce(directory_id,legacy_id)=p_merge or partner_directory_id=p_merge);

  insert into public.pantry_athlete_merges(kept_id,merged_id,kept_before,merged_before,result_doubles,result_mixed,merged_by)
    values(p_keep,p_merge,to_jsonb(a),to_jsonb(b),doubles,mixed,auth.uid());
  update public.pantry_ph_athletes set doubles_1=doubles,doubles_2=doubles,mixed_1=mixed,mixed_2=mixed,
    custom_avatar_url=coalesce(a.custom_avatar_url,a.avatar_url,b.custom_avatar_url,b.avatar_url),
    directory_gender=coalesce(a.directory_gender,b.directory_gender)
    where ph_id=p_keep;
  -- Flatten older aliases if a previously merged primary is merged again.
  update public.pantry_ph_athletes set merged_into=p_keep where merged_into=p_merge;
  update public.pantry_ph_athletes set removed_at=now(),merged_into=p_keep where ph_id=p_merge;
  select to_jsonb(d)-'merged_into' into result from public.pantry_ph_athletes d where ph_id=p_keep;
  return result;
end
$function$;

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
  roster_slot integer; roster_identity uuid; roster_identities uuid[];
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
        roster_identities:=array[coalesce(entry.directory_id,entry.legacy_id),entry.partner_directory_id];
        -- Lock the identities in a consistent order, including across different events.
        perform pg_advisory_xact_lock(hashtextextended('pantry-roster-identity:'||least(roster_identities[1],roster_identities[2])::text,0));
        perform pg_advisory_xact_lock(hashtextextended('pantry-roster-identity:'||greatest(roster_identities[1],roster_identities[2])::text,0));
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
          left join pantry_access.athlete_roster_players linked on linked.player_id=p.id
          left join public.pantry_ph_athletes alias_profile on alias_profile.ph_id=linked.athlete_id
          where tm.event_id=entry.event_id
            and (coalesce(alias_profile.merged_into,linked.athlete_id)=any(roster_identities)
              or (linked.athlete_id is null and lower(btrim(normalize(p.full_name))) in (first_key,second_key)));
        if coalesce(cardinality(existing_teams),0)>0 then
          if cardinality(existing_teams)<>1 then
            raise exception 'Một trong hai VĐV đã thuộc đội khác của nội dung này.';
          end if;
          roster_team:=existing_teams[1];
          if (select count(*) from public.team_members where team_id=roster_team)<>2
            or (select count(distinct case
                  when coalesce(alias_profile.merged_into,linked.athlete_id)=roster_identities[1]
                    or (linked.athlete_id is null and lower(btrim(normalize(p.full_name)))=first_key) then 1
                  when coalesce(alias_profile.merged_into,linked.athlete_id)=roster_identities[2]
                    or (linked.athlete_id is null and lower(btrim(normalize(p.full_name)))=second_key) then 2
                  end)
                from public.team_members tm join public.players p on p.id=tm.player_id
                left join pantry_access.athlete_roster_players linked on linked.player_id=p.id
          left join public.pantry_ph_athletes alias_profile on alias_profile.ph_id=linked.athlete_id
                where tm.team_id=roster_team)<>2 then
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
          for roster_slot in 1..2 loop
            roster_name:=(array[first_name,second_name])[roster_slot];
            roster_identity:=roster_identities[roster_slot];
            select player_id into roster_player
              from pantry_access.athlete_roster_players where athlete_id=roster_identity;
            if not found then
              select array_agg(p.id) into candidate_players from public.players p
                where lower(btrim(normalize(p.full_name)))=lower(btrim(normalize(roster_name)));
              if cardinality(candidate_players)=1
                and not exists(select 1 from pantry_access.athlete_roster_players where player_id=candidate_players[1]) then
                roster_player:=candidate_players[1];
              else
                -- A name shared by multiple records cannot establish a player's identity.
                insert into public.players(full_name) values(roster_name) returning id into roster_player;
              end if;
              insert into pantry_access.athlete_roster_players(athlete_id,player_id)
                values(roster_identity,roster_player);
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
