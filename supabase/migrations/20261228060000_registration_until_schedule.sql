-- Draft registrations stay open through grouping until manually closed or scheduled.
-- Patch only the existing guards, preserving custom approval logic and privileges.
do $migration$
declare
  spec record;
  def text;
begin
  for spec in select * from (values
    ('pantry_access.registration_state(uuid)', 'or exists(select 1 from public.groups where event_id=e.id)', ''),
    ('pantry_access.registration_state(uuid)', 'coalesce(e.is_started,false) or ', ''),
    ('public.pantry_admin_review_registration(text,uuid,boolean)', 'or exists(select 1 from public.groups where event_id=entry.event_id)', ''),
    ('public.pantry_admin_review_registration(text,uuid,boolean)', 'if event_started or event_status', 'if event_status'),
    ('public.pantry_admin_review_registration(text,uuid,boolean)', 'Nội dung đã chia bảng, lên lịch hoặc bắt đầu.', 'Nội dung đã có lịch đấu hoặc không còn ở trạng thái nháp.'),
    ('pantry_access.check_registration()', 'Nội dung đã đóng đăng ký hoặc đã chia bảng.', 'Nội dung không còn nhận đăng ký.'),
    ('pantry_access.entry_state_changed()', 'Nội dung đã chia bảng hoặc bắt đầu.', 'Nội dung đã có lịch đấu hoặc không còn ở trạng thái nháp.'),
    ('pantry_access.pantry_review_action(uuid,text,jsonb)', 'Đã chia bảng, lên lịch hoặc bắt đầu.', 'Đã có lịch đấu hoặc giải không còn ở trạng thái nháp.')
  ) as fixes(signature,old_text,new_text) loop
    def:=pg_get_functiondef(spec.signature::regprocedure);
    if strpos(def,spec.old_text)=0 then raise exception 'Unexpected definition of %',spec.signature; end if;
    execute replace(def,spec.old_text,spec.new_text);
  end loop;
end
$migration$;

