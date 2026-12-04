# Battlemap – Task Plan (v0.11, 2026-12-02)

See `docs/decisions.md` for the decisions behind the stack. Mirrored in the claude.ai project as `plan/tasks.md`.
Live: https://battlemap.noinfo.de · Legend: `[x]` done · `[ ]` open · `[~]` partly done · _(later)_ deferred

## Priorities (set 2026-11-30, updated 2026-12-02)

Work through these in order:

1. ~~**Scenes & maps:** T0.3b data model with scenes → T1.4 scenes → T1.6 background upload → T1.7 grid alignment to the image~~ ✅ done 2026-11-30
2. ~~**Fog of war:** T2.5 fog → T2.2 GM drawing layer under/above fog~~ ✅ 2026-12-02
3. ~~**Ping:** T1.12 ping/pointer with fade-out~~ ✅ 2026-12-02
4. ~~**Movement paths:** T2.4~~ – moved to _later_ (2026-12-02)
5. **App looks (themes):** last version before theming tagged `v0.9-before-themes` (to go back if needed) · Phase 6 –
   ~~T6.1 tokens → T6.2 shared UI components → T6.2b UI gallery → T6.3 guardrail → T6.4 theme loader → T6.5 picker →
   T6.6 theme check~~ ✅ 2026-12-02 → **T6.7 fine-tune the six themes** (first drafts are in)

Alongside: **iPads must work well** (T1.13) – check every new feature with touch on iPad Safari.

6. **Private access & admin (Phase 7, D20):** planned 2026-12-04 – T7.1 → T7.9 in order. Before deploying T7.3,
   create the admin account and invite the group (T7.9), otherwise everyone is locked out.

**Later (not off the table):** themed map grounds for scenes without a picture (T6.8), room-wide themes (T6.9), movement paths (T2.4), phone controller view (Phase 3), handouts (T2.6, T4.4), linting (T0.4e), coordinate display modes (T1.8b), Phase 4 polish and extras (incl. the token drawers idea, T4.6).

## Status at a glance (2026-11-30)

- **Phase 0 – Foundations:** done except linting and the data-model extensions for fog/paths/handouts.
- **Phase 1 – Shared board:** rooms, GM role, tokens, sync/rejoin, persistence, pan & zoom, scenes, map pictures and grid alignment done. Open: coordinate display setting, ping.
- **Phase 2 – Table tools:** drawing + shapes and initiative done. Open: fog of war, GM under-fog layer, movement paths, handouts.
- **Phase 3 – Phone controller:** deferred (basic phone usability – compact toolbar, pinch zoom, bottom-sheet panels – already exists).
- **Phase 4/5:** automated group test done; real session with the group still to come.

## Phase 0 – Foundations

- [x] T0.1 Verify Uberspace setup on the real account (Uberspace 7): Node.js 22, subdomain battlemap.noinfo.de, storage quota (WebSocket check done in T0.4d)
- [x] T0.2 Choose the stack: Angular + Node/TS monorepo, Yjs + y-websocket, Konva (D2–D5)
- [~] T0.3 Data model as Yjs document structure
  - [x] T0.3a Tokens, strokes, players, settings (grid size), initiative; awareness for presence, live drags, live drawing. Persistence decided: one Yjs file per room (D7); uploads content-addressed per room (D10)
  - [x] T0.3b Scenes: `scenes` map (name, map size, background picture, grid look), `sceneId` on tokens and drawings, active scene in settings; rooms without stored scenes have the default scene "Map 1" (D13)
  - [~] T0.3c Fog marks (`fog` map, D15) and ping/pointer in awareness (D16) done; Path (Handout later) – with priority 4
- [x] T0.4a Project scaffold: npm workspaces (`packages/shared`, `apps/server`, `apps/client`), strict TS, Prettier
- [x] T0.4b Deployment for Uberspace: CI builds a self-contained release to the `deploy` branch; supervisord service + `update.sh` (`docs/deploy-uberspace.md`, D8)
- [x] T0.4c CI: build, format check, unit tests, sync smoke test against the release bundle
- [x] T0.4d First deployment to https://battlemap.noinfo.de; WebSocket through the Uberspace proxy and idle behaviour checked
- [ ] T0.4e _(later)_ Linting (ESLint/oxlint)
- [x] T0.5 UX baseline: icon + label buttons with tooltips (icon-only on phones), per-tool hint bar, undo/redo via Y.UndoManager (own changes only), connection status, toasts with Undo
- [x] T0.6 Spike: Yjs + Konva prototype – grid with coordinates, quick tokens with name plates, live drag via awareness, ownership toast, presence list, connection status, rejoin from localStorage, file persistence (verified by `scripts/sync-smoke-test.mjs` and a two-browser test)
- [x] T0.7 _(added)_ App icon: favicon (SVG + ICO), home-screen icons and web manifest; unhashed public assets cached for one day only; malformed URLs no longer crash the server

## Phase 1 – Shared board (MVP core)

- [x] T1.1 Rooms: create room, player link, GM password (first GM sets it, others log in; scrypt hash, rate-limited; remembered per device); players join with name and colour
- [x] T1.1a _(added)_ Leave room button; recent rooms on the start page (rejoin as same player, remove from list)
- [x] T1.1b _(added)_ Room name when creating: editable suggestion with fantasy words that are easy to spell aloud (elf, dwarf, owlbear, bugbear, halfling …), "Other name" dice, live check whether the name is free (`GET /api/rooms/<room>`), checked again right before creating
- [x] T1.2 Real-time sync + robust rejoin: identity in localStorage, y-websocket auto-reconnect with backoff plus immediate reconnect on tab focus / network back, offline edits merge in (covered by smoke test incl. server restart and group test incl. dropout)
- [x] T1.3 Server-side persistence of rooms: one Yjs file per room, debounced atomic writes, flushed on shutdown (scenes live in the room document, so they are persisted too)
- [x] T1.4 Scenes (GM "Scenes" panel): new empty scene or from a map picture, rename, delete with its tokens and drawings (undoable, last scene stays), "Show to everyone"; the GM can open another scene to prepare it in private (banner: "players still see …"); everyone sees the active scene's name in the toolbar
- [x] T1.5 Pan & zoom: drag empty space to pan (move tool), mouse wheel and two-finger pinch zoom (25 %–300 %)
- [x] T1.5b _(added)_ Calmer zoom + zoom control: damped pinch that settles on preset levels, two-finger pan, no accidental drags/taps while pinching; bottom-bar control (− / level / + / back to 100 % / whole map), keys + − 0, trackpad scroll pans. Checked in an emulated iPad; a check on a real iPad is still to do
- [x] T1.6 Background picture per scene (GM "Map setup"): upload, replace, remove; scaled down in the browser (≤ 4096 px, iPad canvas-safe, compressed below ~950 KB so proxy upload limits don't matter); drawn under the grid, the grid's white paper is left out
- [x] T1.7a _(added)_ GM sets the map size (columns × rows, 2–40), undoable; tokens outside are moved to the edge (now per scene, in "Map setup")
- [x] T1.7 Grid alignment: instead of bending the grid, the picture is moved and scaled to match it – "squares across in the picture", size ±0.5 %/±5 %, drag the picture on the map, nudge arrows, "top-left corner", "map size to picture"; grid line colour (light/dark/white/custom) and visibility 0–100 % (square labels follow)
- [x] T1.8a Grid coordinates on the edges + subtle label in every square
- [x] T1.8c _(added)_ Readable square labels over map pictures: white letters on small dark see-through pills, independent of faint grid lines
- [ ] T1.8b _(later)_ Coordinate display modes (edges / every square / off) as a setting
- [x] T1.9 Tokens: token panel to add/edit/delete; picture upload or initials, colour, sizes 1×1–4×4, snap to grid; several per player; GM assigns owners (or none for enemies)
- [x] T1.9a _(added)_ Picture cropper: choose the visible square part before uploading (drag, corner handle or slider; touch-friendly)
- [x] T1.9b _(added)_ Token colours: white, transparent, custom colour picker (also for drawing); light tokens stay readable
- [x] T1.10 Optional name plates on tokens
- [x] T1.10a _(added)_ Duplicate tokens with automatic numbering (Rat → Rat 1 → Rat 2), placed next to the original
- [x] T1.11 Token moving with ownership warning (non-blocking) + ownership outline while held (green = yours, red dashed = someone else's)
- [x] T1.12 Ping/pointer (D16): Ping tool (tap = ping, hold and move = live pointer with trail), right-click pings in every tool (mouse), holding a finger still pings in the Move tool (touch); name pill in the player's colour on every ping, fades after ~3.5 s; above the fog, constant size on screen; edge marker with name for pings outside the view; per scene
- [~] T1.13 _(added, ongoing)_ iPad works well: touch drag/draw/pinch, panels and dialogs in iPad Safari (portrait + landscape), no accidental page zoom/scroll; check with each new feature. Scenes/map setup checked with an emulated iPad (Chrome, touch, iPad viewport); ping (incl. hold-to-ping) and drawing under the fog checked by the owner on a real iPad (2026-12-02); iPhone (2026-12-03): touches landed too low and buttons didn't react after the page had been scrolled or the keyboard was open – the page is now locked in rooms (D19), to be re-checked on the iPhone

## Phase 2 – Table tools

- [x] T2.1 Freehand drawing for all: colours, 3 widths, whole-stroke eraser, live preview while drawing, GM "Clear drawings" (undoable; per scene)
- [x] T2.1b _(added)_ Shapes: line, rectangle, circle (outline/filled), snap to half squares with on/off toggle, live measurement in squares, 8 colours + custom; settings remembered per device
- [x] T2.1c _(added)_ Text tool: tap to write, tap to change, drag to move (in the Text tool); 3 sizes, any colour, contrasting outline; works with eraser and undo; keyboard opens on iPads (field focused within the tap)
- [x] T2.2 GM drawing under / above the fog (D17): "Above fog / Under fog" choice in the Draw tool (GM only, not remembered), all shapes and text; below the tokens; no live preview for players; only the GM erases/edits them; "Clear drawings" keeps them; note + "Cover map with fog" when the map has no fog
- [x] T2.3 Initiative tracker: drag & drop list (mouse + touch), add all/single tokens or free text, start/next/previous with round counter, tap to give the turn, gold ring on the map, toolbar shows whose turn it is; editable by everyone, undoable
- [ ] T2.4 _(later)_ Movement paths: capture squares while dragging, render for all, clear on next turn (fallback: next move / manual)
- [x] T2.5 Fog of war (D15): per scene; maps start covered once they get a picture (empty grids don't; "Fog off" is remembered), players see a note until something is revealed; maps without fog get "Cover map with fog"; GM-only Fog tool with Reveal / Hide, freeform brush (3 sizes, outline under the pointer), rectangle and circle (snap toggle), Reveal all / Cover all / Fog off (all undoable, with toasts), "See as players" preview; GM sees it see-through, players solid; tokens with no revealed part are hidden from players (own tokens always visible)
- [x] T2.5a _(added)_ Cancel a reveal/hide or drawing in progress: red "✕ Cancel" button on the map while the finger/mouse is still down (tap it with a second finger on iPads), Esc on keyboards; the hint bar explains it
- [ ] T2.6 _(later)_ Handouts: upload, reveal to all, viewer

## Phase 3 – Phone controller _(later)_

- [ ] T3.1 Mobile layout: pick own token, zoomed view around it
- [ ] T3.2 Path input by tapping squares (needs T2.4)
- [ ] T3.3 Path input by text (`C4 D5 E5`), with validation and preview (coordinate parser exists in `packages/shared/src/coords.ts`)
- [ ] T3.4 Ping from phone (needs T1.12)

## Phase 4 – Polish & extras _(later)_

- [ ] T4.1 Scene preparation workflow (reorder, duplicate scenes) – preparing in private already exists (T1.4)
- [ ] T4.2 Usability pass: hints, tooltips, first-time guidance; test with a non-technical player
- [ ] T4.3 Dice roller with shared log (optional)
- [ ] T4.4 Private handouts
- [ ] T4.6 _(idea, optional)_ Token drawers: the GM (maybe also players, e.g. for many summons) prepares tokens in a private drawer that others can't see, then puts them on a map quickly when needed

## Phase 6 – App looks (themes) _(planned 2026-12-02, D18)_

Goal: switchable looks for the app (e.g. two fantasy and two sci-fi looks) where a new look is one folder and new
features get every look for free.

- [x] T6.1 Design tokens (~60, documented in `themes/paper-light/theme.css` and `docs/theming.md`) replace all colour
      literals in component styles; fixed, meaning-carrying colours in `styles/fixed.css`. Today's look is the default
      theme "Paper light" – checked against screenshots of the tagged version; intended differences: slightly darker
      control borders and current-turn edge (3:1 contrast), a heavier edge on pressed toggles (not colour alone),
      white dropdowns, the new "Look" button
- [x] T6.2 Reusable Angular UI components in `app/ui/` (standalone, signals, tokens only, stable `ui-*` hooks):
      `button[appButton]` (variants, pressed/aria-pressed, icon-only, labels hidden on phones), button group (joined,
      pick-one), `appField` directive for inputs/selects, file button, badge, notice, card, panel (side panel / bottom
      sheet), dialog, toolbar, hint bar, toast; all screens switched over (room, start page, join form, token,
      initiative, scenes, map setup, GM dialog, cropper); spec tests for the button and the theme service
- [x] T6.2b UI gallery at `/ui` (not linked): every building block in every state
- [x] T6.3 Style check `npm run check:styles` in CI: no colour literals, named colours or font families in component
      styles; `CLAUDE.md` rule
- [x] T6.4 Theme loader: one folder per theme (`theme.css`, `theme.json`, optional `fonts/`), list generated at build
      (`scripts/generate-themes.mjs`); per device (localStorage); default "Automatic": Paper light or dark like the
      device (`prefers-color-scheme`, follows changes live) until a look is picked; applied by a start script in
      `index.html` before the first paint (no flash); stylesheet loaded only when chosen, with a content version against stale caches; fonts
      self-hosted (OFL)
- [x] T6.5 Theme picker on the start page ("Look" card) and in the room ("Look" menu in the top bar; full width on
      phones), with a small preview per theme and "Automatic" first; checked on desktop and an emulated phone
- [x] T6.6 Theme check `npm run check:themes` in CI: known tokens only, no fixed tokens, every rule scoped to its theme,
      no sizes/spacing/layout, colours in hooks only as tokens, ~45 WCAG AA pairs (text 4.5:1; control edges by fill
      or border, focus, pressed, chosen option, current turn, disabled 3:1); screenshot script
      `npm run screenshots:themes` (start page, join, room, draw/fog options, panels, dialog, toast, phone, gallery)
- [~] T6.7 First themes, six in total – **first drafts in, fine-tuning next**:
  - **Paper light** – today's plain look, the default;
  - **Paper dark** – the same plain look in dark colours;
  - **Fantasy light** (Tavern: parchment, dark wooden bar, oxblood, gold seam; Literata + Cinzel) and **Fantasy dark**
    (the same by candlelight: deep plum and gold);
  - **Sci-fi light** and **Sci-fi dark** (Starship: Rajdhani labels, uppercase, cut corners, teal/cyan; dark with an
    amber "terminal" touch and a `$` prompt in the hint bar).
    All pass T6.6. Still to do: fine-tune with the owner; check on a real iPad and phone; known: dark pen/token colour
    swatches are hard to see on dark bars.
- [ ] T6.8 _(later, low priority)_ Map grounds for scenes without a picture (parchment, stone, cave …) with matching grid
      colours – per scene, chosen by the GM.
- [ ] T6.9 _(later, low priority)_ Room-wide theme suggested by the GM (default look for everyone in the room; each
      device can still override).

## Phase 7 – Private access & admin area _(planned 2026-12-04, D20)_

Goal: only invited friends can use Battlemap. Signing in is a passkey tap, with no password or email. The admin
manages invites, requests and users in `/admin`. Reference: the owner's passkey prototype (local zip, not in git).

- [ ] T7.1 Hardening that doesn't need accounts:
  - security headers on every answer (CSP with a hash for the inline theme script, `frame-ancestors 'none'`,
    `Referrer-Policy: no-referrer`, `nosniff`, `Permissions-Policy`);
  - rate-limit key from the last `X-Forwarded-For` entry (check on Uberspace what nginx sends);
  - Origin check on POST and on the WebSocket upgrade;
  - tests for each.
- [ ] T7.2 Auth core on the server (port of the prototype's `server/src/auth` onto `node:http`):
  - JSON store `data/auth.json` (atomic writes) with users (status, role, name), passkeys, sessions and link tokens;
  - register/login routes with `@simplewebauthn/server`;
  - session cookie (HttpOnly, Lax, Secure in production), sliding 90 days;
  - config `RP_ID`, `ORIGINS`, `SECURE_COOKIES` in `config.ts` and `battlemap.ini`;
  - shared request/response types in `packages/shared`;
  - unit tests: sessions, single-use link tokens, expired flows.
- [ ] T7.3 The gate: without an approved session, `/api/*` (except auth), `/uploads/*` and the WebSocket answer
      401/refuse. Close the WebSocket connections of blocked users. Smoke test, group test and theme screenshots sign
      in through a test helper that writes a session into `auth.json`. Tests: stranger, pending and blocked are
      refused; approved gets in.
- [ ] T7.4 Client auth (port of the prototype's `web/src/app/auth`, using `@simplewebauthn/browser`):
  - `AuthService` with signals;
  - guards on the start page, room, `/ui` and `/admin`;
  - "private" page, "Continue" (sign in), autofill sign-in;
  - all built from the shared UI components and theme tokens (D18).
- [ ] T7.5 Invites:
  - server: `admin-invite` command line command, create/list/withdraw invites;
  - invite page `/invite/<token>`: greeting, name (preset if given), Continue → passkey → start page;
  - expired or used link: a friendly message plus "Ask the admin for a new link".
- [ ] T7.6 Request access:
  - setting on/off (stored in `auth.json`), "Request access" on the private page (name → passkey);
  - "Waiting for approval" page that checks itself every 30 s; a declined request leads to the private page;
  - limits: 20 open requests, 5 per IP per day.
- [ ] T7.7 Admin area `/admin` with tabs Invites, Pending, Users, Settings:
  - user actions rename, new device link, admin on/off, block/unblock;
  - the last admin can't lock themselves out;
  - phone-friendly layout.
- [ ] T7.8 Account menu in the top bar and on the start page:
  - name (rename), "Add another device" (QR code and link), signed-in devices with sign-out, sign out;
  - the account name is suggested when joining a room.
- [ ] T7.8b Many devices at once (D20):
  - the account id is the player id in every room;
  - name and colour come from the room's `players` entry (skip the join form when there is one), and renames follow
    live on all devices;
  - the server keeps each account's rooms list (recorded on the WebSocket upgrade, `GET`/`DELETE /api/me/rooms`), and
    the start page uses it instead of localStorage;
  - old device identities move into the account (ownerId/authorId, outside undo, with a toast).
  - Tests:
    - group test: the same account on two browsers, both drag their tokens, rename on one updates the other, undo
      stays per device;
    - unit test for the move with two old ids.
- [ ] T7.9 Rollout:
  - set `RP_ID`/`ORIGINS` in `battlemap.ini` and update `docs/deploy-uberspace.md`;
  - create the admin account, invite the group, and check on desktop, iPad and iPhone (Safari passkeys) before the
    next session;
  - end-to-end test with a virtual authenticator (puppeteer, CDP `WebAuthn`) in CI: invite → sign in → join room.
- [ ] T7.10 _(later)_ Admin: room list (size, last change, online), delete a room, reset a room's GM password, backups
      and restore; DBSC once it works beyond Chrome on Windows.

## Phase 5 – Reality check

- [x] T4.5 _(added)_ Group test: GM + 6 players acting concurrently incl. dropout/rejoin (`npm run test:group`, in CI) + 6 real browsers
- [ ] T5.1 Test session with the group (including the iPad setup and the GM screen share to BBB) – after priorities 1–4
- [ ] T5.2 Collect feedback, re-prioritise
