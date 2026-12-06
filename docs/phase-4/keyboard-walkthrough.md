# Keyboard-only walkthrough — Phase 4, issue E (#250)

Walked the whole demo deck by keyboard only, in a real browser. Every
§6.1 binding, the menu / overview / jump / help overlays, focus survival
across re-renders, links, video, and the end-of-deck state.

## Method (honest)

- **Browser:** Playwright Chromium 141, headless, driving the real
  `walkdown-deck` element — `keyboard.press` / Tab sequences only, no
  synthetic DOM events for the walk itself. (The jsdom suite already pins
  the wiring; this proves the real browser.)
- **Served locally:** `python3 -m http.server` on `127.0.0.1:8123` at the
  repo root, built `packages/core` + `packages/renderer` (`dist/`).
  The live demo was not used: the sandbox egress proxy blocks Chromium
  from reaching `github.io`.
- **Viewport:** 1440×900, except the scroll checks at 360×250 (see D).
- **Deck:** the demo deck — 26 screens / 6 Sections / 85 panels / 85 steps.
- **Script:** the walkthrough driver is not committed (it is a harness,
  not product); the checks below are its `walk.mjs` run 5, 2026-12-06.
- **Result: 126 of 131 checks passed; 5 failed.** The 5 failures are
  3 defects, filed as issues #268, #269, #270 (see Defects).

## A — Tab order (8 checks, all pass)

| Check | Observed |
| --- | --- |
| A1 Tab 1 at step 1 | Lands on the step-count button (`1 / 85`). Previous is `disabled`, so it is correctly skipped — Tab does *not* land on it. |
| A2 Focused control visible | The step-count pill is in the viewport. |
| A3 Focus ring on controls | `solid 2px rgb(0, 90, 122)` — the accent `#005A7A`. |
| A4 Tab 1 at step 2 | Lands on Previous (now enabled). |
| A5 Tab 2 | Step-count button. |
| A6 Tab 3 | Next. |
| A7 Tab past Next | Focus leaves the deck (`<body>`); the auto-advance control is hidden on this deck, so there is no fourth stop. |
| A8 A further Tab | Wraps back into the deck at the screen region. |

Tab order on the deck is: region → Previous (when enabled) →
step-count → Next → out → region. The region itself is the first stop
on re-entry.

## B — Idle auto-hide (4 checks, all pass)

| Check | Observed |
| --- | --- |
| B1 After 2.5 s idle | The bar hides (`idle=true`, Previous fades to opacity 0). |
| B2 While idle | The step-count pill stays visible — the way back in. The region keeps focus. |
| B3 Tab from the region | Re-arms the idle timer (`idle=false`) and lands on Previous. |
| B4 After another idle interval | The bar hides again. |

**Idle-visibility note (matters for every later check):** while the deck
is idle the controls are `visibility: hidden` and *unfocusable* — even a
programmatic `.focus()` fails silently and focus stays on the region.
The walkthrough re-arms idle (Tab) before focusing any control. Only Tab
(or a focus event) re-arms the timer; navigation keys walk without
showing the bar.

## C — Walk keys (12 checks, all pass)

From the region, step 1/85 unless noted:

- **C1** ArrowRight → step 2/85. **C2** ArrowLeft → 1/85.
- **C3** End → 85/85. **C4** Space at the last step does nothing.
  **C5** PageDown at the last step does nothing.
- **C6** Home → 1/85. **C7** PageUp at the first step does nothing.
  **C8** ArrowLeft at the first step does nothing.
- **C9** Space on the region → 2/85. **C10** Enter with no pending
  number does nothing (step stays 2/85).
- **C11** Enter on the focused Next button advances (2/85 → 3/85) and
  focus stays on Next. **C12** Space on the focused Next button
  activates it too (→ 4/85), focus stays.

## D — Scroll keys on the long screen (5 checks, all pass)

Screen 7, "When a screen is too tall" (8 panels, first step 19/85):

- **D1/D2** Jump lands on screen 7, step 19/85.
- **D3** At **360×250** the screen overflows (`scrollHeight` 308 >
  `clientHeight` 250). Note: screen 7 *fits* at 1440×900 and at
  360×800 / 360×400 / 360×350 / 360×300 — the fit shrinks the type to
  the 14px floor and still fits. Only at 360×250, where even the floored
  type cannot fit, does it overflow, so the scroll checks run there.
- **D4** ArrowDown scrolls within the screen (`scrollTop` 0 → 58), no
  step change. **D5** ArrowUp scrolls back (`58 → 0`).

## E — Zoom (10 checks, 9 pass, 1 fails — defect #269)

Screen 7, 1440×900. Zoom is a state value (±4 steps); the fitted font
is the zoomed size, then the measurement backstop shrinks it to fit.

| Check | Observed |
| --- | --- |
| E1 `+` | Zoom state 0 → 1. |
| E2 `+` grows the title | Title 47.7px → 52.4px. |
| **E3 `+` must not shrink the body — FAIL (#269)** | **Body 17.9px → 17.7px.** The zoomed title eats the height budget, so the backstop trims the body below its base. Same shape on screen 5 (body 56.2 → 55.9 → 55.7px while the title grows 53.3 → 58.6 → 78px). |
| E4 `−` | Zoom back to 0. |
| E5 `−` returns the title | Title back to 47.7px. |
| E6 `=` | Also zooms in (zoom 1). |
| E7 Clamp | Zoom in clamps at +4 (title 69.8px, body 16.6px). |
| E8 Clamp | Zoom out clamps at −4. |
| E9 Zoom out | Shrinks the type, floored at 14px (body 14px at −4). |
| E10 Return to base | After −4 then +4, zoom 0 and body back to exactly 17.9px. |

**Measurement quirk (not a defect):** the fitted size right after a
viewport resize reads 0.7px high (18.6px vs the settled 17.9px) — the
resize re-fit measures before the layout settles — and a jump to the
screen already shown does not re-fit. The walkthrough navigates away
and back before reading the base, and polls until the size is stable
across two reads.

## F — Jump by number (13 checks, all pass)

- **F1** Two digits accumulate in the pill (`"14"`).
  **F2** Enter jumps to screen 14, first step; the pill clears.
- **F3** `99` clamps to the last screen (26). **F4** `0` lands on
  screen 1.
- **F5/F6** A pending number shows, then Escape cancels it without
  jumping.
- **F7** ArrowRight cancels a pending number *and* navigates (one step)
  — the cancelling key behaves normally, per §6.11.
- **F8** Ctrl+1 starts no jump (the browser's key).
- **F9/F10** Leading zero accumulates (`"05"`) and jumps to screen 5.
- **F11** Enter on a focused control activates it (step 14/85 → 15/85)
  **and the pending number stays** (`jump="1"` after the Enter) —
  §6.11's carve-out, confirmed in the real browser.
  **F12** Escape then cancels the surviving number.
- **F13** Space is the asymmetry: Space on a focused control activates
  it (15/85 → 16/85) **and cancels the pending number**. §6.11 carves
  out Enter only ("any other key cancels"), so this is spec-correct —
  recorded as an observation, not a defect.

## G — Section menu (21 checks, 20 pass, 1 fails — defect #268)

- **G1** `/` opens the menu; the trigger reports `aria-expanded=true`.
- **G2** 8 items: First screen + 6 Sections + Last screen.
- **G3** Focus moves onto the current Section item ("How it works").
  **G4** It carries `aria-current="true"`.
- **G5** ArrowDown moves focus to the next item ("Walking"); the deck
  does not move. **G6** ArrowDown wraps at the last item back to the
  first. **G7** ArrowUp wraps from the first to the last.
  **G8** Home → first item. **G9** End → last item.
- **G10** Digits are swallowed while the menu is open (no jump starts).
- **G11** Enter on "Last screen" jumps to screen 26 and closes the
  menu. **G12** Enter on a Section item jumps to that Section's first
  screen (screen 4, "Bullets become panels") and closes the menu.
- **G13** Escape closes the menu and returns focus to the step-count
  button.
- **G14** While the menu is open the bar never auto-hides
  (3.2 s wait, `idle=false`).
- **G15 Tab past the last menu item — FAIL (#268).** Tabs walk
  Walking → Customize → Examples → Themes → Last screen → Previous,
  and the menu **stays open** (`menuOpen=true`) with focus on a control
  outside it. Spec §6.6 says focus landing outside the menu closes it.
- **G16** Tabbing on around the cycle re-enters the deck and the menu
  closes then (focus returns to the trigger) — the close happens on
  re-entry, one Tab-cycle late.
- **G17/G18** `?` / `o` while the menu is open are swallowed (menu
  stays open, help/grid stay closed) — §6.1 scoping, correct.
- **G19** After closing the menu, `?` opens the help (from the region).
- **G20** Enter on the focused step-count button opens the menu.
- **G21** `/` while the menu is already open keeps it open.

## H — Overview grid (18 checks, 17 pass, 1 fails — defect #268)

- **H1** `o` opens the grid: 26 tiles.
- **H2** Focus moves onto the current screen's tile (tile 4,
  "Bullets become panels").
- **H3** Roving tabindex: exactly one tile at `0`, the rest `−1`.
- **H4a/H4** Home → tile 1; ArrowRight moves the selection (1 → 2);
  the deck does not move. (ArrowRight on the *last* tile has no
  candidate per §6.10 — Left/Right stay inside the visual row — so the
  check Homes first.)
- **H5** ArrowDown moves one visual row (2 → 9). **H6** Home → tile 1.
  **H7** End → tile 26. **H8** PageUp moves one visible page.
- **H9** Enter on a tile jumps to that screen's first step (8/85 →
  1/85) and closes the grid.
- **H10** `o` again toggles the grid closed.
- **H11** Escape closes the grid and returns focus to the screen region.
- **H12 Tab out of the grid — FAIL (#268).** Tab exhausts the deck's
  tab stops, focus falls to `<body>`, and the grid **stays open**
  (`overviewOpen=true`). Spec §6.10: "Tab leaves the grid, and the grid
  closes as focus lands outside it."
- **H12b** Shift+Tab back in lands on a tile *inside* the grid — it does
  not close there either.
- **H12c** Escape after a Tab-out closes the grid and returns focus to
  the region — the grid's only keyboard recovery.
- **H13/H14** `B` and digits on a focused tile are swallowed (grid stays
  open, no blank, no jump) — §6.1 scoping, correct. Tested on a tile
  after a Shift+Tab re-entry, the state a keyboard user is actually in.
- **H15** Space on a tile jumps like Enter (to screen 1, step 1/85).

## I — Shortcut help (10 checks, 9 pass, 1 fails — defect #268)

- **I1** `?` opens the help. **I2** It lists all 15 shortcut rows.
- **I3** Arrows do not walk the deck while help is open.
- **I4** `?` again closes the help. **I5** Escape closes the help.
- **I6** `B` while help is open closes the help **and** blanks the
  screen black (focus is on the help div itself, `tabindex=-1`, not an
  interactive target, so `B` fires). **I7** Escape then un-blanks.
- **I8** Digits are swallowed while help is open.
- **I9 Tab out of the help — FAIL (#268).** Tab falls to `<body>` and
  the help **stays open** (`helpOpen=true`).
- **I10** The next Tab re-enters the deck at the region and the help
  closes then — one Tab late.

## J — Blank screen (11 checks, all pass)

- **J1** `B` blanks black (state unchanged, step 1/85).
  **J2** `B` again dismisses. **J3** `W` blanks white.
  **J4** `B` while white switches to black (not dismiss).
  **J5** `W` while black switches to white.
- **J6** Escape un-blanks and does nothing else.
- **J7** ArrowRight while blanked un-blanks *only* (no step change).
  **J8** A second ArrowRight then walks one step.
- **J9** Tab while blanked un-blanks and moves focus normally
  (to Previous).
- **J10** While blanked, `/` `o` `?` `+` `P` and digits are all
  swallowed (blank stays, no overlay opens, no jump).
- **J11** `B` while the menu is open is swallowed (menu stays open, no
  blank) — the menu owns the keys while open.

## K — Pause / auto-advance (1 check on the demo deck + a probe deck)

- **K1** `P` on the demo deck is a no-op: the deck configures no
  auto-advance, so the Pause button is hidden and `P` does nothing
  (step 2/85, `pauseHidden=true`).
- **Probe deck** (temporary `auto-advance: 2` deck, 3 steps, deleted
  after the run): auto-advance fires after the 2 s delay (1/3 → 2/3);
  `P` pauses (countdown stops, `paused=true`, button label flips to
  "Resume auto-advance", step holds for 2.6 s); `P` again resumes
  (step advances 2/3 → 3/3); the Pause button click pauses mid-deck
  (same flip, step holds) and the Resume click resumes (step advances).
  First attempt tested the button on the *last* step, where no countdown
  runs — inconclusive; re-run mid-deck, all pass.

## L — Links screen (7 checks, 6 pass, 1 fails — defect #270)

Screen 16, "Links in the text" (3 panels, first step 55/85):

- **L1** Jump lands on screen 16.
- **L2** Step 1 shows 3 panels; only the revealed panel's link is
  tabbable. All three links exist in the DOM with `tabIndex` 0, but the
  two in unrevealed panels are `visible: false` and are not tab stops.
- **L3** Tab 1 lands on the first panel link ("Walkdown on GitHub").
- **L4** The focused link shows a visible ring — but it is the
  **UA-default 1px outline**, not the accent ring (see L5).
- **L5 The panel link gets the 2px accent ring like the controls do —
  FAIL (#270).** Computed outline `auto 1px rgb(16, 16, 16)`.
- **L6** Tab 2 leaves the revealed link for Previous — the unrevealed
  links are not tab stops.
- **L7** After advancing a step, Tab reaches the next revealed panel
  link ("the Walkdown spec").

## M — Focus survival across re-renders (2 checks, all pass)

- **M1** Focus survives a re-render: the same panel link ("Walkdown on
  GitHub") keeps focus after Next.
- **M2** The step advanced while focus survived (55/85 → 56/85).

## N — Video screen (6 checks, all pass)

Screen 18, "A video, right here" (2 panels, first step 61/85):

- **N1** Jump lands on screen 18, step 61/85.
- **N2** Tab order at step 1: region → YouTube iframe → code block
  → Previous. The tabbable dump lists only
  `[region, iframe, Prev, progress, Next]` — the code block (`<pre>`)
  appears as a Tab stop anyway. Resolved, not a defect: the visible
  `<pre>` has `overflow-x: auto` with `scrollWidth` 1218 >
  `clientWidth` 566 (the long marker line overflows), so Chromium
  includes it in sequential Tab navigation as a scroll container,
  despite `tabIndex` −1 and no `tabindex` attribute. Keyboard users
  can scroll the code block once it is focused.
- **N3** Step 2 reveals the local video panel (step 62/85,
  `readyState` 4).
- **N4** Tab reaches the local `<video>` element (controls focusable).
- **N5** Space on the focused video toggles play/pause
  (`paused` true → false) and does **not** advance the deck.
- **N6** Space again toggles it back (`paused=true`).

## O — End of deck (3 checks, all pass)

- **O1** End reaches the last step (85/85); the Start-over note is
  visible.
- **O2** Tab from the region walks the screen-26 panel links, then the
  Start-over button ("Preview terracotta" → "Start over").
- **O3** Enter on Start over returns to the first step (1/85).

## Defects

Three defects, one issue each. Nothing was fixed in this issue, per the
brief.

### 1. Tab out of an open overlay does not close it — #268

Checks G15 (menu), H12 (overview), I9 (help). Spec §6.6 / §6.10 /
§6.12 say the overlay closes as focus lands outside it; in the real
browser it does not.

**Root cause (probed, not guessed):** the close relies on the
document-level `focusin` listener (`_onDocumentFocusIn` in
`packages/renderer/src/element.ts` → each overlay's `handleFocusIn`).
In Chromium 141 that event does not fire for focus moves *inside* the
deck's shadow DOM — only when focus *enters* the shadow tree from
outside. Focus falling to `<body>` fires no `focusin` at all. So the
"focus landed outside" signal never arrives on the exit Tab; it arrives
on the re-entry Tab.

**Recovery table (verified):**

| Overlay | On exit Tab | On re-entry Tab | Keyboard recovery |
| --- | --- | --- | --- |
| Menu | Stays open | Closes when a Tab wraps back to the region (focus returns to the trigger) | Keep Tabbing around the cycle |
| Help | Stays open | Closes on the next Tab (focus on the region) | One more Tab |
| Overview grid | Stays open | **Never closes** — Shift+Tab lands on a tile inside the grid | **Escape only** (after re-entry) |

While focus is on `<body>` no key reaches the deck at all, so Escape
from outside cannot help. Run 2 of this walkthrough recorded the menu
case as a pass because its Tab loop ran long enough to wrap back to the
region — the close it saw was the re-entry close, not an exit close.

### 2. Zooming in shrinks the body text — #269

Check E3. Screen 7: body 17.9px → 17.7px at `+1`, 16.6px at `+4`,
while the title grows 47.7px → 52.4px → 69.8px. Screen 5: body
56.2px → 55.9px → 55.7px while the title grows 53.3px → 58.6px →
78px. Zoom-out works, clamps hold at ±4, returning to zoom 0 restores
the exact base.

Root cause: `computeLayout` multiplies the fitted body size by the
zoom factor, then `_fitMeasuredFont` shrinks it back because the
zoomed title eats the height budget. Spec §2.4 says zoom multiplies
the size after the fit. Minor in magnitude (0.2–1.3px) but systematic
on every screen.

### 3. Panel links and the screen region lack the 2px accent focus ring — #270

Check L5. A focused panel link reads `auto 1px rgb(16, 16, 16)`
(UA default) despite `:focus-visible` matching; a focused control reads
`solid 2px rgb(0, 90, 122)` (accent `#005A7A`). The screen region
focused by keyboard reads the same 1px default. `styles.ts` has
`:focus-visible` rules for controls, menu items, overview tiles, help,
and the end-note button — but none for `.wd-panels a` or `.wd-screen`.
The ring *is* visible (L4 passes), so this is a consistency / minor
a11y defect, worst on dark screens where a 1px dark outline is
near-invisible.

## Things that are correct and worth keeping

- **Scoping (§6.1):** `B`/`W`/`?`/`o`/digits on a focused control are
  swallowed everywhere they were tried (G10/G17/G18, H13/H14, I8, J10,
  J11); arrows navigate even from controls/links (not scoped — C11/C12,
  M1/M2, and the video Space checks confirm the split).
- **Only the revealed panel's link is tabbable** (L2/L6/L7) — unrevealed
  panels' links exist in the DOM but are not stops.
- **Focus survives re-renders** (M1/M2), including across a step advance
  while focused on a panel link.
- **Pending-jump semantics (§6.11):** digits accumulate, Enter confirms,
  Escape cancels, a cancelling key behaves normally (F7), Enter on a
  control keeps the number (F11), Space on a control cancels it (F13).
- **Blank (§6.9):** toggle/switch/Escape/un-blank-only on navigation
  keys/Tab all behave exactly as specified (J1–J11), including `B`
  closing the help and blanking (I6).
- **Auto-advance (§6.8):** fires on schedule, `P` and the Pause/Resume
  button toggle the same latched pause (K probe deck).
- **Video (§3.2):** the iframe and the local `<video>` are both Tab
  stops; Space toggles play/pause without advancing (N4–N6).
