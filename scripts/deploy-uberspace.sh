#!/usr/bin/env bash
# Update and restart Battlemap on Uberspace. Run on the Uberspace host:
#   ~/battlemap/scripts/deploy-uberspace.sh
# Room data lives outside the repo (DATA_DIR, see deploy/uberspace/battlemap.ini) and is not touched.
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/battlemap}"
SERVICE="${SERVICE:-battlemap}"
PORT="${PORT:-3800}"

cd "$APP_DIR"

echo "==> Fetching latest code"
git pull --ff-only

echo "==> Installing dependencies"
npm ci --no-audit --no-fund

echo "==> Building"
# Keep the Angular build within Uberspace's memory limit.
NODE_OPTIONS="--max-old-space-size=1024" npm run build

echo "==> Running tests"
npm test

echo "==> Restarting service (rooms are saved on shutdown)"
supervisorctl restart "$SERVICE"

echo "==> Waiting for health check"
for _ in $(seq 1 20); do
  if curl -fsS "http://localhost:${PORT}/healthz" >/dev/null 2>&1; then
    echo "==> Battlemap is up: $(git log -1 --format='%h %s')"
    exit 0
  fi
  sleep 1
done

echo "!! Health check failed. Recent log output:" >&2
supervisorctl tail "$SERVICE" stderr >&2 || true
exit 1
