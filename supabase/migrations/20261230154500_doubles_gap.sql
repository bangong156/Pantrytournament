CREATE OR REPLACE FUNCTION pantry_access.pair_snapshot(a uuid, b uuid, eid uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with pair as (select x.code c1,y.code c2,x.display_name n1,y.display_name n2,
 case when x.directory_gender in ('male','female') and y.directory_gender in ('male','female')
 then case when x.directory_gender=y.directory_gender then 'doubles' else 'mixed' end end k,
 x.doubles d1,x.mixed m1,y.doubles d2,y.mixed m2
 from pantry_access.directory_cards x join pantry_access.directory_cards y on y.ph_id=b where x.ph_id=a),
 sources as (select *,
 case when k='doubles' and round(d1::numeric,3)-round(d2::numeric,3)>=0.500 then 'mixed' else k end source1,
 case when k='doubles' and round(d2::numeric,3)-round(d1::numeric,3)>=0.500 then 'mixed' else k end source2 from pair),
 points as (select *,case source1 when 'mixed' then m1 when 'doubles' then d1 end s1,
 case source2 when 'mixed' then m2 when 'doubles' then d2 end s2 from sources)
 select jsonb_build_object('first',c1,'second',c2,'name1',n1,'name2',n2,'type',k,'source1',source1,'source2',source2,'a',s1,'b',s2,'total',s1+s2,
 'ceiling',l.ceiling,'allowance',case k when 'mixed' then coalesce(l.mixed_allowance,l.allowance,0) when 'doubles' then coalesce(l.allowance,0) end,'at',now()) from points left join pantry_access.registration_limits l on l.event_id=eid
$function$
;
