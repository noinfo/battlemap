#!/usr/bin/env bash
# Manage invited people on Uberspace (D20). Examples:
#   ~/battlemap/auth.sh add Ana        → prints Ana's personal link
#   ~/battlemap/auth.sh add Ana --email → … plus a ready-to-send email with it
#   ~/battlemap/auth.sh list
#   ~/battlemap/auth.sh revoke Ana
# Run without arguments for all commands. Uses the same data folder as the service.
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/battlemap}"
export DATA_DIR="${DATA_DIR:-$HOME/battlemap-data}"
export PUBLIC_URL="${PUBLIC_URL:-https://battlemap.noinfo.de}"

exec node "$APP_DIR/server/main.mjs" auth "$@"
