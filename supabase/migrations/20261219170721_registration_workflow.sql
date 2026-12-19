-- Stable public identifiers, independent of score sorting and display name edits.
create table pantry_access.athlete_numbers (
  athlete_id uuid primary key references public.pantry_ph_athletes(ph_id) on delete cascade,
  seq bigint generated always as identity unique
);
create table pantry_access.registration_limits (
  event_id uuid primary key references public.tournament_events(id) on delete cascade,
  ceiling numeric(6,3) check (ceiling between 0 and 20),
  allowance numeric(6,3) not null default 0 check (allowance between 0 and 20),
  slots integer check (slots between 1 and 10000),
  closed boolean not null default false
);
alter table pantry_access.athlete_numbers enable row level security;
alter table pantry_access.registration_limits enable row level security;
revoke all on pantry_access.athlete_numbers,pantry_access.registration_limits from public,anon,authenticated;
insert into pantry_access.athlete_numbers(athlete_id)
select ph_id from public.pantry_ph_athletes order by source_rank,ph_id;
create function pantry_access.issue_number() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into pantry_access.athlete_numbers(athlete_id) values(new.ph_id);
  return new;
end $$;
create trigger issue_number after insert on public.pantry_ph_athletes
for each row execute function pantry_access.issue_number();

insert into pantry_access.registration_limits(event_id,ceiling)
select e.id,case lower(e.name) when 'hỗn hợp 5.4' then 5.4 else 6.5 end
from public.tournament_events e join public.tournaments t on t.id=e.tournament_id
where t.name='Pantry First Step 2027 CUP' and t.start_date=date '2027-01-01'
and lower(e.name) in ('hỗn hợp 5.4','hỗn hợp 6.5');

alter table public.pantry_event_requests
 add column approval_rating jsonb,
 add column registration_paid boolean not null default false,
 add column withdrawn boolean not null default false;

create view pantry_access.directory_cards with (security_invoker=true) as
select d.ph_id,coalesce(d.custom_display_name,d.display_name) as display_name,
 nullif(p.nickname,'') nickname,
 'PT-'||lpad(n.seq::text,greatest(4,length(n.seq::text)),'0') code,
 coalesce(nullif(d.custom_avatar_url,''),nullif(d.avatar_url,''),p.portrait_url) avatar_url,
 d.directory_gender,
 pantry_access.directory_display_rating(d.doubles_1,d.doubles_2,d.ph_doubles,d.mmp_score,d.lg_score,d.ypp_score) doubles,
 pantry_access.directory_display_rating(d.mixed_1,d.mixed_2,d.ph_mixed,d.mmp_score,d.lg_score,d.ypp_score) mixed
from public.pantry_ph_athletes d join pantry_access.athlete_numbers n on n.athlete_id=d.ph_id
left join public.pantry_athlete_profiles p on p.id=d.ph_id
where d.removed_at is null and d.merged_into is null;
revoke all on pantry_access.directory_cards from public,anon,authenticated;

create function pantry_access.registration_state(eid uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object(
 'ceiling',l.ceiling,'allowance',coalesce(l.allowance,0),'overrideSlots',l.slots,'slots',coalesce(l.slots,nullif(e.expected_team_count,0)),
 'used',(select count(*) from public.teams where event_id=e.id),
 'closed',coalesce(l.closed,false),
 'locked',coalesce(e.is_started,false) or coalesce(e.status,'draft')<>'draft' or t.status<>'draft'
    or exists(select 1 from public.groups where event_id=e.id)
    or exists(select 1 from public.matches where event_id=e.id),
 'openDate', t.start_date>=(now() at time zone 'Asia/Ho_Chi_Minh')::date)
 from public.tournament_events e join public.tournaments t on t.id=e.tournament_id
 left join pantry_access.registration_limits l on l.event_id=e.id where e.id=eid
$$;

create or replace function public.pantry_open_registrations() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('tournament_id',t.id,'tournament',t.name,'date',t.start_date,
 'event_id',e.id,'event',e.name,'format',e.format,'rules',r.settings) order by t.start_date,e.sort_order),'[]'::jsonb)
 from public.tournaments t join public.tournament_events e on e.tournament_id=t.id
 cross join lateral (select pantry_access.registration_state(e.id) settings offset 0) r
 where t.status='draft' and coalesce(e.status,'draft')='draft' and t.start_date>=(now() at time zone 'Asia/Ho_Chi_Minh')::date
 and not (r.settings->>'locked')::boolean and not (r.settings->>'closed')::boolean and e.consolation_of is null
$$;

create function pantry_access.busy_players(eid uuid, except_id uuid default null)
returns table(id uuid) language sql stable set search_path='' as $$
 select unnest(array[coalesce(r.directory_id,r.legacy_id),r.partner_directory_id])
 from public.pantry_event_requests r where r.event_id=eid and r.status in ('pending','approved') and r.id is distinct from except_id
 union
 select unnest(array[a.athlete_id,a.partner_id]) from public.pantry_athlete_entries a where a.event_id=eid
 union
 select coalesce(d.merged_into,l.athlete_id) from public.team_members m
 join pantry_access.athlete_roster_players l on l.player_id=m.player_id
 join public.pantry_ph_athletes d on d.ph_id=l.athlete_id where m.event_id=eid
$$;

create function pantry_access.pantry_registration_info(p_event uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('rules',pantry_access.registration_state(p_event),
 'busy',coalesce((select jsonb_agg(id) from pantry_access.busy_players(p_event) where id is not null),'[]'::jsonb))
$$;
create function pantry_access.pantry_directory_cards() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(c) order by c.code),'[]'::jsonb) from pantry_access.directory_cards c
$$;

create function pantry_access.pantry_set_limits(p_event uuid,p_ceiling numeric,p_allowance numeric,p_slots integer,p_closed boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if public.is_admin() is not true then raise exception 'Chỉ admin chính được sửa điều lệ.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_event::text,0));
 insert into pantry_access.registration_limits(event_id,ceiling,allowance,slots,closed)
 values (p_event,p_ceiling,p_allowance,p_slots,p_closed)
 on conflict(event_id) do update set ceiling=excluded.ceiling,allowance=excluded.allowance,slots=excluded.slots,closed=excluded.closed;
 return pantry_access.registration_state(p_event);
end $$;

-- Registration and review checks also apply to cached clients.
create function pantry_access.check_registration() returns trigger
language plpgsql security definer set search_path='' as $$
declare rules jsonb; first_id uuid:=coalesce(new.directory_id,new.legacy_id);
begin
 perform pg_advisory_xact_lock(hashtextextended(new.event_id::text,0));
 rules:=pantry_access.registration_state(new.event_id);
 if rules is null or (rules->>'locked')::boolean or (rules->>'closed')::boolean
    or not coalesce((rules->>'openDate')::boolean,false)
    or exists(select 1 from public.tournament_events where id=new.event_id and consolation_of is not null)
 then raise exception 'Nội dung đã đóng đăng ký hoặc đã chia bảng.'; end if;
 if exists(select 1 from pantry_access.busy_players(new.event_id,new.id) where id in (first_id,new.partner_directory_id))
 then raise exception 'VĐV hoặc partner đã có đơn ở nội dung này.'; end if;
 return new;
end $$;
create trigger check_registration before insert on public.pantry_event_requests
for each row execute function pantry_access.check_registration();

create function pantry_access.pair_snapshot(a uuid,b uuid,eid uuid) returns jsonb
language sql stable set search_path='' as $$
 with pair as (select x.code c1,y.code c2,x.display_name n1,y.display_name n2,
 case when x.directory_gender in ('male','female') and y.directory_gender in ('male','female')
 then case when x.directory_gender=y.directory_gender then 'doubles' else 'mixed' end end k,
 x.doubles d1,x.mixed m1,y.doubles d2,y.mixed m2
 from pantry_access.directory_cards x join pantry_access.directory_cards y on y.ph_id=b where x.ph_id=a),
 points as (select *,case k when 'mixed' then m1 when 'doubles' then d1 end s1,
 case k when 'mixed' then m2 when 'doubles' then d2 end s2 from pair)
 select jsonb_build_object('first',c1,'second',c2,'name1',n1,'name2',n2,'type',k,'a',s1,'b',s2,'total',s1+s2,
 'ceiling',l.ceiling,'allowance',coalesce(l.allowance,0),'at',now()) from points left join pantry_access.registration_limits l on l.event_id=eid
$$;

create function pantry_access.entry_state_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare first_id uuid:=coalesce(old.directory_id,old.legacy_id); rules jsonb;
begin
 if old.status='approved' and old.roster_team_id is not null and new.roster_team_id is null then
   -- FK ON DELETE SET NULL. Free just the legacy entry created for this request.
   delete from public.pantry_athlete_entries a where a.event_id=old.event_id and
    (a.athlete_id=first_id and (a.partner_id is null or a.partner_id=old.partner_directory_id)
     or a.athlete_id=old.partner_directory_id and a.partner_id is null);
   new.status:='rejected'; new.withdrawn:=true;
 elsif new.status='approved' and old.status='pending' then
   rules:=pantry_access.registration_state(new.event_id);
   if (rules->>'locked')::boolean then raise exception 'Nội dung đã chia bảng hoặc bắt đầu.'; end if;
   if (rules->>'used')::int >= (rules->>'slots')::int + (case when new.roster_team_id is null then 0 else 1 end)
      then raise exception 'Đã đủ đội. Đơn được giữ ở danh sách chờ.'; end if;
   if new.roster_team_id is not null then
     new.approval_rating:=pantry_access.pair_snapshot(first_id,new.partner_directory_id,new.event_id);
     if new.registration_paid then update public.teams set fee_paid=true where id=new.roster_team_id; end if;
   end if;
 end if;
 return new;
end $$;
create trigger entry_state_changed before update of status,roster_team_id on public.pantry_event_requests
for each row execute function pantry_access.entry_state_changed();
-- Admin review data, including live ratings versus the immutable approval snapshot.
create function pantry_access.pantry_review_board(p_state text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if public.is_admin() is not true then raise exception 'Chỉ admin chính được xem đơn.'; end if;
 return jsonb_build_object(
  'profiles',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at) from
  (select id,submitted_profile,created_at from public.pantry_profile_requests where status=p_state) p),'[]'::jsonb),
  'events',coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at) from (
   select r.id,r.created_at,r.contact,r.event_id,r.roster_team_id,r.partner_directory_id partner_id,
    coalesce(r.directory_id,r.legacy_id) first_id,te.name as event,te.format,t.name tournament,
    coalesce(d.display_name,p.full_name) as name, partner.display_name partner_name,
    coalesce(x.fee_paid,r.registration_paid) paid,r.approval_rating,r.withdrawn,
    pantry_access.registration_state(te.id) rules,
    row_number() over(partition by r.event_id order by r.created_at,r.id) position
   from public.pantry_event_requests r join public.tournament_events te on te.id=r.event_id
   join public.tournaments t on t.id=te.tournament_id
   left join public.teams x on x.id=r.roster_team_id
   left join pantry_access.directory_cards d on d.ph_id=r.directory_id
   left join public.pantry_athlete_profiles p on p.id=r.legacy_id
   left join pantry_access.directory_cards partner on partner.ph_id=r.partner_directory_id
   where (case when r.withdrawn then 'withdrawn' else r.status end)=p_state
  ) s),'[]'::jsonb));
end $$;

create function pantry_access.pantry_review_action(p_id uuid,p_action text,p_data jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
 r public.pantry_event_requests%rowtype; eid uuid; first_id uuid; replacement uuid;
 old_partner uuid; a uuid; b uuid; d numeric; m numeric; paid boolean; athlete uuid;
 roster_player uuid; slot smallint; pname text; orig_name text; rules jsonb; team_name text;
begin
 if public.is_admin() is not true then raise exception 'Chỉ admin chính được xử lý đơn.'; end if;
 if p_action='profile' then
   d:=(p_data->>'doubles')::numeric; m:=(p_data->>'mixed')::numeric;
   if d is null or m is null or d not between 0 and 10 or m not between 0 and 10 then raise exception 'Điểm phải từ 0 đến 10.'; end if;
   perform public.pantry_admin_review_registration('profile',p_id,true);
   update public.pantry_ph_athletes set doubles_1=d,doubles_2=d,mixed_1=m,mixed_2=m where ph_id=p_id;
   return;
 end if;
 select event_id into eid from public.pantry_event_requests where id=p_id;
 if eid is null then raise exception 'Không tìm thấy đơn.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(eid::text,0));
 select * into r from public.pantry_event_requests where id=p_id and event_id=eid for update;
 if not found or r.status not in ('pending','approved') then raise exception 'Đơn đã thay đổi. Hãy tải lại.'; end if;
 first_id:=coalesce(r.directory_id,r.legacy_id);
 if p_action='fee' then
   paid:=(p_data->>'paid')::boolean;
   update public.pantry_event_requests set registration_paid=paid where id=p_id;
   update public.teams set fee_paid=paid where id=r.roster_team_id;
   return;
 end if;
 if r.partner_directory_id is distinct from (p_data->>'previous')::uuid then raise exception 'Partner đã thay đổi, vui lòng tải lại.'; end if;
 if p_action='approve' then
   if r.status<>'pending' then raise exception 'Đơn đã xử lý.'; end if;
   perform public.pantry_admin_review_registration('event',p_id,true);
   return;
 end if;
 if p_action is distinct from 'swap' then raise exception 'Thao tác không hợp lệ.'; end if;
 replacement:=(p_data->>'partner')::uuid;
 if replacement is null or replacement=first_id or replacement=r.partner_directory_id then raise exception 'Vui lòng chọn partner khác.'; end if;
 select * into rules from pantry_access.registration_state(eid);
 if (rules->>'locked')::boolean then raise exception 'Đã chia bảng, lên lịch hoặc bắt đầu. Không thể đổi partner ở đơn này.'; end if;
 perform 1 from public.pantry_ph_athletes where ph_id in (first_id,replacement) order by ph_id for share;
 if not exists(select 1 from pantry_access.directory_cards where ph_id=replacement)
    or exists(select 1 from pantry_access.busy_players(eid,p_id) where id=replacement) then
   raise exception 'Partner không còn khả dụng trong nội dung này.'; end if;
 if r.status='approved' then
   if not exists(select 1 from public.tournament_events where id=eid and format='doubles') then raise exception 'Chỉ áp dụng cho đánh đôi.'; end if;
   -- An approved solo request can acquire its first partner through the same roster approval path.
   if r.roster_team_id is null then
     delete from public.pantry_athlete_entries where event_id=eid and athlete_id=first_id and partner_id is null;
     update public.pantry_event_requests set status='pending',partner_directory_id=replacement where id=p_id;
     perform public.pantry_admin_review_registration('event',p_id,true);
     return;
   end if;
   perform 1 from public.teams where id=r.roster_team_id and event_id=eid for update;
   old_partner:=r.partner_directory_id;
   select display_name into orig_name from pantry_access.directory_cards where ph_id=old_partner;
   select display_name into pname from pantry_access.directory_cards where ph_id=replacement;
   if lower(btrim(pname))=(select lower(btrim(display_name)) from pantry_access.directory_cards where ph_id=first_id)
     then raise exception 'Cần phân biệt tên hai VĐV trước khi ghép cặp.'; end if;
   select tm.slot_order into strict slot from public.team_members tm
    join public.players p on p.id=tm.player_id
    left join pantry_access.athlete_roster_players l on l.player_id=p.id
    left join public.pantry_ph_athletes alias on alias.ph_id=l.athlete_id
    where tm.team_id=r.roster_team_id and tm.event_id=eid
    and (coalesce(alias.merged_into,l.athlete_id)=old_partner or
      (l.athlete_id is null and lower(btrim(normalize(p.full_name)))=lower(btrim(normalize(orig_name)))));
   perform pg_advisory_xact_lock(hashtextextended('pantry-roster-identity:'||replacement::text,0));
   select player_id into roster_player from pantry_access.athlete_roster_players where athlete_id=replacement;
   if roster_player is null then
     insert into public.players(full_name) values(pname) returning id into roster_player;
     insert into pantry_access.athlete_roster_players(athlete_id,player_id) values(replacement,roster_player);
   end if;
   if exists(select 1 from public.team_members tm join public.players p on p.id=tm.player_id
      left join pantry_access.athlete_roster_players l on l.player_id=p.id
      where tm.event_id=eid and (tm.player_id=roster_player or (l.athlete_id is null and lower(btrim(normalize(p.full_name)))=lower(btrim(normalize(pname))))))
    then raise exception 'Partner đã có tên trong đội của nội dung này.'; end if;
   update public.pantry_event_requests set partner_directory_id=replacement where id=p_id;
   update public.team_members set player_id=roster_player where team_id=r.roster_team_id and slot_order=slot;
   select string_agg(p.full_name,' - ' order by tm.slot_order) into team_name from public.team_members tm join public.players p on p.id=tm.player_id where tm.team_id=r.roster_team_id;
   update public.teams set name=team_name where id=r.roster_team_id;
   delete from public.pantry_athlete_entries where event_id=eid
     and ((athlete_id=first_id and (partner_id is null or partner_id=old_partner)) or (athlete_id=old_partner and partner_id is null));
   select id into a from public.pantry_athlete_profiles where id=first_id;
   select id into b from public.pantry_athlete_profiles where id=replacement;
   if coalesce(a,b) is not null then
    insert into public.pantry_athlete_entries(tournament_id,event_id,athlete_id,partner_id)
      select tournament_id,eid,coalesce(a,b),case when a is not null then b end from public.tournament_events where id=eid;
   end if;
 else
   update public.pantry_event_requests set partner_directory_id=replacement where id=p_id;
 end if;
end $$;

-- Personal record: only use explicit identity links; names alone are ambiguous.
create function pantry_access.pantry_player_record(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 with teams as (
  select r.roster_team_id id from public.pantry_event_requests r
  where r.status='approved' and r.roster_team_id is not null and p_id in(coalesce(r.directory_id,r.legacy_id),r.partner_directory_id)
  union
  select tm.team_id from pantry_access.athlete_roster_players l
    join public.team_members tm on tm.player_id=l.player_id
    join public.pantry_ph_athletes d on d.ph_id=l.athlete_id
   where coalesce(d.merged_into,l.athlete_id)=p_id
 ), participation as (
  select t.id,t.name team,e.name as event,e.id event_id,g.id tour_id,g.name tournament,g.start_date
  from teams v join public.teams t on t.id=v.id join public.tournament_events e on e.id=t.event_id
  join public.tournaments g on g.id=t.tournament_id
 ), games as (
  select m.id,m.match_code,m.stage,m.completed_at,r.tournament,r.event,r.start_date,
   (m.winner_id=r.id) won,r.team,op.name opponent,
   case when m.team1_id=r.id then m.team1_score else m.team2_score end own,
   case when m.team1_id=r.id then m.team2_score else m.team1_score end other
  from participation r join public.matches m on m.event_id=r.event_id and r.id in(m.team1_id,m.team2_id)
  join public.teams op on op.id=case when m.team1_id=r.id then m.team2_id else m.team1_id end
  where m.status='completed' and m.winner_id in (m.team1_id,m.team2_id)
 ), rounds as (
  select m.event_id,coalesce(m.match_code like 'B-%',false) serie_b,m.stage,m.winner_id,
    case when m.winner_id=m.team1_id then m.team2_id else m.team1_id end loser_id,
    (m.status='completed' and m.team1_id<>m.team2_id and m.winner_id in (m.team1_id,m.team2_id)) is_done
  from public.matches m where m.event_id in (select event_id from participation) and m.stage<>'group'
 ), finished as (
  select event_id,serie_b,count(*) filter(where stage='third_place') bronze
  from rounds group by event_id,serie_b
  having bool_and(coalesce(is_done,false)) and count(*) filter(where stage='final')=1
   and count(*) filter(where stage='semifinal')=2 and count(*) filter(where stage='third_place')<=1
 ), places as (
   select k.event_id,k.serie_b,slot.team_id,slot.placement
   from rounds k join finished f using(event_id,serie_b)
   cross join lateral (values
     (k.winner_id,case when k.stage='final' then 1 when k.stage='third_place' then 3 end),
     (k.loser_id,case when k.stage='final' then 2 when k.stage='semifinal' and f.bronze=0 then 3 end)
   ) slot(team_id,placement) where slot.placement is not null
   union
   select a.event_id,false,a.team_id,a.placement from public.tournament_awards a
   where a.event_id in (select event_id from participation)
     and not exists(select 1 from finished f where f.event_id=a.event_id and not f.serie_b)
 ), prizes as (
  select r.tournament,r.event,r.start_date,a.placement,a.serie_b from participation r
    join places a on a.team_id=r.id and a.event_id=r.event_id
 )
 select jsonb_build_object('player',to_jsonb(c),'played',(select count(*) from games),
   'wins',(select count(*) from games where won),
   'games',coalesce((select jsonb_agg(to_jsonb(g) order by g.completed_at desc nulls last,g.start_date desc) from games g),'[]'),
   'awards',coalesce((select jsonb_agg(to_jsonb(a) order by a.start_date desc) from prizes a),'[]'),
   'upcoming',coalesce((select jsonb_agg(to_jsonb(p) order by p.start_date) from participation p
     where p.start_date >= (now() at time zone 'Asia/Ho_Chi_Minh')::date),'[]'))
 from pantry_access.directory_cards c where c.ph_id=p_id
$$;

-- Non-API helpers must not be directly executable by clients.
revoke all on function pantry_access.issue_number() from public,anon,authenticated;
revoke all on function pantry_access.check_registration() from public,anon,authenticated;
revoke all on function pantry_access.entry_state_changed() from public,anon,authenticated;
revoke all on function pantry_access.busy_players(uuid,uuid) from public,anon,authenticated;
revoke all on function pantry_access.registration_state(uuid) from public,anon,authenticated;
revoke all on function pantry_access.pair_snapshot(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function pantry_access.pantry_registration_info(uuid) from public,anon,authenticated;
grant execute on function pantry_access.pantry_registration_info(uuid) to authenticated,anon;
create function public.pantry_registration_info(p_event uuid) returns jsonb
language sql stable security invoker set search_path=''
begin atomic
 select pantry_access.pantry_registration_info(p_event);
end;
revoke all on function public.pantry_registration_info(uuid) from public,anon,authenticated;
grant execute on function public.pantry_registration_info(uuid) to authenticated,anon;
revoke all on function pantry_access.pantry_directory_cards() from public,anon,authenticated;
grant execute on function pantry_access.pantry_directory_cards() to authenticated,anon;
create function public.pantry_directory_cards() returns jsonb
language sql stable security invoker set search_path=''
begin atomic
 select pantry_access.pantry_directory_cards();
end;
revoke all on function public.pantry_directory_cards() from public,anon,authenticated;
grant execute on function public.pantry_directory_cards() to authenticated,anon;
revoke all on function pantry_access.pantry_set_limits(uuid,numeric,numeric,integer,boolean) from public,anon,authenticated;
grant execute on function pantry_access.pantry_set_limits(uuid,numeric,numeric,integer,boolean) to authenticated;
create function public.pantry_set_limits(p_event uuid,p_ceiling numeric,p_allowance numeric,p_slots integer,p_closed boolean) returns jsonb
language sql volatile security invoker set search_path=''
begin atomic
 select pantry_access.pantry_set_limits(p_event,p_ceiling,p_allowance,p_slots,p_closed);
end;
revoke all on function public.pantry_set_limits(uuid,numeric,numeric,integer,boolean) from public,anon,authenticated;
grant execute on function public.pantry_set_limits(uuid,numeric,numeric,integer,boolean) to authenticated;
revoke all on function pantry_access.pantry_review_board(text) from public,anon,authenticated;
grant execute on function pantry_access.pantry_review_board(text) to authenticated;
create function public.pantry_review_board(p_state text) returns jsonb
language sql stable security invoker set search_path=''
begin atomic
 select pantry_access.pantry_review_board(p_state);
end;
revoke all on function public.pantry_review_board(text) from public,anon,authenticated;
grant execute on function public.pantry_review_board(text) to authenticated;
revoke all on function pantry_access.pantry_review_action(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function pantry_access.pantry_review_action(uuid,text,jsonb) to authenticated;
create function public.pantry_review_action(p_id uuid,p_action text,p_data jsonb) returns void
language sql volatile security invoker set search_path=''
begin atomic
 select pantry_access.pantry_review_action(p_id,p_action,p_data);
end;
revoke all on function public.pantry_review_action(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.pantry_review_action(uuid,text,jsonb) to authenticated;
revoke all on function pantry_access.pantry_player_record(uuid) from public,anon,authenticated;
grant execute on function pantry_access.pantry_player_record(uuid) to authenticated,anon;
create function public.pantry_player_record(p_id uuid) returns jsonb
language sql stable security invoker set search_path=''
begin atomic
 select pantry_access.pantry_player_record(p_id);
end;
revoke all on function public.pantry_player_record(uuid) from public,anon,authenticated;
grant execute on function public.pantry_player_record(uuid) to authenticated,anon;
-- Prevent a stale roster editor from detaching a reviewed pair by typing free text.
create function pantry_access.protect_registered_pair() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.pantry_event_requests r where r.roster_team_id=old.team_id and r.status='approved'
   and not exists(select 1 from pantry_access.athlete_roster_players l
    where l.player_id=new.player_id and l.athlete_id in (coalesce(r.directory_id,r.legacy_id),r.partner_directory_id)))
 then raise exception 'Hãy dùng Đổi partner trong đơn đăng ký đã duyệt.'; end if;
 return new;
end $$;
revoke all on function pantry_access.protect_registered_pair() from public,anon,authenticated;
create trigger protect_registered_pair before update of player_id on public.team_members
for each row when (old.player_id is distinct from new.player_id) execute function pantry_access.protect_registered_pair();
