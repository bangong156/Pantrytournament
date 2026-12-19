-- Soft-merge directory records; preserve both original source rows and an audit trail.
alter table public.pantry_ph_athletes
  add column merged_into uuid references public.pantry_ph_athletes(ph_id),
  add constraint pantry_ph_athletes_merge_valid check (merged_into is null or (merged_into<>ph_id and removed_at is not null));
create index pantry_ph_athletes_merged_into_idx on public.pantry_ph_athletes(merged_into) where merged_into is not null;

create table public.pantry_athlete_merges (
  id uuid primary key default gen_random_uuid(),
  kept_id uuid not null,
  merged_id uuid not null,
  kept_before jsonb not null,
  merged_before jsonb not null,
  result_doubles numeric,
  result_mixed numeric,
  merged_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.pantry_athlete_merges enable row level security;
revoke all on table public.pantry_athlete_merges from public,anon,authenticated;

-- Match the displayed Pantry score: manual values override the average source scores.
create function pantry_access.directory_display_rating(p_1 numeric,p_2 numeric,p_ph numeric,p_mmp numeric,p_lg numeric,p_ypp numeric)
returns numeric language sql immutable set search_path='' as $$
  select coalesce(
    (select round(avg(round(v,3)),3) from unnest(array[p_1,p_2]) v),
    (select round(avg(round(v,3)),3) from unnest(array[p_ph,p_mmp,p_lg,p_ypp]) v)
  )
$$;
revoke all on function pantry_access.directory_display_rating(numeric,numeric,numeric,numeric,numeric,numeric) from public,anon,authenticated;

create function public.pantry_admin_merge_athletes(p_keep uuid,p_merge uuid,p_expected jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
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
$$;
revoke all on function public.pantry_admin_merge_athletes(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.pantry_admin_merge_athletes(uuid,uuid,jsonb) to authenticated;

-- Hide merged legacy profiles, redirect their old detail links, and reject stale submissions.
CREATE OR REPLACE FUNCTION public.pantry_athlete_public_list()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'nickname',p.nickname,'portrait',p.portrait_url,'pvna_rating',p.pvna_rating,'self_rating',p.self_rating,'events',coalesce((select jsonb_agg(jsonb_build_object('event_id',en.event_id,'tournament_id',en.tournament_id)) from public.pantry_athlete_entries en where en.athlete_id=p.id),'[]'::jsonb)) order by p.created_at desc),'[]'::jsonb) from public.pantry_athlete_profiles p where not exists(select 1 from public.pantry_ph_athletes d where d.ph_id=p.id and d.merged_into is not null)
$function$;
CREATE OR REPLACE FUNCTION public.pantry_admin_athletes()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and lower(role)='admin') then raise exception 'Không có quyền quản trị'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'full_name',full_name,'nickname',nickname,'gender',gender,'pvna_phone',pvna_phone,'pvna_rating',pvna_rating,'other_system',other_system,'other_rating',other_rating,'self_rating',self_rating,'portrait_url',portrait_url) order by created_at desc) from public.pantry_athlete_profiles p where not exists(select 1 from public.pantry_ph_athletes d where d.ph_id=p.id and d.merged_into is not null)),'[]'::jsonb);
end $function$;
CREATE OR REPLACE FUNCTION public.pantry_athlete_public_profile(p_athlete_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
select jsonb_build_object('id',p.id,'name',p.full_name,'nickname',p.nickname,'gender',p.gender,'portrait',p.portrait_url,'pvna_rating',p.pvna_rating,'other_system',p.other_system,'other_rating',p.other_rating,'self_rating',p.self_rating,
'events',coalesce((select jsonb_agg(jsonb_build_object('tournament_id',e.tournament_id,'event_id',e.event_id,'tournament',t.name,'event',te.name,'date',t.start_date,'status',t.status,'partner',coalesce(partner.nickname,partner.full_name),'partner_id',partner.id) order by t.start_date desc) from public.pantry_athlete_entries e join public.tournaments t on t.id=e.tournament_id left join public.tournament_events te on te.id=e.event_id left join public.pantry_athlete_profiles partner on partner.id=e.partner_id where e.athlete_id=p.id or e.partner_id=p.id),'[]'::jsonb),
'achievements','[]'::jsonb)
from public.pantry_athlete_profiles p where p.id=coalesce((select merged_into from public.pantry_ph_athletes where ph_id=p_athlete_id),p_athlete_id)
$function$;
CREATE OR REPLACE FUNCTION public.pantry_admin_update_athlete(p_id uuid, p_data jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and lower(role)='admin') then raise exception 'Không có quyền quản trị'; end if;
 if exists(select 1 from public.pantry_ph_athletes where ph_id=p_id and merged_into is not null) then raise exception 'Hồ sơ đã được gộp. Vui lòng mở hồ sơ chính.'; end if;
 if not exists(select 1 from public.pantry_athlete_profiles where id=p_id) then raise exception 'Không tìm thấy VĐV'; end if;
 if length(trim(coalesce(p_data->>'full_name','')))<2 then raise exception 'Tên không hợp lệ'; end if;
 update public.pantry_athlete_profiles set
 full_name=left(trim(p_data->>'full_name'),120),nickname=left(trim(coalesce(p_data->>'nickname','')),80),gender=nullif(p_data->>'gender',''),
 pvna_phone=left(trim(coalesce(p_data->>'pvna_phone','')),25),
 pvna_rating=nullif(p_data->>'pvna_rating','')::numeric,
 other_system=left(coalesce(p_data->>'other_system',''),100),
 other_rating=nullif(p_data->>'other_rating','')::numeric,
 self_rating=nullif(p_data->>'self_rating','')::numeric,
 portrait_url=coalesce(nullif(p_data->>'portrait_url',''),portrait_url)
 where id=p_id;
end $function$;
CREATE OR REPLACE FUNCTION public.pantry_request_event_with_partner(p_athlete uuid, p_directory boolean, p_event uuid, p_contact text, p_partner uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare request_id uuid; tournament_id uuid; contact text;
begin
  contact:=regexp_replace(coalesce(p_contact,''),'[[:space:]().-]','','g');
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
