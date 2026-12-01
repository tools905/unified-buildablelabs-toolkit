-- Talent Bank journey. Every move a candidate makes needs a note from whoever made it, and the notes
-- read in order as the candidate's story:
--   * talent_rounds: the steps of someone In process, in order: Assessment, Technical & Quality,
--     Final round (Akhil), plus any extra round added for that one person. One is current at a time.
--   * talent_decisions: each decision (moved to In process, kept for later, rejected, passed a round,
--     hired) or a plain note, with who, when, an optional 1-5 rating, and the note itself.
--   * talent_email_templates: the ready-made emails (Rejected, Assessment, the two round invites,
--     Offer), with their own CC/BCC, that pop up as a filled-in Gmail draft at the right moment.
--   * talent_gmail: the one connected Gmail (Aditi's), whose mail with candidates is tracked in
--     talent_emails (subject, a short preview, who, when; never the full body).
-- All admin-only, like the rest of Talent Bank.

create table if not exists public.talent_rounds (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.talent_candidates(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('assessment', 'tq', 'final', 'custom')),
  label text not null check (char_length(label) between 1 and 80),
  position numeric not null,
  status text not null default 'upcoming' check (status in ('upcoming', 'current', 'passed', 'failed')),
  -- Assessment only: when it went out and when the answer came back (seen in Gmail, or marked by hand).
  sent_at timestamptz,
  sent_source text check (sent_source is null or sent_source in ('gmail', 'manual')),
  received_at timestamptz,
  received_source text check (received_source is null or received_source in ('gmail', 'manual')),
  received_email_id text,
  started_at timestamptz,
  finished_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists talent_rounds_candidate_idx on public.talent_rounds (candidate_id, position);
create unique index if not exists talent_rounds_one_current on public.talent_rounds (candidate_id) where status = 'current';

create table if not exists public.talent_decisions (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.talent_candidates(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  round_id uuid references public.talent_rounds(id) on delete set null,
  -- Which step it was about, kept as text so the story still reads if a round is removed.
  stage_label text not null check (char_length(stage_label) <= 80),
  verdict text not null check (verdict in ('in_process', 'later', 'rejected', 'passed', 'hired', 'note', 'reopened')),
  note text not null check (char_length(trim(note)) between 3 and 4000),
  rating smallint check (rating is null or rating between 1 and 5),
  decided_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists talent_decisions_candidate_idx on public.talent_decisions (candidate_id, created_at);

create table if not exists public.talent_email_templates (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key text not null check (key in ('rejected', 'assessment', 'tq_invite', 'final_invite', 'offer')),
  subject text not null default '' check (char_length(subject) <= 300),
  body text not null default '' check (char_length(body) <= 20000),
  cc text[] not null default '{}',
  bcc text[] not null default '{}',
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, key)
);

-- The connected Gmail. The refresh token is encrypted by the app before it is stored here.
create table if not exists public.talent_gmail (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  email text not null,
  refresh_token_enc text not null,
  connected_by uuid references public.profiles(id) on delete set null,
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz,
  last_error text
);

create table if not exists public.talent_emails (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  candidate_id uuid not null references public.talent_candidates(id) on delete cascade,
  gmail_id text not null,
  thread_id text not null,
  direction text not null check (direction in ('sent', 'received')),
  subject text not null default '',
  snippet text not null default '',
  from_address text not null default '',
  to_addresses text not null default '',
  has_attachments boolean not null default false,
  sent_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (candidate_id, gmail_id)
);
create index if not exists talent_emails_candidate_idx on public.talent_emails (candidate_id, sent_at desc);

-- Per-candidate: the last time their mail was looked up, so opening them doesn't ask Gmail every time.
alter table public.talent_candidates add column if not exists mail_synced_at timestamptz;

alter table public.talent_rounds enable row level security;
alter table public.talent_decisions enable row level security;
alter table public.talent_email_templates enable row level security;
alter table public.talent_gmail enable row level security;
alter table public.talent_emails enable row level security;

drop policy if exists "admins manage rounds" on public.talent_rounds;
create policy "admins manage rounds" on public.talent_rounds
for all using (public.is_workspace_admin(workspace_id, auth.uid()))
with check (public.is_workspace_admin(workspace_id, auth.uid()));

-- Decisions are a record: admins add and read them, nobody edits them.
drop policy if exists "admins read decisions" on public.talent_decisions;
create policy "admins read decisions" on public.talent_decisions
for select using (public.is_workspace_admin(workspace_id, auth.uid()));
drop policy if exists "admins add decisions" on public.talent_decisions;
create policy "admins add decisions" on public.talent_decisions
for insert with check (public.is_workspace_admin(workspace_id, auth.uid()) and decided_by = auth.uid());

drop policy if exists "admins manage email templates" on public.talent_email_templates;
create policy "admins manage email templates" on public.talent_email_templates
for all using (public.is_workspace_admin(workspace_id, auth.uid()))
with check (public.is_workspace_admin(workspace_id, auth.uid()));

-- Admins can see that Gmail is connected (and by whom); the token itself is only read by the server.
drop policy if exists "admins see the gmail connection" on public.talent_gmail;
create policy "admins see the gmail connection" on public.talent_gmail
for select using (public.is_workspace_admin(workspace_id, auth.uid()));
revoke all on public.talent_gmail from authenticated, anon;
grant select (workspace_id, email, connected_by, connected_at, last_synced_at, last_error) on public.talent_gmail to authenticated;

drop policy if exists "admins read candidate emails" on public.talent_emails;
create policy "admins read candidate emails" on public.talent_emails
for select using (public.is_workspace_admin(workspace_id, auth.uid()));

-- People already In process start their journey at the Assessment (nothing about it is known yet).
insert into public.talent_rounds (candidate_id, workspace_id, kind, label, position, status, started_at)
select c.id, c.workspace_id, r.kind, r.label, r.position, case when r.kind = 'assessment' then 'current' else 'upcoming' end,
       case when r.kind = 'assessment' then now() end
from public.talent_candidates c
cross join (values ('assessment', 'Assessment', 10), ('tq', 'Technical & Quality', 20), ('final', 'Final round · Akhil', 30)) as r(kind, label, position)
where c.shelf = 'in_process'
  and not exists (select 1 from public.talent_rounds existing where existing.candidate_id = c.id);

-- Rollback:
-- drop table if exists public.talent_emails, public.talent_gmail, public.talent_email_templates,
--   public.talent_decisions, public.talent_rounds;
-- alter table public.talent_candidates drop column if exists mail_synced_at;
