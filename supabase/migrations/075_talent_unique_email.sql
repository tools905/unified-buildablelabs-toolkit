-- Talent Bank: one record per person. The same email can't be in a workspace twice, whatever adds
-- it (the form, a person, an import), so a slip in the app can never make duplicates again. The app
-- folds a repeat application into the existing record, and refuses a manual add, before this rule
-- is ever reached.
create unique index if not exists talent_candidates_one_per_email
  on public.talent_candidates (workspace_id, lower(btrim(email)))
  where email is not null and btrim(email) <> '';

-- Applications that came in while submissions weren't being kept: their application as it stands.
insert into public.talent_submissions (candidate_id, workspace_id, kind, fields, file_ids, created_at)
select c.id, c.workspace_id, 'application',
       jsonb_build_object('full_name', c.full_name, 'email', c.email, 'phone', c.phone, 'role', c.role, 'location', c.location,
                          'linkedin_url', c.linkedin_url, 'links', c.links, 'answers', c.answers),
       coalesce((select array_agg(f.id order by f.created_at) from public.talent_files f where f.candidate_id = c.id and f.created_at < c.created_at + interval '10 minutes'), '{}'),
       c.created_at
from public.talent_candidates c
where c.added_via = 'form'
  and not exists (select 1 from public.talent_submissions s where s.candidate_id = c.id and s.kind = 'application');

-- Rollback: drop index if exists public.talent_candidates_one_per_email;
