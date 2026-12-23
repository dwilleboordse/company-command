-- Renewal page (24 Dec 2026, review finding). Run after client_renewals. Replaces one function; no row changes.
-- Operations people can write to the table without the page. Two things could then get a renewal stuck or doubled:
--   beat_at in the future: the page would say "Making tasks" for years and never offer Finish. It is set to now instead.
--   progress lowered to 0 on a batch that has tasks: the row could be deleted and the batch made again. It only goes up now.
create or replace function public.client_renewals_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'confirmed' then raise exception 'A renewal starts as confirmed' using errcode = '23514'; end if;
  else
    if new.confirmed_by is null and old.confirmed_by is not null and to_jsonb(new) - 'confirmed_by' = to_jsonb(old) - 'confirmed_by' then
      return new;
    end if;
    if new.id <> old.id or new.clickup_client_id <> old.clickup_client_id or new.renewal_day <> old.renewal_day then
      raise exception 'The client and the renewal day of a row are fixed' using errcode = '23514';
    end if;
    if old.status = 'created' then raise exception 'The tasks for this renewal are made' using errcode = '23514'; end if;
    if old.status <> 'confirmed' and (new.status = 'confirmed' or new.started_at is distinct from old.started_at) then
      raise exception 'Making the tasks has begun, so this is fixed' using errcode = '23514';
    end if;
    if new.status <> 'confirmed' and (new.spec, new.total, new.as_is, new.overrides, new.package_before, new.note, new.client_name)
      is distinct from (old.spec, old.total, old.as_is, old.overrides, old.package_before, old.note, old.client_name) then
      raise exception 'Making the tasks has begun, so this is fixed' using errcode = '23514';
    end if;
    if old.status = 'confirmed' and new.status not in ('confirmed', 'creating') then
      raise exception 'The tasks were not started' using errcode = '23514';
    end if;
    if old.status <> 'confirmed' then new.progress := greatest(new.progress, old.progress); end if;
  end if;
  if new.beat_at > clock_timestamp() + interval '2 minutes' then new.beat_at := clock_timestamp(); end if;
  new.updated_at := clock_timestamp();
  if tg_op = 'INSERT' or (old.status = 'confirmed' and new.status = 'confirmed') then
    new.confirmed_by := (select auth.uid());
    new.confirmed_by_name := (select profile.full_name from public.profiles profile where profile.id = (select auth.uid()));
    new.confirmed_at := clock_timestamp();
  else
    new.confirmed_by := old.confirmed_by;
    new.confirmed_by_name := old.confirmed_by_name;
    new.confirmed_at := old.confirmed_at;
  end if;
  return new;
end;
$$;
