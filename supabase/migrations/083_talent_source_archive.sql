-- Talent Bank Sources: where candidates come from, kept over the years. The page reads people's own
-- answers, but rejected people are deleted for good after 60 days, and their answers with them. Right
-- before that, one row per person goes here with nothing that says who they were: the hour they came,
-- the channel (LinkedIn, Referral, a college…), and whether they got past the assessment or were hired.
-- Deleting someone by hand leaves nothing here.

create table if not exists public.talent_source_archive (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  came_at timestamptz not null,
  -- [{ "group": "social", "channel": "LinkedIn", "detail": null }]
  sources jsonb not null check (jsonb_typeof(sources) = 'array'),
  selected boolean not null default false,
  hired boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists talent_source_archive_idx on public.talent_source_archive (workspace_id, came_at);

alter table public.talent_source_archive enable row level security;
drop policy if exists "admins read the source archive" on public.talent_source_archive;
create policy "admins read the source archive" on public.talent_source_archive
for select using (public.is_workspace_admin(workspace_id, auth.uid()));
-- Only the daily cleanup (service role) adds rows.

-- Same rule as every other Talent Bank table: connector tokens can't reach it directly.
drop policy if exists "connector tokens blocked" on public.talent_source_archive;
create policy "connector tokens blocked" on public.talent_source_archive
as restrictive for all to authenticated
using (not public.is_connector_token())
with check (not public.is_connector_token());

-- Rollback: drop table if exists public.talent_source_archive;
