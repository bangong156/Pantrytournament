-- No direct client access or public read endpoint.
create table pantry_access.rating_appeals (
 id uuid primary key default gen_random_uuid(),
 athlete_id uuid not null, athlete_name text not null, code text not null,
 doubles numeric, mixed numeric, reporter text not null, phone text not null, reason text not null,
 created_at timestamptz not null default now()
);
alter table pantry_access.rating_appeals enable row level security;
revoke all on pantry_access.rating_appeals from public,anon,authenticated;
create index rating_appeals_recent on pantry_access.rating_appeals(created_at desc);

create function pantry_access.submit_rating_appeal(p_athlete uuid,p_name text,p_phone text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare
 n text:=btrim(coalesce(p_name,'')); tel text:=regexp_replace(coalesce(p_phone,''),'[[:space:]().-]','','g');
 msg text:=btrim(coalesce(p_reason,''));
begin
 if length(n) not between 1 and 120 or n !~ '[^[:space:]]' or length(msg) not between 1 and 2000 or msg !~ '[^[:space:]]'
 or tel !~ '^[+]?[0-9]{8,15}$' then raise exception 'Kiểm tra lại tên, số điện thoại và lý do.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('appeal:'||p_athlete::text||tel,0));
 if exists(select 1 from pantry_access.rating_appeals where created_at>now()-interval '1 minute'
  and athlete_id=p_athlete and phone=tel and reason=msg and reporter=n) then return; end if;
 insert into pantry_access.rating_appeals(athlete_id,athlete_name,code,doubles,mixed,reporter,phone,reason)
 select ph_id,display_name,code,doubles,mixed,n,tel,msg from pantry_access.directory_cards where ph_id=p_athlete;
 if not found then raise exception 'Hồ sơ không còn trên bảng điểm.'; end if;
end $$;
revoke all on function pantry_access.submit_rating_appeal(uuid,text,text,text) from public,anon,authenticated;
grant execute on function pantry_access.submit_rating_appeal(uuid,text,text,text) to anon,authenticated;
create function public.pantry_submit_rating_appeal(p_athlete uuid,p_name text,p_phone text,p_reason text)
returns void language sql security invoker set search_path=''
begin atomic
 select pantry_access.submit_rating_appeal(p_athlete,p_name,p_phone,p_reason);
end;
revoke all on function public.pantry_submit_rating_appeal(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.pantry_submit_rating_appeal(uuid,text,text,text) to anon,authenticated;

create function pantry_access.rating_inbox(p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if public.is_admin() is not true then raise exception 'Chỉ admin chính được xem khiếu nại.' using errcode='42501'; end if;
 return (select coalesce(jsonb_agg(to_jsonb(a) order by created_at desc,id),'[]'::jsonb)
 from (select * from pantry_access.rating_appeals order by created_at desc,id limit 21 offset greatest(p_offset,0)) a);
end $$;
revoke all on function pantry_access.rating_inbox(integer) from public,anon,authenticated;
grant execute on function pantry_access.rating_inbox(integer) to authenticated;
create function public.pantry_rating_inbox(p_offset integer) returns jsonb
language sql stable security invoker set search_path=''
begin atomic
 select pantry_access.rating_inbox(p_offset);
end;
revoke all on function public.pantry_rating_inbox(integer) from public,anon,authenticated;
grant execute on function public.pantry_rating_inbox(integer) to authenticated;
