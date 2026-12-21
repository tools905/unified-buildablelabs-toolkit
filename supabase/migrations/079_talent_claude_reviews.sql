-- Talent Bank: what Claude writes through the connector (see lib/mcp/tools/talent.ts and
-- docs/claude/README.md). Additive only: one new table and four new columns; nothing existing changes.
--
-- Claude only recommends and drafts. Nothing here moves a candidate, selects them, sets their role fit or
-- sends email: people still do that in Talent Bank and in Gmail.

-- ---------------------------------------------------------------------------------------------------
-- 1. Claude's reviews: the first look at a new applicant (kind 'profile') and the score of an assessment
--    submission (kind 'assessment'). Only the server writes (service role, after checking the caller is
--    a workspace admin); admins read them in Talent Bank.
create table if not exists public.talent_claude_reviews (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  candidate_id uuid not null references public.talent_candidates(id) on delete cascade,
  kind text not null check (kind in ('profile', 'assessment')),
  -- What the review is about, so the same thing is never reviewed twice: for a profile, the newest
  -- application it read; for an assessment, the reply email it scored.
  source_ref text not null check (char_length(source_ref) between 1 and 200),
  recommendation text not null check (recommendation in ('yes', 'maybe', 'no', 'needs_info')),
  suggested_fit_role text check (suggested_fit_role is null or suggested_fit_role in ('full_stack', 'backend_ai', 'wildcard', 'other')),
  summary text not null check (char_length(summary) between 1 and 4000),
  evidence jsonb not null default '[]'::jsonb,
  red_flags text[] not null default '{}',
  unverified text[] not null default '{}',
  -- Assessment only. `total` and `passed` are worked out by the server from `scores`, never taken from Claude.
  round_id uuid references public.talent_rounds(id) on delete set null,
  brief text check (brief is null or brief in (
    'fs-hierarchical-analytics', 'fs-live-dispatch',
    'backend-multitenancy-rag', 'backend-support-agent',
    'wildcard-live-broadcasting', 'wildcard-live-auction')),
  scores jsonb,
  total smallint check (total is null or total between 0 and 100),
  pass_mark smallint check (pass_mark is null or pass_mark between 0 and 100),
  passed boolean,
  interview_questions jsonb not null default '[]'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  client_id text check (client_id is null or char_length(client_id) <= 200),
  created_at timestamptz not null default now(),
  constraint talent_claude_reviews_assessment_fields check (
    kind = 'profile' or recommendation = 'needs_info' or (brief is not null and scores is not null and total is not null and passed is not null)
  ),
  unique (candidate_id, kind, source_ref)
);

create index if not exists talent_claude_reviews_candidate_idx on public.talent_claude_reviews (candidate_id, kind, created_at desc);

alter table public.talent_claude_reviews enable row level security;

drop policy if exists "admins read claude reviews" on public.talent_claude_reviews;
create policy "admins read claude reviews" on public.talent_claude_reviews
for select using (public.is_workspace_admin(workspace_id, auth.uid()));

-- Same rule migration 057 gives every table outside the Content Board: a connector token can't reach it
-- through Supabase directly (the connector's talent tools use the server's connection instead).
drop policy if exists "connector tokens blocked" on public.talent_claude_reviews;
create policy "connector tokens blocked" on public.talent_claude_reviews
as restrictive for all to authenticated
using (not public.is_connector_token())
with check (not public.is_connector_token());

-- ---------------------------------------------------------------------------------------------------
-- 2. A Gmail draft made for a waiting email (talent_email_tasks). The task stays 'pending' until a person
--    opens or skips it, as before; these only say a draft is already waiting in Gmail, so it isn't made twice.
alter table public.talent_email_tasks
  add column if not exists drafted_at timestamptz,
  add column if not exists draft_url text check (draft_url is null or char_length(draft_url) <= 500);

-- ---------------------------------------------------------------------------------------------------
-- 3. Which assessment brief the candidate was sent (the two current ones per role).
alter table public.talent_rounds
  add column if not exists assessment_brief text check (assessment_brief is null or assessment_brief in (
    'fs-hierarchical-analytics', 'fs-live-dispatch',
    'backend-multitenancy-rag', 'backend-support-agent',
    'wildcard-live-broadcasting', 'wildcard-live-auction'));

-- ---------------------------------------------------------------------------------------------------
-- 4. The connector's call record also says which candidate a talent tool was about.
alter table public.mcp_audit_log
  add column if not exists candidate_id uuid references public.talent_candidates(id) on delete set null;

-- Rollback:
-- alter table public.mcp_audit_log drop column if exists candidate_id;
-- alter table public.talent_rounds drop column if exists assessment_brief;
-- alter table public.talent_email_tasks drop column if exists draft_url, drop column if exists drafted_at;
-- drop table if exists public.talent_claude_reviews;
