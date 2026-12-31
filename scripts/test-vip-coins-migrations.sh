#!/usr/bin/env bash
set -euo pipefail

# This starts a disposable Supabase stack inside the GitHub Actions runner.
# It never connects to the hosted VIP Life project.
cleanup() {
  supabase stop --no-backup || true
}
trap cleanup EXIT
supabase start

# Apply the repository's Supabase foundation (auth, roles, profiles, helpers).
supabase db reset

DB_URL="$(supabase status -o env | sed -n 's/^DB_URL=//p' | tr -d '"')"
if [[ -z "$DB_URL" ]]; then
  echo "Could not discover the local Supabase database URL" >&2
  exit 1
fi

# Apply the complete VIP Coins Drizzle migration chain in order, including
# the profile, baseline wallet/gift migrations required by 0012–0027.
for migration in drizzle/migrations/001[0-9]_*.sql drizzle/migrations/002[0-9]_*.sql; do
  [[ -f "$migration" ]] || continue
  echo "Applying $migration"
  psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$migration"
done

psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/vip-coins-migration-smoke.sql
echo "VIP Coins migrations 0012–0029 passed on disposable local Supabase."
