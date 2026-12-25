-- Private inventory is imported separately for the owning workspace only.
create table public.product_pass_apps (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  slug text not null,
  state text not null check (state in ('active', 'pending', 'historical', 'cancelled', 'closed')),
  redeemed_on date,
  ends_on date,
  redeem_by date,
  redeem_month text check (redeem_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  payment text check (payment in ('Amex','Pixel','Debit') or payment ~ '^Debit •[0-9]{4}$'),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, slug),
  check (ends_on >= redeemed_on),
  check (redeem_month is null or redeem_by is null)
);
create trigger product_pass_touch before update on public.product_pass_apps
for each row execute function public.touch_updated_at();

alter table public.product_pass_apps enable row level security;
revoke all on public.product_pass_apps from public, anon, authenticated;
grant select, update (state, redeemed_on, ends_on, redeem_by, redeem_month, payment)
  on public.product_pass_apps to authenticated;
grant select, insert, update on public.product_pass_apps to service_role;
create policy "admins read inventory" on public.product_pass_apps for select to authenticated
  using (public.is_workspace_admin(workspace_id, (select auth.uid())));
create policy "admins update inventory" on public.product_pass_apps for update to authenticated
  using (public.is_workspace_admin(workspace_id, (select auth.uid())))
  with check (public.is_workspace_admin(workspace_id, (select auth.uid())));
create policy "connector tokens blocked" on public.product_pass_apps as restrictive for all to authenticated
  using (not public.is_connector_token()) with check (not public.is_connector_token());

-- Hide old bell reminders immediately if an admin loses access.
alter table public.notifications add column pass_workspace_id uuid references public.workspaces(id) on delete cascade;
create index notifications_pass_workspace on public.notifications(pass_workspace_id) where pass_workspace_id is not null;
create policy "only current admins see pass reminders" on public.notifications
  as restrictive for select to authenticated
  using (pass_workspace_id is null or public.is_workspace_admin(pass_workspace_id, (select auth.uid())));

alter type public.notification_type add value if not exists 'product_pass';

-- Store successful sends only. Concurrent attempts use the same Resend idempotency key.
create table public.product_pass_mail (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  sent_on date not null,
  primary key (workspace_id, sent_on)
);
alter table public.product_pass_mail enable row level security;
revoke all on public.product_pass_mail from public, anon, authenticated;
grant select, insert on public.product_pass_mail to service_role;
create policy "connector tokens blocked" on public.product_pass_mail as restrictive for all to authenticated
  using (not public.is_connector_token()) with check (not public.is_connector_token());

-- 09:00 IST, with a second pass at 10:00 for transient failures.
select cron.schedule('toolkit-product-pass', '30 3,4 * * *',
  $$select public.invoke_toolkit_cron('/api/cron/product-pass');$$);

-- Rollback (leave the enum label in place for historical mail logs):
-- select cron.unschedule('toolkit-product-pass');
-- delete from public.notifications where pass_workspace_id is not null;
-- drop policy "only current admins see pass reminders" on public.notifications;
-- alter table public.notifications drop column pass_workspace_id;
-- drop table public.product_pass_mail, public.product_pass_apps;
