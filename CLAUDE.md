# Battlemap – notes for Claude

Read `docs/spec.md`, `docs/tasks.md` and `docs/decisions.md` before starting work. Keep them up to date when features or decisions change, and tick off tasks in `docs/tasks.md` as they are done.

## Product principles

- **Self-explanatory UI.** Some users are not technical. Every tool needs a clear icon plus a tooltip or label, with contextual hints and sensible defaults. GM-only options stay hidden from players.
- **Forgiving.** Prefer undo and non-blocking warnings over errors or permission walls. Players are friends, so permissions are advisory.
- **Robust connection.** Reconnects and rejoins must be seamless (see D2/D3 in `docs/decisions.md`).
- **Phone view matters.** Some players control their tokens only from a smartphone.
- **Legibility first in every look (theme).** WCAG AA contrast, readable body font, unchanged touch targets; selected states not by colour alone (see spec "App looks", D18).

## Tech conventions

- TypeScript in strict mode everywhere; types shared between client and server live in a shared package.
- Angular: latest version, standalone components, signals, new control flow syntax. No NgModules.
- Board rendering with Konva; one Konva layer per board layer from the spec.
- All shared state lives in the Yjs document. Ephemeral state (presence, pings, live drags) goes through Yjs awareness.
- Grid coordinates: letters for columns, numbers for rows (e.g. `C7`).
- UI: build screens from the shared components in `apps/client/src/app/ui/` (once Phase 6 has them); style only with theme tokens, never raw colours or fonts (D18).
