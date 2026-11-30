# Battlemap

A shared, real-time online battle mat for a small tabletop RPG group that meets via BigBlueButton.

Think of the in-person setup it replaces: an empty square grid, wet-erase markers and square tokens. The GM uploads maps, everyone moves their own tokens, draws, points things out and follows a simple initiative order. It has hardly any rules logic, because dice are still rolled at the table.

## Status

Usable for a first session:

- Shared grid with coordinates (edges + a subtle label in every square)
- Tokens: initials or uploaded pictures, several per player, sizes 1×1–4×4, name plates, edit/delete
- Shared drawing (colours, widths), eraser, undo/redo of your own changes
- GM role with a per-room password: edit any token, assign owners, add enemies, clear drawings
- Presence list, connection status, automatic reconnect and rejoin, rooms list on the start page
- Works on phones (touch, pinch-zoom, compact toolbar)

Next up: maps/backgrounds and scenes, fog of war, initiative tracker, movement paths, handouts – see the [task plan](docs/tasks.md).

## Docs

- [Product spec](docs/spec.md): features, layers and roles
- [Task plan](docs/tasks.md): phased roadmap
- [Decisions](docs/decisions.md): stack and architecture decisions
- [Deploying to Uberspace](docs/deploy-uberspace.md)

## Stack

- Angular (client), Node.js + TypeScript (server), shared types in a monorepo (npm workspaces)
- Yjs for real-time sync and robust reconnects (own small y-websocket-compatible server, see D7)
- Konva for the interactive board
- Hosted on Uberspace; built and tested in GitHub Actions (see D8)

## Development

Requires Node.js 22.

```sh
npm install
npm run dev:server   # sync server on http://localhost:3000 (rebuilds on change)
npm run dev:client   # Angular dev server on http://localhost:4200, proxies /yjs, /api, /uploads
```

Open http://localhost:4200 in two browser windows to see live sync.

```sh
npm test                      # unit tests (shared package)
npm run build                 # builds shared, server and client
npm start                     # production: one process serves the client, API and sync server
npm run test:sync             # end-to-end sync / reconnect / persistence test (after build)
npm run test:group            # GM + 6 players acting at once, plus HTTP API checks (after build)
./scripts/package-release.sh  # self-contained release in ./release (what CI deploys)
```

Configuration via environment variables: `PORT` (3000), `HOST` (0.0.0.0), `DATA_DIR` (`./data`), `CLIENT_DIR`.

## Layout

- `packages/shared` – types and helpers used by client and server (document model, grid coordinates, API types)
- `apps/server` – Node.js: Yjs sync over WebSocket, persistence, GM passwords, image uploads, static files
- `apps/client` – Angular app (Konva board, token panel, GM dialog)
- `scripts/` – release packaging and end-to-end tests
- `deploy/release/` – files shipped with every release (service config, update script)
