-- Team Distribution (Vanessa's Loom, 11 Dec 2026): email marketers get client assignments like media buyers.
-- Same shape as clients.mb_ids on the live database: jsonb, nullable, default '[]'. mb_ids has no check
-- constraint, index, view, policy, trigger or function that names it, so there is nothing else to mirror.
-- Safe to run twice: the second run changes nothing.

alter table public.clients
  add column if not exists email_ids jsonb default '[]'::jsonb;

comment on column public.clients.email_ids is
  'Profile ids (as text) of the email marketers on this client. Set from the Client Roster Email picker; shown on Team Distribution.';

-- Let the API see the new column straight away.
notify pgrst, 'reload schema';
