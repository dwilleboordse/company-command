-- HR Log v2 (Vanessa's Loom, 11 Dec 2026 "HR Log Automation Improvements and Filters").
-- 1. slack_link is the complaint itself. When the forwarded message was a reply inside a Slack thread, the complaint
--    is the thread's first message, so slack_link points there and message_link keeps the forwarded reply.
-- 2. hr_log_topics: the topic category list. Management edits it on the HR Log page; the bot picks from it.
-- Table and list only. Never put HR records in this repository.

alter table public.hr_log_entries
  add column message_link text check (message_link is null or (char_length(message_link) <= 500 and message_link ~ '^https://'));

comment on column public.hr_log_entries.slack_link is
  'The complaint itself: the first message of the Slack thread when the forwarded message was a reply in a thread, else the forwarded message.';
comment on column public.hr_log_entries.message_link is
  'The forwarded message, when it differs from slack_link (a reply inside a thread). Null otherwise.';

-- Entries saved before this change: a reply link (…/p<ts>?thread_ts=<parent>&cid=…) becomes the parent link.
-- A thread's first message can carry its own ts as thread_ts; that is not a reply and stays as it is (the bot does
-- the same, core.ts threadLinks).
update public.hr_log_entries
set message_link = slack_link,
    slack_link = substring(slack_link from '^(https://[^/]+/archives/[A-Z0-9]+)/')
      || '/p' || replace(substring(slack_link from '[?&]thread_ts=([0-9]+\.[0-9]+)'), '.', '')
where message_link is null
  and slack_link ~ '^https://[^/]+/archives/[A-Z0-9]+/p[0-9]+/?\?(.*&)?thread_ts=[0-9]+\.[0-9]+'
  and substring(slack_link from '/p([0-9]+)/?\?') <> replace(substring(slack_link from '[?&]thread_ts=([0-9]+\.[0-9]+)'), '.', '');

create table public.hr_log_topics (
  name text primary key check (char_length(btrim(name)) between 1 and 80 and name = btrim(name)),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

comment on table public.hr_log_topics is
  'Topic category options for the HR Log (Vanessa keeps the list on the HR Log page). The HR Log bot picks one of these.';

create unique index hr_log_topics_name_ci on public.hr_log_topics (lower(name));

alter table public.hr_log_topics enable row level security;
revoke all on table public.hr_log_topics from anon;
grant select, insert, update, delete on table public.hr_log_topics to authenticated;
revoke truncate, references, trigger on table public.hr_log_topics from authenticated;
grant all on table public.hr_log_topics to service_role;

create policy "Active CEO and management manage HR log topics"
  on public.hr_log_topics for all to authenticated
  using ((select public.can_manage_hr_log()))
  with check ((select public.can_manage_hr_log()));
