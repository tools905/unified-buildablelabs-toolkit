#!/usr/bin/env bash
# Starts a throwaway Supabase in Docker with every migration applied, for trying things out and for
# the integration tests. It never touches the hosted project.
#
#   ./scripts/local-supabase.sh          start it (or reuse it) and write its settings to a file
#   ./scripts/local-supabase.sh stop     stop it and delete its data
#
# The Supabase CLI's own migration runner can't be used here: several of our migration files share a
# number (024, 025, 026), which it refuses.
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
work="${LOCAL_SUPABASE_DIR:-$HOME/.cache/buildable-local-supabase}"
mkdir -p "$work"
cd "$work"
cli() { npx --yes supabase@latest "$@"; }

if [ "${1:-}" = "stop" ]; then
  cli stop --no-backup
  exit 0
fi

ls supabase/config.* >/dev/null 2>&1 || cli init --force </dev/null >/dev/null
cli start -x studio,imgproxy,edge-runtime,logflare,vector,realtime,postgres-meta,supavisor >/dev/null

container="$(docker ps --filter "name=supabase_db_$(basename "$work")" --format '{{.Names}}' | head -1)"
sql() { docker exec -i "$container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"; }

if [ "$(sql -tAc "select to_regclass('public.workspaces') is null")" = "t" ]; then
  for file in "$repo"/supabase/migrations/*.sql; do
    echo "applying $(basename "$file")"
    sql < "$file" >/dev/null
  done
  # The API caches the schema, so tell it about the new tables.
  sql -c "notify pgrst, 'reload schema'"
fi

status="$(cli status -o env 2>/dev/null)"
value() { echo "$status" | sed -n "s/^$1=\"\(.*\)\"$/\1/p"; }
cat > "$work/app.env" <<ENV
NEXT_PUBLIC_SUPABASE_URL=$(value API_URL)
NEXT_PUBLIC_SUPABASE_ANON_KEY=$(value ANON_KEY)
SUPABASE_SERVICE_ROLE_KEY=$(value SERVICE_ROLE_KEY)
DATABASE_URL=$(value DB_URL)
DIRECT_URL=$(value DB_URL)
RESEND_API_KEY=local-not-a-real-key
EMAIL_FROM=local@example.com
OPENROUTER_API_KEY=local
OPENROUTER_MODEL=local
DEEPSEEK_API_KEY=local
DEEPSEEK_MODEL=local
NEXT_PUBLIC_APP_URL=http://localhost:3100
CRON_SECRET=local-cron
NEWSLETTER_LIST_DELIVERY=simulate
NEWSLETTER_LIST_CC=reviewer@example.com
NEWSLETTER_SITE_URL=https://example.com
NEWSLETTER_LIST_OUTBOX_DIR=$work/outbox
ENV

echo "Local Supabase is ready. To use it:"
echo "  set -a; source \"$work/app.env\"; set +a"
echo "  npx next dev -p 3100        # the app"
echo "  npx vitest run              # tests, now including the database ones"
