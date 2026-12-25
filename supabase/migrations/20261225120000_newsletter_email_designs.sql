-- Festival designs for emails to client lists: which look an email uses (lib/utils/newsletter-email-designs.ts).
-- No list of names here, so adding a design later needs no migration.

alter table public.newsletter_emails
  add column design text not null default 'classic' check (design ~ '^[a-z-]{1,40}$');

grant update (design) on public.newsletter_emails to authenticated;

-- As before, plus the design: a new look is an edit, so it needs a new test before the send.
create or replace function public.bump_newsletter_content_version()
returns trigger
language plpgsql
as $$
begin
  if (new.subject, new.preview_text, new.intro, new.story_title, new.story_excerpt, new.site_url,
      new.medium_url, new.substack_url, new.reading_items, new.sign_off_name, new.design)
    is distinct from
     (old.subject, old.preview_text, old.intro, old.story_title, old.story_excerpt, old.site_url,
      old.medium_url, old.substack_url, old.reading_items, old.sign_off_name, old.design)
  then
    new.content_version = old.content_version + 1;
  end if;
  return new;
end;
$$;

-- down migration:
-- (first put back the function from 20261225060000_newsletter_list_emails.sql)
-- alter table public.newsletter_emails drop column design;
