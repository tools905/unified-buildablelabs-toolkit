-- Talent Bank: every time someone sends the application form, exactly what they sent is kept as a
-- submission (answers, links, details, files), so a later one never replaces an earlier one and the
-- team can see each submission on its own.

create table if not exists public.talent_submissions (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.talent_candidates(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('application', 'reapplication')),
  -- { full_name, email, phone, role, location, linkedin_url, links[], answers{built,why} }
  fields jsonb not null default '{}'::jsonb,
  file_ids uuid[] not null default '{}',
  -- Was the candidate in the Assessment round when this came in?
  during_stage text,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists talent_submissions_candidate_idx on public.talent_submissions (candidate_id, created_at);

alter table public.talent_submissions enable row level security;
drop policy if exists "admins read submissions" on public.talent_submissions;
create policy "admins read submissions" on public.talent_submissions
for select using (public.is_workspace_admin(workspace_id, auth.uid()));

-- Everyone who came through the form so far: their application as it stands.
insert into public.talent_submissions (candidate_id, workspace_id, kind, fields, file_ids, created_at)
select c.id, c.workspace_id, 'application',
       jsonb_build_object('full_name', c.full_name, 'email', c.email, 'phone', c.phone, 'role', c.role, 'location', c.location,
                          'linkedin_url', c.linkedin_url, 'links', c.links, 'answers', c.answers),
       coalesce((select array_agg(f.id order by f.created_at) from public.talent_files f where f.candidate_id = c.id and f.created_at < c.created_at + interval '10 minutes'), '{}'),
       c.created_at
from public.talent_candidates c
where c.added_via = 'form'
  and not exists (select 1 from public.talent_submissions s where s.candidate_id = c.id);

-- Rollback: drop table if exists public.talent_submissions;
