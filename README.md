# BuildableLabs Team Connect

An internal toolkit web app for BuildableLabs. The app uses one shared auth system,
one Supabase Postgres database, one default internal workspace, and modular tool
areas for current and future team workflows.

## Current Modules

- Peer Review: functional module migrated from the original Peer Review app.
- LinkedIn Assessor: manual post submission, AI scoring, leaderboards, private
  coaching emails, analysis windows, and weekly reports.
- HR Bot: route and module shell ready for future knowledge-base/chat work.
- Tickets: kanban-style ticket tracking with claimed-vs-verified progress
  review and in-platform notifications.
- Resources: shared catalog of guides, tools, and learning roadmaps.
- Content Board: social content from idea to posted (Ideas → Feedback →
  Shortlisted → In Progress → Posted), with post previews, review points,
  one-PDF downloads, assignment emails and a posting calendar.
- Meetings: recap of past meetings ingested from Granola once a summary is
  generated (see `docs/GRANOLA_INTEGRATION.md`).
- Newsletter: posts for the website, plus emailing an issue to an uploaded list of
  contacts (see `docs/NEWSLETTER_EMAILS.md`).

See `docs/ARCHITECTURE.md` for how these fit together, `docs/DEPLOYMENT.md`
for deployment/env setup, and `CONTRIBUTING.md` for the dev workflow.

## Tech Stack

- Next.js App Router, TypeScript, Tailwind CSS
- Supabase Auth, Postgres, SQL migrations, and RLS
- shadcn-style UI primitives
- Resend for transactional email
- Supabase `pg_cron` and `pg_net` scheduled jobs
- Zod, date-fns, React Hook Form-ready schemas
- Vitest for unit tests

## Local Setup

```bash
npx pnpm@9.15.4 install
cp .env.example .env.local
npx pnpm@9.15.4 dev
```

Real credentials belong in `.env.local` and Vercel environment variables only.
Do not commit Supabase service role keys, database passwords, Resend keys, cron
secrets, or AI provider keys.

## Environment Variables

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

DATABASE_URL=
DIRECT_URL=

RESEND_API_KEY=
EMAIL_FROM="BuildableLabs Team Connect <notifications@your-verified-domain.com>"

OPENROUTER_API_KEY=
OPENROUTER_MODEL=deepseek/deepseek-v4-flash
DEEPSEEK_API_KEY=
DEEPSEEK_MODEL=deepseek-v4-flash

NEXT_PUBLIC_APP_URL=http://localhost:3000
CRON_SECRET=

# Optional — meeting recap ingestion, see docs/GRANOLA_INTEGRATION.md
GRANOLA_API_KEY=
GRANOLA_WEBHOOK_SIGNING_SECRET=

NODE_ENV=development
```

The current Supabase project ref is `zvqyldecmclgoddukmnl`.

## Supabase Setup

Apply migrations from `supabase/migrations` in order. The existing Peer Review
schema remains intact. `009_toolkit_core.sql` adds shared toolkit tables and
`010_linkedin_assessor.sql` adds the workspace-aware LinkedIn workflow.

- `tools`
- `tool_settings`
- `notifications`
- `jobs`

`017_tickets_core.sql` through `021_meeting_ticket_pipeline.sql` add the
Tickets, Resources, and Meetings modules (tickets/ticket_comments, ticket
review fields, learning_roadmaps/resources, meetings, and the
meeting→ticket auto-extraction pipeline).

The first authenticated user who reaches onboarding can create or join the
default `BuildableLabs` workspace. The workspace tables are kept for compatibility,
but the product treats this as one internal workspace.

## Main Routes

- `/dashboard` (every tool, plus the workspace overview for admins)
- `/tools/peer-review`
- `/tools/peer-review/admin`
- `/tools/peer-review/member`
- `/tools/peer-review/reports`
- `/tools/linkedin-assessor`
- `/tools/linkedin-assessor/admin`
- `/tools/linkedin-assessor/admin/posts`
- `/tools/linkedin-assessor/admin/settings`
- `/tools/hr-bot`
- `/tools/tickets`
- `/tools/tickets/reviews`
- `/tools/tickets/admin`
- `/tools/resources`
- `/tools/resources/admin`
- `/tools/meetings`
- `/tools/content-board`
- `/tools/content-board/calendar`
- `/tools/newsletter`
- `/tools/newsletter/emails`
- `/admin/audit-logs`
- `/team`, `/team/logs` (admins only)

Legacy Peer Review routes under `/projects` and `/my-reviews` redirect to the
new toolkit routes. `/tools`, `/admin`, `/admin/settings` and `/admin/tools`
were folded into the Dashboard and redirect there.

## Verification

```bash
npx pnpm@9.15.4 lint
npx pnpm@9.15.4 test
npx pnpm@9.15.4 build
```

## Deployment Notes

Create a new Vercel project from this repository and configure environment
variables in Vercel. After deployment, update:

- `NEXT_PUBLIC_APP_URL`
- Supabase auth redirect URLs
- cron callback URL and `CRON_SECRET`
- Resend sender/domain configuration

If credentials were shared outside a secret manager, rotate the Supabase database
password and service role key before using the app in production.

LinkedIn Assessor is manual-only. Members submit the LinkedIn post URL and the
post writing; the app scores that submitted post and emails the member a private
coaching summary through Resend. Supabase schedules daily scoring for any
unscored manual posts and Monday report generation through protected HTTPS
routes.

Supabase Vault must contain:

```txt
toolkit_app_url
toolkit_cron_secret
```

The second value must match `CRON_SECRET` in the deployed app environment.
