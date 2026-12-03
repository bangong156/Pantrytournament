alter table public.tournament_events add column consolation_of uuid;
alter table public.tournament_events add constraint tournament_events_consolation_parent
  foreign key (consolation_of,tournament_id) references public.tournament_events(id,tournament_id) on delete cascade;
create unique index tournament_events_consolation_once on public.tournament_events(consolation_of)
  where consolation_of is not null;

create function pantry_knockout.consolation_pool(p_event uuid)
returns table(id uuid,name text,reason text)
language sql stable set search_path='' as $$
  select t.id,t.name::text,case when loss.match_code is not null then 'Thua '||loss.match_code
    else 'Bị loại vòng bảng' end
  from public.teams t
  join public.knockout_decisions d on d.event_id=t.event_id and d.state='generated'
  left join lateral (
    select m.match_code from public.matches m
    where m.event_id=p_event and m.id=any(d.match_ids)
      and m.stage in ('playoff','round_of_16','quarterfinal','semifinal')
      and m.status='completed' and m.winner_id in (m.team1_id,m.team2_id)
      and t.id in (m.team1_id,m.team2_id) and t.id<>m.winner_id
    order by m.scheduled_order desc limit 1
  ) loss on true
  where t.event_id=p_event
    and not exists (
      select 1 from public.matches m where m.event_id=p_event and m.id=any(d.match_ids)
        and t.id in (m.team1_id,m.team2_id) and (m.status<>'completed' or m.stage='final')
    )
    and (loss.match_code is not null or (
      exists(select 1 from public.group_teams gt where gt.event_id=p_event and gt.team_id=t.id)
      and not exists(select 1 from public.matches m where m.event_id=p_event and m.id=any(d.match_ids)
        and t.id in (m.team1_id,m.team2_id))
      and not exists(select 1 from jsonb_array_elements(d.snapshot->'qualifiers') q
        where q->>'team_id'=t.id::text)
      and not exists(select 1 from pantry_knockout.entrant_replacements r
        where r.match_id=any(d.match_ids) and r.original_team_id=t.id)
    ))
  order by t.name,t.id;
$$;

create function pantry_knockout.read_consolation_pool(p_event uuid)
returns table(id uuid,name text,reason text)
language plpgsql stable security definer set search_path='' as $$
begin
  perform pantry_knockout.authorize(p_event);
  return query select * from pantry_knockout.consolation_pool(p_event);
end $$;

create function pantry_knockout.create_consolation(p_event uuid,p_round text,p_team_ids uuid[])
returns uuid language plpgsql security definer set search_path='' as $$
declare parent public.tournament_events%rowtype; child uuid; picked uuid; clone uuid; match_id uuid;
  team_ids uuid[]:='{}'; created_matches uuid[]:='{}'; n integer; opening integer;
  round_name text; match_code text; home uuid; away uuid; source1 uuid; source2 uuid;
  original_headers text:=current_setting('request.headers',true);
begin
  perform pantry_knockout.authorize(p_event);
  perform pantry_knockout.lock_event(p_event);
  select * into parent from public.tournament_events where id=p_event for share;
  if not found or parent.format<>'doubles' or parent.consolation_of is not null then
    raise exception 'Chỉ tạo giải phụ từ nội dung đánh đôi chính.';
  end if;
  if exists(select 1 from public.tournament_events where consolation_of=p_event) then
    raise exception 'Nội dung này đã có giải phụ.' using errcode='PT409';
  end if;
  n:=case p_round when 'quarterfinal' then 8 when 'semifinal' then 4 end;
  if n is null or cardinality(p_team_ids) is distinct from n
     or (select count(distinct value) from unnest(p_team_ids) value)<>n then
    raise exception 'Chọn đủ 8 đội khác nhau cho Tứ kết hoặc 4 đội cho Bán kết.';
  end if;
  if exists(select 1 from unnest(p_team_ids) picked_id
    where not exists(select 1 from pantry_knockout.consolation_pool(p_event) pool where pool.id=picked_id)) then
    raise exception 'Có đội chưa bị loại hoặc danh sách đã thay đổi.' using errcode='PT409';
  end if;
  insert into public.tournament_events(tournament_id,name,format,expected_team_count,sort_order,status,consolation_of)
    values(parent.tournament_id,'Giải phụ · '||left(parent.name,149),'doubles',n,
      (select coalesce(max(sort_order),-1)+1 from public.tournament_events where tournament_id=parent.tournament_id),
      'knockout',p_event)
    returning id into child;
  perform set_config('request.headers',jsonb_set(coalesce(nullif(original_headers,''),'{}')::jsonb,
    '{x-client-info}',to_jsonb('pantry-event/'||child::text))::text,true);
  foreach picked in array p_team_ids loop
    insert into public.teams(event_id,tournament_id,name,registration_order)
      select child,parent.tournament_id,t.name,cardinality(team_ids)+1
      from public.teams t where t.id=picked and t.event_id=p_event returning id into clone;
    insert into public.team_members(event_id,team_id,player_id,slot_order,is_substitute)
      select child,clone,player_id,slot_order,is_substitute from public.team_members
      where event_id=p_event and team_id=picked;
    team_ids:=array_append(team_ids,clone);
  end loop;
  insert into public.knockout_decisions(event_id,group_count,format_version,revision,state,snapshot,resolved_at)
    values(child,n/2,'pantry-knockout-v1',1,'resolved',
      jsonb_build_object('standings','[]'::jsonb,'qualifiers','[]'::jsonb,'wildcard_candidates','[]'::jsonb,
        'draws','[]'::jsonb,'consolation_team_ids',to_jsonb(team_ids)),clock_timestamp());
  opening:=n/2;
  for i in 1..n-1 loop
    home:=null; away:=null; source1:=null; source2:=null;
    if i<=opening then
      round_name:=p_round;
      match_code:=(case when p_round='quarterfinal' then 'QF-' else 'SF-' end)||i;
      home:=team_ids[2*i-1]; away:=team_ids[2*i];
    elsif i=n-1 then
      round_name:='final'; match_code:='F-1';
      source1:=created_matches[i-2]; source2:=created_matches[i-1];
    else
      round_name:='semifinal'; match_code:='SF-'||(i-opening);
      source1:=created_matches[2*(i-opening)-1]; source2:=created_matches[2*(i-opening)];
    end if;
    insert into public.matches(event_id,tournament_id,match_code,stage,scheduled_order,status,
      team1_id,team2_id,team1_source_match_id,team2_source_match_id)
      values(child,parent.tournament_id,match_code,round_name,i,'scheduled',home,away,source1,source2)
      returning id into match_id;
    created_matches:=array_append(created_matches,match_id);
  end loop;
  update public.knockout_decisions set state='generated',match_ids=created_matches where event_id=child;
  set constraints all immediate;
  perform set_config('request.headers',coalesce(original_headers,''),true);
  return child;
end $$;

create function public.pantry_consolation_pool(p_event uuid)
returns table(id uuid,name text,reason text) language sql security invoker set search_path='' as $$
  select * from pantry_knockout.read_consolation_pool(p_event)
$$;
create function public.pantry_create_consolation(p_event uuid,p_round text,p_team_ids uuid[])
returns uuid language sql security invoker set search_path='' as $$
  select pantry_knockout.create_consolation(p_event,p_round,p_team_ids)
$$;
revoke all on function pantry_knockout.consolation_pool(uuid),pantry_knockout.read_consolation_pool(uuid),
  pantry_knockout.create_consolation(uuid,text,uuid[]),public.pantry_consolation_pool(uuid),
  public.pantry_create_consolation(uuid,text,uuid[]) from public,anon,authenticated,service_role;
grant execute on function pantry_knockout.read_consolation_pool(uuid),pantry_knockout.create_consolation(uuid,text,uuid[]),
  public.pantry_consolation_pool(uuid),public.pantry_create_consolation(uuid,text,uuid[]) to authenticated;

create function pantry_knockout.check_consolation_graph(e uuid,d public.knockout_decisions)
returns void language plpgsql set search_path='' as $$
declare ids uuid[];
begin
  perform pantry_knockout.require_supported_scoring(e);
  select array_agg(id order by scheduled_order) into ids from public.matches where event_id=e;
  if ids is distinct from d.match_ids or cardinality(ids) not in (3,7) then
    raise exception 'Danh sách trận giải phụ khác nhánh đã chốt.' using errcode='PT409';
  end if;
  if (select jsonb_agg(slot.team_id order by m.scheduled_order,slot.side)
      from public.matches m cross join lateral (values
        (1,m.team1_source_match_id,m.team1_id),(2,m.team2_source_match_id,m.team2_id)
      ) slot(side,source_id,team_id)
      where m.event_id=e and slot.source_id is null) is distinct from d.snapshot->'consolation_team_ids'
    or exists(select 1 from public.matches m cross join lateral (values
        (m.team1_source_match_id,m.team1_id),(m.team2_source_match_id,m.team2_id)
      ) slot(source_id,team_id)
      left join public.matches src on src.id=slot.source_id and src.event_id=e
      where m.event_id=e and slot.source_id is not null and
        (src.id is null or slot.team_id is distinct from (case when src.status='completed' then src.winner_id end)))
    or exists(select 1 from public.matches m where m.event_id=e and m.status='completed'
      and (m.winner_id is null or m.winner_id is distinct from m.team1_id and m.winner_id is distinct from m.team2_id)) then
    raise exception 'Đội thi đấu khác nhánh giải phụ hoặc kết quả chưa được chuyển vòng.' using errcode='PT409';
  end if;
end $$;
revoke all on function pantry_knockout.check_consolation_graph(uuid,public.knockout_decisions)
  from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION pantry_knockout.check_graph()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e uuid; d public.knockout_decisions%rowtype; ids uuid[]; expected integer; series boolean;
begin
  e:=case when tg_op='DELETE' then old.event_id else new.event_id end;
  if not exists(select 1 from public.tournament_events where id=e) then return null; end if;
  select * into d from public.knockout_decisions where event_id=e;
  if not found then return null; end if;
  if d.state<>'generated' then
    -- A previously managed bracket cannot be deactivated by committing the
    -- intermediate regeneration state. Full event deletion still returns above.
    if tg_table_name='knockout_decisions' and tg_op='UPDATE' then
      if old.state='generated' then
        raise exception 'Regeneration must finish atomically in generated state' using errcode='PT409';
      end if;
    end if;
    -- Draft metadata must not constrain any ordinary legacy match/subgame write.
    if tg_table_name<>'knockout_decisions' then return null; end if;
  else
    if tg_table_name='matches' then
      if tg_op='DELETE' then
        if old.stage='group' then return null; end if;
      elsif new.stage='group' and (tg_op='INSERT' or old.stage='group') then
        return null;
      end if;
    elsif tg_table_name='mlp_games' then
      if not exists(select 1 from public.matches m where m.event_id=e and m.stage<>'group'
          and ((tg_op<>'INSERT' and m.id=old.match_id)
            or (tg_op<>'DELETE' and m.id=new.match_id))) then return null; end if;
    end if;
    perform pantry_knockout.require_supported_scoring(e);
  end if;
  if exists(select 1 from public.tournament_events where id=e and consolation_of is not null) then
    if d.state='generated' then perform pantry_knockout.check_consolation_graph(e,d); end if;
    return null;
  end if;
  -- Validate snapshot identity/shape without introducing any ranking formula.
  if jsonb_array_length(d.snapshot->'standings')<>d.group_count
     or jsonb_array_length(d.snapshot->'qualifiers')<>
       (case d.group_count when 2 then 4 when 3 then 8 when 4 then 8 when 5 then 11 else 16 end) then
    raise exception 'Qualification snapshot size differs from its format';
  end if;
  if exists(select 1 from jsonb_array_elements(d.snapshot->'qualifiers') q
      left join public.teams t on t.id=(q->>'team_id')::uuid and t.event_id=e
      left join public.groups g on g.id=(q->>'group_id')::uuid and g.event_id=e
      where t.id is null or g.id is null
        or not (q ?& array['team_id','group_id','group_position','qualification_type',
                          'point_difference','points_scored','entry_stage'])
        or jsonb_typeof(q->'group_position') is distinct from 'number'
        or (q->>'group_position')::integer not between 1 and 3
        or jsonb_typeof(q->'point_difference') is distinct from 'number'
        or jsonb_typeof(q->'points_scored') is distinct from 'number'
        or jsonb_typeof(q->'qualification_type') is distinct from 'string'
        or jsonb_typeof(q->'entry_stage') is distinct from 'string'
        or q->>'qualification_type' not in ('group_winner','runner_up','wildcard_third')) then
    raise exception 'Invalid or cross-event qualification identity/metrics';
  end if;
  if exists(select 1 from jsonb_array_elements(d.snapshot->'qualifiers') q
      where q->>'qualification_type' is distinct from
        (case (q->>'group_position')::integer when 1 then 'group_winner'
          when 2 then 'runner_up' else 'wildcard_third' end)
      or q->>'entry_stage' is distinct from
        (case when d.group_count=2 then 'semifinal' when d.group_count in (3,4) then 'quarterfinal'
          when d.group_count=5 and (q->>'group_position')::integer=1 then 'quarterfinal'
          when d.group_count=5 then 'playoff' else 'round_of_16' end)) then
    raise exception 'Qualifier entry metadata differs from the supported format';
  end if;
  if d.state='resolved' then
    return null;
  end if;
  select coalesce(array_agg(id order by id),'{}'::uuid[]) into ids
    from public.matches where event_id=e and stage<>'group';
  select knockout_series into series from public.tournament_events where id=e;
  expected:=case d.group_count when 2 then 3 when 3 then 7 when 4 then 7 when 5 then 10 else 15 end;
  if cardinality(ids)<>expected+(case when series then 7 else 0 end) or ids is distinct from
      (select array_agg(x order by x) from unnest(d.match_ids) x) then
    raise exception 'Generated bracket membership differs from the saved revision' using errcode='PT409';
  end if;
  if exists(select 1 from public.matches where event_id=e and stage<>'group' and (
      group_id is not null or stage not in ('playoff','round_of_16','quarterfinal','semifinal','final'))) then
    raise exception 'Invalid managed knockout stage/group';
  end if;
  if (select count(*) from public.matches where event_id=e and stage='playoff' and match_code not like 'B-%')<>
       (case when d.group_count=5 then 3 else 0 end)
     or (select count(*) from public.matches where event_id=e and stage='round_of_16' and match_code not like 'B-%')<>
       (case when d.group_count>=6 then 8 else 0 end)
     or (select count(*) from public.matches where event_id=e and stage='quarterfinal' and match_code not like 'B-%')<>(case when d.group_count=2 then 0 else 4 end)
     or (select count(*) from public.matches where event_id=e and stage='semifinal' and match_code not like 'B-%')<>2
     or (select count(*) from public.matches where event_id=e and stage='final' and match_code not like 'B-%')<>1 then
    raise exception 'Round counts differ from the qualification format';
  end if;
  if (select count(*) from public.matches where event_id=e and stage<>'group' and match_code like 'B-%')<>(case when series then 7 else 0 end)
     or (series and (select array_agg(stage::text order by stage::text) from public.matches where event_id=e and stage<>'group' and match_code like 'B-%')
          is distinct from array['final','quarterfinal','quarterfinal','quarterfinal','quarterfinal','semifinal','semifinal']) then
    raise exception 'Invalid Seri B round counts';
  end if;
  -- Strict adjacent-stage edges prevent cycles (including multi-node cycles).
  if exists(
    select 1 from public.matches m
    cross join lateral (values(1,m.team1_source_match_id,m.team1_id),(2,m.team2_source_match_id,m.team2_id)) slot(side,source_id,team_id)
    left join pantry_knockout.entrant_replacements r on r.match_id=m.id and r.side=slot.side
    left join public.matches s on s.id=slot.source_id and s.event_id=m.event_id
    where m.event_id=e and m.stage<>'group' and slot.source_id is not null and (
      s.id is null or (s.match_code like 'B-%')<>(m.match_code like 'B-%') or not (
        (m.stage='quarterfinal' and m.match_code not like 'B-%' and ((d.group_count=5 and s.stage='playoff')
          or (d.group_count>=6 and s.stage='round_of_16')))
        or (m.stage='semifinal' and s.stage='quarterfinal')
        or (m.stage='final' and s.stage='semifinal'))
      or slot.team_id is distinct from (case when s.status='completed' then coalesce(r.replacement_team_id,s.winner_id) end))
  ) then
    raise exception 'Source path/participant mismatch; advance in the same transaction' using errcode='PT409';
  end if;
  if exists(select 1 from (
      select team1_source_match_id id from public.matches where event_id=e
      union all select team2_source_match_id from public.matches where event_id=e
    ) sources where id is not null group by id having count(*)<>1) then
    raise exception 'An upstream winner may feed only one slot';
  end if;
  if exists(select 1 from public.matches m where m.event_id=e and (
      ((m.stage='final' or (m.stage='semifinal' and d.group_count<>2)) and (m.team1_source_match_id is null or m.team2_source_match_id is null))
      or (m.stage='quarterfinal' and m.match_code not like 'B-%' and d.group_count>=6 and
          (m.team1_source_match_id is null or m.team2_source_match_id is null)))) then
    raise exception 'Missing downstream source';
  end if;
  if d.group_count=5 and (select count(*) from public.matches m
      cross join lateral (values(m.team1_source_match_id),(m.team2_source_match_id)) slot(id)
      where m.event_id=e and m.stage='quarterfinal' and slot.id is not null)<>3 then
    raise exception 'Five-group QF requires exactly three playoff sources and five direct entrants';
  end if;
  -- A direct entry appears exactly once. The snapshot determines the entrants;
  -- actual qualification/ranking and draw semantics belong to the future engine.
  if exists(select 1 from public.matches m
      cross join lateral (values(m.team1_source_match_id,m.team1_id),
                                (m.team2_source_match_id,m.team2_id)) slot(source_id,team_id)
      where m.event_id=e and m.stage<>'group' and slot.source_id is null and slot.team_id is null) then
    raise exception 'Direct entrant cannot be null';
  end if;
  if (select array_agg(coalesce(r.original_team_id,slot.team_id) order by coalesce(r.original_team_id,slot.team_id)) from public.matches m
      cross join lateral (values(1,m.team1_source_match_id,m.team1_id),(2,m.team2_source_match_id,m.team2_id)) slot(side,source_id,team_id)
      left join pantry_knockout.entrant_replacements r on r.match_id=m.id and r.side=slot.side
      where m.event_id=e and m.stage<>'group' and m.match_code not like 'B-%' and slot.source_id is null)
     is distinct from (select array_agg((q->>'team_id')::uuid order by (q->>'team_id')::uuid)
       from jsonb_array_elements(d.snapshot->'qualifiers') q) then
    raise exception 'Direct entrants differ from the saved qualification decision';
  end if;
  if series and (
    select array_agg(coalesce(r.original_team_id,slot.team_id) order by coalesce(r.original_team_id,slot.team_id)) from public.matches m
    cross join lateral (values(1,m.team1_source_match_id,m.team1_id),(2,m.team2_source_match_id,m.team2_id)) slot(side,source_id,team_id)
      left join pantry_knockout.entrant_replacements r on r.match_id=m.id and r.side=slot.side
    where m.event_id=e and m.stage<>'group' and m.match_code like 'B-%' and slot.source_id is null
  ) is distinct from pantry_knockout.series_b_ids(d.snapshot,d.group_count) then
    raise exception 'Seri B entrants differ from the standings';
  end if;
  if exists(select 1 from public.matches m
      cross join lateral (values(1,m.team1_source_match_id,m.team1_id),(2,m.team2_source_match_id,m.team2_id)) slot(side,source_id,team_id)
      left join pantry_knockout.entrant_replacements r on r.match_id=m.id and r.side=slot.side
      join lateral jsonb_array_elements(d.snapshot->'qualifiers') q
        on (q->>'team_id')::uuid=coalesce(r.original_team_id,slot.team_id)
      where m.event_id=e and m.stage<>'group' and slot.source_id is null
        and m.stage is distinct from q->>'entry_stage') then
    raise exception 'Direct entrant is placed in the wrong entry round';
  end if;
  if exists(select 1 from jsonb_array_elements(d.snapshot->'qualifiers') q
      group by q->>'team_id' having count(*)>1) then
    raise exception 'Duplicate qualified team';
  end if;
  if exists(select 1 from public.matches m where m.event_id=e and m.stage<>'group'
      and (m.status in ('playing','completed') or pantry_knockout.has_play(m.id))
      and (m.team1_id is null or m.team2_id is null or m.team1_id=m.team2_id)) then
    raise exception 'Started match participants must be resolved and distinct';
  end if;
  if exists(select 1 from public.matches m where m.event_id=e and m.stage<>'group'
      and m.status='completed' and (m.winner_id is null or
        m.winner_id is distinct from m.team1_id and m.winner_id is distinct from m.team2_id)) then
    raise exception 'Completed parent winner must be a participant';
  end if;
  return null;
end $function$;
