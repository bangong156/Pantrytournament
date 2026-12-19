-- Partner selection uses the existing public directory and approval workflow.
alter table public.pantry_event_requests
  add column partner_directory_id uuid references public.pantry_ph_athletes(ph_id),
  add constraint pantry_event_requests_distinct_partner
    check (partner_directory_id is null or partner_directory_id <> coalesce(directory_id,legacy_id));
create index pantry_event_requests_active_partner on public.pantry_event_requests(event_id,partner_directory_id)
  where partner_directory_id is not null and status in ('pending','approved');

create function public.pantry_request_event_with_partner(p_athlete uuid,p_directory boolean,p_event uuid,p_contact text,p_partner uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare request_id uuid; tournament_id uuid; contact text;
begin
  contact:=regexp_replace(coalesce(p_contact,''),'[[:space:]().-]','','g');
  if contact !~ '^[+]?[0-9]{8,15}$' then raise exception 'Vui lòng nhập số điện thoại liên hệ hợp lệ.'; end if;
  if p_directory is null then raise exception 'Vui lòng chọn hồ sơ VĐV.'; end if;
  if not p_directory and exists(select 1 from public.pantry_ph_athletes where ph_id=p_athlete and removed_at is null)
    then p_directory:=true; end if;
  if (p_directory and not exists(select 1 from public.pantry_ph_athletes where ph_id=p_athlete and removed_at is null))
    or (not p_directory and not exists(select 1 from public.pantry_athlete_profiles where id=p_athlete))
  then raise exception 'Không tìm thấy hồ sơ VĐV.'; end if;
  if p_partner is not null then
    if p_partner=p_athlete then raise exception 'Không thể chọn chính mình làm partner.'; end if;
    if not exists(select 1 from public.pantry_ph_athletes where ph_id=p_partner and removed_at is null)
      then raise exception 'Không tìm thấy hồ sơ partner.'; end if;
  end if;
  -- Serialize registrations for the same event, including older clients.
  perform pg_advisory_xact_lock(hashtextextended(p_event::text, 0));
  select t.id into tournament_id from public.tournament_events e join public.tournaments t on t.id=e.tournament_id
  where e.id=p_event and t.status='draft' and coalesce(e.status,'draft')='draft' and t.start_date>=current_date;
  if tournament_id is null then raise exception 'Giải hoặc nội dung đã đóng đăng ký.'; end if;
  if exists(select 1 from public.pantry_athlete_entries e where e.event_id=p_event and (e.athlete_id in (p_athlete,p_partner) or e.partner_id in (p_athlete,p_partner)))
    then raise exception 'VĐV hoặc partner đã đăng ký nội dung này.'; end if;
  if exists(select 1 from public.pantry_event_requests r where r.event_id=p_event
    and r.status in ('pending','approved') and
      (coalesce(r.directory_id,r.legacy_id) in (p_athlete,p_partner)
       or r.partner_directory_id in (p_athlete,p_partner)))
    then raise exception 'VĐV hoặc partner đã gửi đăng ký nội dung này.'; end if;
  insert into public.pantry_event_requests(directory_id,legacy_id,event_id,contact,partner_directory_id)
  values(case when p_directory then p_athlete end,case when not p_directory then p_athlete end,p_event,contact,p_partner)
  on conflict do nothing returning id into request_id;
  if request_id is null then raise exception 'VĐV đã gửi đăng ký nội dung này.'; end if;
  return request_id;
end $$;


-- Preserve the RPC used by older cached clients and apply the same duplicate checks.
create or replace function public.pantry_request_event(p_athlete uuid,p_directory boolean,p_event uuid,p_contact text)
returns uuid language sql security definer set search_path='' as $$
  select public.pantry_request_event_with_partner(p_athlete,p_directory,p_event,p_contact,null);
$$;

create or replace function public.pantry_admin_registration_requests(p_status text default 'pending')
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or public.is_admin() is not true then
    raise exception 'Chỉ admin được xem đơn đăng ký.' using errcode='42501';
  end if;
  return jsonb_build_object(
    'profiles',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc)
      from (select id,submitted_profile,created_at from public.pantry_profile_requests
        where status=p_status order by created_at desc limit 200) r),'[]'::jsonb),
    'events',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc)
      from (select e.id,e.created_at,e.contact,t.name as tournament,te.name as event,t.start_date,
          coalesce(d.custom_display_name,d.display_name,p.full_name) as name,
          coalesce(partner.custom_display_name,partner.display_name) as partner_name
        from public.pantry_event_requests e
        join public.tournament_events te on te.id=e.event_id join public.tournaments t on t.id=te.tournament_id
        left join public.pantry_ph_athletes d on d.ph_id=e.directory_id
        left join public.pantry_athlete_profiles p on p.id=e.legacy_id
        left join public.pantry_ph_athletes partner on partner.ph_id=e.partner_directory_id
        where e.status=p_status order by e.created_at desc limit 200) r),'[]'::jsonb)
  );
end $$;

create or replace function public.pantry_admin_review_registration(p_kind text,p_id uuid,p_approve boolean)
returns void language plpgsql security definer set search_path='' as $$
declare profile jsonb; entry public.pantry_event_requests%rowtype; tid uuid; legacy uuid; partner_legacy uuid;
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
      select tournament_id into tid from public.tournament_events where id=entry.event_id;
      if entry.directory_id is not null and not exists(select 1 from public.pantry_ph_athletes where ph_id=entry.directory_id and removed_at is null) then
        raise exception 'Hồ sơ VĐV đã bị ẩn khỏi bảng.';
      end if;
      if entry.partner_directory_id is not null and not exists(select 1 from public.pantry_ph_athletes where ph_id=entry.partner_directory_id and removed_at is null) then
        raise exception 'Hồ sơ partner đã bị ẩn khỏi bảng.';
      end if;
      perform pg_advisory_xact_lock(hashtextextended(entry.event_id::text, 0));
      if exists(select 1 from public.pantry_athlete_entries e where e.event_id=entry.event_id
        and (e.athlete_id in (coalesce(entry.directory_id,entry.legacy_id),entry.partner_directory_id)
          or e.partner_id in (coalesce(entry.directory_id,entry.legacy_id),entry.partner_directory_id))) then
        raise exception 'VĐV hoặc partner đã có đăng ký nội dung này.';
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
    update public.pantry_event_requests set status=next_status,reviewed_at=now(),reviewed_by=auth.uid() where id=p_id;
  else
    raise exception 'Loại đơn không hợp lệ.';
  end if;
end $$;


revoke all on function public.pantry_request_event_with_partner(uuid,boolean,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.pantry_request_event_with_partner(uuid,boolean,uuid,text,uuid) to anon,authenticated;
