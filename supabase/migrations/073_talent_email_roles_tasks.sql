-- Talent Bank emails, take two:
--   * a version of each ready-made email per role fit (Full-Stack, Backend + AI, Wildcard, Other),
--     with 'any' as the version used when there isn't one for their role (or no role fit is set);
--   * talent_email_tasks: an email a decision calls for is optional work for the team. It waits on the
--     candidate (and shows on the list) until someone opens it in Gmail or skips it.

alter table public.talent_email_templates add column if not exists fit_role text not null default 'any';
alter table public.talent_email_templates drop constraint if exists talent_email_templates_fit_role_check;
alter table public.talent_email_templates add constraint talent_email_templates_fit_role_check
  check (fit_role in ('any', 'full_stack', 'backend_ai', 'wildcard', 'other'));
alter table public.talent_email_templates drop constraint if exists talent_email_templates_pkey;
alter table public.talent_email_templates add constraint talent_email_templates_pkey primary key (workspace_id, key, fit_role);

create table if not exists public.talent_email_tasks (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.talent_candidates(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key text not null check (key in ('rejected', 'assessment', 'tq_invite', 'final_invite', 'offer')),
  status text not null default 'pending' check (status in ('pending', 'opened', 'skipped')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  done_by uuid references public.profiles(id) on delete set null,
  done_at timestamptz
);
create unique index if not exists talent_email_tasks_one_pending on public.talent_email_tasks (candidate_id, key) where status = 'pending';
create index if not exists talent_email_tasks_candidate_idx on public.talent_email_tasks (candidate_id, created_at);

alter table public.talent_email_tasks enable row level security;
drop policy if exists "admins manage email tasks" on public.talent_email_tasks;
create policy "admins manage email tasks" on public.talent_email_tasks
for all using (public.is_workspace_admin(workspace_id, auth.uid()))
with check (public.is_workspace_admin(workspace_id, auth.uid()));

-- Rollback:
-- drop table if exists public.talent_email_tasks;
-- delete from public.talent_email_templates where fit_role <> 'any';
-- alter table public.talent_email_templates drop constraint talent_email_templates_pkey;
-- alter table public.talent_email_templates add primary key (workspace_id, key);
-- alter table public.talent_email_templates drop column fit_role;

-- Which Google permissions the connected Gmail granted (read, and drafts for replies in a thread).
alter table public.talent_gmail add column if not exists scopes text not null default '';
grant select (scopes) on public.talent_gmail to authenticated;
