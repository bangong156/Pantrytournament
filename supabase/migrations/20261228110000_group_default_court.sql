-- A preference only. A scheduled match with a court is already called.
alter table public.groups add column default_court_number integer
  check (default_court_number > 0);

create function public.check_group_default_court() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.default_court_number is not null and not exists (
    select 1 from public.tournaments t where t.id = new.tournament_id
      and new.default_court_number between 1 and t.court_count
  ) then
    raise exception 'Sân không còn trong danh sách sân của giải.';
  end if;
  return new;
end;
$$;
revoke execute on function public.check_group_default_court() from public, anon, authenticated;
create trigger check_group_default_court before insert or update of default_court_number
  on public.groups for each row execute function public.check_group_default_court();
notify pgrst, 'reload schema';
