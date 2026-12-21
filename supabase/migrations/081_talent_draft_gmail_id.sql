-- The Gmail id of a draft Claude made for a waiting email (talent_email_tasks), so that when a person makes
-- a new decision and the old email no longer applies, its draft is deleted from Gmail instead of lingering
-- next to the new one (e.g. an assessment invite left in Drafts after a rejection). Additive only.
alter table public.talent_email_tasks
  add column if not exists draft_gmail_id text check (draft_gmail_id is null or char_length(draft_gmail_id) <= 200);

-- Rollback:
-- alter table public.talent_email_tasks drop column if exists draft_gmail_id;
