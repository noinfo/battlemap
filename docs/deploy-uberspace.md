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

## Invites (who may get in, D20)

Battlemap is private: only people with a personal invite link get in. Manage them on the host with `auth.sh`:

```sh
~/battlemap/auth.sh add Ana          # prints Ana's personal link – send it to her (shown only once)
~/battlemap/auth.sh add Fabian --admin
~/battlemap/auth.sh list             # who, how many devices, last visit
~/battlemap/auth.sh rotate Ana       # new link (old one stops working, her devices stay in)
~/battlemap/auth.sh logout Ana       # sign out all her devices (her link still works)
~/battlemap/auth.sh revoke Ana       # lock her out; open rooms close for her within ~30 s
~/battlemap/auth.sh unrevoke Ana     # let her in again with her link
```

Opening the link once lets that browser in for a year (renewed on every visit); the same link works on a second
device. The data is in `~/battlemap-data/auth/` (`people.json`, `sessions.json` – only hashes, no links or cookies).
Deleting `sessions.json` (with the service stopped) signs everyone out; their links keep working.
Add `--email` to `add` or `rotate` to also print a ready-to-send email with the link
(`docs/email-personal-link.md`). A link can't be shown again later (only its hash is stored): `rotate` makes a new one.

**Before the first release with invites goes live** (it locks out everyone without a link): run `update.sh`, then
`auth.sh add` everyone right away and send them their links. Copying the new `battlemap.ini` is not needed: its
`PUBLIC_URL` only sets the address in printed links, and `auth.sh` already uses `https://battlemap.noinfo.de`. Never set
`AUTH=off` on the host – it switches the gate off.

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
- Backup: copy `~/battlemap-data` (one `.ydoc` file per room, plus `auth/` with the invites).
- Someone sees "Battlemap is private" although invited: their cookie is gone (other browser, cleared data, or a
  home-screen app on iOS) – they open their link again in that browser. `auth.sh list` shows whether they're locked out.
- Everything answers 403 after an update: the origin check doesn't match the proxy's `Host` header. Check
  `supervisorctl tail battlemap stderr` and report it.

## Testing a release locally

```sh
./scripts/package-release.sh
SERVER_ENTRY=release/server/main.mjs CLIENT_DIR=release/client npm run test:sync
```
