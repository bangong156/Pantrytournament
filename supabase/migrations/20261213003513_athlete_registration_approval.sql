create table public.pantry_profile_requests (
  id uuid primary key default gen_random_uuid(),
  submitted_profile jsonb not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null
);

create unique index pantry_profile_requests_pending_identity
  on public.pantry_profile_requests (
    lower(btrim(normalize(submitted_profile->>'full_name'))),
    lower(btrim(submitted_profile->>'pvna_phone'))
  ) where status='pending';

create table public.pantry_event_requests (
  id uuid primary key default gen_random_uuid(),
  directory_id uuid references public.pantry_ph_athletes(ph_id),
  legacy_id uuid references public.pantry_athlete_profiles(id) on delete cascade,
  event_id uuid not null references public.tournament_events(id) on delete cascade,
  contact text not null check (contact ~ '^[+]?[0-9]{8,15}$'),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  check (num_nonnulls(directory_id,legacy_id)=1)
);

create unique index pantry_event_requests_active_directory on public.pantry_event_requests (event_id,directory_id)
  where directory_id is not null and status in ('pending','approved');
create unique index pantry_event_requests_active_legacy on public.pantry_event_requests (event_id,legacy_id)
  where legacy_id is not null and status in ('pending','approved');

alter table public.pantry_profile_requests enable row level security;
alter table public.pantry_event_requests enable row level security;
revoke all on public.pantry_profile_requests,public.pantry_event_requests from public,anon,authenticated;

-- Keep the existing registration endpoint so a cached client cannot publish a profile.
create or replace function public.pantry_register_athlete(p_profile jsonb,p_entries jsonb,p_partner jsonb default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare request_id uuid; score_key text; score_value text;
begin
  if p_entries is distinct from '[]'::jsonb or p_partner is not null then
    raise exception 'Vui lòng tải lại trang và gửi hồ sơ trước khi đăng ký giải.';
  end if;
  if jsonb_typeof(p_profile) is distinct from 'object'
    or length(btrim(coalesce(p_profile->>'full_name',''))) not between 2 and 120
    or length(btrim(coalesce(p_profile->>'nickname',''))) not between 1 and 80
    or length(btrim(coalesce(p_profile->>'pvna_phone',''))) not between 8 and 25
    or coalesce(p_profile->>'gender','') not in ('Nam','Nữ')
    or coalesce(p_profile->>'portrait_url','') !~ '^https://duuklzzxpegptsarcbqq[.]supabase[.]co/storage/v1/object/public/pantry-athlete-portraits/[a-f0-9-]+[.](jpg|png|webp)$'
  then raise exception 'Hồ sơ thiếu thông tin hoặc ảnh đại diện không hợp lệ.'; end if;
  foreach score_key in array array['pvna_rating','other_rating','self_rating'] loop
    score_value:=nullif(p_profile->>score_key,'');
    if score_value is not null and (score_value !~ '^[0-9]+([.][0-9]+)?$' or score_value::numeric not between 0 and 10) then
      raise exception 'Điểm trình phải nằm trong khoảng 0 đến 10.';
    end if;
  end loop;
  if exists(select 1 from public.pantry_athlete_profiles p
      where lower(btrim(normalize(p.full_name)))=lower(btrim(normalize(p_profile->>'full_name')))
        and lower(btrim(p.pvna_phone))=lower(btrim(p_profile->>'pvna_phone'))) then
    raise exception 'Bạn đã có hồ sơ. Mở hồ sơ hiện có để đăng ký giải.';
  end if;
  insert into public.pantry_profile_requests(submitted_profile)
  values(jsonb_build_object(
    'full_name',btrim(p_profile->>'full_name'),'nickname',btrim(p_profile->>'nickname'),
    'pvna_phone',btrim(p_profile->>'pvna_phone'),'gender',p_profile->>'gender',
    'portrait_url',p_profile->>'portrait_url','pvna_rating',p_profile->>'pvna_rating',
    'other_system',left(p_profile->>'other_system',100),'other_rating',p_profile->>'other_rating',
    'self_rating',p_profile->>'self_rating'
  ))
  on conflict do nothing returning id into request_id;
  if request_id is null then raise exception 'Hồ sơ này đang chờ admin duyệt.'; end if;
  return request_id;
end $$;

create function public.pantry_request_event(p_athlete uuid,p_directory boolean,p_event uuid,p_contact text)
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
  select t.id into tournament_id from public.tournament_events e join public.tournaments t on t.id=e.tournament_id
  where e.id=p_event and t.status='draft' and coalesce(e.status,'draft')='draft' and t.start_date>=current_date;
  if tournament_id is null then raise exception 'Giải hoặc nội dung đã đóng đăng ký.'; end if;
  if exists(select 1 from public.pantry_athlete_entries e where e.event_id=p_event and (e.athlete_id=p_athlete or e.partner_id=p_athlete))
    then raise exception 'VĐV đã đăng ký nội dung này.'; end if;
  insert into public.pantry_event_requests(directory_id,legacy_id,event_id,contact)
  values(case when p_directory then p_athlete end,case when not p_directory then p_athlete end,p_event,contact)
  on conflict do nothing returning id into request_id;
  if request_id is null then raise exception 'VĐV đã gửi đăng ký nội dung này.'; end if;
  return request_id;
end $$;

create function public.pantry_admin_registration_requests(p_status text default 'pending')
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
          coalesce(d.custom_display_name,d.display_name,p.full_name) as name
        from public.pantry_event_requests e
        join public.tournament_events te on te.id=e.event_id join public.tournaments t on t.id=te.tournament_id
        left join public.pantry_ph_athletes d on d.ph_id=e.directory_id
        left join public.pantry_athlete_profiles p on p.id=e.legacy_id
        where e.status=p_status order by e.created_at desc limit 200) r),'[]'::jsonb)
  );
end $$;

create function public.pantry_admin_review_registration(p_kind text,p_id uuid,p_approve boolean)
returns void language plpgsql security definer set search_path='' as $$
declare profile jsonb; entry public.pantry_event_requests%rowtype; tid uuid; legacy uuid;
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
      select id into legacy from public.pantry_athlete_profiles where id=coalesce(entry.legacy_id,entry.directory_id);
      if legacy is not null then
        insert into public.pantry_athlete_entries(tournament_id,event_id,athlete_id)
        values(tid,entry.event_id,legacy) on conflict do nothing;
      end if;
    end if;
    update public.pantry_event_requests set status=next_status,reviewed_at=now(),reviewed_by=auth.uid() where id=p_id;
  else
    raise exception 'Loại đơn không hợp lệ.';
  end if;
end $$;

revoke all on function public.pantry_register_athlete(jsonb,jsonb,jsonb), public.pantry_request_event(uuid,boolean,uuid,text),
  public.pantry_admin_registration_requests(text), public.pantry_admin_review_registration(text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.pantry_register_athlete(jsonb,jsonb,jsonb), public.pantry_request_event(uuid,boolean,uuid,text) to anon,authenticated;
grant execute on function public.pantry_admin_registration_requests(text), public.pantry_admin_review_registration(text,uuid,boolean) to authenticated;
