create function pantry_access.approved_team_members(p_event_id uuid)
returns table(team_id uuid, member_index bigint, player_name text, avatar_url text, doubles numeric, mixed numeric, directory_gender text)
language sql stable security definer set search_path = '' as $$
  with members as (
    select tm.team_id, row_number() over (partition by tm.team_id order by tm.slot_order) as member_index,
      p.full_name, coalesce(alias.merged_into,link.athlete_id) as linked_id,
      coalesce(r.directory_id,r.legacy_id) as first_id, r.partner_directory_id as second_id
    from public.pantry_event_requests r
    join public.team_members tm on tm.team_id=r.roster_team_id and tm.event_id=r.event_id
    join public.players p on p.id=tm.player_id
    left join pantry_access.athlete_roster_players link on link.player_id=p.id
    left join public.pantry_ph_athletes alias on alias.ph_id=link.athlete_id
    where r.status='approved' and r.event_id=p_event_id and r.roster_team_id is not null
  )
  select m.team_id,m.member_index,m.full_name::text,
    case when profile.url like 'https://%' then profile.url end,
    profile.doubles,profile.mixed,profile.directory_gender
  from members m
  cross join lateral (
    -- Only match members of this approved pair. Ambiguous names get no profile.
    select min(coalesce(nullif(d.custom_avatar_url,''),nullif(d.avatar_url,''),a.portrait_url)) as url,
      min(pantry_access.directory_display_rating(d.doubles_1,d.doubles_2,d.ph_doubles,d.mmp_score,d.lg_score,d.ypp_score)) as doubles,
      min(pantry_access.directory_display_rating(d.mixed_1,d.mixed_2,d.ph_mixed,d.mmp_score,d.lg_score,d.ypp_score)) as mixed,
      min(case when d.ph_id is not null then d.directory_gender
               when a.gender='Nam' then 'male' when a.gender='Nữ' then 'female' end) as directory_gender
    from (values (m.first_id),(m.second_id)) as pair(id)
    left join public.pantry_ph_athletes d on d.ph_id=pair.id
    left join public.pantry_athlete_profiles a on a.id=pair.id
    where d.removed_at is null
      and (pair.id=m.linked_id or
        (m.linked_id is null and lower(btrim(normalize(coalesce(d.custom_display_name,d.display_name,a.full_name))))=lower(btrim(normalize(m.full_name)))))
    having count(*)=1
  ) profile;
$$;
revoke all on function pantry_access.approved_team_members(uuid) from public;
grant execute on function pantry_access.approved_team_members(uuid) to anon, authenticated;

-- Bind the private function when creating the wrapper, without opening schema access.
create function public.approved_team_members(p_event_id uuid)
returns table(team_id uuid, member_index bigint, player_name text, avatar_url text, doubles numeric, mixed numeric, directory_gender text)
language sql stable security invoker set search_path = ''
begin atomic
  select * from pantry_access.approved_team_members(p_event_id);
end;
revoke all on function public.approved_team_members(uuid) from public;
grant execute on function public.approved_team_members(uuid) to anon, authenticated;

-- Keep the previous API available to cached clients using the same identity checks.
create or replace function pantry_access.approved_team_profiles(p_event_id uuid)
returns table(team_id uuid, member_index bigint, player_name text, avatar_url text, doubles numeric, mixed numeric)
language sql stable security invoker set search_path = ''
begin atomic
  select m.team_id,m.member_index,m.player_name,m.avatar_url,m.doubles,m.mixed
  from pantry_access.approved_team_members(p_event_id) m;
end;
