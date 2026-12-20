-- Keep existing contacts and validation for older clients. Profile phone is independent.
alter table public.pantry_event_requests alter column contact drop not null;

CREATE OR REPLACE FUNCTION public.pantry_request_event_with_partner(p_athlete uuid, p_directory boolean, p_event uuid, p_contact text, p_partner uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare request_id uuid; tournament_id uuid; contact text;
begin
  contact:=regexp_replace(nullif(btrim(p_contact),''),'[[:space:]().-]','','g');
  if contact !~ '^[+]?[0-9]{8,15}$' then raise exception 'Vui lòng nhập số điện thoại liên hệ hợp lệ.'; end if;
  -- Hold participant rows against a concurrent profile merge.
  perform 1 from public.pantry_ph_athletes where ph_id in (p_athlete,p_partner) order by ph_id for share;
  if exists(select 1 from public.pantry_ph_athletes where ph_id in (p_athlete,p_partner) and merged_into is not null) then
    raise exception 'Hồ sơ VĐV đã được gộp. Hãy tải lại bảng điểm và chọn hồ sơ chính.';
  end if;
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
end $function$;

