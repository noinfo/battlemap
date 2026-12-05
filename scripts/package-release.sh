#!/usr/bin/env bash
# Build everything and assemble a self-contained release in ./release
# (published to the "deploy" branch by CI; see docs/deploy-uberspace.md).
set -euo pipefail
cd "$(dirname "$0")/.."

npm run build
npm run bundle -w @battlemap/server

rm -rf release
mkdir -p release/server
cp apps/server/dist-bundle/main.mjs apps/server/dist-bundle/main.mjs.map release/server/
cp -r apps/client/dist/client/browser release/client
cp deploy/release/battlemap.ini deploy/release/update.sh deploy/release/auth.sh deploy/release/README.md release/
chmod +x release/update.sh release/auth.sh
printf '%s %s\n' "$(git rev-parse --short HEAD)" "$(git log -1 --format=%s)" > release/VERSION

echo "Release assembled in ./release ($(du -sh release | cut -f1))"
