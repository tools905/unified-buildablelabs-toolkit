-- Emails to client lists: the story's picture, a short topic line above the headline, and the button's words.
-- The magazine-style designs (lib/utils/newsletter-email-designs.ts) use the first two.

alter table public.newsletter_emails
  add column cover_url text not null default '',
  add column topic text not null default '',
  add column button_label text not null default '';

grant insert (cover_url), update (cover_url, topic, button_label) on public.newsletter_emails to authenticated;

-- As before, plus the new columns: changing one is an edit, so it needs a new test before the send.
create or replace function public.bump_newsletter_content_version()
returns trigger
language plpgsql
as $$
begin
  if (new.subject, new.preview_text, new.intro, new.story_title, new.story_excerpt, new.site_url,
      new.medium_url, new.substack_url, new.reading_items, new.sign_off_name, new.design,
      new.cover_url, new.topic, new.button_label)
    is distinct from
     (old.subject, old.preview_text, old.intro, old.story_title, old.story_excerpt, old.site_url,
      old.medium_url, old.substack_url, old.reading_items, old.sign_off_name, old.design,
      old.cover_url, old.topic, old.button_label)
  then
    new.content_version = old.content_version + 1;
  end if;
  return new;
end;
$$;

-- down migration:
-- (first put back the function from 20261225120000_newsletter_email_designs.sql)
-- alter table public.newsletter_emails drop column cover_url, drop column topic, drop column button_label;
