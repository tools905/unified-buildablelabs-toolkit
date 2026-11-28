-- Errors people hit in the browser (a save that couldn't reach the server, a page that failed to draw),
-- so they can be looked into without asking anyone to repeat what they did. Only the service role reads
-- or writes these; old rows are cleared after 30 days.

create table if not exists public.client_errors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  kind text not null check (char_length(kind) <= 40),
  message text not null check (char_length(message) <= 2000),
  detail text check (detail is null or char_length(detail) <= 4000),
  page text check (page is null or char_length(page) <= 500),
  user_agent text check (user_agent is null or char_length(user_agent) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists client_errors_created_at_idx on public.client_errors (created_at desc);
alter table public.client_errors enable row level security;
-- No policies: nobody but the service role can see or add rows.

-- Rollback: drop table if exists public.client_errors;
