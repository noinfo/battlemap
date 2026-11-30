# Deploying to Uberspace (7)

Target: `https://battlemap.noinfo.de`, one Node.js process (port 3800) serving the client and the sync server.
Room data is stored in `~/battlemap-data`.

## How it works

Uberspace 7 runs on an old Linux base (CentOS 7). Build tools with precompiled binaries (e.g. the Sass compiler
used by the Angular build) don't run there. So **nothing is built on Uberspace** (see D8 in `decisions.md`):

1. Every push to `main` runs GitHub Actions (`.github/workflows/ci.yml`): build, tests, and
   `scripts/package-release.sh`.
2. The finished release is force-pushed to the **`deploy` branch**:
   - `server/main.mjs` – the complete server bundled into one file (no `npm install` needed)
   - `client/` – the built Angular app
   - `battlemap.ini` – supervisord service, `update.sh` – update script
3. Uberspace checks out the `deploy` branch and only runs `node server/main.mjs`.

## One-time setup

Run on the Uberspace host via SSH. Already done: `uberspace web domain add battlemap.noinfo.de` and Node 22.

1. **Code** (replace the earlier `main` checkout, which is no longer needed):
   ```sh
   rm -rf ~/battlemap
   git clone --branch deploy --single-branch --depth 1 https://github.com/noinfo/battlemap.git ~/battlemap
   mkdir -p ~/battlemap-data
   ```
2. **Service** (keeps the server running, restarts it after crashes or reboots):
   ```sh
   cp ~/battlemap/battlemap.ini ~/etc/services.d/
   supervisorctl reread
   supervisorctl update
   supervisorctl status battlemap   # should say RUNNING
   ```
3. **Web backend** (routes the subdomain to the Node process, including WebSockets):
   ```sh
   uberspace web backend set battlemap.noinfo.de --http --port 3800
   uberspace web backend list
   ```
4. **Check:** open `https://battlemap.noinfo.de`, create a room, open it in a second browser.

Your main domain keeps its existing backend — the backend in step 3 only applies to the subdomain.

## Updating

After a push to `main` and a green CI run:

```sh
~/battlemap/update.sh
```

Fetches the newest release, restarts the service and waits for the health check.
Rooms are saved on shutdown; connected players reconnect automatically.

If `battlemap.ini` changed in a release, copy it again (step 2) before running `update.sh`.

## Troubleshooting

- Logs: `supervisorctl tail -f battlemap` (stdout) / `supervisorctl tail -f battlemap stderr`
- Health: `curl http://localhost:3800/healthz` → `ok`
- Which release is running: `cat ~/battlemap/VERSION`
- Port already used: change `PORT` in `~/etc/services.d/battlemap.ini` and the web backend, then
  `supervisorctl reread && supervisorctl update`.
- Backup: copy `~/battlemap-data` (one `.ydoc` file per room).

## Testing a release locally

```sh
./scripts/package-release.sh
SERVER_ENTRY=release/server/main.mjs CLIENT_DIR=release/client npm run test:sync
```
