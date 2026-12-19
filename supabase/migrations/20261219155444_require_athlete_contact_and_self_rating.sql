CREATE OR REPLACE FUNCTION public.pantry_register_athlete(p_profile jsonb, p_entries jsonb, p_partner jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare request_id uuid; score_key text; score_value text; contact text;
begin
  if p_entries is distinct from '[]'::jsonb or p_partner is not null then
    raise exception 'Vui lòng tải lại trang và gửi hồ sơ trước khi đăng ký giải.';
  end if;
  if jsonb_typeof(p_profile) is distinct from 'object'
    or length(btrim(coalesce(p_profile->>'full_name',''))) not between 2 and 120
    or length(btrim(coalesce(p_profile->>'nickname',''))) > 80
    or coalesce(p_profile->>'gender','') not in ('Nam','Nữ')
    or coalesce(p_profile->>'portrait_url','') !~ '^https://duuklzzxpegptsarcbqq[.]supabase[.]co/storage/v1/object/public/pantry-athlete-portraits/[a-f0-9-]+[.](jpg|png|webp)$'
  then raise exception 'Hồ sơ thiếu thông tin hoặc ảnh đại diện không hợp lệ.'; end if;
  contact:=regexp_replace(coalesce(p_profile->>'pvna_phone',''),'[[:space:]().-]','','g');
  if contact !~ '^[+]?[0-9]{8,15}$' then raise exception 'Vui lòng nhập số điện thoại hợp lệ.'; end if;
  if btrim(coalesce(p_profile->>'self_rating',''))='' then raise exception 'Vui lòng nhập trình độ tự chấm.'; end if;
  foreach score_key in array array['pvna_rating','other_rating','self_rating'] loop
    score_value:=nullif(p_profile->>score_key,'');
    if score_value is not null and (score_value !~ '^[0-9]+([.][0-9]+)?$' or score_value::numeric not between 0 and 10) then
      raise exception 'Điểm trình phải nằm trong khoảng 0 đến 10.';
    end if;
  end loop;
  if exists(select 1 from public.pantry_athlete_profiles p
      where lower(btrim(normalize(p.full_name)))=lower(btrim(normalize(p_profile->>'full_name')))
        and regexp_replace(p.pvna_phone,'[[:space:]().-]','','g')=contact) then
    raise exception 'Bạn đã có hồ sơ. Mở hồ sơ hiện có để đăng ký giải.';
  end if;
  insert into public.pantry_profile_requests(submitted_profile)
  values(jsonb_build_object(
    'full_name',btrim(p_profile->>'full_name'),'nickname',btrim(coalesce(p_profile->>'nickname','')),
    'pvna_phone',contact,'gender',p_profile->>'gender',
    'portrait_url',p_profile->>'portrait_url','pvna_rating',p_profile->>'pvna_rating',
    'other_system',left(p_profile->>'other_system',100),'other_rating',p_profile->>'other_rating',
    'self_rating',p_profile->>'self_rating'
  ))
  on conflict do nothing returning id into request_id;
  if request_id is null then raise exception 'Hồ sơ này đang chờ admin duyệt.'; end if;
  return request_id;
end $function$;

CREATE OR REPLACE FUNCTION public.pantry_admin_update_athlete(p_id uuid, p_data jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and lower(role)='admin') then raise exception 'Không có quyền quản trị'; end if;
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
