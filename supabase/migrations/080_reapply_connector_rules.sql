-- Re-applies layer 1 of migration 057 (the "connector tokens ..." row rules) to every table in `public`.
--
-- Tables created after 057 (migrations 064-079: the talent_* tables, downloads, client_errors, event_intakes and
-- others) never got their rule, because 057 only covers tables that exist when it runs. Layer 2 (the REST
-- request check) and layer 3 (storage) still blocked connector tokens from them, so nothing was exposed, but
-- they had one safety layer instead of two. Applied by hand on 2026-12-21 by re-running 057; this file
-- makes the repo match. Safe to run again: it only drops and recreates its own policies.
--
-- After adding a table in a later migration, re-run this file (or add the table's rule in that migration);
-- tests/mcp-safety-migration.test.ts checks every created table is covered.
-- Check: select * from public.mcp_unprotected_tables();  -- expect no rows

do $$
declare
  t record;
  -- what the connector's tools read and write as the person
  board_open constant text[] := array['content_ideas', 'content_idea_review_points'];
  -- what it only reads: files and assignments (the server changes those), names, and who is in the workspace
  read_only constant text[] := array['content_idea_attachments', 'content_idea_assignees', 'profiles', 'workspace_members', 'workspaces'];
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('drop policy if exists %I on public.%I', 'connector tokens blocked', t.tablename);
    execute format('drop policy if exists %I on public.%I', 'connector tokens may not insert', t.tablename);
    execute format('drop policy if exists %I on public.%I', 'connector tokens may not update', t.tablename);
    execute format('drop policy if exists %I on public.%I', 'connector tokens may not delete', t.tablename);

    if t.tablename = any (board_open) then
      -- read, add and change, but never delete
      execute format(
        'create policy %I on public.%I as restrictive for delete to authenticated using (not public.is_connector_token())',
        'connector tokens may not delete', t.tablename);
    elsif t.tablename = any (read_only) then
      execute format(
        'create policy %I on public.%I as restrictive for insert to authenticated with check (not public.is_connector_token())',
        'connector tokens may not insert', t.tablename);
      execute format(
        'create policy %I on public.%I as restrictive for update to authenticated using (not public.is_connector_token()) with check (not public.is_connector_token())',
        'connector tokens may not update', t.tablename);
      execute format(
        'create policy %I on public.%I as restrictive for delete to authenticated using (not public.is_connector_token())',
        'connector tokens may not delete', t.tablename);
    else
      -- everything else: no access at all
      execute format(
        'create policy %I on public.%I as restrictive for all to authenticated using (not public.is_connector_token()) with check (not public.is_connector_token())',
        'connector tokens blocked', t.tablename);
    end if;
  end loop;
end;
$$;
