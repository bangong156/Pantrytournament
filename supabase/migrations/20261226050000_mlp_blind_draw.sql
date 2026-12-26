-- A preview is committed in one transaction. Never move an assigned team.
create function pantry_access.save_mlp_draw(p_event uuid,p_groups jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare
 tid uuid; g jsonb; entry jsonb; gid uuid; team uuid; person record;
 n integer:=0; seq integer:=0; idx integer; player_name text; sex text;
 occupied text[]; original uuid[]; seen uuid[]:='{}'; old_groups uuid[]; visited uuid[]:='{}';
begin
 if auth.uid() is null or pantry_access.can_operate_event(p_event) is not true
    or public._competition_write_scope(p_event) is not true then
   raise exception 'Bạn không có quyền chia đội cho nội dung này.' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_event::text,0));
 select tournament_id into tid from public.tournament_events
  where id=p_event and format='mlp' and is_started is not true for update;
 if tid is null or not exists(select 1 from public.mlp_configs where event_id=p_event and members_per_team=4 and style='basic')
    or (select array_agg(gender::text order by slot_order) from public.mlp_slots where event_id=p_event)
       is distinct from array['male','male','female','female'] then
   raise exception 'Cần MLP Cơ bản chưa bắt đầu với thứ tự Nam 1, Nam 2, Nữ 1, Nữ 2.';
 end if;
 if exists(select 1 from public.matches where event_id=p_event) then
   raise exception 'Nội dung đã có lịch đấu. Không thể chia thêm đội.';
 end if;
 if jsonb_typeof(p_groups) is distinct from 'array' or jsonb_array_length(p_groups)<1 then raise exception 'Thiếu bảng.'; end if;
 original:=array(select id from public.teams where event_id=p_event);
 old_groups:=array(select id from public.groups where event_id=p_event);
 occupied:=array(select lower(btrim(p.full_name)) from public.players p join public.team_members m on m.player_id=p.id where m.event_id=p_event);
 for g in select value from jsonb_array_elements(p_groups) loop
   seq:=seq+1;
   gid:=(g->>'id')::uuid;
   if cardinality(old_groups)>0 then
     if gid is null or not gid=any(old_groups) or gid=any(visited) then raise exception 'Danh sách bảng đã thay đổi. Vui lòng tải lại.'; end if;
     visited:=array_append(visited,gid);
   else
     if gid is not null or coalesce(g->>'name','') !~ '^[A-Z]+$' then raise exception 'Bảng không hợp lệ.'; end if;
     insert into public.groups(tournament_id,event_id,name,group_order) values(tid,p_event,g->>'name',seq) returning id into gid;
   end if;
   if jsonb_typeof(g->'teams') is distinct from 'array' then raise exception 'Thiếu danh sách đội.'; end if;
   for entry in select value from jsonb_array_elements(g->'teams') loop
     team:=(entry->>'id')::uuid;
     if team is not null then
       if not team=any(original) or team=any(seen) then raise exception 'Danh sách đội đã thay đổi. Vui lòng tải lại.'; end if;
       seen:=array_append(seen,team);
       if exists(select 1 from public.group_teams where event_id=p_event and team_id=team) then
         if not exists(select 1 from public.group_teams where event_id=p_event and team_id=team and group_id=gid) then
           raise exception 'Đội đã đổi bảng. Vui lòng tải lại.';
         end if;
         continue;
       end if;
     else
       if jsonb_typeof(entry->'players') is distinct from 'array' or jsonb_array_length(entry->'players')<>4
          or nullif(btrim(entry->>'name'),'') is null then raise exception 'Mỗi đội cần tên và đủ 4 VĐV.'; end if;
       insert into public.teams(tournament_id,event_id,name) values(tid,p_event,btrim(entry->>'name')) returning id into team;
       for idx in 0..3 loop
         player_name:=regexp_replace(btrim(entry->'players'->>idx),'[[:space:]]+',' ','g');
         if nullif(btrim(player_name),'') is null or lower(player_name)=any(occupied) then raise exception 'Tên trống hoặc trùng VĐV: %',player_name; end if;
         occupied:=array_append(occupied,lower(player_name));
         sex:=case when idx<2 then 'male' else 'female' end;
         select * into person from pantry_access.roster_player(tid,player_name,sex);
         if person.id is null or (person.gender in ('male','female') and person.gender<>sex) then
           raise exception 'Kiểm tra giới tính hoặc thêm biệt danh cho VĐV trùng tên: %',player_name;
         end if;
         insert into public.team_members(event_id,team_id,player_id,slot_order) values(p_event,team,person.id,idx+1);
       end loop;
       n:=n+1;
     end if;
     insert into public.group_teams(event_id,group_id,team_id) values(p_event,gid,team);
   end loop;
 end loop;
 if n=0 or cardinality(original)<>cardinality(seen) or cardinality(old_groups)<>cardinality(visited) then
   raise exception 'Danh sách đã thay đổi. Vui lòng tải lại trước khi chia.';
 end if;
 return n;
end $$;
create function public.pantry_save_mlp_draw(p_event uuid,p_groups jsonb) returns integer
language sql security invoker set search_path=''
begin atomic
 select pantry_access.save_mlp_draw(p_event,p_groups);
end;
revoke all on function pantry_access.save_mlp_draw(uuid,jsonb),public.pantry_save_mlp_draw(uuid,jsonb) from public,anon;
grant execute on function pantry_access.save_mlp_draw(uuid,jsonb),public.pantry_save_mlp_draw(uuid,jsonb) to authenticated;
