-- Emails to client lists: a test is advised, not required. The page points out a version nobody has tested and asks
-- again before sending. Everything else the function checks is as before.

create or replace function public.start_newsletter_email_send(
  target_newsletter uuid,
  target_user uuid,
  expected_version integer,
  expected_recipients integer,
  is_simulated boolean
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  issue newsletter_emails%rowtype;
  queued integer;
begin
  select * into issue from newsletter_emails where id = target_newsletter for update;
  if issue.id is null then
    raise exception 'This newsletter no longer exists.' using errcode = 'P0001';
  end if;
  if issue.status <> 'draft' then
    raise exception 'This newsletter has already been sent or is being sent.' using errcode = 'P0001';
  end if;
  if issue.list_id is null then
    raise exception 'Choose a list first.' using errcode = 'P0001';
  end if;
  if issue.content_version <> expected_version then
    raise exception 'The newsletter changed since you opened it. Reload and check it again.' using errcode = 'P0001';
  end if;

  insert into newsletter_email_sends (newsletter_id, workspace_id, contact_id, email, first_name, company)
  select issue.id, issue.workspace_id, c.id, c.email, c.first_name, c.company
  from newsletter_list_contacts lc
  join newsletter_contacts c on c.id = lc.contact_id
  where lc.list_id = issue.list_id
    and c.workspace_id = issue.workspace_id
    and not exists (
      select 1 from newsletter_unsubscribes u
      where u.workspace_id = issue.workspace_id and u.email = c.email);
  get diagnostics queued = row_count;

  if queued = 0 then
    raise exception 'Nobody on this list can be emailed.' using errcode = 'P0001';
  end if;
  if queued <> expected_recipients then
    raise exception 'The list changed: it now has % people. Check and confirm again.', queued using errcode = 'P0001';
  end if;

  update newsletter_emails set
    status = 'sending',
    simulated = is_simulated,
    last_error = null,
    list_name = (select name from newsletter_lists where id = issue.list_id),
    sent_by = target_user,
    started_at = now()
  where id = issue.id;

  return queued;
end;
$$;

-- down migration: run the function from 20261225060000_newsletter_list_emails.sql again.
