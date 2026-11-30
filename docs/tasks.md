# Battlemap – Task Plan (v0.4)

See `docs/decisions.md` for the decisions behind the stack.

## Phase 0 – Foundations

- [ ] T0.1 Verify Uberspace setup on the real account (Uberspace 7): Node.js 22, subdomain battlemap.noinfo.de, storage quota (WebSocket check happens in T0.4d)
- [x] T0.2 Choose the stack: Angular + Node/TS monorepo, Yjs + y-websocket, Konva (D2–D5)
- [ ] T0.3 Data model as Yjs document structure: Room, Scene, Background, Grid, Token (image | quick; optional name plate), Stroke (layer: under/above fog), FogMask, Path, InitiativeEntry, Handout; plus awareness state (presence, pings, live drags). Decide server persistence for Yjs docs and storage for uploaded images.
- [x] T0.4a Project scaffold: npm workspaces (`packages/shared`, `apps/server`, `apps/client`), strict TS, Prettier
- [x] T0.4b Deployment for Uberspace: CI builds a self-contained release to the `deploy` branch; supervisord service + `update.sh` (`docs/deploy-uberspace.md`, D8)
- [ ] T0.4d First deployment to https://battlemap.noinfo.de; check WebSocket through the Uberspace proxy and idle behaviour
- [x] T0.4c CI: build, format check, unit tests, sync smoke test against the release bundle
- [ ] T0.4e Linting (ESLint/oxlint)
- [ ] T0.5 UX baseline: tooltip/hint component, icon + label toolbar pattern, undo via Y.UndoManager, connection status indicator
- [x] T0.6 Spike: Yjs + Konva prototype – grid with coordinates, quick tokens with name plates, live drag via awareness, ownership toast, presence list, connection status, rejoin from localStorage, file persistence (verified by `scripts/sync-smoke-test.mjs` and a two-browser test)

## Phase 1 – Shared board (MVP core)

- [ ] T1.1 Rooms: create room, player link, separate GM password; players join with name and colour
- [x] T1.1a Leave room button; recent rooms on the start page (rejoin as same player, remove from list)
- [ ] T1.2 Real-time sync + robust rejoin (identity in localStorage, auto-reconnect, resync)
- [ ] T1.3 Server-side persistence of rooms and scenes
- [ ] T1.4 Scenes: create empty, create from upload, list, GM switches the active scene for everyone
- [ ] T1.5 Pan & zoom
- [ ] T1.6 Background upload; move and scale
- [ ] T1.7 Grid layer: size, offset, colour; alignment mode to match the image grid
- [ ] T1.8 Grid coordinates (letters × numbers); modes: edges / every square / off
- [ ] T1.9 Tokens: image tokens and quick tokens (colour + initials), sizes, snap to grid, owner, delete
- [ ] T1.10 Optional name plates on tokens
- [ ] T1.11 Token moving with ownership warning (non-blocking)
- [ ] T1.12 Ping/pointer with fade-out (awareness)

## Phase 2 – Table tools

- [ ] T2.1 Freehand drawing for all: colours, widths, eraser, GM "clear"
- [ ] T2.2 GM drawing layer choice (under / above fog)
- [ ] T2.3 Initiative tracker: list, reorder, current turn, next; editable by everyone
- [ ] T2.4 Movement paths: capture squares while dragging, render for all, clear on next turn (fallback: next move / manual)
- [ ] T2.5 Fog of war: solid overlay, GM translucency, reveal/hide brush + rectangle tool; hide tokens under fog in player view (client-side, D1)
- [ ] T2.6 Handouts: upload, reveal to all, viewer

## Phase 3 – Phone controller

- [ ] T3.1 Mobile layout: pick own token, zoomed view around it
- [ ] T3.2 Path input by tapping squares
- [ ] T3.3 Path input by text (`C4 D5 E5`), with validation and preview
- [ ] T3.4 Ping from phone

## Phase 4 – Polish & extras

- [ ] T4.1 Scene preparation workflow (prepare maps before the session, reorder, duplicate)
- [ ] T4.2 Usability pass: hints, tooltips, first-time guidance; test with a non-technical player
- [ ] T4.3 Dice roller with shared log (optional)
- [ ] T4.4 Private handouts

## Phase 5 – Reality check

- [ ] T5.1 Test session with the group (including the iPad + phone setup and the GM screen share to BBB)
- [ ] T5.2 Collect feedback, re-prioritise
