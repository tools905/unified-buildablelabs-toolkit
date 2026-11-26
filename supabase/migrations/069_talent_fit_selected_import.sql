-- Talent Bank, round two:
--   * role fit: what an admin thinks someone would be good for here (optional), one of three roles or
--     "other" with its own (optional) name;
--   * selected: a gold mark on top of their shelf, for a shortlist;
--   * hired: offer made or joined, with the date; they leave In process for a quiet Hired view;
--   * imported: people added from a college's spreadsheet;
--   * the Talent Bank export is listed under Downloads for admins only, and its file sits in the
--     admin-only talent-files bucket.
alter table public.talent_candidates
  add column if not exists fit_role text check (fit_role in ('full_stack', 'backend_ai', 'wildcard', 'other')),
  add column if not exists fit_role_other text check (length(fit_role_other) <= 120),
  add column if not exists fit_set_by uuid references public.profiles(id) on delete set null,
  add column if not exists selected boolean not null default false,
  add column if not exists selected_at timestamptz,
  add column if not exists selected_by uuid references public.profiles(id) on delete set null,
  add column if not exists hired_at timestamptz,
  add column if not exists hired_by uuid references public.profiles(id) on delete set null;

alter table public.talent_candidates drop constraint if exists talent_candidates_shelf_check;
alter table public.talent_candidates add constraint talent_candidates_shelf_check check (shelf in ('new', 'later', 'in_process', 'rejected', 'hired'));
alter table public.talent_candidates drop constraint if exists talent_candidates_added_via_check;
alter table public.talent_candidates add constraint talent_candidates_added_via_check check (added_via in ('manual', 'form', 'import'));

alter table public.downloads drop constraint if exists downloads_kind_check;
alter table public.downloads add constraint downloads_kind_check check (kind in ('board_pdf', 'tickets_csv', 'talent_xlsx'));

drop policy if exists "members read downloads" on public.downloads;
create policy "members read downloads" on public.downloads
for select using (
  public.is_workspace_member(workspace_id, auth.uid())
  and (kind <> 'talent_xlsx' or public.is_workspace_admin(workspace_id, auth.uid()))
);

-- The export's .xlsx files live in talent-files too.
update storage.buckets
set allowed_mime_types = array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png', 'image/jpeg', 'image/webp',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
]
where id = 'talent-files';
