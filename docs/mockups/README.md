# Theme mockups (inspiration for T6.7)

Four mockups of the room screen (GM view, initiative open) by the owner, 2026-12-02. Keep them **loosely in mind –
an idea, not a spec**; the legibility rules (spec "App looks", D18) win wherever they disagree.

**The four themes to build (owner's decision, 2026-12-02):**

| Theme         | Based on                                                                           |
| ------------- | ---------------------------------------------------------------------------------- |
| Fantasy light | Mockup 1 (Tavern) – the most usable one and **the base for all four**              |
| Fantasy dark  | Tavern's structure in dark colours; a little of Arcane's mood (deep colours, gold) |
| Sci-fi light  | No mockup – Tavern's structure with Starship's shapes and font in light colours    |
| Sci-fi dark   | Starship (mockup 3), with a little of Terminal's character                         |

"Based on Tavern" means the same layout, sizes and level of decoration; the themes differ in colours, fonts, shapes and
small decorations. Arcane and Terminal are not built as themes of their own.

Besides these four, the plain look stays: **Paper light** (today's look, the default) and **Paper dark** (the same plain
look in dark colours) – six themes in total.

## 1 – Tavern (fantasy, light) – `theme-1-tavern.jpg`

- Dark wood-brown top bar, parchment panels and buttons, oxblood red for active and primary, gold pill badges.
- Serif small caps for buttons and headings (Cinzel-like), serif body text, italic serif hint bar.
- Keep: warm parchment surfaces, red/gold accents, small caps on buttons and headings.
- Adjust: body text, hints and list names in a plain readable serif (not small caps); the wood bar must not sit under
  text as a texture with low contrast.

## 2 – Arcane (fantasy, dark) – `theme-2-arcane.jpg`

- Deep purple night, gold accent for active and primary, rounded pill buttons, decorative uncial font for the room
  name and "Initiative".
- Keep: purple surfaces, gold accent, pill shapes, uncial only for the room name.
- Adjust: no all-caps for hints, placeholders and body text (the hint bar and "CHOOSE A TOKEN…" are hard to read); the
  uncial font only for one or two short titles, never for labels; check muted text on purple for 4.5:1.

## 3 – Starship (sci-fi, dark) – `theme-3-starship.jpg`

- Navy/teal surfaces, cyan accent, squared tech font (Rajdhani/Orbitron-like), uppercase spaced labels, cut corners
  on buttons and panels.
- Keep: cyan accent, cut corners, uppercase only on buttons and headings.
- Adjust: cut corners via `clip-path` must not cut off the focus ring; light text on cyan needs a dark label colour
  (as in the mockup) to pass contrast.

## 4 – Terminal (sci-fi, dark) – `theme-4-terminal.jpg`

- Black and amber CRT look, monospace everywhere, square boxes, dashed borders for disabled buttons, prompt-style
  decorations (`> DECK-SEVEN`, `[OK] CONNECTED`, `$` in the hint bar), scanlines.
- Keep: amber on black, monospace, dashed disabled state, the prompt decorations as pure CSS on the shared components.
- Adjust: **no scanlines over the map** (they dim tokens and names in the mockup) – at most faint ones on panels, off
  for `prefers-reduced-motion`; disabled text still readable.

## Not in the first themes

All four mockups also tint the map (sepia, purple, teal or black grid and fog). The map is out of scope for the first
themes (D18); theme-specific grid and fog colours belong to T6.8 and would need the same contrast checks (tokens and
name plates on the tinted map).
