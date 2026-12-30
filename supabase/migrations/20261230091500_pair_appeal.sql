-- Keep the pair snapshot even if the team is later withdrawn.
alter table pantry_access.rating_appeals
 add column pair_id uuid, add column tournament_id uuid, add column event_id uuid,
 alter column athlete_id drop not null,
 add constraint appeal_target check ((athlete_id is not null and pair_id is null)
 or (athlete_id is null and pair_id is not null and tournament_id is not null and event_id is not null));

create function public.pantry_submit_pair_appeal(p_team uuid,p_event uuid,p_name text,p_phone text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare
 n text:=btrim(coalesce(p_name,'')); tel text:=regexp_replace(coalesce(p_phone,''),'[[:space:]().-]','','g');
 msg text:=btrim(coalesce(p_reason,''));
begin
 if length(n) not between 1 and 120 or n !~ '[^[:space:]]' or length(msg) not between 1 and 2000 or msg !~ '[^[:space:]]'
 or tel !~ '^[+]?[0-9]{8,15}$' then raise exception 'Kiểm tra lại tên, số điện thoại và lý do.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('pair:'||p_team::text||tel,0));
 if exists(select from pantry_access.rating_appeals where created_at>now()-interval '1 minute'
 and pair_id=p_team and event_id=p_event and phone=tel and reason=msg and reporter=n) then return; end if;
 insert into pantry_access.rating_appeals(pair_id,tournament_id,event_id,athlete_name,code,reporter,phone,reason)
 select m.id,t.id,e.id,m.name,t.name||' · '||e.name,n,tel,msg
 from public.teams m join public.tournaments t on t.id=m.tournament_id
 join public.tournament_events e on e.id=m.event_id and e.tournament_id=t.id
 where m.id=p_team and e.id=p_event and e.format='doubles';
 if not found then raise exception 'Không tìm thấy cặp trong nội dung này.'; end if;
end $$;
revoke all on function public.pantry_submit_pair_appeal(uuid,uuid,text,text,text) from public;
grant execute on function public.pantry_submit_pair_appeal(uuid,uuid,text,text,text) to anon,authenticated;
