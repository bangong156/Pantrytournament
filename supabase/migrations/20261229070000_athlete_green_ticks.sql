-- A missing override follows approved registrations. Explicit false survives reloads.
create table pantry_access.tick_overrides (
  athlete_id uuid primary key references public.pantry_ph_athletes(ph_id) on delete cascade,
  enabled boolean not null
);
alter table pantry_access.tick_overrides enable row level security;
revoke all on pantry_access.tick_overrides from public, anon, authenticated;

create view pantry_access.ticked_athletes with (security_invoker=true) as
with recursive registered(id) as (
  select ids.id from public.pantry_event_requests r
  cross join lateral (values(coalesce(r.directory_id,r.legacy_id)),(r.partner_directory_id)) ids(id)
  where r.status='approved' and r.withdrawn is not true
  union select athlete_id from public.pantry_athlete_entries
  union select partner_id from public.pantry_athlete_entries
), linked(id) as (
  select id from registered where id is not null
  union
  select a.merged_into from linked l join public.pantry_ph_athletes a on a.ph_id=l.id
  where a.merged_into is not null
)
select coalesce(o.athlete_id,l.id) as id from linked l
full join pantry_access.tick_overrides o on o.athlete_id=l.id
where o.enabled is distinct from false;
revoke all on pantry_access.ticked_athletes from public,anon,authenticated;

-- Preserve the fields shared by directory cards and individual player records.
create or replace view pantry_access.directory_cards with (security_invoker=true) as
select d.ph_id,coalesce(d.custom_display_name,d.display_name) as display_name,
 nullif(p.nickname,'') as nickname,
 'PT-'||lpad(n.seq::text,greatest(4,length(n.seq::text)),'0') as code,
 coalesce(nullif(d.custom_avatar_url,''),nullif(d.avatar_url,''),p.portrait_url) as avatar_url,
 d.directory_gender,
 pantry_access.directory_display_rating(d.doubles_1,d.doubles_2,d.ph_doubles,d.mmp_score,d.lg_score,d.ypp_score) as doubles,
 pantry_access.directory_display_rating(d.mixed_1,d.mixed_2,d.ph_mixed,d.mmp_score,d.lg_score,d.ypp_score) as mixed,
 t.id is not null as green_tick
from public.pantry_ph_athletes d
join pantry_access.athlete_numbers n on n.athlete_id=d.ph_id
left join public.pantry_athlete_profiles p on p.id=d.ph_id
left join pantry_access.ticked_athletes t on t.id=d.ph_id
where d.removed_at is null and d.merged_into is null;

create function pantry_access.set_green_tick(p_id uuid,p_enabled boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if public.is_admin() is not true then raise insufficient_privilege; end if;
 perform 1 from public.pantry_ph_athletes where ph_id=p_id and removed_at is null and merged_into is null for update;
 if not found then raise no_data_found; end if;
 insert into pantry_access.tick_overrides(athlete_id,enabled) values(p_id,p_enabled)
 on conflict (athlete_id) do update set enabled=excluded.enabled;
 return p_enabled;
end $$;
create function public.pantry_set_green_tick(p_id uuid,p_enabled boolean)
returns boolean language sql security invoker set search_path=''
begin atomic select pantry_access.set_green_tick(p_id,p_enabled); end;
revoke all on function pantry_access.set_green_tick(uuid,boolean),public.pantry_set_green_tick(uuid,boolean) from public,anon;
grant execute on function pantry_access.set_green_tick(uuid,boolean),public.pantry_set_green_tick(uuid,boolean) to authenticated;

do $$
declare sample uuid;
begin
 select ph_id into sample from pantry_access.directory_cards where green_tick limit 1;
 if sample is not null then
   begin
     insert into pantry_access.tick_overrides values(sample,false);
     if exists(select 1 from pantry_access.directory_cards where ph_id=sample and green_tick) then raise exception 'override failed'; end if;
     update pantry_access.tick_overrides set enabled=true where athlete_id=sample;
     if not exists(select 1 from pantry_access.directory_cards where ph_id=sample and green_tick) then raise exception 'grant failed'; end if;
     raise sqlstate 'Z0001';
   exception when sqlstate 'Z0001' then null;
   end;
 end if;
end $$;
