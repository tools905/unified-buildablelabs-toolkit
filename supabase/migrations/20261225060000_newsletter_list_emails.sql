-- Newsletter emails: send an issue to an uploaded list of contacts, one email per person.
--   newsletter_contacts       people we may email (one row per address per workspace)
--   newsletter_lists          named lists, reusable between issues
--   newsletter_list_contacts  who is on which list
--   newsletter_unsubscribes   addresses that must never be emailed again
--   newsletter_emails         the issue being written, sent or already sent
--   newsletter_email_sends    one row per issue and person: the queue and the delivery record
--   newsletter_senders        the Gmail account each person sends from
--
-- "No one gets the same issue twice" rests on two things here: the unique constraints on
-- newsletter_email_sends, and claim_newsletter_email_sends() handing each row to one worker at a time.

create table public.newsletter_contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email <> ''),
  first_name text not null default '',
  company text not null default '',
  created_at timestamptz not null default now(),
  unique (workspace_id, email)
);

create table public.newsletter_lists (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);

create table public.newsletter_list_contacts (
  list_id uuid not null references public.newsletter_lists(id) on delete cascade,
  contact_id uuid not null references public.newsletter_contacts(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (list_id, contact_id)
);

create index newsletter_list_contacts_contact_idx on public.newsletter_list_contacts(contact_id);

create table public.newsletter_emails (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  list_id uuid references public.newsletter_lists(id) on delete set null,
  -- The blog post it was started from.
  post_id uuid references public.newsletter_posts(id) on delete set null,
  subject text not null default '',
  preview_text text not null default '',
  intro text not null default '',
  story_title text not null default '',
  story_excerpt text not null default '',
  site_url text not null default '',
  medium_url text not null default '',
  substack_url text not null default '',
  reading_items jsonb not null default '[]'::jsonb,
  sign_off_name text not null default '',
  -- Goes up by one whenever the content changes (trigger below). A test send records the version
  -- it tested, so any later edit makes the test stale.
  content_version integer not null default 1,
  tested_version integer,
  tested_simulated boolean not null default false,
  -- paused: something wrong with the email account itself (bad key, quota used up) stopped the send.
  status text not null default 'draft' check (status in ('draft', 'sending', 'paused', 'sent')),
  -- True when it was "sent" by the local simulator and nothing was delivered.
  simulated boolean not null default false,
  last_error text,
  list_name text,
  created_by uuid not null references public.profiles(id),
  sent_by uuid references public.profiles(id),
  started_at timestamptz,
  sent_at timestamptz,
  worker_id uuid,
  worker_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index newsletter_emails_workspace_idx on public.newsletter_emails(workspace_id, created_at desc);
create index newsletter_emails_sending_idx on public.newsletter_emails(started_at) where status = 'sending';

create table public.newsletter_unsubscribes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email <> ''),
  source_newsletter_id uuid references public.newsletter_emails(id) on delete set null,
  unsubscribed_at timestamptz not null default now(),
  unique (workspace_id, email)
);

create table public.newsletter_email_sends (
  id uuid primary key default gen_random_uuid(),
  newsletter_id uuid not null references public.newsletter_emails(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid references public.newsletter_contacts(id) on delete set null,
  -- Copied from the contact when the send starts, so a retry sends exactly the same email.
  email text not null,
  first_name text not null default '',
  company text not null default '',
  unsubscribe_token uuid not null unique default gen_random_uuid(),
  -- skipped: they unsubscribed between the send starting and their turn coming.
  status text not null default 'queued'
    check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  error text,
  provider_message_id text,
  claimed_by uuid,
  claimed_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (newsletter_id, contact_id),
  unique (newsletter_id, email)
);

-- The Gmail account each person sends from. Server only: there are no policies that let a browser read it.
create table public.newsletter_senders (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  email text not null,
  name text not null default '',
  -- Encrypted. Empty for a practice connection.
  refresh_token_enc text,
  connected_at timestamptz not null default now(),
  -- Set when Google stops accepting it, which means connecting again.
  last_error text
);

create index newsletter_email_sends_queue_idx
  on public.newsletter_email_sends(newsletter_id, next_attempt_at)
  where status in ('queued', 'sending');

create trigger newsletter_emails_touch_updated_at
before update on public.newsletter_emails
for each row execute function public.touch_updated_at();

create or replace function public.bump_newsletter_content_version()
returns trigger
language plpgsql
as $$
begin
  if (new.subject, new.preview_text, new.intro, new.story_title, new.story_excerpt, new.site_url,
      new.medium_url, new.substack_url, new.reading_items, new.sign_off_name)
    is distinct from
     (old.subject, old.preview_text, old.intro, old.story_title, old.story_excerpt, old.site_url,
      old.medium_url, old.substack_url, old.reading_items, old.sign_off_name)
  then
    new.content_version = old.content_version + 1;
  end if;
  return new;
end;
$$;

create trigger newsletter_emails_bump_version
before update on public.newsletter_emails
for each row execute function public.bump_newsletter_content_version();

-- Row-level security ---------------------------------------------------------------------------
-- Members read everything and write drafts, contacts and lists. Queue rows, unsubscribes and an
-- issue's status are only ever written by the server's own connection.

alter table public.newsletter_contacts enable row level security;
alter table public.newsletter_lists enable row level security;
alter table public.newsletter_list_contacts enable row level security;
alter table public.newsletter_unsubscribes enable row level security;
alter table public.newsletter_emails enable row level security;
alter table public.newsletter_email_sends enable row level security;
alter table public.newsletter_senders enable row level security;
revoke all on public.newsletter_senders from anon, authenticated;

create policy "workspace members read newsletter contacts"
on public.newsletter_contacts for select to authenticated
using (public.is_workspace_member(workspace_id, auth.uid()));

create policy "workspace members add newsletter contacts"
on public.newsletter_contacts for insert to authenticated
with check (public.is_workspace_member(workspace_id, auth.uid()));

create policy "workspace members update newsletter contacts"
on public.newsletter_contacts for update to authenticated
using (public.is_workspace_member(workspace_id, auth.uid()))
with check (public.is_workspace_member(workspace_id, auth.uid()));

create policy "workspace members read newsletter lists"
on public.newsletter_lists for select to authenticated
using (public.is_workspace_member(workspace_id, auth.uid()));

create policy "workspace members create newsletter lists"
on public.newsletter_lists for insert to authenticated
with check (public.is_workspace_member(workspace_id, auth.uid()) and created_by = auth.uid());

create policy "workspace members read newsletter list contacts"
on public.newsletter_list_contacts for select to authenticated
using (exists (
  select 1 from public.newsletter_lists l
  where l.id = list_id and public.is_workspace_member(l.workspace_id, auth.uid())
));

create policy "workspace members add newsletter list contacts"
on public.newsletter_list_contacts for insert to authenticated
with check (exists (
  select 1
  from public.newsletter_lists l
  join public.newsletter_contacts c on c.workspace_id = l.workspace_id
  where l.id = list_id and c.id = contact_id
    and public.is_workspace_member(l.workspace_id, auth.uid())
));

create policy "workspace members remove newsletter list contacts"
on public.newsletter_list_contacts for delete to authenticated
using (exists (
  select 1 from public.newsletter_lists l
  where l.id = list_id and public.is_workspace_member(l.workspace_id, auth.uid())
));

create policy "workspace members read newsletter unsubscribes"
on public.newsletter_unsubscribes for select to authenticated
using (public.is_workspace_member(workspace_id, auth.uid()));

create policy "workspace members read newsletter emails"
on public.newsletter_emails for select to authenticated
using (public.is_workspace_member(workspace_id, auth.uid()));

create policy "workspace members create newsletter emails"
on public.newsletter_emails for insert to authenticated
with check (
  public.is_workspace_member(workspace_id, auth.uid())
  and created_by = auth.uid()
  and status = 'draft'
);

create policy "workspace members edit newsletter email drafts"
on public.newsletter_emails for update to authenticated
using (public.is_workspace_member(workspace_id, auth.uid()) and status = 'draft')
with check (public.is_workspace_member(workspace_id, auth.uid()) and status = 'draft');

create policy "creators delete their newsletter email drafts"
on public.newsletter_emails for delete to authenticated
using (
  public.is_workspace_member(workspace_id, auth.uid())
  and created_by = auth.uid()
  and status = 'draft'
);

create policy "workspace members read newsletter sends"
on public.newsletter_email_sends for select to authenticated
using (public.is_workspace_member(workspace_id, auth.uid()));

-- Only the words and the chosen list are editable from the app; status, versions and test records
-- are not, so the "test it first" rule can't be skipped.
revoke insert, update on public.newsletter_emails from anon, authenticated;
grant insert (workspace_id, created_by, post_id, sign_off_name, subject, preview_text, intro, story_title, story_excerpt, site_url) on public.newsletter_emails to authenticated;
grant update (list_id, subject, preview_text, intro, story_title, story_excerpt, site_url,
  medium_url, substack_url, reading_items, sign_off_name) on public.newsletter_emails to authenticated;

-- Connector (MCP) tokens get no access at all: the same rule as every other table (see migration 080).
create policy "connector tokens blocked" on public.newsletter_contacts as restrictive for all to authenticated
using (not public.is_connector_token()) with check (not public.is_connector_token());
create policy "connector tokens blocked" on public.newsletter_lists as restrictive for all to authenticated
using (not public.is_connector_token()) with check (not public.is_connector_token());
create policy "connector tokens blocked" on public.newsletter_list_contacts as restrictive for all to authenticated
using (not public.is_connector_token()) with check (not public.is_connector_token());
create policy "connector tokens blocked" on public.newsletter_unsubscribes as restrictive for all to authenticated
using (not public.is_connector_token()) with check (not public.is_connector_token());
create policy "connector tokens blocked" on public.newsletter_emails as restrictive for all to authenticated
using (not public.is_connector_token()) with check (not public.is_connector_token());
create policy "connector tokens blocked" on public.newsletter_email_sends as restrictive for all to authenticated
using (not public.is_connector_token()) with check (not public.is_connector_token());
create policy "connector tokens blocked" on public.newsletter_senders as restrictive for all to authenticated
using (not public.is_connector_token()) with check (not public.is_connector_token());

-- One unsubscribe covers both newsletters ------------------------------------------------------
-- Website subscribers (newsletter_subscribers, migration 044) are a separate audience, but someone
-- who opts out of, bounces from or complains about one must not get the other.

create or replace function public.block_unsubscribed_subscriber()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into newsletter_unsubscribes (workspace_id, email)
  values (new.workspace_id, lower(btrim(new.email)))
  on conflict (workspace_id, email) do nothing;
  return null;
end;
$$;

create trigger newsletter_subscribers_block_unsubscribed
after insert or update of status on public.newsletter_subscribers
for each row when (new.status in ('unsubscribed', 'bounced', 'complained'))
execute function public.block_unsubscribed_subscriber();

-- Confirming again on the website later is fresh consent for the website newsletter only.
create or replace function public.unsubscribe_blocked_subscriber()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update newsletter_subscribers set status = 'unsubscribed', unsubscribed_at = now()
  where workspace_id = new.workspace_id and lower(btrim(email)) = new.email and status = 'active';
  return null;
end;
$$;

create trigger newsletter_unsubscribes_stop_subscriber
after insert on public.newsletter_unsubscribes
for each row execute function public.unsubscribe_blocked_subscriber();

insert into public.newsletter_unsubscribes (workspace_id, email)
select workspace_id, lower(btrim(email)) from public.newsletter_subscribers
where status in ('unsubscribed', 'bounced', 'complained')
on conflict (workspace_id, email) do nothing;

revoke execute on function public.block_unsubscribed_subscriber() from public, anon, authenticated;
revoke execute on function public.unsubscribe_blocked_subscriber() from public, anon, authenticated;

-- Counts ---------------------------------------------------------------------------------------

create view public.newsletter_email_stats with (security_invoker = true) as
select
  e.id as newsletter_id,
  e.workspace_id,
  count(s.id)::int as total,
  (count(s.id) filter (where s.status = 'sent'))::int as sent,
  (count(s.id) filter (where s.status = 'failed'))::int as failed,
  (count(s.id) filter (where s.status = 'skipped'))::int as skipped,
  (count(s.id) filter (where s.status in ('queued', 'sending')))::int as remaining,
  (select count(*) from public.newsletter_unsubscribes u where u.source_newsletter_id = e.id)::int as unsubscribed
from public.newsletter_emails e
left join public.newsletter_email_sends s on s.newsletter_id = e.id
group by e.id;

create view public.newsletter_list_stats with (security_invoker = true) as
select
  l.id,
  l.workspace_id,
  l.name,
  l.created_by,
  l.created_at,
  count(c.id)::int as total,
  -- The people a send to this list would reach right now.
  (count(c.id) filter (where u.id is null))::int as active
from public.newsletter_lists l
left join public.newsletter_list_contacts lc on lc.list_id = l.id
left join public.newsletter_contacts c on c.id = lc.contact_id
left join public.newsletter_unsubscribes u on u.workspace_id = l.workspace_id and u.email = c.email
group by l.id;

grant select on public.newsletter_email_stats, public.newsletter_list_stats to authenticated, service_role;

-- Upload ---------------------------------------------------------------------------------------

-- What we already know about a batch of addresses. Returns JSON rather than rows because the API
-- caps rows at 1,000 and an upload can hold 5,000.
create or replace function public.check_newsletter_addresses(
  target_workspace uuid,
  target_list uuid,
  target_emails text[]
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'saved', coalesce((
      select jsonb_agg(c.email) from newsletter_contacts c
      where c.workspace_id = target_workspace and c.email = any(target_emails)), '[]'::jsonb),
    'on_list', coalesce((
      select jsonb_agg(c.email) from newsletter_contacts c
      join newsletter_list_contacts lc on lc.contact_id = c.id and lc.list_id = target_list
      where c.workspace_id = target_workspace and c.email = any(target_emails)), '[]'::jsonb),
    'unsubscribed', coalesce((
      select jsonb_agg(u.email) from newsletter_unsubscribes u
      where u.workspace_id = target_workspace and u.email = any(target_emails)), '[]'::jsonb)
  );
$$;

-- Saves an upload in one go: the list (new, or an existing one), its contacts and who is on it.
-- A person we already have is reused, not duplicated; the sheet only fills in or updates their name.
create or replace function public.import_newsletter_contacts(
  target_workspace uuid,
  target_list uuid,
  target_list_name text,
  target_contacts jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  saved_list uuid;
begin
  if target_list is null then
    insert into newsletter_lists (workspace_id, name, created_by)
    values (target_workspace, btrim(target_list_name), auth.uid())
    returning id into saved_list;
  else
    select id into saved_list from newsletter_lists
    where id = target_list and workspace_id = target_workspace;
    if saved_list is null then
      raise exception 'list not found' using errcode = 'P0002';
    end if;
  end if;

  insert into newsletter_contacts as c (workspace_id, email, first_name, company)
  select target_workspace, item->>'email', coalesce(item->>'first_name', ''), coalesce(item->>'company', '')
  from jsonb_array_elements(target_contacts) as item
  on conflict (workspace_id, email) do update set
    first_name = coalesce(nullif(excluded.first_name, ''), c.first_name),
    company = coalesce(nullif(excluded.company, ''), c.company);

  insert into newsletter_list_contacts (list_id, contact_id)
  select saved_list, c.id
  from newsletter_contacts c
  where c.workspace_id = target_workspace
    and c.email in (select item->>'email' from jsonb_array_elements(target_contacts) as item)
    and not exists (
      select 1 from newsletter_unsubscribes u
      where u.workspace_id = c.workspace_id and u.email = c.email)
  on conflict do nothing;

  return saved_list;
end;
$$;

-- Sending --------------------------------------------------------------------------------------

-- Starts a send: checks everything the Send button promised, freezes the content (drafts are the
-- only thing the policies let anyone edit) and queues one row per person. The row lock means two
-- clicks can't both start it.
create or replace function public.start_newsletter_email_send(
  target_newsletter uuid,
  target_user uuid,
  expected_version integer,
  expected_recipients integer,
  is_simulated boolean
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  issue newsletter_emails%rowtype;
  queued integer;
begin
  select * into issue from newsletter_emails where id = target_newsletter for update;
  if issue.id is null then
    raise exception 'This newsletter no longer exists.' using errcode = 'P0001';
  end if;
  if issue.status <> 'draft' then
    raise exception 'This newsletter has already been sent or is being sent.' using errcode = 'P0001';
  end if;
  if issue.list_id is null then
    raise exception 'Choose a list first.' using errcode = 'P0001';
  end if;
  if issue.content_version <> expected_version then
    raise exception 'The newsletter changed since you opened it. Reload and check it again.' using errcode = 'P0001';
  end if;
  if issue.tested_version is distinct from issue.content_version
    or issue.tested_simulated <> is_simulated then
    raise exception 'Send yourself a test of this version first.' using errcode = 'P0001';
  end if;

  insert into newsletter_email_sends (newsletter_id, workspace_id, contact_id, email, first_name, company)
  select issue.id, issue.workspace_id, c.id, c.email, c.first_name, c.company
  from newsletter_list_contacts lc
  join newsletter_contacts c on c.id = lc.contact_id
  where lc.list_id = issue.list_id
    and c.workspace_id = issue.workspace_id
    and not exists (
      select 1 from newsletter_unsubscribes u
      where u.workspace_id = issue.workspace_id and u.email = c.email);
  get diagnostics queued = row_count;

  if queued = 0 then
    raise exception 'Nobody on this list can be emailed.' using errcode = 'P0001';
  end if;
  if queued <> expected_recipients then
    raise exception 'The list changed: it now has % people. Check and confirm again.', queued using errcode = 'P0001';
  end if;

  update newsletter_emails set
    status = 'sending',
    simulated = is_simulated,
    last_error = null,
    list_name = (select name from newsletter_lists where id = issue.list_id),
    sent_by = target_user,
    started_at = now()
  where id = issue.id;

  return queued;
end;
$$;

-- Hands the next batch to a worker. Returns {state, rows}:
--   batch    rows to send now
--   waiting  nothing due yet (retries scheduled, or rows a stopped worker still holds)
--   busy     another worker is on this newsletter
--   done     everything is settled; the newsletter is now marked sent
--   stopped  not currently sending
--
-- A row held for 5 minutes belongs to a worker that died. It may or may not have reached Gmail, and Gmail
-- can't recognise a repeat, so the row fails instead of risking a second email.
create or replace function public.claim_newsletter_email_sends(
  target_newsletter uuid,
  worker uuid,
  batch_size integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  issue newsletter_emails%rowtype;
  claimed jsonb;
begin
  select * into issue from newsletter_emails where id = target_newsletter for update;
  if issue.id is null or issue.status <> 'sending' then
    return jsonb_build_object('state', 'stopped', 'rows', '[]'::jsonb);
  end if;
  if issue.worker_id is distinct from worker and issue.worker_until > now() then
    return jsonb_build_object('state', 'busy', 'rows', '[]'::jsonb);
  end if;

  update newsletter_email_sends s set
    status = 'failed',
    error = 'Interrupted. It may or may not have arrived, so it was not sent again.'
  where s.newsletter_id = issue.id and s.status = 'sending' and s.claimed_at < now() - interval '5 minutes';

  update newsletter_email_sends s set status = 'skipped', error = 'Unsubscribed before their turn'
  where s.newsletter_id = issue.id
    and s.status = 'queued'
    and exists (
      select 1 from newsletter_unsubscribes u
      where u.workspace_id = s.workspace_id and u.email = s.email);

  with due as (
    select s.id from newsletter_email_sends s
    where s.newsletter_id = issue.id and s.status = 'queued' and s.next_attempt_at <= now()
    order by s.next_attempt_at, s.id
    limit batch_size
    for update skip locked
  ), taken as (
    update newsletter_email_sends s set
      status = 'sending',
      attempts = s.attempts + 1,
      claimed_by = worker,
      claimed_at = now()
    from due where s.id = due.id
    returning s.id, s.email, s.first_name, s.company, s.unsubscribe_token, s.attempts
  )
  select jsonb_agg(to_jsonb(taken)) into claimed from taken;

  if claimed is not null then
    update newsletter_emails set worker_id = worker, worker_until = now() + interval '2 minutes'
    where id = issue.id;
    return jsonb_build_object('state', 'batch', 'rows', claimed);
  end if;

  if exists (select 1 from newsletter_email_sends where newsletter_id = issue.id and status in ('queued', 'sending')) then
    update newsletter_emails set worker_id = worker, worker_until = now() + interval '2 minutes'
    where id = issue.id;
    return jsonb_build_object('state', 'waiting', 'rows', '[]'::jsonb);
  end if;

  update newsletter_emails set
    status = 'sent', sent_at = now(), last_error = null, worker_id = null, worker_until = null
  where id = issue.id;
  return jsonb_build_object('state', 'done', 'rows', '[]'::jsonb);
end;
$$;

revoke execute on function public.check_newsletter_addresses(uuid, uuid, text[]) from public, anon;
revoke execute on function public.import_newsletter_contacts(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.check_newsletter_addresses(uuid, uuid, text[]) to authenticated;
grant execute on function public.import_newsletter_contacts(uuid, uuid, text, jsonb) to authenticated;

revoke execute on function public.start_newsletter_email_send(uuid, uuid, integer, integer, boolean) from public, anon, authenticated;
revoke execute on function public.claim_newsletter_email_sends(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.start_newsletter_email_send(uuid, uuid, integer, integer, boolean) to service_role;
grant execute on function public.claim_newsletter_email_sends(uuid, uuid, integer) to service_role;

-- Every minute, carry on any send that is under way. The app is only called when there is one.
-- The shared Vault URL still names the older deployment, which uses another database, so that one is swapped
-- for the live host, as in 20261225031629_product_pass_origin.sql.
select cron.schedule(
  'toolkit-newsletter-list-send',
  '* * * * *',
  $job$
  select case
    when rtrim(base.decrypted_secret, '/') = 'https://unified-buildablelabs-toolkit.vercel.app'
    then (
      select net.http_post(
        url := 'https://unified-buildablelabs-toolkit-mu.vercel.app/teams/api/cron/newsletter-send',
        headers := jsonb_build_object('Authorization', 'Bearer ' || decrypted_secret, 'Content-Type', 'application/json'),
        body := '{}'::jsonb,
        timeout_milliseconds := 60000
      ) as request_id from vault.decrypted_secrets where name = 'toolkit_cron_secret'
    )
    else public.invoke_toolkit_cron(
      case when right(rtrim(base.decrypted_secret, '/'), 6) = '/teams'
        then '/api/cron/newsletter-send'
        else '/teams/api/cron/newsletter-send'
      end
    )
  end as request_id
  from vault.decrypted_secrets base
  where base.name = 'toolkit_app_url'
    and exists (select 1 from public.newsletter_emails where status = 'sending');
  $job$
);

-- down migration:
-- select cron.unschedule('toolkit-newsletter-list-send');
-- drop trigger if exists newsletter_subscribers_block_unsubscribed on public.newsletter_subscribers;
-- drop function if exists public.claim_newsletter_email_sends(uuid, uuid, integer);
-- drop function if exists public.start_newsletter_email_send(uuid, uuid, integer, integer, boolean);
-- drop function if exists public.import_newsletter_contacts(uuid, uuid, text, jsonb);
-- drop function if exists public.check_newsletter_addresses(uuid, uuid, text[]);
-- drop view if exists public.newsletter_list_stats;
-- drop view if exists public.newsletter_email_stats;
-- drop table if exists public.newsletter_senders;
-- drop table if exists public.newsletter_email_sends;
-- drop table if exists public.newsletter_unsubscribes;
-- drop table if exists public.newsletter_emails;
-- drop table if exists public.newsletter_list_contacts;
-- drop table if exists public.newsletter_lists;
-- drop table if exists public.newsletter_contacts;
-- drop function if exists public.bump_newsletter_content_version();
-- drop function if exists public.block_unsubscribed_subscriber();
-- drop function if exists public.unsubscribe_blocked_subscriber();
