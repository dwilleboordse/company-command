-- Lock the CCC accounts table (public.profiles). 10 Dec 2026.
-- Paste once in the Supabase SQL editor of DDUMEDIA-dashboard (zxhzrzcrajrzrymipjmm). Safe to paste again.
-- It tries itself out at the end, as one real account of each kind; if anything is off it undoes everything.
--
-- After this:
--   not signed in     sees and changes nothing here
--   signed in         sees the team list (needed on most pages); can change only their own photo
--   AI engineer       can also change people's names, positions and departments (Admin page), never a role
--   CEO               can also change roles, but not their own
--   first login       may still create its own plain account (role athlete), as today
--   nobody            can delete an account or change its email from the site
-- The service key (site backend, HR Log bot) and the SQL editor work as before.
--
-- Undo: drop trigger guard_profile_change on public.profiles; drop the three policies below;
--       alter table public.profiles disable row level security; (the column grants can stay)

begin;

-- Who may manage accounts: 'ceo', 'ai_engineer' (with the separate full-access grant), or nothing.
-- The Admin page's backend (api/create-user) asks this too, so the rule lives in one place.
create or replace function public.account_admin_level() returns text
  language sql stable security definer set search_path = '' as $$
  select case
    when p.role = 'ceo' then 'ceo'
    when p.role = 'ai_engineer' and exists (
      select 1 from private.application_access a
      where a.profile_id = p.id and a.capability = 'ai_engineer_full_access') then 'ai_engineer'
  end
  from public.profiles p
  where p.id = (select auth.uid()) and p.is_active is true;
$$;
revoke all on function public.account_admin_level() from public, anon;
grant execute on function public.account_admin_level() to authenticated;

-- In the private schema, so it is not callable from the site. Skips row level security, or the policy below
-- would have to ask itself.
create or replace function private.is_active_account() returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and is_active is true);
$$;
revoke all on function private.is_active_account() from public, anon;
grant execute on function private.is_active_account() to authenticated;

-- Which accounts (rows).
alter table public.profiles enable row level security;

drop policy if exists "Active accounts see the team list" on public.profiles;
create policy "Active accounts see the team list" on public.profiles
  for select to authenticated
  using ((select private.is_active_account()) or id = (select auth.uid()));

drop policy if exists "First login creates its own plain account" on public.profiles;
create policy "First login creates its own plain account" on public.profiles
  for insert to authenticated
  with check (id = (select auth.uid()) and role = 'athlete'
    and lower(email) = lower((select auth.jwt()) ->> 'email'));

drop policy if exists "Own account, or any account for admins" on public.profiles;
create policy "Own account, or any account for admins" on public.profiles
  for update to authenticated
  using ((select private.is_active_account())
    and (id = (select auth.uid()) or (select public.account_admin_level()) is not null))
  with check ((select private.is_active_account())
    and (id = (select auth.uid()) or (select public.account_admin_level()) is not null));

-- Which boxes on them (columns). Email and is_active are in neither update list on purpose.
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant insert (id, email, full_name, role, is_active) on table public.profiles to authenticated;
grant update (full_name, role, position, department, avatar_url, updated_at) on table public.profiles to authenticated;
grant all on table public.profiles to service_role;

-- Which changes. Row rules cannot compare the old value with the new one; a trigger can.
create or replace function public.guard_profile_change() returns trigger
  language plpgsql set search_path = '' as $$
declare
  v_level text;
begin
  -- Only changes from the site. The service key and the SQL editor run as other roles.
  if current_user not in ('anon', 'authenticated') then return new; end if;
  v_level := public.account_admin_level();
  if new.role is distinct from old.role then
    if v_level is distinct from 'ceo' then
      raise exception using errcode = '42501', message = 'Only the CEO can change a role.';
    end if;
    if old.id = (select auth.uid()) then
      raise exception using errcode = '42501', message = 'You cannot change your own role.';
    end if;
  end if;
  if v_level is null and (new.full_name, new.position, new.department)
      is distinct from (old.full_name, old.position, old.department) then
    raise exception using errcode = '42501', message = 'Only an admin can change a name, position or department.';
  end if;
  return new;
end $$;
revoke all on function public.guard_profile_change() from public, anon, authenticated;

drop trigger if exists guard_profile_change on public.profiles;
create trigger guard_profile_change before update on public.profiles
  for each row execute function public.guard_profile_change();

-- Four tables with staff notes and numbers could be read without signing in. Nothing on the site does that.
revoke all on table public.accountability_logs, public.milestones, public.meeting_recaps, public.kpi_entries from anon;

-- Try it, before anything is kept. Any error here undoes all of the above.
do $$
declare
  v_me name := current_user;
  v_all int := (select count(*) from public.profiles);
  v_seen int;
  v_person record;
begin
  for v_person in select distinct on (role) id, email, role from public.profiles where is_active order by role, created_at loop
    perform set_config('request.jwt.claim.sub', v_person.id::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_person.id, 'email', v_person.email, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into v_seen from public.profiles;
    if v_seen <> v_all then raise exception 'Undone, nothing changed: role % would see % of % accounts.', v_person.role, v_seen, v_all; end if;
    update public.profiles set avatar_url = avatar_url where id = v_person.id;
    if not found then raise exception 'Undone, nothing changed: role % could not change their own photo.', v_person.role; end if;
    begin
      update public.profiles set role = case when role = 'athlete' then 'management' else 'athlete' end where id = v_person.id;
      raise exception 'Undone, nothing changed: role % could still change their own role.', v_person.role;
    exception when insufficient_privilege then null; -- refused, as it should be
    end;
    execute format('set local role %I', v_me);
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  begin
    perform 1 from public.profiles limit 1;
    raise exception 'Undone, nothing changed: the accounts could still be read without signing in.';
  exception when insufficient_privilege then null;
  end;
  execute format('set local role %I', v_me);
end $$;

commit;

-- What you should see: one row that says LOCKED.
select case when c.relrowsecurity
    and not has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
    and not has_table_privilege('authenticated', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE')
    and not has_any_column_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE')
    and not has_column_privilege('authenticated', c.oid, 'email', 'UPDATE')
    and not has_column_privilege('authenticated', c.oid, 'is_active', 'UPDATE')
    and exists (select 1 from pg_trigger where tgrelid = c.oid and tgname = 'guard_profile_change' and tgenabled = 'O')
  then 'LOCKED' else 'NOT LOCKED, tell Claude' end as accounts,
  (select count(*) from public.profiles) as accounts_kept
from pg_class c where c.oid = 'public.profiles'::regclass;
