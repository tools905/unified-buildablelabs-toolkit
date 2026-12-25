-- Assessment uploads have a different lifecycle and size limit from resumes.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('assessment-media', 'assessment-media', false, 524288000, array[
  'video/mp4','video/quicktime','video/webm','video/x-m4v','video/x-matroska','video/x-msvideo',
  'video/mpeg','video/3gpp','video/x-ms-wmv','video/ogg',
  'application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain','text/markdown','application/json','application/x-ndjson','text/csv','application/rtf',
  'application/vnd.oasis.opendocument.text','application/yaml','application/x-ipynb+json',
  'image/png','image/jpeg','image/webp','application/zip','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
]);

-- A slot is created before any PUT is authorized. Keep it independent of FK
-- cascades so deleting a submission never loses the storage cleanup job.
create table public.assessment_upload_batches (
  id uuid primary key,
  workspace_id uuid not null,
  candidate_id uuid,
  files text[] not null check (cardinality(files) between 1 and 100),
  discard_at timestamptz default (now() + interval '1 day'),
  created_at timestamptz not null default now()
);
alter table public.assessment_upload_batches enable row level security;
revoke all on public.assessment_upload_batches from public, anon, authenticated;
grant select,insert,update,delete on public.assessment_upload_batches to service_role;
create index assessment_discard_idx on public.assessment_upload_batches(discard_at) where discard_at is not null;
create index assessment_owner_idx on public.assessment_upload_batches(workspace_id,candidate_id);

alter table public.talent_assessment_submissions
  alter column video_url drop not null, alter column prompts_url drop not null;

create schema if not exists private;
create function private.track_assessment_batch() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  candidate_shelf text;
begin
  if tg_op = 'DELETE' then
    update public.assessment_upload_batches set discard_at = now()
      where id = old.id and workspace_id = old.workspace_id and discard_at is null;
    return old;
  end if;
  if new.candidate_id is not null then
    -- Serialize attachment and rejection, including a late manual match.
    select shelf into candidate_shelf from public.talent_candidates
      where id = new.candidate_id and workspace_id = new.workspace_id for update;
    if not found or candidate_shelf = 'rejected' then
      raise exception 'Cannot attach an assessment to this candidate';
    end if;
  end if;
  update public.assessment_upload_batches set candidate_id = new.candidate_id, discard_at = null
    where id = new.id and workspace_id = new.workspace_id and (discard_at is null or discard_at > now());
  if not found and (new.video_url like '/teams/api/submit/documents?%'
     or new.prompts_url like '/teams/api/submit/documents?%'
     or exists (select 1 from jsonb_array_elements(new.extra_links) e where e->>'url' like '/teams/api/submit/documents?%')) then
    raise exception 'Missing or expired upload batch';
  end if;
  return new;
end $$;
revoke all on function private.track_assessment_batch() from public, anon, authenticated;
create trigger track_assessment_batch before insert or update of candidate_id or delete
  on public.talent_assessment_submissions for each row execute function private.track_assessment_batch();

-- Revoke access in the same transaction as the shelf change. The server
-- removes the objects via Storage immediately and retries pending jobs in cron.
create function private.reject_assessment_uploads() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.assessment_upload_batches set discard_at = now()
    where workspace_id = new.workspace_id and candidate_id = new.id and discard_at is null;
  update public.talent_assessment_submissions s set
    video_url = null, prompts_url = null,
    extra_links = coalesce((select jsonb_agg(e order by pos) from jsonb_array_elements(s.extra_links)
      with ordinality as a(e,pos) where e->>'url' not like '/teams/api/submit/documents?%'), '[]'::jsonb)
    where s.candidate_id = new.id and s.workspace_id = new.workspace_id;
  return new;
end $$;
revoke all on function private.reject_assessment_uploads() from public, anon, authenticated;
create trigger reject_assessment_uploads after update of shelf on public.talent_candidates
  for each row when (new.shelf = 'rejected' and old.shelf is distinct from new.shelf)
  execute function private.reject_assessment_uploads();

-- The submission table already limits reads to workspace administrators.
-- Only a still-referenced object may be downloaded or signed by the admin.
create policy "admins read attached assessments" on storage.objects for select to authenticated
using (bucket_id = 'assessment-media' and exists (
  select 1 from public.talent_assessment_submissions s
  where s.id::text = split_part(storage.objects.name, '/', 2)
    and s.workspace_id::text = split_part(storage.objects.name, '/', 1)
    and split_part(storage.objects.name, '/', 3) <> ''
    and array_length(string_to_array(storage.objects.name,'/'),1) = 3
    and ('/teams/api/submit/documents?id=' || s.id::text || '&file=' || split_part(storage.objects.name,'/',3))
        in (select s.video_url union all select s.prompts_url union all select e->>'url' from jsonb_array_elements(s.extra_links) e)
));

-- The production vault URL is the toolkit host. Include its Next.js base
-- path, and leave all pre-existing cron schedules untouched.
select cron.schedule('toolkit-assessment-retention', '15 3 * * *',
  $$select public.invoke_toolkit_cron('/teams/api/cron/assessment-cleanup');$$);
