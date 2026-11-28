-- Content Board: the person who added an idea gets an email and a bell notification when someone else
-- discards it (with their reason, if given) or restores it.

alter type public.notification_type add value if not exists 'content_idea_discarded';
alter type public.notification_type add value if not exists 'content_idea_restored';

-- Rollback: enum values can't be dropped; they are harmless if unused.
