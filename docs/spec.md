# Battlemap – Product Spec (v0.3)

## Vision

A digital version of the in-person battle mat: an empty square grid, wet-erase markers, and square tokens. It is a shared, real-time whiteboard for a friendly online group that meets via BigBlueButton (BBB). It has hardly any rules logic, and most dice are still rolled physically.

## Guiding principle: self-explanatory

Some players aren't very technical and have no time to learn a new tool. Every feature must be usable without explanation:

- Few, clearly labelled tools; icons always paired with tooltips (and labels where space allows).
- Contextual hints ("Drag your token to move it", "Tap squares to plan a path").
- Sensible defaults; advanced options (grid alignment, fog tools) only visible to the GM.
- Forgiving: undo where possible, non-blocking warnings instead of errors or permission walls.
- Big touch targets on the phone view.

## Context & constraints

- Group plays cooperatively and the players are friends, so permissions are lax.
- Audio/video stays in BBB. The app only handles the shared table.
- Hosting: the owner's Uberspace.de account (Node.js + WebSockets).
- Devices: the GM and most players are on computers. Two players share an iPad that runs BBB. They watch the GM's screen share and control their tokens from their **smartphones**, because switching apps on the iPad cuts off BBB audio and video.

## Roles

- **GM**: identified by a separate **GM password** (the first GM in a room sets it; see D9). Can do everything, including managing maps/scenes, uploading backgrounds, aligning the grid, editing the fog, adding enemies, and managing handouts.
- **Player**: joins by link with a name and owns one or more tokens (character, familiar, summons…).
- **Creating a room:** "Create a room" suggests a fantasy name that is easy to spell aloud (e.g. `brave-owlbear-4821`); the GM can keep it, roll another, or type their own (spaces become dashes, umlauts are spelled out). The start page checks while typing whether the name is still free.
- **Switching rooms:** a "Leave room" button returns to the start page, which lists the rooms joined (with the invite gate: on any of the person's devices; otherwise on this device), with the name used there when this device knows it. Reopening one rejoins as the same player; removing it from the list doesn't delete the room.
- Ownership is advisory only. Moving someone else's token is allowed but shows an unobtrusive warning, so players can stand in for someone who is away.

## Access: private, by invite link (planned, D20)

Battlemap is for one group of friends. Strangers must not see or open anything. Getting in needs no password and no
account: each person gets a **personal invite link**, opens it once, and that browser is let in from then on, without
any prompt.

- **Invite link:** the GM creates one per person (e.g. for Ana) and sends it via chat or BBB. Opening it lets this
  browser in and opens the start page. The link stays valid, so Ana can open the same link on her phone too. If a
  link leaks, the GM makes a new one for that person; the old one stops working, and devices already in stay in.
- **Later visits:** nothing to do. The browser stays signed in for a year, and every visit extends that.
- **Strangers** (no link, no valid sign-in) see only a short page: "Battlemap is private – by invitation only. Ask
  your GM for your personal link." Nothing else is shown: no app, rooms, pictures or room checks.
- **Invalid or withdrawn link:** "This link no longer works. Ask your GM for a new one."
- **Taking access away:** the GM can lock one person out, which ends all their sign-ins and takes them out of open
  rooms at once ("Your access has ended – ask your GM"). The GM can also end a person's sign-ins only; their link
  keeps working. Other players are not affected either way.
- **Name:** each person has a name (set with the invite). It is suggested the first time they join a room. In a room
  they may use another name (e.g. a character); the person's name is shown next to it ("Thorin (Ana)").
- **Name and colour** are chosen when joining a room (8 colours or any colour with the system colour picker). The
  pencil next to your own name in the player list changes them later ("Your name and colour"): everyone sees it right
  away, also on your other devices.
- **Several devices at once** (e.g. laptop and phone in the same session) are normal. It is the same player
  everywhere: the same tokens, name and colour in each room, and the same rooms list on the start page. A rename on
  one device shows on the others right away. Undo stays per device. Logging in as GM once (with the room's GM
  password) makes the person GM in that room on all their devices, also those already open; "Stop being GM" ends it
  on all of them.
- **The GM password per room stays** (D9). The invite only gets you through the front door.

## Managing invites (planned, D20)

- **First: on the server's command line** (`auth add <name>`, `list`, `rotate`, `revoke`, `logout`, `admin`). `add`
  and `rotate` print the person's link once; it is never stored.
- **Then: an "Invites" page in the app** at `/admin`, for people marked as admin. It does the same: add a person
  and copy their link, see who has been active when, make a new link, end sign-ins, lock out and let in again. An
  admin can't lock out the last admin.
- **Later:** room list (size, last change, who is online), delete a room, reset a room's GM password, backups;
  passkeys and "request access" (see D20).

## Maps / scenes

- A room holds **multiple maps (scenes)**. Each scene has its own map size, background picture, grid look, tokens and
  drawings (later also fog and paths). A new room starts with one scene, "Map 1" (D13).
- GM **"Scenes"** panel: new empty scene, new scene **from a map picture**, rename, delete (with its tokens and drawings;
  undoable; the last scene can't be deleted).
- The GM switches the active scene with **"Show to everyone"**. **Everyone always sees the active scene**; players can't
  browse other scenes. The toolbar shows the active scene's name to everyone.
- **Preparing in private:** the GM can open another scene (new scenes open this way automatically) and set it up while
  players still see the live one. A banner says so, with "Show to everyone" and "Back to live scene".
- GM **"Map setup"** panel for the shown scene: map size, map picture (choose / replace / remove), lining the picture
  up with the grid, and grid lines (colour, visibility). While it's open, the picture can be dragged on the map.
- **Without a picture** a scene is plain white paper with a grid – exactly the wet-erase-mat behaviour from before.

## Board layers (bottom → top)

1. **Background** (optional): a map picture uploaded by the GM. Large pictures are scaled down in the browser
   (≤ 4096 px per side, safe for iPads) and compressed below ~1 MB. It can be moved and scaled.
2. **Grid**: squares stay fixed; the **picture is moved and scaled to match them** (D13), so tokens, drawings and fog
   always sit on clean squares. **"Line up automatically"** finds the squares drawn in the picture and lines them up
   (also right after a new picture is chosen; undoable; "no squares found" when there are none). Fine-tuning:
   "squares across in the picture", size ±0.5 % / ±5 %, drag the picture, nudge arrows, "top-left corner", "map size
   to picture". Grid lines: colour (light/dark/white/custom) and visibility 0–100 %
   (0 % hides the lines and the square labels, e.g. when the picture has its own squares).
   - **Square labels over a picture** sit on small dark, see-through pills with white letters, so they stay readable
     on light and dark parts of a map and don't fade with faint grid lines. On plain paper they stay subtle grey.
   - **Map size** (GM): number of squares across and down (2–40 each), shared with everyone and undoable. Tokens outside a smaller map are moved to the edge.
   - Coordinates use letters on one axis and numbers on the other (e.g. `C7`).
   - Implemented: labels along the edges plus a small, subtle label (e.g. `C7`) in the top-left corner of every square. Planned: a setting to choose edges only / every square / off.
3. **GM drawing (under fog)**: the GM can draw map details (walls, traps, secret doors, notes) that players only see
   where the map is revealed. In the Draw tool the GM chooses **Above fog** (default, like everyone) or **Under fog**
   (shown in the fog's dark colour, with a hint). All shapes and text work there. Under-fog drawings sit below the
   tokens, players get no live preview while the GM draws them, and only the GM can erase or edit them. Without fog
   on the map they're visible to everyone; the options bar then says so and offers "Cover map with fog". The choice
   isn't remembered after a reload, so table scribbles are never hidden by accident.
4. **Tokens**: squares that snap to the grid and come in sizes 1×1, 2×2, 3×3… Owner assignment is advisory.
   - Either an uploaded image, or a **quick token**: a coloured square with initials/short label (e.g. for enemies).
   - **Pictures:** after choosing a picture, a cropper shows it with a square frame; drag the frame and resize it
     (corner handle or slider) to choose which part becomes the token.
   - **Colours:** 8 presets plus white, "no colour" (transparent – e.g. for pictures with a transparent background) and
     a custom colour picker. Light and transparent tokens get dark initials and a grey edge so they stay visible.
   - Optional **name plate** on any token (toggle per token).
   - **Earlier pictures** (token panel, next to "Choose picture…"): a dialog with the token pictures uploaded in this
     room before, also of deleted tokens and deleted scenes, so the group can take its tokens to the next map (D22).
     "Yours" first (also pictures on your own tokens), then "From other players", each newest first. The GM's pictures (enemies,
     surprises) are only offered to GMs; the GM sees everything. Tap a picture to use it; no new upload or crop.
   - **Duplicate** (token panel): copies a token next to the original with the next free number – Rat → Rat 1 → Rat 2 (initials R1, R2). The copy is selected, so pressing Duplicate again continues the series. Same owner, size, colour and picture.
   - **Ownership outline** (only while a token is picked up / being dragged, as a subtle hint): green = your token, red dashed = someone else's. At rest all tokens have a plain white outline. Explained in the hint bar.
   - **Status** (D21): short free-text labels such as "Prone", "Sleeping" or "Flying" – reminders only, no
     rules behind them.
     - Shown as a small pill on the token's top edge (the name plate sits at the bottom), in one status colour for all
       statuses with white text. Several statuses: the first plus a count (`Prone +2`); below 60 % zoom only a dot.
       No extra border: a dashed outline already means "someone else's token" while dragging.
     - Added and removed in the token panel's **Status** section (at the top, applies right away – no Save; also
       shown on other people's tokens): current statuses as chips with ×, plus an
       "Add status" field. When it is empty it offers one-tap suggestions: statuses already used in this room first,
       then a few common ones (Prone, Unconscious, Flying, Invisible, Concentrating).
     - Anyone can change statuses (advisory ownership warning as for moving), undoable. At most 5 per token, 24
       characters each.
     - The initiative list shows a token's statuses next to its name.
5. **Fog of war**: a solid-colour overlay. The GM sees it translucent and players see it opaque. There is no
   line-of-sight logic.
   - Per scene. **Maps with something to hide start covered**: a map gets fog by itself when it gets its picture
     (new scene from a picture, or a picture added in "Map setup") – showing something by accident is worse than
     waiting a second for the GM to reveal it. Later also when the GM paints terrain under the fog (T2.2). An empty
     grid has no fog. Once the GM switches fog off for a map, it stays off. Players see a short note while a map is
     fully covered. The GM's **Fog** tool (GM only) offers "Cover map with fog" for maps without fog.
   - **Reveal / Hide** with a freeform **brush** (half a square, one square, two squares; a dashed outline shows its
     size under the pointer), a **rectangle** (corner to corner) or a **circle** (from the centre); shapes snap to
     the grid unless "Snap" is off. Later marks win, so re-hiding inside a revealed room works.
   - **Cancel while still holding:** a red "✕ Cancel" button appears on the map during a reveal/hide (and while drawing
     a line or shape); tap it with a second finger, or press Esc, and nothing is applied. Undo works afterwards.
   - **Reveal all**, **Cover all**, **Fog off** (what was revealed is kept for switching it on again) – all undoable.
   - **See as players**: the GM sees solid fog and hidden tokens exactly like the players.
   - **Tokens (and their name plates) under the fog are hidden from players**: a token stays visible if any part of
     it is revealed. Players always see their own tokens.
   - **Players and the fog:** a token a player adds goes to the first free spot that is revealed (if any; otherwise the
     usual first free spot). Players can't grab tokens that are completely under the fog, not even their own; a toast
     explains why. The GM can.
6. **Drawing (above fog)**: everyone draws here (see D11):
   - Shapes: freehand, straight line, rectangle, circle (dragged from the centre). Rectangles and circles can be outline only or filled (see-through, so tokens and the grid stay visible).
   - **Text:** tap the map to write (Enter finishes, Shift+Enter = new line, Esc cancels); tap a text to change it
     (emptying it removes it); drag a text to move it – all while the Text tool is selected. Three sizes (the line
     width buttons), any colour. Texts get an outline in the opposite brightness so they read on any map picture.
     The eraser and Undo work on texts too.
   - 8 colours (incl. white for dark maps) plus a custom colour picker, 3 line widths.
   - "Snap" (on by default, toggle next to the shapes) snaps corners, ends and centres to half squares: grid intersections, square centres and edge midpoints – so a circle can sit inside a single square. Off = shapes follow the pointer exactly. Drawing settings are remembered per device.
   - While drawing a shape, its size is shown in squares (line length, rectangle size, circle radius).
   - The eraser removes whole drawings it touches (outline shapes only on their line, filled shapes anywhere inside). Undo/redo for your own changes. The GM chooses per stroke/tool whether to draw under or above the fog; players always draw above. There is a "clear drawings" action for the GM; it leaves the drawings under the fog alone (the toast says so).
7. **Movement paths**: visible to all.
8. **Pointer/ping**: "look here!" marks that everyone sees, always with the **name of who pinged** in their colour.
   - **Ping tool:** tap/click the map → pulsing rings plus a name pill; it fades out after about 3.5 s.
     Holding and moving shows a **live pointer** (dot, name and a short fading trail) to everyone until released.
   - **Without switching tools:** right-click with a mouse (in every tool, also on a token; on a Mac Ctrl+click works
     too, as the system's right-click). On touch screens, hold a finger still on the map for about half a second in the
     Move tool. A mouse never pings just by resting or holding the button.
   - Pings sit above the fog and stay the same size on screen at any zoom. If a ping is outside someone's view, a
     pulsing name marker at the edge of their view points towards it (important for the GM's screen share).
   - Pings belong to the scene they were made on; only people looking at that scene see them.

## Movement with paths

- Moving a token records the **path** it took through the squares, not just where it starts and ends. The path is shown to everyone (e.g. an arrow through square centres).
- **Lifetime**: a path stays visible until the **next combatant's turn** starts in the initiative tracker. Outside combat (no active initiative), it stays until that token moves again or someone clears it.
- Entry methods:
  - Drag along a route on desktop. The path is captured as the sequence of squares passed through.
  - Tap squares one after another (mainly on phones).
  - Text input of coordinates, e.g. `C4 D5 E5`, on phones or as a fallback.

## Phone controller view

- A lightweight, mobile-first page for a player's own tokens: select a token, see a zoomed map around it, and enter a path by tapping or text, then confirm.
- It does not need to be fully featured: it covers moving, pinging and possibly viewing handouts.

## Initiative tracker

- A simple ordered list of combatants (tokens and free-text entries such as "Lair action") with no numbers.
- Opened with the "Initiative" button in the toolbar, which also shows whose turn it is. On computers the panel sits
  next to the map (the map gets narrower); on phones it slides up from the bottom.
- Reorder by drag & drop (grip handle, works with mouse and touch). Tap a name to give them the turn.
- "Add all tokens on the map", add a single token, or add a free-text entry. Remove entries (the token stays on the map);
  entries of deleted tokens disappear automatically.
- **Fog:** tokens completely under the fog are left out of "Add all" and can't be chosen by players (their own tokens
  always can). The GM can choose every token (hidden ones marked "under the fog") and ticks "Also add tokens under the
  fog" to add those with "Add all" too (off by default, not remembered).
- "Start" / "Next turn" / "Previous" walk through the list; wrapping around counts the round.
- The token whose turn it is gets a gold ring on the map.
- A token's statuses show next to its name (D21), shortened with "…" when long.
- **Everyone can edit it** (the GM sometimes delegates initiative to a player). All changes are undoable.
- Planned: "Next turn" also clears the previous movement paths (T2.4).

## App looks (themes)

- Everyone can switch the look of the app (colours, fonts, buttons, panels), e.g. fantasy or sci-fi. The choice is
  per device and doesn't affect anyone else. Looks: **Paper light** and **Paper dark**, plus fantasy light, fantasy
  dark, sci-fi light and sci-fi dark.
- **Default: "Automatic"** – Paper, light or dark like the device's setting, switching along when that changes. A look
  someone picks is remembered on that device (looks are not stored with the account) until they pick another one or
  "Automatic" again.
- Chosen under **"Look"**: a card on the start page and a menu in the room's top bar (each look with a small preview and
  "Light"/"Dark"). The look is there right away on the next visit, without flashing the default first.
- How to add a look: `docs/theming.md`.
- Looks change the interface around the map, not the meaning of things: player colours, token colours, the ownership
  outline and warnings keep their colours in every look. The map itself (paper, grid, fog) is unchanged for now.
- **Legibility and usability come first – no look may sacrifice them.** Every look must:
  - meet WCAG AA contrast: 4.5:1 for normal text, 3:1 for large text, icons, borders of controls, focus rings and the
    difference between selected and unselected states – in every state (normal, hover, selected, disabled stays
    readable);
  - keep body text in a plain, readable font at the normal size; decorative fonts only for headings and short labels;
  - keep text on solid or near-solid backgrounds (textures and ornaments only where they don't sit under text);
  - keep the big touch targets, spacing and layout (looks change appearance, not size or position);
  - show selected and active states by more than colour alone (as today: fill, outline, icon);
  - keep decorative motion off when the device asks for reduced motion.
    Contrast is checked automatically for every look; each look is also checked by eye on desktop, phone and iPad.
- Later and low priority: map grounds for scenes without a picture, and a look the GM suggests for the whole room.

## Handouts

- The GM uploads an image or PDF and reveals it to **everyone** (default).
- Later: private handouts for selected players.

## Dice roller (nice-to-have)

- Simple notation (e.g. `2d6+1`), with results in a shared log.

## Persistence

- Rooms and all their scenes are saved on the server so prepared maps and ongoing battles survive between sessions.

## Explicitly out of scope (for now)

Rules automation, HP, conditions with rules (statuses are free-text reminders only, D21), character sheets, line of sight / dynamic lighting, audio/video, passwords or email sign-in, per-player scene browsing.

## Open questions

- How many rooms or campaigns run in parallel? (Probably one group.)
