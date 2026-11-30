# Battlemap

A shared, real-time online battle mat for a small tabletop RPG group that meets via BigBlueButton.

Think of the in-person setup it replaces: an empty square grid, wet-erase markers and square tokens. The GM uploads maps, everyone moves their own tokens, draws, points things out and follows a simple initiative order. It has hardly any rules logic, because dice are still rolled at the table.

## Status

Planning / early setup. No application code yet.

## Docs

- [Product spec](docs/spec.md): features, layers and roles
- [Task plan](docs/tasks.md): phased roadmap
- [Decisions](docs/decisions.md): stack and architecture decisions

## Planned stack

- Angular (client), Node.js + TypeScript (server), shared types in a monorepo
- Yjs + y-websocket for real-time sync and robust reconnects (own small server, see D7)
- Konva for the interactive board
- Hosted on Uberspace
