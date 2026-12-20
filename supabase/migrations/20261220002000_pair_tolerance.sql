-- Existing allowance remains the Doubles value and fallback for legacy settings.
alter table pantry_access.registration_limits add column mixed_allowance numeric(6,3)
 check (mixed_allowance between 0 and 20);

update pantry_access.registration_limits l set allowance=0.100,mixed_allowance=0.200
from public.tournament_events e join public.tournaments t on t.id=e.tournament_id
where e.id=l.event_id and t.name='Pantry First Step 2027 CUP' and t.start_date=date '2027-01-01'
and lower(e.name) in ('hỗn hợp 5.4','hỗn hợp 6.5');

create or replace function pantry_access.registration_state(eid uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object(
 'ceiling',l.ceiling,'allowance',coalesce(l.allowance,0),'mixedAllowance',coalesce(l.mixed_allowance,l.allowance,0),
 'overrideSlots',l.slots,'slots',coalesce(l.slots,nullif(e.expected_team_count,0)),
 'used',(select count(*) from public.teams where event_id=e.id),
 'closed',coalesce(l.closed,false),
 'locked',coalesce(e.is_started,false) or coalesce(e.status,'draft')<>'draft' or t.status<>'draft'
    or exists(select 1 from public.groups where event_id=e.id)
    or exists(select 1 from public.matches where event_id=e.id),
 'openDate', t.start_date>=(now() at time zone 'Asia/Ho_Chi_Minh')::date)
 from public.tournament_events e join public.tournaments t on t.id=e.tournament_id
 left join pantry_access.registration_limits l on l.event_id=e.id where e.id=eid
$$;

create or replace function pantry_access.pair_snapshot(a uuid,b uuid,eid uuid) returns jsonb
language sql stable set search_path='' as $$
 with pair as (select x.code c1,y.code c2,x.display_name n1,y.display_name n2,
 case when x.directory_gender in ('male','female') and y.directory_gender in ('male','female')
 then case when x.directory_gender=y.directory_gender then 'doubles' else 'mixed' end end k,
 x.doubles d1,x.mixed m1,y.doubles d2,y.mixed m2
 from pantry_access.directory_cards x join pantry_access.directory_cards y on y.ph_id=b where x.ph_id=a),
 points as (select *,case k when 'mixed' then m1 when 'doubles' then d1 end s1,
 case k when 'mixed' then m2 when 'doubles' then d2 end s2 from pair)
 select jsonb_build_object('first',c1,'second',c2,'name1',n1,'name2',n2,'type',k,'a',s1,'b',s2,'total',s1+s2,
 'ceiling',l.ceiling,'allowance',case k when 'mixed' then coalesce(l.mixed_allowance,l.allowance,0) when 'doubles' then coalesce(l.allowance,0) end,'at',now()) from points left join pantry_access.registration_limits l on l.event_id=eid
$$;

create function pantry_access.pantry_set_pair_limits(p_event uuid,p_ceiling numeric,p_allowance numeric,p_mixed numeric,p_slots integer,p_closed boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 -- Existing setter verifies admin role and serializes changes to this event.
 perform pantry_access.pantry_set_limits(p_event,p_ceiling,p_allowance,p_slots,p_closed);
 update pantry_access.registration_limits set mixed_allowance=p_mixed where event_id=p_event;
 return pantry_access.registration_state(p_event);
end $$;
revoke all on function pantry_access.pantry_set_pair_limits(uuid,numeric,numeric,numeric,integer,boolean) from public,anon,authenticated;
grant execute on function pantry_access.pantry_set_pair_limits(uuid,numeric,numeric,numeric,integer,boolean) to authenticated;

create function public.pantry_set_pair_limits(p_event uuid,p_ceiling numeric,p_allowance numeric,p_mixed numeric,p_slots integer,p_closed boolean)
returns jsonb language sql security invoker set search_path=''
begin atomic
 select pantry_access.pantry_set_pair_limits(p_event,p_ceiling,p_allowance,p_mixed,p_slots,p_closed);
end;
revoke all on function public.pantry_set_pair_limits(uuid,numeric,numeric,numeric,integer,boolean) from public,anon,authenticated;
grant execute on function public.pantry_set_pair_limits(uuid,numeric,numeric,numeric,integer,boolean) to authenticated;
