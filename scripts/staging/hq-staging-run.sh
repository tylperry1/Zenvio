#!/usr/bin/env bash
# Starts the app against the staging database, runs the HQ conversation flow,
# then stops the server. Secrets stay in the inherited environment.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

PORT="${PORT:-3003}"
BASE="http://127.0.0.1:${PORT}"

if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL is not set in this shell; secrets have not loaded."
  exit 2
fi
if [ -z "${GEMINI_API_KEY:-}" ] && [ -z "${GROQ_API_KEY:-}" ]; then
  echo "No free AI key is set in this shell (GEMINI_API_KEY or GROQ_API_KEY)."
  exit 3
fi

export BETTER_AUTH_URL="$BASE"
export NEXT_PUBLIC_APP_URL="$BASE"
export BETTER_AUTH_SECRET="${BETTER_AUTH_SECRET:-$(openssl rand -hex 32)}"
export INTEGRATION_ENCRYPTION_KEY="${INTEGRATION_ENCRYPTION_KEY:-$(openssl rand -hex 32)}"
export MASTER_ADMIN_EMAIL="${MASTER_ADMIN_EMAIL:-owner@staging.zenvio.test}"
export MASTER_ADMIN_SETUP_TOKEN="${MASTER_ADMIN_SETUP_TOKEN:-$(openssl rand -hex 24)}"
export OWNER_PASSWORD="${OWNER_PASSWORD:-Staging-Owner-Pass-2026}"
unset VERCEL_ENV

echo "== migrations =="
node scripts/migrate.mjs || exit 4

echo "== starting app on ${BASE} =="
./node_modules/.bin/next dev -H 0.0.0.0 -p "$PORT" > /tmp/hq-app.log 2>&1 &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null' EXIT

code=""
for _ in $(seq 1 90); do
  code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/sign-in" || true)
  if [ "$code" = "200" ]; then break; fi
  sleep 2
done
echo "app HTTP ${code:-none}"
if [ "${code:-}" != "200" ]; then
  tail -30 /tmp/hq-app.log
  exit 5
fi

echo "== conversation flow =="
BASE="$BASE" node scripts/staging/hq-staging-check.mjs
STATUS=$?

echo "== server log errors =="
grep -iE "error|unhandled|ECONN" /tmp/hq-app.log | grep -v "error boundary" | tail -15 || true
exit $STATUS
