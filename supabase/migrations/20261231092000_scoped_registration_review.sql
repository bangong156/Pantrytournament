CREATE OR REPLACE FUNCTION public.pantry_scoped_review(p_state text, p_event uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if public.is_admin() is not true then raise exception 'Chỉ admin chính được xem đơn.'; end if;
 return jsonb_build_object(
  'profiles',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at) from
  (select id,submitted_profile,created_at from public.pantry_profile_requests where p_event is null and status=p_state) p),'[]'::jsonb),
  'events',coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at) from (
   select r.id,case when r.withdrawn then 'withdrawn' else r.status end review_state,r.created_at,r.contact,r.event_id,r.roster_team_id,r.partner_directory_id partner_id,
    coalesce(r.directory_id,r.legacy_id) first_id,te.name as event,te.format,t.name tournament,
    coalesce(d.display_name,p.full_name) as name, partner.display_name partner_name,
    coalesce(x.fee_paid,r.registration_paid) paid,r.approval_rating,r.withdrawn,
    pantry_access.registration_state(te.id) rules,
    row_number() over(partition by r.event_id,r.status,r.withdrawn order by r.created_at,r.id) position
   from public.pantry_event_requests r join public.tournament_events te on te.id=r.event_id
   join public.tournaments t on t.id=te.tournament_id
   left join public.teams x on x.id=r.roster_team_id
   left join pantry_access.directory_cards d on d.ph_id=r.directory_id
   left join public.pantry_athlete_profiles p on p.id=r.legacy_id
   left join pantry_access.directory_cards partner on partner.ph_id=r.partner_directory_id
   where r.event_id=p_event
  ) s),'[]'::jsonb));
end $function$
;
revoke all on function public.pantry_scoped_review(text,uuid) from public,anon;
grant execute on function public.pantry_scoped_review(text,uuid) to authenticated;

