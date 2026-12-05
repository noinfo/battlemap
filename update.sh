#!/usr/bin/env bash
# Update Battlemap on Uberspace to the latest release (the "deploy" branch, built by GitHub Actions).
#   ~/battlemap/update.sh
# Nothing is compiled or installed here; room data (DATA_DIR) is not touched.
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/battlemap}"
SERVICE="${SERVICE:-battlemap}"
PORT="${PORT:-3800}"

cd "$APP_DIR"
before="$(git rev-parse --short HEAD)"

echo "==> Fetching latest release"
git fetch --depth 1 origin deploy
git reset --hard origin/deploy
after="$(git rev-parse --short HEAD)"
echo "    ${before} -> ${after}: $(cat VERSION 2>/dev/null || echo unknown)"

echo "==> Restarting service (rooms are saved on shutdown)"
supervisorctl restart "$SERVICE"

echo "==> Waiting for health check"
for _ in $(seq 1 20); do
  if curl -fsS "http://localhost:${PORT}/healthz" >/dev/null 2>&1; then
    echo "==> Battlemap is up."
    exit 0
  fi
  sleep 1
done

echo "!! Health check failed. Recent log output:" >&2
supervisorctl tail "$SERVICE" stderr >&2 || true
exit 1
