-- Talent Bank: one record per person by phone too. The same phone number (compared on its last 10
-- digits, so "+91 98765 43210" and "09876543210" match) can't be on two records in a workspace,
-- whatever adds it. The app folds a repeat application into the existing record first.
create unique index if not exists talent_candidates_one_per_phone
  on public.talent_candidates (workspace_id, right(regexp_replace(phone, '\D', '', 'g'), 10))
  where length(regexp_replace(coalesce(phone, ''), '\D', '', 'g')) >= 10;

-- Rollback: drop index if exists public.talent_candidates_one_per_phone;
