-- Talent Bank: how an applicant heard about BuildableLabs (the application form's last question).
-- { sources: [...], social: [...], socialOther, jobSites: [...], jobSiteOther,
--   referral: { name, relation, relationOther, why }, college, event, other }
alter table public.talent_candidates add column if not exists heard_from jsonb;

-- Rollback: alter table public.talent_candidates drop column if exists heard_from;
