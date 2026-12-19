-- Only return public portraits for the two athletes approved for this event team.
create function public.approved_team_avatars(p_event_id uuid)
returns table(team_id uuid, member_index bigint, player_name text, avatar_url text)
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
  select m.team_id, m.member_index, m.full_name::text, portrait.url
  from members m
  cross join lateral (
    -- A manually imported pair may be in reverse order and lack identity links.
    -- Match only within this approved pair and skip any ambiguous name.
    select min(coalesce(nullif(d.custom_avatar_url,''),nullif(d.avatar_url,''),a.portrait_url)) as url
    from (values (m.first_id),(m.second_id)) as pair(id)
    left join public.pantry_ph_athletes d on d.ph_id=pair.id
    left join public.pantry_athlete_profiles a on a.id=pair.id
    where d.removed_at is null
      and (pair.id=m.linked_id or
        (m.linked_id is null and lower(btrim(normalize(coalesce(d.custom_display_name,d.display_name,a.full_name))))=lower(btrim(normalize(m.full_name)))))
    having count(*)=1
  ) portrait
  where portrait.url like 'https://%';
$$;
revoke all on function public.approved_team_avatars(uuid) from public;
grant execute on function public.approved_team_avatars(uuid) to anon, authenticated;
