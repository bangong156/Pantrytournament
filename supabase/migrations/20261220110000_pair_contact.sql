-- Only the boolean result is exposed. Resolve the contact again on insert.
create function pantry_access.pair_phone(p_first uuid,p_second uuid)
returns text language sql stable set search_path='' as $$
 select phone from (
  select p.id,regexp_replace(p.pvna_phone,'[[:space:]().-]','','g') phone
  from public.pantry_athlete_profiles p where p.id in (p_first,p_second)
 ) candidates where phone ~ '^[+]?[0-9]{8,15}$'
 order by (id=p_first) desc limit 1
$$;
revoke all on function pantry_access.pair_phone(uuid,uuid) from public,anon,authenticated;

create function pantry_access.pair_needs_contact(p_first uuid,p_second uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when p_first is distinct from p_second
   and exists(select 1 from public.pantry_ph_athletes where ph_id=p_second and removed_at is null)
   and (exists(select 1 from public.pantry_ph_athletes where ph_id=p_first and removed_at is null)
     or exists(select 1 from public.pantry_athlete_profiles where id=p_first))
 then pantry_access.pair_phone(p_first,p_second) is null else null end
$$;
revoke all on function pantry_access.pair_needs_contact(uuid,uuid) from public,anon,authenticated;
grant execute on function pantry_access.pair_needs_contact(uuid,uuid) to anon,authenticated;
create function public.pantry_pair_needs_contact(p_first uuid,p_second uuid)
returns boolean language sql stable security invoker set search_path=''
begin atomic
 select pantry_access.pair_needs_contact(p_first,p_second);
end;
revoke all on function public.pantry_pair_needs_contact(uuid,uuid) from public,anon,authenticated;
grant execute on function public.pantry_pair_needs_contact(uuid,uuid) to anon,authenticated;

create function pantry_access.require_pair_contact() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 new.contact:=coalesce(pantry_access.pair_phone(coalesce(new.directory_id,new.legacy_id),new.partner_directory_id),
   nullif(regexp_replace(new.contact,'[[:space:]().-]','','g'),''));
 if new.contact is null or new.contact !~ '^[+]?[0-9]{8,15}$' then
   raise exception 'Vui lòng nhập số điện thoại liên hệ cho cặp này.' using errcode='PT422';
 end if;
 return new;
end $$;
revoke all on function pantry_access.require_pair_contact() from public,anon,authenticated;
create trigger require_pair_contact before insert on public.pantry_event_requests
for each row when (new.partner_directory_id is not null) execute function pantry_access.require_pair_contact();
