# Themes (app looks)

How the looks work and how to add or change one. Background and reasons: D18 in `decisions.md`.

## In short

- A theme is **one folder** in `apps/client/src/themes/<id>/` – nothing else needs to change.
- It sets **tokens** (CSS custom properties) and may style the shared components through their
  **hooks** (`.ui-*` class names). It never touches feature screens or the map.
- **Legibility first:** `npm run check:themes` checks contrast (WCAG AA) and the rules below; CI fails
  otherwise. A theme that fails is adjusted, never exempted.
- New features built from the shared components in `apps/client/src/app/ui/` look right in every
  theme automatically. `npm run check:styles` makes sure component styles use tokens only.

## Adding a theme

1. Create `apps/client/src/themes/<id>/` (`<id>`: lowercase letters, digits, dashes).
2. `theme.json`:
   ```json
   {
     "name": "Fantasy",
     "description": "One sentence, shown as the tooltip in the picker.",
     "scheme": "dark",
     "order": 4,
     "preview": {
       "background": "#130e18",
       "surface": "#251b2c",
       "accent": "#e0b04a",
       "text": "#efe5d3"
     }
   }
   ```
3. `theme.css`: tokens in `:root[data-theme='<id>'] { … }`, optional hooks below it, every rule
   scoped to `[data-theme='<id>']`. Start from a copy of a similar theme. Unset tokens fall back to
   Paper light (`themes/paper-light/theme.css`, which defines and documents every token).
4. Fonts (optional): put `.woff2` files and their licence into `fonts/` and declare them with
   `@font-face` and relative URLs (`url('fonts/…')`). Self-hosted only, no font services. Only open
   licences (e.g. SIL OFL – `@fontsource/*` packages are a convenient source).
5. `npm run check:themes` (add `-- --verbose` for every pair), then look at it:
   `npm run build && npm run screenshots:themes -- --themes <id>` writes screenshots of the main
   screens (desktop and phone) and of the UI gallery to `theme-screenshots/<id>/`. The gallery is
   also in the app at `/ui`.

The build turns the folders into the theme list (`scripts/generate-themes.mjs`), so the new look
appears in the picker (start page and the room's "Look" menu) automatically.

Until someone picks a look, the app shows **Automatic**: `paper-light` or `paper-dark` depending on
the device's light/dark setting (`AUTO_DARK_THEME_ID` in `theme.service.ts` and the start script in
`index.html` name the dark one).

## Rules (checked)

- **Only known tokens**, never the fixed ones in `apps/client/src/styles/fixed.css` (ownership
  outline colours, transparency checkerboard, picture cropper, the text field on the map).
- **Sizes stay:** no `font-size`, `padding`, `margin`, `width`, `height`, `gap`, `position`,
  `display` … and no `--disabled-opacity`. Themes change colours, fonts, shapes and decoration.
- **Colours only as tokens:** hooks use `var(--…)`; colour values belong in the token block, where
  the contrast check sees them.
- **Contrast (WCAG AA):** 4.5:1 for all text (body, muted, on buttons, badges, toasts, banners),
  3:1 for control edges (fill or border), focus rings, pressed vs. unpressed, chosen option, current
  turn edge; disabled buttons stay at 3:1.

## Rules (by eye)

- Body text stays in a plain, readable font; decorative fonts only for headings (and short labels if
  they stay readable at normal size).
- No textures directly under text; decorative motion must respect `prefers-reduced-motion` (the base
  styles shorten all animations then).
- Selected and active states are shown by more than colour (fill, edge, badge, icon).
- Check desktop, phone and iPad.

## Tokens

Defined and commented in `themes/paper-light/theme.css`. Groups:

| Group           | Tokens                                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Surfaces        | `--app-bg`, `--surface`, `--surface-alt`, `--surface-sunken`, `--surface-translucent`, `--divider`, `--border-subtle`          |
| Toolbars        | `--toolbar-bg`, `--on-toolbar`, `--on-toolbar-muted`, `--toolbar-texture`                                                      |
| Text            | `--text`, `--text-muted`, `--link`                                                                                             |
| Controls        | `--control-bg`, `--control-text`, `--control-border`, `--control-hover-bg`, `--field-bg`                                       |
| Accent & focus  | `--accent`, `--on-accent`, `--focus-ring`, `--focus-ring-toolbar`                                                              |
| Pressed toggles | `--selected-bg`, `--selected-text`, `--selected-border`                                                                        |
| States          | `--highlight-*`, `--success-*`, `--danger`, `--on-danger`, `--info-bg`, `--on-info`, `--toast-*`, `--fog-ui-bg`, `--on-fog-ui` |
| Depth           | `--backdrop`, `--shadow`, `--shadow-panel`, `--shadow-dialog`                                                                  |
| Shapes          | `--radius-control`, `--radius-card`, `--radius-sheet`, `--radius-pill`, `--control-border-width`                               |
| Type            | `--font-ui`, `--font-heading`, `--font-label`, `--heading-*` and `--label-*` (weight, case, variant, spacing)                  |

## Hooks

Stable class names of the shared components (`apps/client/src/app/ui/`) that themes may style:

`.ui-button` (`--primary`, `--danger`, `--quiet`, `--link`, `--pressed`, `--icon`), `.ui-button__label`,
`.ui-button-group` (`--choice`, `--spaced`), `.ui-field`, `.ui-badge` (`--neutral`, `--highlight`,
`--success`, `--info`, `--danger`), `.ui-notice` (`--warning`, `--info`), `.ui-card`, `.ui-panel`
(`--left`, `--right`) with `__body`, `__header`, `__title`, `__close`, `.ui-dialog` with
`__backdrop`, `__box`, `__title`, `__actions`, `.ui-toolbar` (`--main`, `--tools`, `--options`),
`.ui-hint-bar` with `__text`, `.ui-toast` with `__action`, `.ui-menu`, `.ui-theme-option`
(`--current`).

Examples: cut corners on `.ui-button` with `clip-path` (keep the focus ring: no `clip-path` on
`:focus-visible`), a seam under `.ui-toolbar--main`, a `$ ` prefix on `.ui-hint-bar__text::before`.
