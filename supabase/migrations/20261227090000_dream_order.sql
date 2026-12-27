create table pantry_access.dream_orders (
 game_id uuid primary key references public.mlp_games(id) on delete cascade,
 lineup uuid[] not null,
 revision integer not null default 1
);
alter table pantry_access.dream_orders enable row level security;
revoke all on pantry_access.dream_orders from public,anon,authenticated;

create function pantry_access.dream_order(p_match uuid,p_token uuid,p_order uuid[],p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 m public.matches%rowtype; anchor uuid; ids uuid[]; labels text[]; prev uuid[];
 rev integer:=0; editable boolean:=true; saved boolean;
begin
 select * into m from public.matches where id=p_match and stage='group' for update;
 if not found or public._competition_write_scope(m.event_id) is not true then raise exception 'Sai trận đấu.'; end if;
 if p_token is null then
  if auth.uid() is null or pantry_access.can_operate_event(m.event_id) is not true then
   raise exception 'Bạn không có quyền điều hành trận này.' using errcode='42501';
  end if;
 else
  if not exists(select 1 from public.get_referee_session(p_token) v
   join public.referee_sessions s on s.id=v.session_token
   where s.event_id=m.event_id and v.group_id=m.group_id and v.tournament_id=m.tournament_id)
  then raise exception 'Vui lòng đăng nhập lại trọng tài.' using errcode='42501'; end if;
  if m.status='playing' or exists(select from public.referee_match_controllers where match_id=m.id) then
   editable:=exists(select from public.referee_match_controllers where match_id=m.id and referee_session_id=p_token);
  end if;
 end if;
 select id into anchor from public.mlp_games where match_id=m.id and game_order=4;
 if anchor is null or not exists(
  select 1 from public.mlp_games where match_id=m.id and game_order between 1 and 4
  having count(*)=4 and count(*) filter(where winner_team_id=m.team1_id)=2
  and count(*) filter(where winner_team_id=m.team2_id)=2
 ) then raise exception 'Chỉ xếp thứ tự khi hòa 2–2.'; end if;
 editable:=editable and m.status<>'completed' and not exists(select from public.mlp_games where match_id=m.id and game_order=5);
 select array_agg(tm.player_id order by tm.team_id=m.team2_id,tm.slot_order),
        array_agg(p.full_name order by tm.team_id=m.team2_id,tm.slot_order)
 into ids,labels from public.team_members tm join public.players p on p.id=tm.player_id
 where tm.event_id=m.event_id and tm.team_id in (m.team1_id,m.team2_id)
 having count(*) filter(where tm.team_id=m.team1_id)=4 and count(*) filter(where tm.team_id=m.team2_id)=4
 and count(distinct tm.player_id)=8;
 if ids is null then raise exception 'Mỗi đội cần đủ 4 VĐV khác nhau.'; end if;
 select lineup,revision into prev,rev from pantry_access.dream_orders where game_id=anchor;
 rev:=coalesce(rev,0);
 if p_order is not null then
  if editable is not true then raise exception 'Trận đã kết thúc hoặc do trọng tài khác phụ trách.'; end if;
  if rev is distinct from p_revision then raise exception 'Thứ tự đã thay đổi. Hãy đóng và mở lại bảng xếp lượt.'; end if;
  if array_ndims(p_order) is distinct from 1 or array_lower(p_order,1)<>1 or cardinality(p_order)<>8
    or not (ids[1:4] <@ p_order[1:4] and ids[5:8] <@ p_order[5:8])
  then raise exception 'Kiểm tra lại 4 VĐV của mỗi đội.'; end if;
  rev:=rev+1;
  insert into pantry_access.dream_orders(game_id,lineup,revision) values(anchor,p_order,rev)
    on conflict(game_id) do update set lineup=excluded.lineup,revision=excluded.revision;
  prev:=p_order;
 end if;
 saved:=prev is not null and ids[1:4] <@ prev[1:4] and ids[5:8] <@ prev[5:8];
 return jsonb_build_object('ids',ids,'names',labels,'lineup',case when saved then prev else ids end,
  'revision',rev,'saved',saved,'editable',editable);
end $$;
create function public.pantry_dream_order(p_match uuid,p_token uuid,p_order uuid[],p_revision integer)
returns jsonb language sql security invoker set search_path=''
begin atomic
 select pantry_access.dream_order(p_match,p_token,p_order,p_revision);
end;
revoke all on function public.pantry_dream_order(uuid,uuid,uuid[],integer),pantry_access.dream_order(uuid,uuid,uuid[],integer) from public;
grant execute on function public.pantry_dream_order(uuid,uuid,uuid[],integer),pantry_access.dream_order(uuid,uuid,uuid[],integer) to authenticated,anon;
