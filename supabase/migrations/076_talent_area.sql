-- Talent Bank: the area someone picks on the application form (Design, Engineering, AI / ML, Content,
-- Growth, Operations), kept apart from the role they describe in their own words.
alter table public.talent_candidates add column if not exists area text check (area is null or char_length(area) <= 60);

-- Rollback: alter table public.talent_candidates drop column if exists area;
