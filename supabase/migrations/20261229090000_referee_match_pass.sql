-- A deleted match must never promote a scoped session into a group session.
alter table public.referee_sessions add column single_match_id uuid;
create table pantry_access.match_passes(
 match_id uuid primary key references public.matches(id) on delete cascade,
 access_id uuid not null references public.referee_access_codes(id) on delete cascade,
 pin text not null unique,
 failures int not null default 0,
 locked_until timestamptz
);
alter table pantry_access.match_passes enable row level security;
revoke all on pantry_access.match_passes from public,anon,authenticated;

create function pantry_access.clear_match_passes() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 delete from pantry_access.match_passes where access_id=old.id;
 return new;
end $$;
create trigger reset_match_passes after update of code_hash,active on public.referee_access_codes
for each row when (new.code_hash is distinct from old.code_hash or not new.active)
execute function pantry_access.clear_match_passes();

create function public.referee_match_pass(p_match uuid,p_token uuid default null)
returns text language plpgsql security definer set search_path='' as $$
declare m public.matches; access_id uuid; result text;
begin
 select * into m from public.matches where id=p_match and stage='group' and status in ('scheduled','playing');
 if not found then raise exception 'Trận không còn mở.'; end if;
 if p_token is null then
  if auth.uid() is null or pantry_access.can_operate(m.tournament_id) is not true then raise insufficient_privilege; end if;
 elsif not exists(select from public.get_referee_session(p_token) v join public.referee_sessions s on s.id=v.session_token
   where v.group_id=m.group_id and s.event_id=m.event_id and v.tournament_id=m.tournament_id
   and not s.is_secondary and (s.single_match_id is null or s.single_match_id=m.id)
   and (s.single_match_id is null or exists(select from public.referee_match_controllers k where k.match_id=m.id and k.referee_session_id=p_token))
   and not exists(select from public.referee_match_controllers k where k.match_id=m.id and k.referee_session_id<>p_token and m.status='playing'))
 then raise insufficient_privilege; end if;
 select c.id into access_id from public.referee_access_codes c where c.group_id=m.group_id and c.event_id=m.event_id
 and c.tournament_id=m.tournament_id and c.active and (c.expires_at is null or c.expires_at>now()) for update;
 if not found then raise exception 'Hãy tạo mã bảng còn hiệu lực trước khi cấp mã trận.'; end if;
 select pin into result from pantry_access.match_passes where match_id=p_match;
 if found then return result; end if;
 for i in 1..10 loop
  result:=lpad((('x'||substr(replace(gen_random_uuid()::text,'-',''),1,12))::bit(48)::bigint % 1000000)::text,6,'0');
  insert into pantry_access.match_passes(match_id,access_id,pin) values(p_match,access_id,result) on conflict do nothing;
  if found then return result; end if;
 end loop;
 raise exception 'Không thể tạo mã. Thử lại.';
end $$;

create function public.claim_match_pass(p_group uuid,p_match uuid,p_name text,p_code text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare pass pantry_access.match_passes; s public.referee_sessions; m public.matches;
begin
 if length(trim(coalesce(p_name,''))) not between 2 and 80 then raise exception 'Nhập tên trọng tài từ 2 đến 80 ký tự.'; end if;
 select * into m from public.matches where id=p_match and group_id=p_group and stage='group' and status in ('scheduled','playing');
 if not found then return null; end if;
 select k.* into pass from pantry_access.match_passes k join public.referee_access_codes c on c.id=k.access_id
 where k.match_id=m.id and c.group_id=m.group_id and c.event_id=m.event_id and c.tournament_id=m.tournament_id
 and c.active and (c.expires_at is null or c.expires_at>now()) for update of c,k;
 if not found or pass.locked_until>now() then return null; end if;
 if pass.pin is distinct from trim(p_code) then
  update pantry_access.match_passes set failures=(failures+1)%10,
   locked_until=case when failures>=9 then now()+interval '5 minutes' end where match_id=p_match;
  return null;
 end if;
 update pantry_access.match_passes set failures=0,locked_until=null where match_id=p_match;
 insert into public.referee_sessions(access_code_id,tournament_id,event_id,group_id,referee_name,single_match_id)
 values(pass.access_id,m.tournament_id,m.event_id,m.group_id,trim(p_name),m.id) returning * into s;
 return (select to_jsonb(v) from public.get_referee_session(s.id) v);
end $$;

create function public.referee_logout(p_token uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare gid uuid;
begin
 select group_id into gid from public.referee_sessions where id=p_token;
 if not found then return true; end if;
 perform pg_advisory_xact_lock(hashtextextended(gid::text,71513));
 update public.referee_sessions set active=false where id=p_token and active;
 delete from public.referee_match_controllers where referee_session_id=p_token;
 return true;
end $$;

create function public.referee_desk(p_token uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('match_id',s.single_match_id,'max_playing',case when exists(
 select from pantry_access.match_passes k where k.access_id=s.access_code_id) then 2 else 1 end)
 from public.get_referee_session(p_token) v join public.referee_sessions s on s.id=v.session_token
$$;
revoke all on function public.referee_match_pass(uuid,uuid),public.claim_match_pass(uuid,uuid,text,text),public.referee_logout(uuid),public.referee_desk(uuid) from public;
grant execute on function public.referee_match_pass(uuid,uuid),public.claim_match_pass(uuid,uuid,text,text),public.referee_logout(uuid),public.referee_desk(uuid) to anon,authenticated;
revoke execute on function public.claim_secondary_referee_access(uuid,text,text),public.manage_secondary_referee_code(uuid,uuid,text,uuid),public.admin_event_secondary_referee_codes(uuid) from public,anon,authenticated;

-- Guard every match action, including completed score corrections and MLP.
create function pantry_access.check_match_scope(token uuid,mid uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if token is not null and exists(select from public.referee_sessions s where s.id=token
  and s.single_match_id is not null and s.single_match_id is distinct from mid)
 then raise exception 'Mã này chỉ dùng cho trận đã chọn.' using errcode='42501'; end if;
end $$;
revoke all on function pantry_access.check_match_scope(uuid,uuid) from public,anon,authenticated;
-- Retain the deployed scoring and camera logic, injecting the check before any writes.
do $$
declare r record; original text; patched text; total int:=0;
begin
 for r in select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where (n.nspname='public' and p.proname in ('referee_live_start','referee_live_adjust','referee_live_finish',
 'referee_submit_score','referee_submit_mlp_game','referee_match_state','referee_continue_match','referee_match_timeouts'))
 or (n.nspname='pantry_camera' and p.proname in ('start_group','save_live_game'))
 or (n.nspname='pantry_access' and p.proname='dream_order')
 loop
  original:=pg_get_functiondef(r.oid);
  patched:=regexp_replace(original,'\mbegin\M','begin perform pantry_access.check_match_scope('||
   case when r.proname='dream_order' then 'p_token,p_match' else 'p_session_token,p_match_id' end||');','i');
  if patched=original then raise exception 'Missing guard %',r.proname; end if;
  execute patched;
  total:=total+1;
 end loop;
 if total<>11 then raise exception 'Unexpected referee API'; end if;
 for r in select oid,proname from pg_proc where pronamespace='public'::regnamespace
 and proname in ('_referee_group_playing_capacity','_ownership_original_referee_live_start','_ownership_original_referee_live_state','referee_match_ownership')
 loop
  original:=pg_get_functiondef(r.oid);
  patched:=case r.proname
   when '_ownership_original_referee_live_state' then replace(original,'limit 1;', 'and (v_session.single_match_id is null or m.id=v_session.single_match_id) order by exists(select 1 from public.referee_match_controllers k where k.match_id=m.id and k.referee_session_id=p_session_token) desc limit 1;')
   when 'referee_match_ownership' then replace(original,'and m.group_id=session.group_id','and (session.single_match_id is null or session.single_match_id=m.id) and m.group_id=session.group_id')
   else replace(original,'when c.secondary_enabled then 2','when exists(select from pantry_access.match_passes k where k.access_id=c.id) then 2') end;
  if patched=original then raise exception 'Unexpected definition %',r.proname; end if;
  execute patched;
 end loop;
end $$;
