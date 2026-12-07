# Battlemap – Decisions Log

## D1 – Fog of war hides tokens on the client only (2026-11-29)

All clients receive the full scene state; the player view simply doesn't render tokens/name plates under the fog. Someone poking in dev tools could see them — acceptable for a group of friends. No server-side filtering.

## D2 – Real-time sync: Yjs + y-websocket (2026-11-29)

Robustness and fault tolerance matter more than avoiding a new library.

- CRDT merges concurrent edits without conflicts.
- Clients auto-reconnect and resync after connection drops; offline edits merge in on reconnect.
- `Y.UndoManager` gives per-user undo (supports the "forgiving UI" principle).
- Server-side persistence of the Yjs document per room: plain files, one per room (decided in D7).
- Awareness protocol for ephemeral things: who's online, live pings/pointers, in-progress drags/paths.

## D3 – Simple rejoin (2026-11-29)

A dropped connection must never cost a player their identity or tokens.

- Player identity (id, name, colour) stored in the browser (localStorage) per room; reopening the room link rejoins automatically as the same player.
- Token ownership references the player id, not the connection.
- Visible but unobtrusive connection status ("Reconnecting…") — no modal dialogs.
- GM status remembered on the device after the GM password has been entered once (until logout).

## D4 – Rendering: Konva (2026-11-29)

Built for interactive 2D shapes: dragging, snapping, hit detection, layers. Map layers are mapped to Konva layers. PixiJS not needed for board sizes this small.

## D5 – Frontend Angular, backend Node.js + TypeScript (2026-11-29)

Angular (latest, standalone components + signals). Shared types between client and server in a monorepo.

## D6 – Hosting on Uberspace 7 (2026-11-30, verified)

The account runs Uberspace 7; migrating to 8 only if needed. Uberspace offers selectable Node.js versions (18/20/22 listed in the manual), long-running services via supervisord, and web backends that proxy through nginx, optionally per domain. WebSocket apps (e.g. Node-RED, Uptime Kuma) run there per the Uberspace lab guides. Decided: dedicated subdomain `battlemap.noinfo.de` (root path, no prefix handling). One supervisord service on port 3800; data in `~/battlemap-data`; no build on the host (see D8). Verified on the account (T0.1, T0.4d): Node.js 22, storage quota, WebSockets and idle behaviour through the proxy.

## D7 – Own sync server on y-protocols, stable Yjs 13 (2026-11-30)

The official `@y/websocket-server` currently depends on Yjs 14 pre-releases, while the `y-websocket` client uses stable Yjs 13. Mixing them is risky, so the server implements the y-websocket wire protocol itself (`apps/server/src/room.ts`, ~200 lines) on `yjs@13` + `y-protocols`, the same versions as the client.

- Rooms are loaded from disk on first join and kept in memory for 60 s after the last player leaves, so quick reconnects don't reload.
- Persistence: one file per room (`data/rooms/<room>.ydoc`, full Yjs state), written debounced (1 s, at most every 5 s), atomically (temp file + rename), and flushed on shutdown (SIGTERM/SIGINT). If a save fails (e.g. disk full), the room stays in memory and is retried; it is never unloaded with unsaved changes.
- A room whose file can't be opened fails alone (connection closed with 1011); it never crashes the server for the other rooms. WebSocket messages are limited to 16 MB (ws default: 100 MB).
- WebSocket ping every 25 s detects dead connections and keeps idle ones alive behind the Uberspace proxy.
- The same Node process serves the built Angular app (SPA fallback) and `/healthz`.
- Room ids are restricted to `[a-z0-9-]{3,64}` (used in URLs and file names).

## D8 – Build in CI, ship a self-contained release (2026-11-30)

The first build on Uberspace 7 failed: `sass-embedded` (used by the Angular build) ships a precompiled binary that
crashes on Uberspace's old Linux base (CentOS 7), which also took esbuild down. Other native build tools carry the
same risk, and building Angular on a shared host is heavy anyway.

- GitHub Actions builds and tests on every push; pushes to `main` publish the result to the `deploy` branch.
- The server is bundled with esbuild into one ESM file (`server/main.mjs`), so Uberspace needs no `npm install`;
  its only runtime dependencies (ws, yjs, y-protocols, lib0) are plain JavaScript.
- Uberspace keeps a shallow checkout of `deploy` and updates with `update.sh` (fetch, reset, restart, health check).
- The release is tested in CI exactly as shipped (smoke test runs against `release/server/main.mjs`).

## D9 – GM role: per-room password, advisory permissions (2026-11-30)

- The first person to open "GM login" in a room chooses the GM password; afterwards anyone who knows it can log in
  (second device, handing over the GM role). The GM status is remembered per device (localStorage).
- The server stores only an scrypt hash (`data/rooms/<room>.gm.json`); the password never enters the shared document.
  Claiming uses an exclusive file create, so two simultaneous claims can't both win. Wrong logins are rate-limited
  (10 per 10 minutes per client and room).
- Like token ownership (D1), GM rights are enforced in the UI only: the GM sees extra controls (edit/delete any token,
  assign owners, clear drawings). A technically skilled player could bypass that – acceptable for a group of friends.

## D10 – Token pictures: resized in the browser, content-addressed on the server (2026-11-30)

- The browser crops the picture to a centred square and scales it to 256 px (WebP, PNG fallback) before uploading, so
  uploads are small and phone photos work.
- The server accepts PNG/JPEG/WebP only (detected from the file's bytes, not the client's content type), max 2 MB, and
  stores it as `data/uploads/<room>/<sha256>.<ext>`. Identical pictures are stored once; files are served with
  long-term caching because their content never changes.
- Uploads need no login, so their total size is capped at 2 GB (well below the Uberspace quota): a flood of uploads
  answers 507 instead of filling the disk that room saves need.

## D11 – Drawing as vector strokes; whole-line eraser; per-user undo (2026-11-30)

- Each line is one `Stroke` in the Yjs document (points, colour, width, author). While drawing, the line is shared
  live through awareness and committed when the finger/mouse is lifted.
- The eraser removes whole lines it touches (generous hit area) instead of pixels – simple, syncs cleanly, and any
  mistake is one Undo away.
- Undo/redo uses `Y.UndoManager` over tokens and strokes. It only undoes your own changes, never someone else's.
- Texts are drawings too (`shape: 'text'` with the words and size), so erasing, undo, scenes and syncing work the same.
  Moving or re-wording replaces the stored value as a whole. Writing uses one HTML text field that is kept ready and
  focused inside the tap itself – otherwise iPad Safari doesn't open the keyboard.

## D12 – Initiative stored as one list; drag & drop via Angular CDK (2026-11-30)

- The initiative order is a single array of entries (token id or free text) plus the current entry and round in a
  `Y.Map`. Every change writes the whole (small) list in one transaction: simple, easy to undo, and two people
  reordering at the same moment just results in the last change winning – fine for a shared table.
- Names, colours and pictures are read live from the tokens, so renaming a token updates the list; entries of deleted
  tokens are hidden and dropped on the next change.
- Drag & drop uses `@angular/cdk/drag-drop` (mouse and touch), with a grip handle so the list still scrolls on phones.

## D13 – Scenes as a flat `sceneId`; the picture is aligned to the grid, not the other way round (2026-11-30)

- Scenes live in a `scenes` map (name, map size, background picture, grid look). Tokens and drawings get a `sceneId`
  instead of being nested per scene: the existing flat maps, observers, undo and tests stay as they are, and scene
  switching is just a filter.
- A room without stored scenes (every new room) has one default scene "Map 1"; items without `sceneId` belong to it.
  The first scene change writes that default scene, so it never disappears next to new ones.
- The active scene is shared (`settings.activeSceneId`); the GM's private preview of another scene is local only.
- Grid alignment: board squares are always 50 px at the origin; the picture gets an offset and scale. Tokens, drawings,
  fog and paths therefore always line up with the squares, whatever the picture looks like.
- Automatic line-up (2026-12-05, T1.7c) runs in the browser with no library: brightness changes summed per column and
  per row give a peak for every grid line; their spacing comes from the autocorrelation (the shortest spacing that
  scores at least 60 % of the best, so thicker lines every few squares don't win), refined to sub-pixels with an even
  comb, which also gives the first line. Only a grid with the same spacing across and down (±4 %) counts: floor tiles
  and wall blocks rarely agree that well. A wrong result is one Undo away, and the manual tools stay for fine-tuning.
  - 2026-12-07: maps whose faint grid is only drawn on the floors (heavy walls, a frame and a legend around it, e.g.
    the Redbrand Hideout) scored below the 0.4 threshold. Fallback when nothing reaches it: a spacing counts if it
    scores at least 0.2 at one, two and three squares, again the shortest one close to the best (60 %). Checked on
    that map (lines land on the drawn grid) and on 60 random pictures with walls (no false grid).
- Map pictures are compressed in the browser until they're below ~950 KB (WebP, JPEG fallback), so a web-server upload
  limit (nginx defaults to 1 MB) can't get in the way. The server limit is 10 MB.

## D14 – Zoom lands on preset levels; pinch handled before Konva (2026-12-01)

On the iPad, pinching was too sensitive: you overshot in both directions and never landed on a useful size.

- Preset levels 25, 50, 75, 100, 125, 150, 200, 300 %. The zoom buttons, the keys + / − and each mouse-wheel notch step
  through them; 100 % (one square = 50 px) is the default and has its own reset button, plus "Whole map".
- Pinch is damped (zoom follows finger spread to the power of 0.7), only starts zooming after the fingers spread or close
  by 8 % (so a two-finger pan doesn't zoom), and settles on a preset within ±7 % when the fingers lift. The spot between
  the fingers stays put, so two fingers also pan.
- Pinch runs on the raw touch events (capture phase) and hides those moves from Konva, so a pinch never drags a token,
  draws, or taps something. A token picked up by the first finger goes back unchanged. Safari's own gesture events are
  blocked (no page zoom); on a trackpad they zoom the map.
- Trackpad two-finger scrolling pans the map; trackpad pinch (Ctrl + wheel) zooms smoothly. Zoom rules live in
  `board/zoom.ts` with unit tests.

## D15 – Fog of war as ordered vector marks (2026-12-01)

- Freeform (not squares): the GM reveals with a round brush, rectangles and circles, so caves and odd rooms work.
- Each reveal or hide is one `FogMark` in a flat `fog` map with `sceneId` (like tokens and drawings, D13), applied
  oldest first: the fog starts solid, "reveal" cuts it away, "hide" paints it back. Undo, sync and persistence come for
  free; marks are small (a brush stroke is a point list). Reveal all = one huge rectangle, Cover all = remove the
  scene's marks. Whether fog is on is a flag on the scene (`fog: true`), so switching it off keeps the marks.
- Drawn on its own Konva layer between tokens and drawings (reveal = `destination-out`). The GM's see-through look is
  CSS opacity on that layer's canvas, because Konva's layer opacity would also weaken the cut-outs. The live previews
  moved into a group on the drawing layer to stay within Konva's recommended 5 layers.
- Maps with something to hide start covered: when a scene gets its first picture and the GM hasn't decided about fog
  yet (`fog` missing), it is set to `true` (drawing under the fog doesn't do this, see D17). Revealing everything
  is one click, while showing a prepared map by accident can't be taken back. Empty grids stay uncovered. "Fog off"
  stores `fog: false`, so it isn't switched on again behind the GM's back. Existing maps aren't changed.
- Hiding tokens is plain geometry in `packages/shared/src/fog.ts` (3×3 sample points per square, bounding-box
  pre-check), unit-tested, no canvas needed. Still client-side only (D1).

## D16 – Pings and pointers through awareness, drawn in screen size (2026-12-02)

- A ping is ephemeral, so it goes through Yjs awareness (`ping`, `pointer` in `PresenceState`), not the document: no
  undo, nothing persisted. Each ping has a new id; receivers show each id once per client. The sender clears its ping
  after `PING_DURATION_MS` (3.5 s), so someone joining later doesn't see old pings. At most one ping per 250 ms.
- Who pinged is always visible: every ping and pointer carries the player's name in a pill in their colour.
- Pings, pointers and edge markers are drawn by `board/ping-render.ts` in a group on the drawing layer (above the fog,
  no sixth Konva layer), scaled by 1/zoom so they look the same at every zoom level. The animation only runs while
  something is visible.
- A ping outside the visible part of the map gets a pulsing name marker at the edge of the view pointing towards it –
  the GM's screen share has a fixed view, and phones see only part of the map.
- Pinging without changing tools: with a mouse, right-click (every tool; the browser menu is switched off on the map;
  a Mac's Ctrl+click counts as right-click). With touch or pen, holding still (≤ 8 px, 550 ms) in the Move tool, on
  empty space or on a token. A mouse never pings by holding, so a resting cursor or a slow click doesn't ping. The
  release afterwards doesn't count as a tap. iOS callouts/selection are switched off on the map for the hold.

## D17 – Drawings under the fog: a flag on the drawing, own layer below the tokens (2026-12-02)

- A drawing under the fog is an ordinary `Stroke` with `underFog: true`, so undo, scenes, sync, the eraser and texts
  work unchanged. It's drawn on its own Konva layer between the map picture and the tokens (spec layer 3); the fog
  covers it for the players. To stay at five Konva layers, the grid moved into the background layer as a group (both
  are static and don't react to the pointer). The map picture is always kept at the bottom of that layer – otherwise a
  picture that appears after the grid (opening or switching to a map) hides the grid and square labels (bug found
  2026-12-02).
- Secret while drawn: under-fog drawings aren't sent as live previews through awareness – players would otherwise see
  them above the fog for a moment. (They are in the document, like hidden tokens: client-side only, D1.)
- They are the GM's map details, not table scribbles: only the GM's eraser and Text tool reach them, and "Clear
  drawings" leaves them in place.
- The choice is GM only and not remembered: after a reload the GM draws above the fog again, so a forgotten setting
  can't hide things during play. "Under fog" is shown in the fog's dark colour and the hint bar says so.
- Drawing under the fog on a map without fog does **not** switch fog on (unlike a new map picture, D15): mid-session
  that would suddenly cover the whole map for the players. Instead the options bar says "No fog on this map –
  everyone sees it" next to a "Cover map with fog" button.

## D18 – Themes as CSS custom properties, one folder per theme (2026-12-02, implemented)

Goal: adding a look must not touch other code, and new features must not need extra work per look.

- **Two levels.** Themes only set _semantic tokens_ (CSS custom properties such as `--surface`, `--surface-raised`,
  `--text`, `--text-muted`, `--accent`, `--on-accent`, `--border`, `--danger`, `--selected`, `--radius`,
  `--font-ui`, `--font-heading`, `--shadow`, optional `--texture-panel`). Components never use raw colours or fonts, only
  tokens and the shared UI components (buttons, panels, segmented groups …) in `app/ui/`. A new feature built from
  those components looks right in every theme without extra work.
- **Shared UI as Angular components**, standalone with signal inputs. Native controls are enhanced through attribute
  selectors (`button[appButton]`, `input[appField]`) instead of being wrapped, so keyboard use, focus, forms, `disabled`
  and screen readers keep the browser's behaviour. Each component owns its styles (tokens only); a developer page
  `/ui` shows them all for review and screenshots.
- **Theme API = tokens + stable component hooks.** Besides tokens, a theme's CSS may style the shared components through
  documented, stable class names on their parts (e.g. `.ui-button`, `.ui-panel__title`, `.ui-hint-bar`) – shapes
  (pills, cut corners via `clip-path`), case and letter spacing for labels, borders, and decorations such as text
  prefixes (`::before`). It may not target feature components or the map. So the mockups' looks (D18 inspiration in
  `docs/mockups/`) are possible, and a new feature still gets them for free by using the shared components.
- **One folder per theme** (`apps/client/src/themes/<id>/`: `theme.css` scoped to `[data-theme="<id>"]`,
  `theme.json` with name, light/dark and preview colours, plus fonts/textures). A build step generates the list of
  themes from the folders; no other code changes. Unknown or missing tokens fall back to the default theme.
- **Per device**, in localStorage, applied by a tiny inline script in `index.html` before Angular starts (no flash).
  Nothing saved = **Automatic**: Paper light or Paper dark after the device's `prefers-color-scheme`, following changes
  live; picking any look (Paper light included) saves it, picking "Automatic" removes it (owner's decision 2026-12-02).
  Theme CSS and fonts are loaded only for the chosen theme. Fonts are self-hosted (privacy, offline-friendly).
- **What themes don't change:** meaning-carrying colours (player and token colours, ownership outline, fog, ping name
  pills) and the Konva map. Canvas parts that should follow the theme later read the tokens via `getComputedStyle`.
- **Legibility over looks.** A theme may change colours, fonts for headings and labels, radius, borders, shadows and
  textures – not sizes, spacing, layout or the body font size, so touch targets and readability stay. Every text and
  control colour pair must meet WCAG AA (4.5:1 text, 3:1 large text / icons / control borders / focus / selected
  state); a theme that fails is changed, never exempted. Textures never sit directly under text; decorative motion
  respects `prefers-reduced-motion`.
- **Guardrails in CI:** a style check rejects colour literals and font families outside `themes/`; a theme check makes
  sure every theme defines all tokens and passes the contrast pairs above. A screenshot script renders the main screens
  in every theme for review by eye.
- Rejected: Angular Material theming (a large dependency and a different component set for a small app); a theme
  object in TypeScript (styles would have to be bound in every component).
- **As built (2026-12-02):** about 60 tokens (`themes/paper-light/theme.css`; guide in `docs/theming.md`), including
  toolbar colours (a dark bar with light panels, as in the Tavern mockup), a separate link colour and a focus colour
  for bars, because one focus colour can't stand out on both a dark bar and light panels. Controls count as visible
  when their fill _or_ their border reaches 3:1. Fields are a directive (`input[appField]`), because Angular
  components can't render into `<input>`; the file chooser is its own component. The top bar sits above the other bars
  and panels so its menu isn't covered. A content hash in the stylesheet address (`?v=`) keeps browsers from showing an
  outdated theme after an update.

## D19 – The page never scrolls while a room is shown (iOS touch offsets, 2026-12-03)

On an iPhone (16 Pro, Safari) pings first landed 1.5–2.5 squares below the finger and buttons didn't react until the
map had been scrolled. The room is a fixed layer over the whole screen; when the page underneath is still scrolled –
coming from the scrolled start page (longer since the Look card), or after the keyboard of the join form, the GM
dialog or the Text tool pushed the page up – iOS Safari draws the layer in place but hit-tests touches as if it were
shifted by that offset, until the next scroll gesture.

- While a room is shown (`core/page-lock.ts`): `html` and `body` get `overflow: hidden` and `overscroll-behavior:
none`, and any leftover scroll offset is removed right away and whenever the visible area changes (keyboard closed,
  rotation, focus leaves a field) – but never while someone is typing, because the keyboard moves the page on purpose.
- The router scrolls every new page to the top.
- Chrome's device emulation doesn't show the Safari behaviour; the fix needs a check on a real iPhone.

## D20 – Private access: personal invite links and a long-lived cookie (2026-12-04, gate implemented)

Until now the room name was the only key. Suggested names have about 4.7 million combinations, and
`GET /api/rooms/<room>` answered "exists" without a rate limit, so all rooms could be found in hours. Threat model
(owner's decision 2026-12-04): **keep strangers out**, with as little friction for players as possible. Players remain
trusted friends, so D1 and D9 stay as they are, and GM rights are still enforced in the UI only. This is "good enough
for a hobby tool", not bank-grade security.

**Rejected for now:** passkey accounts with request-access (the owner's passkey prototype). They need more code, new
dependencies and sign-in screens. They can come later as a second way to get the same session cookie, so nothing
built now is wasted. **Also rejected: HTTP Basic auth as a fallback.** It only adds a second, weaker way to get a cookie
(human-chosen passwords), plus a confusing browser popup and logins that are hard to end. A new device just opens the
same personal link again.

- **The gate is a session cookie, default deny.** One function, `personFromCookieHeader`, runs first for every HTTP
  request and on every WebSocket upgrade (the upgrade bypasses the HTTP handler). Without a valid session:
  - page requests get a small standalone "private" page (status 401);
  - `/api/*` and `/uploads/*` get 401;
  - the WebSocket upgrade is refused.

  Open without a cookie: `/join`, `/healthz` (needed by `update.sh`) and the few files the private page uses. The
  Angular app is gated too.

- **Personal invite links:** `/join?k=<token>`. The token is 32 random bytes, and only its SHA-256 is stored.
  - **Valid link:** create a session, set the cookie, redirect to `/` with `Referrer-Policy: no-referrer`.
  - **Invalid link:** "This link no longer works".
  - The link is reusable, so the same person can add a second device. `rotate` replaces it, and existing sessions
    stay.
  - Failed `/join` attempts are rate-limited per client.
  - The token appears in Uberspace's nginx access log. Only the owner can read that log, so it's accepted. Our server
    logs no URLs.
- **Cookie `bm_session`:** 32 random bytes, stored only as SHA-256; HttpOnly, `SameSite=Lax` (so links from chat apps
  work), Secure in production, valid for 1 year and renewed at most once a day. Not signed: a random id stored hashed
  needs no secret, so there is no `AUTH_COOKIE_SECRET`. Logging everyone out = deleting `sessions.json`.
- **Two files, so the command line and the server never overwrite each other:**
  - **`data/auth/people.json`** – id, name, invite token hash, `revoked`, `sessionsValidAfter`, `admin`. Written by
    the command line (and later the admin page), always read-modify-write with an atomic rename. The server reloads
    it when its modification time changes.
  - **`data/auth/sessions.json`** – session hash, person id, created, last seen. Written only by the server, atomic
    and debounced like the room files.
  - **Revoking or logging out** sets fields on the person (`revoked`, or `sessionsValidAfter` = now). It does not
    delete sessions, so the command line never touches the server's file. When the server reloads `people.json`, it
    closes that person's WebSocket connections with close code 4401. The client then stops reconnecting and shows
    "Your access has ended – ask your GM".
- **Command line in the release:** `node server/main.mjs auth <add|list|rotate|revoke|unrevoke|logout|admin>` (D8:
  only the bundled file is on Uberspace); `npm run auth -- …` in development. `add` and `rotate` print the link once.
  The first person made admin can later use the `/admin` page (same store, same rules).
- **Local development:** `AUTH=off` turns the gate off. It is never set in `battlemap.ini`. A missing `people.json`
  means nobody gets in, never "everyone gets in".
- **Hardening that comes with it:**
  - origin check on every state-changing request and on the WebSocket upgrade;
  - the client address for rate limits is taken from the _last_ `X-Forwarded-For` entry (the one nginx adds), because
    the first one can be set freely by the client;
  - security headers on every answer: CSP `default-src 'self'` with a hash for the inline theme script,
    `frame-ancestors 'none'`, `Referrer-Policy: no-referrer` (room names are in the URL), `nosniff`, and a
    `Permissions-Policy` that turns off camera, microphone and location.
- **Known limits (accepted):**
  - links can be forwarded, but per-person links show whose link leaked, and `revoke` or `rotate` fixes it;
  - a stolen cookie works until revoked, because there is no device binding;
  - home-screen web apps on iOS may keep cookies separate from Safari. This must be tested on an iPhone.
- **One player, many devices at once** (owner's requirement 2026-12-04). The person id is the player id in every room,
  so a person owns the same tokens on all their devices. Signed in on a laptop and a phone at the same time is
  normal, and works like this:
  - **Per connection, as today:** presence, pings, pointers, live drags and drawing previews belong to the connection
    (awareness client id), so two devices never overwrite each other's. The online list already shows one player on
    two devices once (as GM if either device is).
  - **Name and colour per room live in the room** (`players` map, keyed by player id), not on the device. A device
    joining a room where the person already has an entry takes name and colour from there and skips the join form.
    A rename on one device updates the map, and the other devices follow live.
  - **Undo stays per device:** the phone's Undo undoes the phone's changes, not the laptop's.
  - ~~GM status stays per device~~ (changed 2026-12-05, see "Fixes" below): GM follows the person.
  - **The rooms list belongs to the person:** the server records the rooms a person has joined (on the WebSocket
    upgrade), so the start page shows them on every device.
- **Moving over old identities.** A device may have an identity from before invites (a random id) that owns tokens.
  The first time a signed-in device opens such a room, the client moves it to the person in one transaction:
  - tokens' `ownerId` and drawings' `authorId` change from the old id to the person id;
  - the `players` entry is copied, unless the person already has one in that room;
  - the transaction is outside the undo history, and a toast says so;
  - the old identity is then removed from the device.

  If one person used two devices as two players before, both move into the same person. Risk: in a browser that
  someone else used before, the signed-in person takes over that person's tokens. Ownership is only advisory, and the
  GM can reassign owners in the token panel, so that's acceptable.

- **As built (2026-12-04, T7.1–T7.4):**
  - Server: `security.ts` (headers, client address, origin check), `auth-store.ts` (the two files), `auth-gate.ts`
    (`/join`, cookie, private pages), `auth-cli.ts`. On Uberspace: `~/battlemap/auth.sh`.
  - The CSP hashes are computed at start-up from the built `index.html`. It has two inline scripts: the theme
    loader and Angular's own stylesheet switch, so a changed script can't silently break the app.
    `style-src 'unsafe-inline'` stays for Angular's component styles.
  - Open connections are checked with the heartbeat (every 25 s), which also re-reads `people.json`.
  - The client asks `/api/me` whenever its connection closes. When the answer is 401, it reloads, and the server
    then shows the private page. This needs no extra screen and no endless "Reconnecting…".
  - `npm run dev:server` runs with `AUTH=off`, and so does the theme screenshot script.
  - The smoke test covers the gate against the release bundle: strangers refused everywhere, a bad link, a made-up
    cookie, another site's WebSocket, and revoke disconnecting only that person.
- **As built (2026-12-05, T7.5):**
  - With the gate, the player id in every room is the person id. The `players` entry also stores `personName` (the
    name from `auth add`), so a character name shows as "Thorin (Ana)".
  - Rejoining (the room is in this browser's storage or in the person's server list) skips the join form. The
    room's `players` entry then wins for name and colour, and later changes to it follow live on every device.
    The join form's values win only when someone fills it in.
  - The rooms list is `data/auth/rooms.json` (server only, saved with `sessions.json`, at most 50 rooms per
    person). A room is recorded on the WebSocket upgrade: the client connects only after joining, so opening a
    room link alone records nothing. The start page shows the person's rooms first, then rooms only this device
    knows (joined before T7.5). Removing a room removes it on all devices.
  - Moving old identities: `moveIdentity` (client) runs once per connection after the first sync.
- **Fixes (2026-12-05, after the first real use):**
  - **A device showed another person.** A browser that opens someone else's link (e.g. the GM testing it)
    becomes that person. The rejoin then treated the local identity of the previous person as an "old device
    identity" and moved its tokens, drawings and `players` entry to the new person. Now only identities without
    `personName` (from before invites) are ever moved, both in the room page and in `moveIdentity`. A local
    identity of another person is ignored: the device rejoins only if the room is in the new person's list.
  - **GM per person.** A device that got a room from the server list had no GM flag, so the GM "lost" GM access
    there. A successful GM claim or login now also sets `gm` on the person's entry in `rooms.json`, and a rejoining
    device takes it over (`/api/me/rooms`). "Stop being GM" clears it (`action: 'leave'`), but devices that were
    GM already stay GM until they stop too. GM logins from before this change are not on the server: log in once
    more on any device. Without the gate, GM stays per device.
  - **Removing a room on all devices.** The start page dropped a removed room only on the device where it was
    removed; the others still had it in their local list. Now a device also drops local rooms it joined as this
    person (player id = person id) that are missing from the person's server list. Rooms joined before invites stay.
- **Fixes (2026-12-06, audit):**
  - Saving sessions keeps those whose person isn't in the list: after a restart with an unreadable `people.json`,
    every session would otherwise have been deleted on the next save (at the latest on shutdown).
  - The room page doesn't connect any more if it was left (or switched rooms) while asking for the room list –
    otherwise a hidden connection stayed open and the person showed as online there.
- **Fix (2026-12-07):** a device that was already open when another device of the same person logged in as GM stayed
  a player (GM badge in the list, but no GM tools and a "GM login" button): GM was only looked up when opening a
  room, and stopping never reached other devices. With invite links the server is now the source of truth for GM,
  both ways: when the room's presence shows another device of yours becoming GM or stopping, this device asks the
  server and follows (presence alone can be faked); opening a room takes the server's answer, also when it is "not
  GM" (a GM who logged in before the server remembered GM logs in once more); "Stop being GM" waits until the server
  knows before telling the other devices, and if the server can't be reached, nothing changes and the dialog says so
  (otherwise the GM role would come back by itself). Browser test: `npm run test:gm-devices`.

## D21 – Token statuses: free-text labels as a pill on the token (2026-12-06, implemented)

The group wants to mark states like prone, sleeping or flying on tokens. Rules-light: **free text only**, no
predefined conditions with rules, no durations or round counters, no icons per status, no GM-only secret statuses.

- **Data:** `statuses?: string[]` on the token (in the Yjs document, synced and undoable like other token edits).
  At most 5 per token, each trimmed to 24 characters; empty and duplicate entries (ignoring case) are dropped.
- **Look: a pill on the token, not a border.** The first idea was a dotted border in one status colour plus text
  near the token in the same colour. Rejected: a dashed outline already means "someone else's token" while dragging
  (T1.11), and a border needs the reader to find the matching text. A pill reading `Prone` on the token's top edge is
  its own explanation. One colour for all statuses (a new theme token, white text, AA contrast on any map, D18).
  Several statuses show as `Prone +2`; far zoomed out only a dot so the map stays readable.
- **Editing in the token panel, not a floating button on the map.** Tapping a token already opens its panel (bottom
  sheet on phones); a "+" next to the selected token would be a new kind of control, small on phones and in the way
  of dragging. The panel's Status section has chips with × and an "Add status" field with suggestions: this room's
  statuses first, then a few common ones. Free text stays, but the usual case is one tap.
- **Who:** everyone, with the usual non-blocking ownership warning (D1); undo covers mistakes.
- **Initiative list:** shows statuses next to the name (most useful in combat).
- **As built (2026-12-06, T2.7):**
  - `packages/shared/src/statuses.ts`: `cleanStatuses` (used on write, on render and in the initiative list, since any
    client can write the document), `statusSuggestions` (room's statuses by how often they're used, then the common
    ones), `statusPillText`. `RoomConnection.setTokenStatuses` writes through `updateToken`, so it is undoable.
  - Token panel: `room/token-statuses.ts` sits above the form, outside it, because statuses apply right away while
    the rest of the form waits for Save. It shows for other people's tokens too; the read-only hint says so.
  - Colour `#6a3fb5` (white text 7.0:1): `--status` / `--status-text` in `styles/fixed.css` for the panel and the
    initiative list, the same value in `token-render.ts` for the map. Fixed, not themed: like the ownership
    colours, it is a meaning on the map.
  - The board switches to the dot below 60 % zoom (a computed signal, so tokens re-render only when crossing it).
  - Duplicating a token copies its statuses.

## D22 – Earlier token pictures: a per-room list in the Yjs document (2026-12-07, implemented)

The group moves between maps (scenes) and wants to reuse token pictures without uploading and cropping them again.

- **Where:** `doc.getMap('pictures')`, picture URL → `{ by, gm?, at }` (`TokenPicture`). Written once when a token
  picture is uploaded, as a system change, so undoing a token edit doesn't drop it. Pictures stay listed after their
  token or scene is deleted; that is the point. Map backgrounds are not listed.
- **Who sees what** (`pictureChoices`, tested): yours first (uploaded by you, or on a token you own), then others',
  newest first. Pictures uploaded while being GM are offered to GMs only; players still get them for their own
  tokens. Tokens from before the list count as their owner's (no owner = the GM's). This hides, it doesn't protect:
  permissions are advisory and the URLs are in the document anyway.
- **UI:** an "Earlier pictures…" button in the token panel, shown only when there are some, opens a dialog with
  square thumbnails; the token panel stays as it was.
- **Not done:** pictures from other rooms (uploads are stored per room, so that would need the server to copy files
  and track uploads per person), removing pictures from the list.
