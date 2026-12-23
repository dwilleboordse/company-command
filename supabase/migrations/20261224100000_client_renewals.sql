-- Renewal page (Clients > Renewal). Vanessa, 24 Dec 2026: confirm there that a client renews as it is, or type in the
-- new amounts, and confirm the team. One row per client and renewal day. The page's server writes it as the person who is
-- signed in, so who may do that is decided here: can_manage_ops(), the same rule as Client Roster.
-- Run once in the SQL editor. Adds one table and one function; changes nothing that exists.

begin;

create table public.client_renewals (
  id uuid primary key default gen_random_uuid(),
  clickup_client_id text not null check (clickup_client_id ~ '^[A-Za-z0-9]{6,16}$'), -- the client's task on Client Info
  client_name text not null check (char_length(client_name) between 1 and 120),
  renewal_day date not null,
  as_is boolean not null,                                -- true: the amounts of Client Info; false: typed in here
  spec jsonb not null check (jsonb_typeof(spec) = 'object' and spec ->> 'clientId' = clickup_client_id and spec ->> 'renewalDay' = renewal_day::text),
  overrides jsonb not null default '{}'::jsonb,          -- what was changed on the page
  package_before jsonb not null default '{}'::jsonb,     -- what Client Info said then
  note text check (char_length(note) <= 1000),
  status text not null default 'confirmed' check (status in ('confirmed', 'creating', 'created', 'failed')),
  total integer not null check (total >= 0),             -- tasks in the batch; 0 = this client renews without creatives
  progress integer not null default 0,
  started_at timestamptz,
  beat_at timestamptz,                                   -- last sign of life of the run that makes the tasks
  run_id uuid,                                           -- that run; a new one each time, so an older run can't write any more
  result jsonb,
  seal text not null check (seal ~ '^[0-9a-f]{64}$'),    -- the page server's signature over plan and result; without it no tasks are made
  confirmed_by uuid references public.profiles (id) on delete set null,
  confirmed_by_name text,
  confirmed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (clickup_client_id, renewal_day),
  check (total > 0 or status = 'confirmed'),
  check (status = 'confirmed' or (started_at is not null and beat_at is not null and run_id is not null))
);

comment on table public.client_renewals is
  'Renewal page: per client and renewal day the confirmed package, team and batch, and whether its tasks were made in ClickUp.';

-- Who confirmed comes from the login, never from the request. Once making the tasks has begun, what was confirmed is fixed:
-- a retry must make the same batch. A finished one is final. (An account that is deleted only takes its id out of the row.)
create function public.client_renewals_guard()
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
  end if;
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

revoke all on function public.client_renewals_guard() from public, anon, authenticated;

create trigger client_renewals_guard
  before insert or update on public.client_renewals
  for each row execute function public.client_renewals_guard();

alter table public.client_renewals enable row level security;
revoke all on table public.client_renewals from anon, authenticated;
grant select, insert, update, delete on table public.client_renewals to authenticated;
grant all on table public.client_renewals to service_role;

create policy "Ops and management read renewals"
  on public.client_renewals for select to authenticated
  using ((select public.can_manage_ops()));
create policy "Ops and management confirm renewals"
  on public.client_renewals for insert to authenticated
  with check ((select public.can_manage_ops()));
create policy "Ops and management change renewals"
  on public.client_renewals for update to authenticated
  using ((select public.can_manage_ops()))
  with check ((select public.can_manage_ops()));
-- Also a batch that stopped before its first task (ClickUp refused it): otherwise that client could never be confirmed again.
create policy "Ops and management undo a confirmation"
  on public.client_renewals for delete to authenticated
  using ((select public.can_manage_ops()) and (status = 'confirmed' or (status = 'failed' and progress = 0)));

commit;
