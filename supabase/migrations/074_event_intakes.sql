-- Event Intake: people Aditi meets at events scan a QR code and fill a short public form
-- (buildablelabs.com/intake). Each submission is one row here. The form writes through the server
-- (service role) after checking the answers; only workspace admins can read the rows (the
-- admin page and its Excel/CSV download). Nobody else, signed in or not, can read or change them.
create table if not exists public.event_intakes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  submitted_at timestamptz not null default now(),
  name text not null check (char_length(name) between 2 and 120),
  mobile text not null check (char_length(mobile) between 8 and 20),
  email text not null check (char_length(email) between 3 and 200),
  company text,
  business text,
  interests text[] not null default '{}',
  notes text,
  -- Which event the QR code was for: ?src= on the link, default "event-qr".
  source text not null default 'event-qr' check (char_length(source) between 1 and 60),
  -- A one-way hash of the sender's network address, only for the spam limit.
  ip_hash text
);

create index if not exists event_intakes_workspace_time_idx on public.event_intakes (workspace_id, submitted_at desc);
create index if not exists event_intakes_ip_time_idx on public.event_intakes (ip_hash, submitted_at desc);

alter table public.event_intakes enable row level security;

drop policy if exists "admins read event intakes" on public.event_intakes;
create policy "admins read event intakes" on public.event_intakes
for select using (public.is_workspace_admin(workspace_id, auth.uid()));

drop policy if exists "admins delete event intakes" on public.event_intakes;
create policy "admins delete event intakes" on public.event_intakes
for delete using (public.is_workspace_admin(workspace_id, auth.uid()));

-- Rollback:
-- drop table if exists public.event_intakes;
