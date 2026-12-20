alter table pantry_access.rating_appeals add column hidden boolean not null default false;

create function pantry_access.rating_page(p_offset integer,p_hidden boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if public.is_admin() is not true then raise exception 'Chỉ admin chính được xem khiếu nại.' using errcode='42501'; end if;
 return (select coalesce(jsonb_agg(to_jsonb(a) order by created_at desc,id),'[]'::jsonb)
 from (select * from pantry_access.rating_appeals where hidden=p_hidden
       order by created_at desc,id limit 21 offset greatest(p_offset,0)) a);
end $$;

create or replace function pantry_access.rating_inbox(p_offset integer) returns jsonb
language sql stable security invoker set search_path=''
begin atomic
 select pantry_access.rating_page(p_offset,false);
end;

create function public.pantry_rating_page(p_offset integer,p_hidden boolean) returns jsonb
language sql stable security invoker set search_path=''
begin atomic
 select pantry_access.rating_page(p_offset,p_hidden);
end;

create function pantry_access.set_rating_hidden(p_id uuid,p_hidden boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if public.is_admin() is not true then raise exception 'Chỉ admin chính được ẩn khiếu nại.' using errcode='42501'; end if;
 update pantry_access.rating_appeals set hidden=p_hidden where id=p_id;
 if not found then raise exception 'Không tìm thấy khiếu nại.'; end if;
end $$;

create function public.pantry_set_rating_hidden(p_id uuid,p_hidden boolean) returns void
language sql security invoker set search_path=''
begin atomic
 select pantry_access.set_rating_hidden(p_id,p_hidden);
end;

revoke all on function pantry_access.rating_page(integer,boolean), public.pantry_rating_page(integer,boolean),
 pantry_access.set_rating_hidden(uuid,boolean), public.pantry_set_rating_hidden(uuid,boolean) from public,anon,authenticated;
grant execute on function pantry_access.rating_page(integer,boolean), public.pantry_rating_page(integer,boolean),
 pantry_access.set_rating_hidden(uuid,boolean), public.pantry_set_rating_hidden(uuid,boolean) to authenticated;
