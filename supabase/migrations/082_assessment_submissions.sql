-- Talent Bank: the stage-2 submission form. Candidates at the Assessment step send their repository, demo
-- video and prompts through one shared form (/submit) with their name, email and, if they have it, their
-- BL code, instead of an email reply. Claude scores it through the same connector tools. Additive: one new
-- table, and 'form' allowed as the way an assessment came back.

alter table public.talent_rounds drop constraint if exists talent_rounds_received_source_check;
alter table public.talent_rounds add constraint talent_rounds_received_source_check
  check (received_source is null or received_source in ('gmail', 'manual', 'form'));

-- One row per time someone presses Submit. Not talent_submissions, whose newest row decides whether a
-- profile review is due.
create table if not exists public.talent_assessment_submissions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  -- Both empty when it couldn't be matched to anyone at the Assessment step: an admin attaches it.
  candidate_id uuid references public.talent_candidates(id) on delete cascade,
  round_id uuid references public.talent_rounds(id) on delete cascade,
  -- What they typed about themselves.
  sender_name text not null check (char_length(sender_name) between 1 and 200),
  sender_email text not null check (char_length(sender_email) between 3 and 200),
  sender_code text check (sender_code is null or char_length(sender_code) <= 20),
  -- True when it came with the candidate's own code, or an admin attached it. The form is public, so
  -- anything else could be from someone who only knows their email.
  confirmed boolean not null default false,
  brief text check (brief is null or brief in (
    'fs-hierarchical-analytics', 'fs-live-dispatch',
    'backend-multitenancy-rag', 'backend-support-agent',
    'wildcard-live-broadcasting', 'wildcard-live-auction')),
  repo_url text not null check (char_length(repo_url) between 1 and 500),
  video_url text not null check (char_length(video_url) between 1 and 500),
  prompts_url text not null check (char_length(prompts_url) between 1 and 500),
  extra_links jsonb not null default '[]'::jsonb,
  notes text check (notes is null or char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  constraint talent_assessment_submissions_matched check ((candidate_id is null) = (round_id is null))
);
create index if not exists talent_assessment_submissions_candidate_idx on public.talent_assessment_submissions (candidate_id, created_at desc);
create index if not exists talent_assessment_submissions_round_idx on public.talent_assessment_submissions (round_id, created_at desc);
create index if not exists talent_assessment_submissions_unmatched_idx on public.talent_assessment_submissions (workspace_id, created_at desc) where candidate_id is null;

alter table public.talent_assessment_submissions enable row level security;

-- Admins read; only the server writes (service role).
drop policy if exists "admins read assessment submissions" on public.talent_assessment_submissions;
create policy "admins read assessment submissions" on public.talent_assessment_submissions
for select using (public.is_workspace_admin(workspace_id, auth.uid()));

drop policy if exists "connector tokens blocked" on public.talent_assessment_submissions;
create policy "connector tokens blocked" on public.talent_assessment_submissions
as restrictive for all to authenticated
using (not public.is_connector_token())
with check (not public.is_connector_token());

-- Rollback (by hand): remove the talent_assessment_submissions table, then
-- update public.talent_rounds set received_source = 'manual' where received_source = 'form';
-- alter table public.talent_rounds drop constraint if exists talent_rounds_received_source_check;
-- alter table public.talent_rounds add constraint talent_rounds_received_source_check check (received_source is null or received_source in ('gmail', 'manual'));
