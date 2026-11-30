# Deploying to Uberspace (7)

Target: `https://battlemap.noinfo.de`, one Node.js process (port 3800) serving the client and the sync server.
Room data is stored in `~/battlemap-data` (outside the repo).

## One-time setup

Run on the Uberspace host via SSH.

1. **Domain** (DNS must already point to the Uberspace host; the HTTPS certificate is issued automatically):
   ```sh
   uberspace web domain add battlemap.noinfo.de
   ```
2. **Node.js 22:**
   ```sh
   uberspace tools version use node 22
   node --version
   ```
3. **Code.** The repo is cloned into `~/battlemap`. For a private repo, add a read-only deploy key first:
   ```sh
   ssh-keygen -t ed25519 -f ~/.ssh/battlemap_deploy -N ""
   cat ~/.ssh/battlemap_deploy.pub   # → GitHub repo → Settings → Deploy keys (read-only)
   cat >> ~/.ssh/config <<'CFG'
   Host github-battlemap
     HostName github.com
     IdentityFile ~/.ssh/battlemap_deploy
   CFG
   git clone git@github-battlemap:noinfo/battlemap.git ~/battlemap
   ```
   For a public repo: `git clone https://github.com/noinfo/battlemap.git ~/battlemap`
4. **Data directory:**
   ```sh
   mkdir -p ~/battlemap-data
   ```
5. **First build:**
   ```sh
   cd ~/battlemap && npm ci && NODE_OPTIONS="--max-old-space-size=1024" npm run build
   ```
6. **Service** (supervisord keeps the server running and restarts it after crashes or reboots):
   ```sh
   cp ~/battlemap/deploy/uberspace/battlemap.ini ~/etc/services.d/
   supervisorctl reread
   supervisorctl update
   supervisorctl status battlemap   # should say RUNNING
   ```
7. **Web backend** (route the subdomain to the Node process; WebSockets are proxied too):
   ```sh
   uberspace web backend set battlemap.noinfo.de --http --port 3800
   uberspace web backend list
   ```
8. **Check:** open `https://battlemap.noinfo.de`, create a room, open it in a second browser.

Your main domain keeps using its existing backend (Apache) — the backend in step 7 only applies to the subdomain.

## Updating

```sh
~/battlemap/scripts/deploy-uberspace.sh
```

Pulls, installs, builds, runs tests, restarts the service and waits for the health check.
Rooms are written to disk on shutdown, and connected players reconnect automatically after the restart.

## Troubleshooting

- Logs: `supervisorctl tail -f battlemap` (stdout) / `supervisorctl tail -f battlemap stderr`
- Health: `curl http://localhost:3800/healthz` → `ok`
- Port already used: change `PORT` in `~/etc/services.d/battlemap.ini` and the web backend, then `supervisorctl reread && supervisorctl update`.
- Build runs out of memory: build locally/in CI and copy `apps/*/dist` + `packages/shared/dist` instead (not set up yet).
- Backup: copy `~/battlemap-data` (one `.ydoc` file per room).
