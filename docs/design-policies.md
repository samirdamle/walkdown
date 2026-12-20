# Walkdown — Design Policies

- **Status:** Proposal for review — not normative yet
- **Proposal-token triage (2026-12-06, issue #255):** every Proposal token in §8 now carries a disposition in §8.1. All 23 are deferred to v0.2 per Samir's answer to the Phase 4 plan's Q4 (leave them Proposal; v0.1 does not block on them being settled). The plan's count of 16 Proposal tokens was a miscount — the repo already had 23 Proposal tokens at `42c550f`, before Phase 4; all 23 are triaged here.
- **Date:** 2026-11-25
- **Owner:** Samir Damle
- **Repo:** `samirdamle/walkdown` (public, MIT, default branch `develop`)
- **Tracking:** Issue
  [#9](https://github.com/samirdamle/walkdown/issues/9); builds on
  [docs/spec.md](spec.md) and [docs/product-brief.md](product-brief.md)
- **Normative language:** the key words **MUST**, **MUST NOT**,
  **SHOULD**, **SHOULD NOT**, and **MAY** are to be interpreted as
  in RFC 2119 — but only once this document is approved and folded
  into the spec. Until then, every number below is a proposal unless
  it is marked **[Settled]**.

## 0. How to read this document

This document answers one question: *how big should everything be,
relative to the screen it is on?* It is a policy document, not a
spec and not code. After Samir reviews it, the policies here will be
turned into structured policies that can be implemented in code and
enforced (§8 is written to make that conversion mechanical).

Two labels appear throughout:

- **[Settled]** — a decision Samir has already made, in the brief
  §15 or in the spec. A policy here MUST NOT contradict it. The
  settled numbers are: the 14px type floor (Samir's decision
  2026-11-26, superseding brief §15.6's 12px), `+` / `-`
  zoom, fluid re-layout with no fixed breakpoints as the primary
  mechanism, internal scroll within a screen, the degradation
  ladder, a minimum readable column width of roughly 240–280 CSS
  px, and the styling rules of spec §11 (scoped CSS, external
  stylesheet first, inline CSS block last).
- **[Proposal]** — a number or rule this document proposes. The
  reason for it is stated next to it, and the ones that needed
  Samir's call were collected in §9; he settled all ten on
  2026-11-25 by accepting their recommended defaults.

**Units.** Every size in this document is relative to the deck's
container, not to an assumed device. The formulas are written in
`vw` / `vh` for the common case — a deck filling the screen — but
the renderer MUST use container query units (`cqw` / `cqh`) when
the deck is embedded in a page, a card, or an iframe (spec §7.2
measures the container, not the window). Read `vw` as "1% of the
container width" and `vh` as "1% of the container height" throughout.
Computed values in the tables assume a full-screen deck at the
stated width and height: phone 360 × 640, tablet 768 × 1024,
desktop 1440 × 900.

**One scale, not ad-hoc values.** Nothing in Walkdown is sized in
isolation. Type, spacing, radius, and image caps all come from the
same small set of tokens (§8). If a value is not in §8, it does not
exist in the renderer. An author who wants a different look changes
a token or a class (§7, §11 of the spec) — never a one-off pixel
value.

## 1. Principles

1. **Readability first.** A deck that cannot be read comfortably
   is not a deck, however pretty it is. Every policy below is
   judged against reading first: type never goes below a floor,
   lines never get too long or too short, contrast is never
   sacrificed for style. When readability and density conflict,
   readability wins and the screen scrolls.
2. **Everything relative.** No fixed pixel sizes for layout.
   Sizes are functions of the container (`clamp()` between a
   floor and a ceiling, driven by container width and height),
   so a deck reshapes itself continuously instead of jumping
   between three frozen layouts. Fixed pixels appear only as
   floors and ceilings — the guard rails, never the size itself.
3. **Simplicity.** One type scale, one spacing scale, one radius
   rule, one grid rule. A reader should feel the same hand on
   every screen of every deck. Variety comes from content and
   from the author's classes, not from the renderer inventing
   new sizes per screen.
4. **Elegance is restraint.** On a large screen, things stop
   growing. A line of text does not get longer just because the
   monitor is wider; a card does not get rounder just because
   there is room. Every size in this document has a ceiling,
   and the ceiling is a design decision, not a technical limit.
5. **Degradation is designed.** When space runs out, Walkdown
   gives things up in a fixed order (§6.3), and every rung of
   that ladder still looks intentional. Nothing is ever clipped,
   overlapped, dropped, or pushed off-screen horizontally.

## 2. Type

### 2.1 The fluid type scale

Body text is the reference size. Every other size is defined
relative to it, so the whole scale moves together when the
container or the panel count changes.

| Role | Formula (preferred) | Min | Max |
| ---- | ------------------- | --- | --- |
| Screen title | `clamp(24px, 3.2vw + 10px, 120px)` × title factor | 24px | 120px |
| Panel body | content-fit: largest size that fits the screen's total content (§2.2), less the bottom-controls reserve | 14px **[Settled]** | 80px **[Settled]** |
| Panel heading (h1–h6) | `1.5 / 1.25 / 1.125 / 1 / 0.875 / 0.75 × panel size` — explicit, never the browser's default (issue #178) | — | — |
| Panel code | `0.85 × fitted body size` | 14px | — (inherits the body's 80px ceiling) |
| Caption / small text | `14px` (fixed — the floor raise makes its min and max coincide, so the old `0.85vw + 7px` preferred term can never apply) | 14px | 14px |

Why these shapes: the preferred term grows with the container
(`vw`), so type grows as the screen grows; the floor stops it
getting unreadably small on a phone; the ceiling stops it getting
absurdly large on a wide monitor. A linear `vw` term (rather than
a stepped breakpoint scale) is what makes the growth feel
continuous — the reader never sees type jump.

**Panel headings are explicit sizes (issue #178).** Before this
the stylesheet set no size for headings in panels, so an h2
fell back to the browser's default 1.5em — a size the fit
never knew about — and the hero's "Walkdown" clipped on a
phone at a 46.2px body fit. The scale above is deliberate:
h2 at 1.25em, not the 1.5em default — at 1.5 the hero's body
collapsed to 35.5px on a phone to fit the heading word, while
1.25 keeps it at 42.6px for the same absolute heading size
(the word's width fixes the heading's size; the ratio only
trades body against heading). Headings render bold, so the
fit bounds heading words at a 0.65em bold advance (measured:
Inter Bold 0.620, Open Sans Bold 0.607 em/char), not the 0.5em
body average — see §2.2. The factors live in the core as
`HEADING_FONT_FACTORS` and in the stylesheet in em, pinned to
agree by a test.

**The 14px floor [Settled].** No text anywhere renders below
14px — that is the settled absolute floor (Samir's decision
2026-11-26, superseding brief §15.6's 12px; spec §7.3). The
table's minima coincide with the floor now: code's old 13px
minimum is gone, because a 13px token would be a lie under a
14px absolute floor, and small text is a fixed 14px. Body
text may reach the 14px floor when the content is dense — the
fit only goes there when nothing bigger fits, and a dense
screen then scrolls at 14px rather than shrinking further.
A policy floor may be stricter than the settled floor,
never looser.

**Panel-count factor [Proposal].** A screen with more panels has
less room per panel, so its type is smaller. For the title the
layout engine (spec §7.2) still scales the preferred term and
the ceiling by the title factor, never the floor. For the body
the count factor is subsumed by the content-fit (§2.2): more
panels means more content to fit, so the fit shrinks the type
by itself, and the old `1.25vw + 7px` body formula is gone —
a sparse screen now grows to the 80px ceiling on wide screens,
and only a dense screen shrinks.

| Panels | Count factor | Title factor |
| ------ | ------------ | ------------ |
| 1 | 1.00 | 1.00 |
| 2–3 | 0.92 | 0.95 |
| 4–6 | 0.84 | 0.88 |
| 7–8 | 0.78 | 0.85 |

Why the title shrinks less than the body: the title is one line
(or two) at the top of the screen, shared by all panels. Shrinking
it as fast as body text would make the screen feel empty at the
top and cramped at the bottom. The title factor is gentler for
exactly that reason.

When even the floor does not fit — which happens for dense
screens on narrow containers — the floor wins and the screen
scrolls sooner. That is correct behaviour, not a bug:
the engine degrades to scroll rather than shrinking type below
the floor (spec §7.3).

### 2.2 Computed values — judge these by eye

Computed from the formulas above at the three widths the spec
tests at (360 / 768 / 1440 px) — except panel body, which is
content-fit, not a viewport formula. If a number in this table
looks wrong, the formula is wrong — say so in review.

**Screen title** (px):

| Panels | 360 px | 768 px | 1440 px |
| ------ | ------ | ------ | ------- |
| 1 | 24 | 34.6 | 56.1 |
| 2–3 | 24 | 32.9 | 53.3 |
| 4–6 | 24 | 30.4 | 49.4 |
| 7–8 | 24 | 29.4 | 47.7 |

**Panel body** (px) — content-fit **[Settled 2026-11-30]**. The engine
chooses the largest size, 14px floor to 80px ceiling, whose
estimated screen height fits the container (line-height 1.55,
average glyph 0.5em wide — 0.6em for a monospace-body theme
(none currently: Merriweather/Inter in every theme, issue
#397; the mechanism remains for a future monospace theme) —
column count
from the panel total). The fit applies no line-length cap:
characters-per-line is whatever the content width inside
the panel padding holds at the fitted size — the 60ch in
the token table (§2.3) is the line-length ideal the
layout-engine check measures against, not a fit input. (An
earlier draft of this paragraph said "60ch line-length
cap"; no such cap ever existed in code — corrected in
issue #211.) The floor and ceiling are the sizes at
the 16px default root: both scale with the user's root font
size, factor (rootPx / 16), never below 1 (spec §7.3), so the
14→80 range keeps its 5.71× ratio at any root. The renderer
then measures the real overflow and shrinks further if the
estimate was optimistic. Vertical overflow shrinks only
while the estimate says the size should fit (issue #269):
at zoom > 0 the rendered content is taller than the fit
promised by construction, so shrinking for that would undo
the zoom — the screen degrades to internal scroll instead.
Horizontal overflow — a word past its card's edge — always
shrinks, because it cannot scroll away.
The estimate is honest about the rendered size (issue #143):
characters-per-line counts the content width inside the panel
padding, not the full column width; a hero screen's panel is
estimated at its rendered 1.15× size against the 720px hero
box; and the longest unbreakable word on the screen caps the
fit, so a single long word cannot clip — a fit that ignored
any of the three returned the 80px ceiling for the first
screen on a phone and clipped it. The estimate is honest
about the font too (issue #226): the average advance is the
theme's — 0.6em for a monospace-body theme, 0.5em otherwise —
so a monospace deck counts fewer characters per line at the
same size and fits smaller (a terracotta deck fitted at 0.5em
would count ~20% more characters per line than exist and pick
a size that clips, leaving the measurement pass to shrink it
back). The longest-word bound follows the same advance; the
heading bound does not need to — headings render bold at the
0.65em advance, which already covers a 0.6em monospace word.
The longest HEADING word
caps it too, at the bold advance (issue #178): a heading
renders bold at its level's explicit size (h2 1.25em), so its
word is wider per character than body text — the hero's
"Walkdown" (8 chars at h2) binds at 42.6px on a 390px phone,
where the body word alone ("presentation", 12 chars) would
allow 46.2px. At 42.6px the h2 renders at 61.2px and the word
is 303.7px in Inter Bold (297.5px in Open Sans Bold) inside
the 318.8px content width. At 768×800 the hero fits at 78.8px
and at 1440×900 at the 80px ceiling — the heading binds only
on the phone, where the line is shortest.
The fit runs on the TOTAL content of all panels on the screen
and is fixed for the screen — revealing another panel never
changes the type size; the grid, and every visible panel's
position in it, stays put. The fit also reserves the bottom
controls' height plus a small clearance from the available
height, so panels never sit underneath the controls; the table
below is the core fit before that reserve, so where content is
near the boundary the rendered size is a touch smaller.
Examples, 120 characters per panel:

| Panels | 360 px | 768 px | 1440 px |
| ------ | ------ | ------ | ------- |
| 1 | 37.1 | 56.6 | 56.2 |
| 2–3 | 24.2 | 32.5 | 47 |
| 4–6 | 14.5 | 16.1 | 29.7 |
| 7–8 | 14 | 14 | 22.8 |

The 768 px column is a portrait fit (768×800): since issue
#200 it is a ONE-column layout, so its numbers are the
single-column fit, not the two-column fit of the earlier
table. Sparse screens fit larger in one wide column than in
two narrow ones — 3 panels at 32.5px instead of 29.2px —
because three lines per panel in one column need less height
than six lines per panel in two. Dense screens trade the
other way: six full-width rows are height-bound, so 6 panels
fit at 16.1px instead of 21.4px and 7–8 panels at the 14px
floor. The trade is the point: on a portrait tablet the line
is ~650px wide, and a 14px floor on a dense screen is the
same floor a phone screen reaches — the fit stops rather
than shrinking text that is already unreadable. A
768-wide LANDSCAPE container still gets two columns.

And by amount of content, at 1440×900: one panel of 30
characters → 80px (the ceiling); four panels of 200 characters
each → 23.6px; eight panels of 900 characters at 360×640 →
14px, scrolling. Read the 360 px column as the fit doing its
job: on a phone the fit is height-bound — one panel of 120
characters reaches 37.1px, not the ceiling — and only a dense
screen reaches the floor; a sparse phone screen has no reason
to sit at 14px when 37.1px fits.

**Stack pile** (issue #146): a stack screen fits its LONGEST
panel alone — the pile shows one card at a time, so the fit
sizes the type for the longest panel in one full-width
column, and the pile stretches to fill the available height
above the bottom nav bar. Three 120-char panels in a pile
fit at 42.6 / 65.1 / 80 (360×800 / 768×800 / 1440×900,
before the reserve) — larger than the hero 1-panel row above
(37.1 / 56.6 / 56.2), because there is no 1.15× rendered size
and no 720px box, and far larger than the grid fit for the
same content (24.2 / 32.5 / 47.4). The demo's stack screen
(longest panel 98 chars) fits at 49px at 390×844 and 80px at
1440×900 with the bottom reserve counted, where the grid fit
gave 27.3px and 49px. (49px, not the 50.3px before the scaling
audit: the title gap and screen padding now scale past 1200px,
issue #213.)

**Panel code** (px) — 0.85 × the body size above, floored at 14px: 1 panel → 31.5 / 48.1 / 47.8; 2–3 panels → 20.6 / 27.6 / 39.9; 4–6 → 14 / 14 / 25.2; 7–8 → 14 / 14 / 19.4 (360 / 768 / 1440 px).
**Caption / small text** (px): 14 at every width — the floor
raise makes its min and max coincide, so small text is a
fixed 14px.

### 2.3 Line-height, line length, letter-spacing

- **Line-height [Proposal].** Body 1.55, code 1.5, captions 1.4,
  screen title 1.1. Why: body text needs air between lines or a
  dense panel becomes a grey block — 1.55 is the middle of the
  range readers find comfortable (1.5–1.6) and it scales with
  the font size, so it needs no separate clamp. Titles are short
  and large, so 1.1 keeps a two-line title compact; any looser
  and a title starts to look like two separate thoughts.
- **Line length [Settled 2026-11-25; re-scoped 2026-12-04, issue #211].**
  A hero or single-column screen: 45–75 characters per line,
  ideal 60 — a design note for authors at reading size, NOT
  enforced on the fitted result. The fit sizes type from the
  total text (§2.2), so line length is its output: on the
  demo deck (`examples/walkdown-itself.md`, measured with the
  fit's own estimator) the hero holds 13–14ch at every
  reference width, the stack 13–43ch, a phone at most 41ch
  on any screen, and two dense screens reach 93ch at 768px.
  None of those is a violation — a single column cannot hold
  the range without a width cap or a font-size change, and
  both were ruled out by the settled full-width decision
  (2026-11-30). A multi-column panel: at least 30 characters
  per line at the 14px floor — this half IS enforced, by the
  minimum column width (§4) and pinned by the layout-engine
  check (spec §7.2 rule 9): a 260px column holds 30ch at the
  floor while the panel padding is ≤25px, i.e. up to 850px
  wide; above that the fluid padding erodes it (29ch at
  905px, 28 at 1200px, 26 at 1440px, 23 at 1920px). On the
  demo deck every multi-column column clears 30ch at the
  floor (narrowest 50ch at 1440px, 69ch at 1920px). Why the
  numbers: below ~30 characters, words break awkwardly and
  the eye jumps lines too often; above ~75, the eye loses
  its place coming back to the start of the next line.
  Accepted 2026-12-05 (issue #221; Samir: "go with your
  expert recommendation"): the erosion above 850px is the
  design. The width-aware alternative was rejected: it
  would drop columns on wide screens, and it makes the
  minimum a function of the fitted font size, which is
  itself fitted from content width, which depends on
  column count — a feedback loop in the layout engine, to
  preserve a number only ever exact at the 14px floor.
  The 30ch floor guards readability where it matters —
  narrow screens, where it holds; on wide screens the
  panels are physically large with big type, so 23–29ch
  lines still read fine.
- **Letter-spacing [Proposal].** Body and captions: `0` — normal
  spacing reads best at text sizes. Screen titles above 32px:
  `-0.015em` — large type looks looser than it is, and a hair
  of tightening keeps a big title feeling like one unit. Never
  positive letter-spacing on body text: it is a styling trick
  that costs readability.

### 2.4 Zoom — how `+` / `-` interact with the clamps

Zoom is a reader control, not an author setting **[Settled]**
(spec §7.3). It multiplies the *computed* size — the number
that comes out of the clamp — by a zoom factor, after the clamp
has been applied:

- One step is ×1.1 (multiplicative) **[Settled 2026-11-25]** — the spec
  says "each step ~10%", and multiplicative steps feel even:
  four steps in is ×1.46, four steps out is ×0.68, and every
  step feels the same size to the reader. Additive 10% steps
  would feel smaller as you zoom in.
- Bounded at ±4 steps from default **[Settled]** (spec §7.3:
  "at least ±4 steps"). Zoom persists across screens within a
  session.
- The zoomed size is clamped below by the absolute 14px floor
  — zooming out can never take any text below 14px — and has
  no upper clamp except the layout itself: zooming in re-runs
  layout and may push a screen into internal scroll. That is
  correct behaviour, not a bug (§6.3).
- Zoom is a multiplier on the base size, so it scales title,
  body, code, and captions together. The scale keeps its
  proportions at every zoom level; nothing is left behind.
## 3. Spacing

### 3.1 One spacing scale

All spacing comes from one base unit, so gaps and padding grow
and shrink together and the deck never has one tight corner and
one loose one.

**Base spacing unit [Proposal]:**
`--wd-space: clamp(8px, 1vw + 4px, 44px)` — 8px at 360 px,
12px at 768 px, 18.4px at 1440 px. Why this shape: spacing should
grow with the screen, but slower than type — a phone needs
nearly as much breathing room as a desktop in absolute terms,
because the reader's thumb and eye are the same size. The unit
grows by ~2.3× across the tested range while type grows by ~1.4×;
that difference is deliberate. The 44px cap binds only above
4000px wide (issue #213, the scaling audit): the old 16px cap
bound at 1200px and froze the whole spacing system on every
desktop wider than that.

**Token scale [Proposal]** — multiples of the base unit:

| Token | Multiple | Used for |
| ----- | -------- | -------- |
| `--wd-space-xs` | 0.5× | Nested-list indent gaps, caption margins |
| `--wd-space-sm` | 0.75× | Gaps inside a panel, between a caption and its image |
| `--wd-space-md` | 1× | The base unit itself |
| `--wd-space-lg` | 1.5× | Panel gaps in sparse layouts |
| `--wd-space-xl` | 2× | Title-to-panel gap on wide screens |
| `--wd-space-2xl` | 3× | Hero breathing room |

If a spacing value is not a token multiple, it does not belong
in the renderer. Authors who want different spacing change the
unit (via a class or a theme variable), not individual gaps.

### 3.2 Screen padding, gaps, and panel padding

| What | Formula | Min | 360 px | 768 px | 1440 px | Max |
| ---- | ------- | --- | ------ | ------ | ------- | --- |
| Screen padding, inline (left/right) | `clamp(16px, 4vw + 4px, 164px)` | 16px | 18px | 35px | 62px | 164px |
| Screen padding, block (top/bottom) | `clamp(16px, 3vh + 8px, 75px)` | 16px | 27px | 39px | 35px | 75px |
| Gap between panels | `clamp(12px, 2vw + 4px, 84px)` | 12px | 12px | 19px | 33px | 84px |
| Gap, title to panels | `clamp(16px, 2.5vw + 6px, 106px)` | 16px | 16px | 25px | 42px | 106px |
| Padding inside a panel | `clamp(16px, 2vw + 8px, 88px)` | 16px | 16px | 23px | 37px | 88px |

Block padding is computed at the assumed heights of §0
(640 / 1024 / 900 px) — it is driven by height, so a short
landscape screen gets less top and bottom padding than a tall
portrait one. That is the point: padding follows the dimension
it protects.

Why these numbers: screen padding is the largest spacing in the
system, because it is the frame around the whole screen — it
must read as a frame, not as an accident, so it starts at 16px
even on a phone and grows to 164px, then stops — the old 48px
cap bound at 1100px wide (inline) and 1333px tall (block), so
the frame stopped growing on every desktop (issue #213, the
scaling audit). Panel gaps are
smaller than screen padding at every width, so panels read as
belonging to the screen rather than floating in it. Inside-panel
padding is generous (16–88px) because a card's job is to give
one idea room — a cramped card reads as a list item that got
lost, not as a card.

**Safe areas [Proposal].** Screen padding MUST include the
device safe areas: effective padding on each edge is
`max(policy padding, env(safe-area-inset-*))`. A phone with a
notch or a home indicator never has content tucked under it,
and the rule costs nothing on devices without safe areas.

**Order of giving way.** When space gets tight, spacing gives
way before type does **[Settled]** (brief §7.1: "Gutters shrink
before type does; type shrinks before layout degrades"). The
gaps above shrink to their minimums first; only then does type
shrink toward its floor; only then does the layout degrade
(§6.3). Spacing is the shock absorber of the whole system.

## 4. Cards / panels

### 4.1 Proportions

- **Minimum column width [Proposal]: 260px.** A text panel
  narrower than this cannot hold 30 characters per line (§2.3)
  at the 14px body floor, while the panel padding is ≤25px
  (width ≤850px; above that the fluid padding erodes it —
  26ch at 1440px, 23ch at 1920px — see §2.3, issue #211), so
  the engine drops a column instead of narrowing one. The spec's settled range is roughly
  240–280px (§7.2); 260px is the policy value inside it, and
  240px is the absolute floor — a column is never built below
  240px. The minimum is measured on the width the columns
  actually occupy — the content width minus the gaps between
  columns, divided by the count — not on the full container
  width (issue #200): padding and gaps come off first, so a
  count that would leave panels below the minimum is never
  chosen. At 820px this moves the 2→3 column threshold from
  780px to 905px. Short-label panels (a word or two) may use narrower
  columns, down to 160px, because they have no line-length
  problem to solve.
- **Maximum content width [Removed 2026-11-30 — supersedes the Settled 2026-11-25 value of 1200px]: none.** The screen's content area fills the container width minus screen padding (§3.2); on a very wide screen the columns and panels grow with it, bounded by the 3-column cap and the type ceilings. Why: Walkdown is for presentation mode — a projected deck should occupy the full width of the display, not a centred column.
- **Maximum columns [Settled 2026-11-25]: 3 by default.** Eight panels lay
  out as 3 + 3 + 2, never 4 + 4 — unless the author asks for
  more: an author's `columns:` (issue #154) may raise the cap
  to 4, and then four columns engage only where the width
  allows them: the minimum is measured on the actual column
  width, so four columns need content width of at least
  1040px plus three gaps — about 1130px at desktop gaps,
  ~1220px of container width (issue #200). Why 3 is the default: four columns at the
  minimum width need over 1100px of content width, which
  leaves almost no width where four columns are both possible
  and readable; three columns cover the spec's reference
  arrangements (spec §7.2) and keep every panel wide enough
  to read. *Superseded 2026-12-01: the "four columns is a
  question for v0.2" line above is answered — 4 is allowed as
  an author-specified maximum, the default stays 3. The cap
  governs only this engine grid: authored `::::` regions
  (spec §2.9, §4.6 below) are exempt.*
- **Portrait single column [Proposal, issue #200]:** when the
  container is portrait (height > width) and its width is at
  most 1024px (`--wd-portrait-single-col-max-width`), the
  layout uses one column. Why: on a portrait tablet two or
  three columns are each too narrow to read — at 820px three
  columns are ~233px wide, 2–3 words per line — while one
  column is ~746px wide with ~700px of text. The threshold
  is the widest iPad in portrait (12.9-inch iPad Pro,
  1024×1366), so it covers every iPad; above it, portrait
  screens fall back to the width rule. The cap composes with
  the author's `columns:` — the effective maximum is the
  smaller of the two — and a portrait container wider than
  1024px is a follow-up, not this rule.
- **Panel height: content-driven, never fixed.** Panels in a
  row share a row height (the tallest panel in the row sets
  it — settled, brief §7.1), and panel content is vertically
  centred when there is spare height, top-aligned when the
  screen scrolls (spec §7.4). There is no minimum panel height
  for ordinary panels: a one-line panel is allowed to be short,
  because forcing it tall would spread its one line thin and
  look empty. The exception is the hero (§4.3).
- **Panel padding [Proposal, issue #138]:** §3.2 — 16px at 360 px,
  23px at 768 px, 37px at 1440 px, 46px at 1920 px, 85px at
  3840 px. Padding grows with the screen so a large card does
  not feel like a small card scaled up. Why this shape: the vw
  term (`2vw + 8px`) is unchanged — it already encoded the
  lived-in proportion (at desktop widths padding ran ~0.6× the
  body size); the disease was the 32px ceiling, which stopped
  scaling while the type kept growing to 80px. The ceiling
  (88px) still matters: without it, a very wide card's padding
  would keep growing until the card was mostly margin; 88px
  binds only above 4000px wide, so the padding grows freely
  through 4K, like the radius. The same cure for the panel
  gap (`clamp(12px, 2vw + 4px, 84px)` — 12px at 360 px,
  19px at 768 px, 33px at 1440 px, 42px at 1920 px, 81px at
  3840 px, binding at 4000px): the gap is the space between
  cards, so it tracks the same window and binds at the same
  4000px point. Both stay Proposal — Samir has not settled
  these numbers; he judges them by eye on the live demo.
  The fit pays for the room: wider padding and gap narrow the
  text columns, so at 1440px the fitted body sizes drop a
  little (57 → 56.2, 48.7 → 47.4, 31.3 → 30, 24.3 → 23.5 for
  the §2.2 rows) — and a little more after the scaling audit
  (#213), which lets the title gap (36 → 42px) and the screen
  padding (48 → 61.6px) scale past 1200px too (56.2,
  47, 29.7, 22.8) — and at 1920px more on dense screens
  (34.8 → 28.6 for eight panels); a phone is unchanged.
- **Corner radius [Settled 2026-11-30]:**
  `clamp(8px, 1.5vw + 3px, 64px)` — 8px at 360 px, 15px at
  768 px, 25px at 1440 px, 32px at 1920 px, 61px at 3840 px.
  Why this shape: radius tracks the window, so a card on a
  projector reads as rounded next to 80px body type instead
  of square — the old 18px ceiling stopped scaling while
  everything else grew. The ceiling (64px) still matters:
  without it, a very wide card's corners would keep growing
  until the card looked like a pill; 64px binds only above
  ~4067px wide. Radius is a function of the container, not
  of the card's own size — a small card and a large card on
  the same screen share one radius, which is what makes them
  read as a set.
- **Border and shadow [Proposal].** A panel has a subtle border
  (`1px`, low-contrast against the panel background) and a soft
  shadow (blur `clamp(8px, 1vw + 4px, 44px)` — token
  `--wd-shadow-blur`, offset 0, low opacity). One border, one
  shadow, everywhere — no per-kind chrome. The blur was a
  hardcoded literal in the stylesheet until the scaling audit
  (#213) tokenized it and raised the cap from 16px (which
  bound at 1200px) to 44px (which binds at 4000px); the min
  and preferred are unchanged, so the shadow is identical
  below 1200px. The panel's *kind* (§4.4) changes its content
  treatment, not its frame, so the deck reads as one family.

### 4.2 Grid behaviour — 1–8 panels per screen

Columns are chosen by the minimum-width rule, not by fixed
breakpoints **[Settled]** (spec §7.2): the engine takes the
largest column count such that every column's rendered width
— the content width minus the gaps between columns, divided
by the count — is at least 260px wide, capped by the panel
count and by the maximum columns —
3 by default, or the author's `columns:` (issue #154, 1–4).
On a portrait tablet (height > width, width ≤ 1024px) the
count is 1, whatever the width rule would allow (§4.1,
issue #200).
The table below is the *expected outcome* of that rule at the
three tested widths, at the default cap of 3 — it is what the
rule produces, not a separate rule. An author's `columns:`
changes which row of this table a screen uses (fewer columns
mean more rows and smaller type); the table itself is the
default. If the rule and the table ever disagree, the
rule wins.

| Panels | 360 px | 768 px | 1440 px |
| ------ | ------ | ------ | ------- |
| 1 | 1 | 1 | 1 |
| 2 | 1 | 1 | 2 |
| 3 | 1 | 1 | 3 |
| 4 | 1 | 1 | 3 |
| 5 | 1 | 1 | 3 |
| 6 | 1 | 1 | 3 |
| 7 | 1 | 1 | 3 |
| 8 | 1 | 1 | 3 |

The 768 px column is a portrait fit (768×800, issue #200);
a 768-wide LANDSCAPE container still gets 2 columns.

Rows follow from columns: 6 panels at 3 columns is 3 × 2, at
2 columns is 2 × 3, at 1 column is 1 × 6 (spec §7.2). A row
that ends up short (8 panels at 3 columns is 3 + 3 + 2) is
left-aligned, never stretched to fill the row — stretching
would make the last two panels wider than their siblings for
no reason, and the reader would notice before they knew why.

### 4.3 Hero — the single-panel screen

A screen with one panel is a hero **[Settled]** (spec §7.4):
larger type, centred, more breathing room. The policies:

- The panel's max-width is `min(720px, 100%)` **[Settled 2026-11-25]**.
  Why 720px: at the 80px body ceiling it holds about 18
  characters per line — a hero's short lines stay short — and at
  the 120px title ceiling it holds a short title without
  wrapping into a tower. Wider than that, a hero stops feeling
  like a title card and starts feeling like a lost paragraph.
- Minimum height `clamp(240px, 45vh, 520px)` **[Settled 2026-11-25]** —
  288px at 640px height, 405px at 900px, 461px at 1024px. Why:
  a hero needs presence, and presence is vertical room; but
  the cap stops a hero on a tall monitor becoming a void with
  one line in the middle of it.
- Type uses the 1-panel row of §2.2 (the largest sizes), and
  the title-to-panel gap runs at its full formula value (106px
  at 4000px and above) — a hero is allowed the most air in
  the system.

### 4.4 Panel kinds

A panel's kind (spec §2.5) is a hint to the layout engine, not
a separate layout mode. The kind changes content treatment:

- **Text:** the default. Body type, line-height, and padding
  from §2–§3.
- **Image:** the image fills the panel's media area (§5); any
  text in the panel becomes a caption under it. A screen-level
  image is direct (issue #361): no card chrome, uncropped,
  full content width, title as caption — see §5.
- **Code:** monospace type (§2.1), own internal scroll if the
  code is long — a code block's max-height is 40vh
  **[Proposal]**, after which it scrolls inside the panel
  rather than growing the panel. Code never breaks the panel
  **[Settled]** (spec §7.4) and never wraps mid-token if the
  renderer can avoid it: horizontal scroll inside the code
  block is acceptable, horizontal scroll of the screen is not.
- **Quote:** text treatment, with a left border (4px, accent)
  and slightly larger type (body × 1.1) **[Proposal]** — a quote
  should read as a voice, not as another paragraph.
- **Table:** the table is the panel width — columns share the
  available width and cells wrap, never nowrap, at body type
  (spec §7.4, issues #338, #355). The `.wd-table` wrapper scrolls
  horizontally only when the table's minimum content genuinely
  cannot fit the panel. A hero panel holding a table spans the
  whole content width, not the 720px hero cap. Header row bold
  with a 2px bottom border, caption carrying the screen title.
  The panel's height is the table's content height: no internal
  vertical scroll; a table taller than the screen makes the
  screen scroll vertically, as for any other content.

### 4.5 Overflow — what happens when content does not fit

In order, and never skipped:

1. Gaps shrink to their minimums (§3.2).
2. Columns drop (§4.2).
3. Type shrinks to its floor (§2.1).
4. The screen scrolls internally (§6.3, spec §7.4).

What never happens: text is never clipped, panels never
overlap, a panel is never dropped, and the screen never shows
a horizontal scrollbar. If a rung cannot be met, go one rung
down (spec §7.5). A panel whose content is taller than the
screen is not an error — it is a scrolling screen, and the
scroll affordance (§6.2) must say so.

### 4.6 Authored columns — the `::::` layout region

Spec §2.9 lets an author write columns directly (`:::: 2:1`,
`:::` between columns; locked standard, epic #371). The
policies that govern them are the settled ones, applied to
authored shares instead of an engine-chosen count:

- **Minimum column width [Settled range, §4.1]: 260px, measured
  on the width the columns actually occupy** — content width
  minus the gaps between columns, split by shares. Authored
  columns hold only while *every* column clears the minimum;
  a 2:1 region therefore needs roughly 780px of content width
  plus gaps before the narrow column is readable. Below that,
  the region stacks (below) rather than narrowing a column
  under the minimum — the author's ratio never buys an
  unreadable column.
- **Stacking breakpoint [Settled]: the same two triggers as
  the engine grid** — any column under the 260px minimum, or
  a portrait container at most 1024px wide (§4.1). Stacked,
  columns become ordinary panels in document order, ratios
  are ignored, and the screen scrolls internally (§4.5).
  There is no intermediate "fewer authored columns" rung:
  authored layout is whole or stacked, so what the author
  wrote is what the reader gets, or its reading order.
- **Gaps: the panel gap (§3.2), everywhere.** The gap between
  authored columns, between rows in a column, and between a
  region and the full-width panels around it is the one
  panel-gap token — no separate column gutter, so authored
  and engine screens read as one family.
- **Ratios are shares, not sizes.** `2:1` divides whatever
  width exists; it never sets a pixel width, and it is
  normalised (`4:2` = `2:1`). Rows inside a column are
  content-sized (§4.1 panel height); there are no row shares.
  Full-width panels above/below a region use the ordinary
  content width.
- **The `columns:` cap does not apply** (decision D9): it
  governs only the engine grid (§4.2). An authored region
  with four columns is four columns wherever they fit.
- **Direction is logical [Settled, decision D13].** Columns
  flow in reading direction: in a right-to-left deck the
  first-authored column is rightmost and its share travels
  with it. Implementation uses logical flow (`dir=rtl`),
  never pinned left/right placement, and gaps/padding use
  logical properties so mirroring is automatic.
- **Type fit follows the arrangement** (spec §7.2 rule 4):
  characters-per-line is measured at each panel's resolved
  width — its column's share when columns hold, full width
  when stacked — once per screen, fixed across steps, floor
  and ceiling untouched (§2.1).

### 4.7 Plain lists and horizontal rules (Approach F)

Spec §2.5: a top-level `-`/`+` list is a plain list on the
screen background — no card chrome, no panel padding, body
type at the screen's fitted size, standard list indentation
and markers, revealed as one unit. It occupies its document
position in the flow like a full-width panel for spacing
(panel gap around it) but never takes panel background,
border, or radius; `panel-class:` does not land on it, a
`class:` marker before it does. `---` is a horizontal rule
as in Markdown: a quiet divider inside a panel or between
screen blocks, themed border colour, panel-gap spacing
around it, never a screen boundary.

## 5. Images

- **Max-width: 100% of the panel's content box [Settled in
  spirit, policy in number].** An image never exceeds the
  width of the panel it sits in. There is no exception: an
  image wider than its panel is a layout bug, not a feature.
- **Max-height [Settled 2026-11-25]: `min(45vh, 1000px)`.** At 640px
  viewport height that is 288px; at 900px, 405px; at 1024px,
  461px; at 2160px, 972px; at 2222px and above, the 1000px cap
  binds. Why 45vh: an image should
  never eat more than about half the screen's height, or the
  screen stops being a presentation and becomes a photo with
  a caption lost underneath it. Why the 1000px cap: on a tall
  monitor, 45vh keeps growing long after the image has stopped
  needing to. (The cap was 420px — binding at 933px tall —
  until the scaling audit, issue #213, raised it to 1000px;
  the raise is a Settled-value change, so Samir's ruling on it
  is the merge of that PR.) Hero images (a single image panel on a screen)
  may use `min(60vh, 560px)` instead — a hero is allowed to
  be mostly image.
- **Minimum useful size [Proposal]: 200px wide and 120px
  tall.** Below that, an image stops communicating and starts
  decorating. If the layout would render an image smaller than
  this, the engine MUST drop a column or grow the row rather
  than shrink the image — the same rule as type (§2.1): floors
  are protected by layout, not by shrinking.
- **Aspect ratio: always preserved, never stretched
  [Settled]** (spec §7.4). `object-fit: cover` within the
  panel's media area, `object-position: center` by default.
  Cover crops; it never distorts. The crop is the trade-off
  the author accepts by putting an image in a panel, and the
  renderer MUST NOT stretch to avoid it.
- **Narrow vs wide [Proposal].** On a one-column (narrow)
  screen, an image spans the full panel width and its height
  cap is 40vh — a tall image on a phone would otherwise push
  all text below the fold. On a wide screen, an image panel
  is a grid cell like any other: its height is the row height,
  its width is the column width, and `cover` crops the sides.
  The author cannot set a focal point in v0.1 (see §9) — the
  centre crop is the policy, and it is a known limitation.
- **Direct images (issue #361).** An image at screen level
  (not in a bullet) renders directly on the screen: no card
  background, border, radius, padding, or shadow; the whole
  image visible (`object-fit: contain`, never cropped),
  spanning the full content width in document order, its own
  step; alone on a screen it fills the content area under the
  title. Its height cap is `min(75vh, 1000px)` — taller than
  the panel cap because the direct image is the content, not
  an illustration in a card. Its title is the caption.
- **Captions.** Caption text under an image: 12–14px (§2.1),
  line-height 1.4, margin-top one `--wd-space-sm` (§3.1),
  muted colour against the panel background. A caption is
  small text, not body text — it describes, it does not
  compete.
- **Images in text panels.** An image that is not the panel's
  dominant content (a small illustration inside a text panel)
  follows the same max-width and max-height rules, and it
  never forces its panel wider than the column. If it cannot
  fit at the minimum useful size, it renders at the minimum
  and the panel scrolls — it is never shrunk below it.
- **Screen backgrounds (issue #166, spec §4.2).** A `background:`
  image is a decorative image, not a content image: it paints
  full-bleed behind the screen (`background-size: cover`,
  centred), so it crops, never distorts — the same centre-crop
  policy as image panels above, and the same limitation: the
  author cannot set a focal point in v0.1. The image is behind
  the panels, never part of the layout, and it must stay light
  enough (or the panels light enough) that the title and the
  panels stay readable — contrast is the author's job (spec
  §4.2), not the renderer's.
## 6. Screen and viewport

### 6.1 Safe areas, portrait, and landscape

- **Safe areas:** §3.2 — screen padding is
  `max(policy padding, env(safe-area-inset-*))` on each edge.
- **Portrait (height > width):** the default case. Vertical
  padding follows the block formula (§3.2); type follows the
  width-driven formulas (§2.1). A tall portrait screen is
  where internal scroll most often appears, and that is fine
  — scroll is a designed rung, not a failure.
- **Landscape, short height (height < 500px) [Proposal]:**
  vertical screen padding drops to its 16px minimum, the
  title factor drops one step (multiply by 0.9), and the
  hero minimum height is ignored (a hero in a short landscape
  screen would otherwise be mostly empty space). Why: in a
  short landscape window, height is the scarce dimension, and
  the policies must protect it the way the width-driven
  formulas protect width. The width formulas keep working
  unchanged — only the vertical terms adapt.
- **Embedded decks:** when a deck is mounted in a container
  smaller than the window, all of this document's `vw` / `vh`
  terms are read as container units (§0). A deck embedded in
  a 600px-wide card behaves like a 600px-wide screen, not
  like a desktop that happens to be showing a small card.

### 6.2 Very small and very large screens

- **Very small (container width < 320px) [Proposal].** One
  column, always. Body text at its 14px floor — the settled
  absolute floor — and if even that does not fit, the screen
  scrolls at 14px, never below it. Gaps at their minimums. Internal scroll is
  expected, not exceptional. The deck must still walk: steps,
  navigation, and deep links all keep working. A 320px-wide
  deck that walks is a success; a 320px-wide deck that clips
  is a failure.
- **Very large (container width > 1920px) [Proposal].** Nothing
  grows past its ceiling. Content width is uncapped (§4.1) —
  the columns and panels grow with the container, bounded by
  the 3-column cap (§4.2) and the type maxima (§2.1); spacing
  is capped at its maxima (§3.2). A deck on a very large
  monitor fills the display, with the type and spacing ceilings
  keeping it from getting louder — not a different deck, just
  a bigger one.

### 6.3 The degradation ladder — what gives way first

This extends spec §7.5 with an explicit order. Applied in
order; each rung MUST still look designed:

1. **Spacing to its minimums** (§3.2). The cheapest rung:
   nobody notices a gap going from 84px to 12px, and it buys
   real room.
2. **Fewer columns** (§4.2). Three columns become two, two
   become one. The panels get wider as they get fewer, so
   readability improves as density falls.
3. **Type to its floor** (§2.1). Down to the 14px absolute
   floor, never below it.
4. **Stacked, one column, internal scroll.** The phone
   default, not a failure (spec §7.5).
5. **Static.** `prefers-reduced-motion`, or no animation
   support — all panels visible, steps still work, nothing
   fades (spec §7.5).
6. **No-JS / print.** The deck renders as a linear document:
   screens as sections, panels as cards or list items, all
   visible, type at the reader's default size. A printed deck
   is a handout, not a blank page.

**What never gives way, at any rung:**

- Readability: no text below 14px, anywhere.
- No clipped text, no overlapping panels, no dropped panel.
- No horizontal scrollbar on the screen.
- Steps still work: Next / Previous / Start / End and deep
  links keep their meaning at every rung, including no-JS
  (where a "step" is simply a visible panel).
- The scroll affordance: whenever a screen is scrollable and
  not yet at its bottom, the reader MUST be able to tell
  (spec §7.4) — a fade, a chevron, or a scrollbar cue. A
  reader must never wonder whether there is more.

If a rung cannot be met, go one rung down. Never stay on a
rung that violates the list above.

## 7. CSS classes assigned to elements

Author class scoping is position-determines-scope
(one `class:` comment form, `panel-class:` removed) — locked spec in
`docs/prd/style-scope.md`, implemented including Markdown-preview
scope chips (`.wd-scope-chip`, preview-only). The prefix rule
below is unchanged by it.

### 7.1 The prefix rule

**Every Walkdown-owned class starts with `.wd-`.** User classes
— the ones an author writes in `class:` and `panel-class:` —
are unprefixed. The two sets can never collide, and anyone
reading a deck's CSS can tell at a glance who owns a class:
`.wd-` is Walkdown's, everything else is the author's.

Rules that follow from the prefix:

- The renderer MUST NOT emit an unprefixed class on any element
  it produces. If a future element needs a class, it gets a
  `.wd-` name first.
- A user class name starting with `wd-` MUST be ignored by the
  renderer **[Proposal]** — the prefix is reserved, and silently
  accepting a user class called `wd-panel` would let an author
  accidentally restyle every panel in every deck. Ignoring it
  (not erroring) follows the spec's error-tolerance rule
  (§3.3): the deck still renders, the class simply does nothing.
- Walkdown-owned classes are the *styling contract*: a theme
  stylesheet targets `.wd-` classes, and a renderer MUST use
  these names. A renderer that invents its own class names is
  not conforming — a theme written for one renderer would not
  work on another, and the "protocol" claim in the brief would
  be hollow.

### 7.2 Inventory

"Author assigns?" means the author can put the class on an
element through the spec's hooks (`class:` / `panel-class:`).
"Author styles?" means the author's stylesheets (external or
inline) may target the class. State classes are managed by the
renderer alone: an author MUST NOT set them, and the renderer
MUST ignore them if they appear in a `class:` list.

| Element | Walkdown class(es) | What it controls | Author assigns? | Author styles? |
| ------- | ------------------- | ---------------- | --------------- | -------------- |
| Deck root | `.wd-deck` | Theme variables, container size, font stack, the style cascade's scope | No — no deck class hook in v0.1 | Yes — this is how a theme addresses the deck |
| Section (no wrapper element in v0.1) | — (the section's author classes are carried by each of its screens) | Section grouping, section-level styling | Yes — `class:` on the section marker, inherited by its screens (spec §11.3) | Yes |
| Section title (when rendered, e.g. in an overview) | `.wd-section-title` | Section title type | No | Yes |
| Screen | `.wd-screen` (+ author classes) | Screen padding, scroll container, screen-level styling | Yes — `class:` on the reveal marker | Yes |
| Screen, single panel | `.wd-screen--hero` | Hero treatment (§4.3) | No — derived from panel count | Yes |
| Screen, scrollable | `.wd-screen--scrollable` | Scroll affordance, top-alignment when scrolling | No — renderer state | Yes (the affordance's look, not its presence) |
| Screen, current | `.wd-screen--current` | Which screen the walk is on (transitions) | No — renderer state | Yes |
| Screen title | `.wd-screen-title` | Title type, title-to-panel gap | No | Yes |
| Panels container | `.wd-panels` | The grid: columns, gaps, row heights | No | Yes |
| Panels container, stack pile | `.wd-panels--stack` | Card-deck layout (§4.2): pile container stretches to fill the available height above the bottom nav bar, top padding absorbs the peek, dismiss direction | No — renderer state | Yes |
| Panel, in a stack pile | `.wd-panel--stack`, `.wd-panel--stack-dismissed` | Pile level transform / shade; cards stretch to the pile height, content centred; dismissed state (flown away, faded) | No — renderer state | Yes |
| Panel | `.wd-panel` (+ author `panel-class:` and the panel's own `class:`) | Card frame: padding, radius, border, shadow | Via `panel-class:` (all panels on the screen) and the panel's own `class:` (§4.2, issue #165) | Yes |
| Panel, by kind | `.wd-panel--text`, `.wd-panel--image`, `.wd-panel--code`, `.wd-panel--quote`, `.wd-panel--table` | Content treatment per kind (§4.4) | No — derived from content | Yes |
| Panel table wrapper | `.wd-table` | Horizontal scroll container for a table panel (§4.4, spec §7.4) | No — derived from content | Yes |
| Panel, revealed / hidden | `.wd-panel--revealed`, `.wd-panel--hidden` | Step state: visible now, or waiting for its step | No — renderer state | Yes (e.g. a theme may restyle the hidden state, but MUST NOT make hidden panels visible or take space — §5 of the spec) |
| Panel content | `.wd-panel-content` | Prose inside a panel: body type, line-height | No | Yes |
| Panel media (image wrapper) | `.wd-panel-media` | Image sizing, aspect handling (§5) | No | Yes |
| Panel image | `.wd-panel-image` | The `img` itself: `object-fit`, max sizes | No | Yes |
| Panel caption | `.wd-panel-caption` | Caption type and spacing (§5) | No | Yes |
| Panel code block | `.wd-panel-code` | Monospace type, code scrolling (§4.4) | No | Yes |
| Nested list inside a panel | `.wd-panel-list` | Nested-list indent and spacing | No | Yes |
| Progress indicator | `.wd-progress` | Progress container | No | Yes |
| Progress bar fill | `.wd-progress-bar` | Thin progress bar (if that form is used) | No | Yes |
| Progress dots | `.wd-progress-dots`, `.wd-progress-dot`, `.wd-progress-dot--current` | Dots form (if used), current step | No — renderer state for `--current` | Yes |
| Screen-count pill | `.wd-progress-text`, `.wd-progress-count`, `.wd-progress-caret` | The "N / M" pill with a decorative up caret after the count; opens the navigation menu (spec §6.6, issue #332) | No — renderer state | Yes |
| Navigation controls | `.wd-nav` | Controls container | No | Yes |
| Previous / Next buttons | `.wd-nav-prev`, `.wd-nav-next` | Chevron buttons | No | Yes |
| Auto-advance Pause / Resume | `.wd-auto-advance` | Pause / Resume control, shown only on auto-advance decks (spec §6.8, issue #167) | No — renderer state | Yes |
| Blank screen overlay | `.wd-blank`, `.wd-blank--white` | Full-screen black / white layer over the whole deck while blanked (spec §6.9, issue #170) | No — renderer state | Yes |
| Overview grid | `.wd-overview`, `.wd-overview-grid`, `.wd-overview-tile`, `.wd-overview-tile--current`, `.wd-overview-tile-number`, `.wd-overview-tile-title`, `.wd-overview-tile-section` | Bird's-eye grid of all screens to jump visually: one title tile per screen, current highlighted (spec §6.10, issue #171) | No — renderer state for `--current` | Yes |
| Jump-by-number indicator | `.wd-jump` | Small pill showing the pending jump number while typing, bottom-centred above the controls band, outside `.wd-controls` (spec §6.11, issue #172) | No — renderer state | Yes |
| Shortcut help | `.wd-help`, `.wd-help-title`, `.wd-help-list`, `.wd-help-row`, `.wd-help-key`, `.wd-help-action` | Full-deck overlay listing every keyboard shortcut as a definition list: the key in a `<kbd>`, the action in plain text; rows at menu size, title one step larger, centred (spec §6.12, issue #173) | No — renderer state | Yes |
| Start / End controls | `.wd-nav-start`, `.wd-nav-end` | Start / End (in the navigation menu, spec §6.6) | No | Yes |
| Navigation menu | `.wd-nav-menu`, `.wd-nav-menu-item`, `.wd-nav-menu-item--all-screens`, `.wd-nav-menu-item--view-markdown`, `.wd-nav-menu-item-shortcut`, `.wd-nav-menu-item--current`, `.wd-nav-menu-divider` | Jump menu above the controls: View markdown (M), All screens (O), divider, First screen (Home), Sections, Last screen (End) (spec §6.6); items uniform height, labels centred, flush gaps (issue #368) | No | Yes |
| Markdown mode | `.wd-markdown`, `.wd-markdown--dark`, `.wd-markdown-inner`, `.wd-markdown-bar`, `.wd-markdown-mode`, `.wd-markdown-code`, `.wd-markdown-scheme`, `.wd-markdown-exit`, `.wd-markdown-view`, `.wd-markdown-editor`, `.wd-deck--markdown-open` | Reader-first surface replacing the presentation: neutral light/dark palette decoupled from the deck theme, top bar with View / Edit, Walkdown Code (hidden in View), Dark / Light, and the Walkdown (M) exit button; View is a rendered preview of the resolved deck (the core static render, section/screen/panel wrappers flattened with `display: contents`, no cards or screen breaks) or the plain textarea in Edit mode — with Walkdown Code Off, the textarea shows the folded projection and edits reconcile line-by-line into the buffer; below 480px the bar buttons are compact and the Code button shows its short label (swapped in by a matchMedia listener) while the full label stays the accessible name; presentation chrome visibility-hidden while open (spec §6.13, issues #329, #344, #347, #349) | No — renderer state | Yes |
| Zoom controls | `.wd-zoom`, `.wd-zoom-in`, `.wd-zoom-out` | Zoom buttons | No | Yes |
| Scroll cue | `.wd-scroll-cue` | The "there is more" cue in the controls band, immediately right of the screen-count pill — "Scroll" with a down chevron, at the pill's height, visible only when the screen is scrollable and not at the bottom (spec §7.4, issue #208) | No | Yes (its look, not its presence) |
| End-of-deck state | `.wd-end-state` | The subtle end indication (§6.2) | No | Yes |
| Deck, reduced motion | `.wd-deck--static` | Static rung: no animation (spec §7.5) | No — renderer state | Yes |

Notes on the table:

- **Kind modifiers** (`.wd-panel--text` etc.) are always present
  alongside `.wd-panel` — a theme can style all panels through
  `.wd-panel` and one kind through its modifier, without
  repeating the frame rules.
- **Author classes sit alongside Walkdown classes, never
  instead of them.** A screen with `class: hero` renders as
  `class="wd-screen hero"` (plus state classes when they
  apply). The author's class adds meaning; Walkdown's class
  keeps the element working.
- **The sample deck** (`examples/walkdown-itself.md`) uses this
  inventory as written: `hero` on the first screen, `dark` on
  a Section. Those are user classes; the elements carrying them
  also carry their `.wd-` classes.

### 7.3 What a class MUST NOT do

A class — Walkdown's or the author's — MUST NOT:

- hide a panel (`display: none`, `visibility: hidden`, zero
  size) or change the step count (spec §11.3);
- create a horizontal scrollbar on a screen;
- take type below the 14px floor, or remove the scroll
  affordance on a scrollable screen;
- change the meaning of a step (a class is styling, never
  behaviour — spec §11.1).

A theme that breaks one of these is an author error. The
renderer SHOULD guard against the first where it can (spec
§11.3), and the validator in the structured-policies step
(§8) MUST check for it.

## 8. Structured form — the draft for code and enforcement

This section is the bridge to the next step: turning these
policies into structured policies that can be implemented in
code and enforced. Each row is one enforceable policy: a token,
the property it governs, its min / preferred / max, its units,
whether it is settled or proposed, and how it would be enforced.
The machine-readable form is `policies/design-tokens.json`;
this table is its human-readable form — the JSON is the source
of truth, and `tokens.test.ts` proves the two agree. The
conversion step should be able to take this table almost
as-is — a row that cannot be turned into a check is a row that
needs rewriting, not a row to skip.

Colour tokens (`--wd-color-*`) are not rows in this table:
each carries one value per theme, and the values live in
`policies/design-tokens.json` (source of truth) and
`policies/README.md` (the palette, with contrast ratios).
The font-family tokens are the same kind of exception —
each carries one stack per theme (Merriweather headings,
Inter body, every theme, issue #397) — and so are `--wd-panel-border-width` (1px everywhere,
2px in rose, issue #226) and `--wd-bg-image` (a circular radial
gradient, very light at centre and clearly darker at the
border, painted on deck and every screen, in
Ocean/Rose/Terracotta; `none` — flat — in light/dark,
issues #394/#397): per-theme values live in the JSON,
not as §8 rows. The theme list is `light` and `dark`
(settled) plus `ocean`, `rose` and `terracotta` — **Settled
2026-12-05** (issues #164, #223, #226, #227; settled by
Samir's eye verdict on the live demo, issue #215: good for
now, will update later):
terracotta is a dark scheme, ocean and rose are light
schemes — ocean went light again in the #227 rework, its
colours taken from Samir's photo of turquoise shallows and
white sand. A theme composes
with `class:` overrides: a class still wins over the theme
for its screen, and `class: dark` always means the dark
palette, whatever the deck theme is (spec §2.1, §11.2, §11.3).

**Enforcement kinds used below:**

- **CSS var + clamp** — the token is a CSS custom property;
  the renderer stylesheet applies it with `clamp()`. The
  value is enforced by construction.
- **Layout-engine check** — the layout engine (spec §7.2)
  computes the value and MUST assert it (e.g. column width,
  line length) before emitting variables.
- **Validator rule** — a static check over the parsed model
  and the deck's CSS (e.g. no class hides a panel, no
  unprefixed renderer class, no `wd-` user class).
- **Fixture screenshot** — a human-eye check at 360 / 768 /
  1440 px against the fixture decks (spec §9). Tests prove
  correctness; screenshots prove the product.

| Token | Property | Min | Preferred | Max | Units | Status | Enforcement |
| ----- | -------- | --- | --------- | --- | ----- | ------ | ----------- |
| `--wd-font-title` | Screen title size | 24px | `3.2vw + 10px` × title factor | 120px | px / vw | Settled 2026-11-30 | CSS var + clamp; fixture screenshot |
| `--wd-font-body` | Panel body size | 14px | largest size that fits total screen content (content-fit, §2.2), less bottom-controls reserve | 80px | px / vw | **Settled** | CSS var + clamp; fixture screenshot |
| `--wd-font-code` | Panel code size | 14px | ×0.85 | — | factor | Proposal | Layout-engine check |
| `--wd-font-small` | Caption / small size | 14px | — | 14px | px / vw | Proposal | CSS var + clamp |
| `--wd-font-floor` | Absolute type floor | 14px | — | — | px | **Settled** | Layout-engine check; validator rule |
| `--wd-line-height-body` | Body line-height | 1.5 | 1.55 | 1.6 | unitless | Proposal | CSS var |
| `--wd-line-height-title` | Title line-height | 1.05 | 1.1 | 1.15 | unitless | Proposal | CSS var |
| `--wd-line-length` | Line length, hero / single column | 45ch | 60ch | 75ch | ch | Settled 2026-11-25; re-scoped 2026-12-04 (#211) | Design note — not enforced (see §2.3) |
| `--wd-line-length-panel` | Line length, multi-column panel | 30ch | — | — | ch | Settled 2026-11-25 | Layout-engine check (via min column width; holds at the 14px floor up to 850px, erosion above accepted (issue #221) — see §2.3) |
| `--wd-zoom-step` | Zoom multiplier per step | — | ×1.1 | ±4 steps | factor | Settled 2026-11-25 | Layout-engine check |
| `--wd-space` | Base spacing unit | 8px | `1vw + 4px` | 44px | px / vw | Proposal | CSS var + clamp |
| `--wd-space-screen-x` | Screen padding, inline | 16px | `4vw + 4px` | 164px | px / vw | Proposal | CSS var + clamp; fixture screenshot |
| `--wd-space-screen-y` | Screen padding, block | 16px | `3vh + 8px` | 75px | px / vh | Proposal | CSS var + clamp; fixture screenshot |
| `--wd-gap-panel` | Gap between panels | 12px | `2vw + 4px` | 84px | px / vw | Proposal | CSS var + clamp |
| `--wd-gap-title` | Gap, title to panels | 16px | `2.5vw + 6px` | 106px | px / vw | Proposal | CSS var + clamp |
| `--wd-pad-panel` | Padding inside a panel | 16px | `2vw + 8px` | 88px | px / vw | Proposal | CSS var + clamp |
| `--wd-radius-panel` | Panel corner radius | 8px | `1.5vw + 3px` | 64px | px / vw | Settled 2026-11-30 | CSS var + clamp |
| `--wd-shadow-blur` | Shadow blur, panel and nav menu | 8px | `1vw + 4px` | 44px | px / vw | Proposal | CSS var + clamp |
| `--wd-panel-min-width` | Minimum column width | 240px | 260px | — | px | Proposal (range Settled) | Layout-engine check |
| `--wd-cols-max` | Maximum columns | — | 3 | 3 | count | Settled 2026-11-25 | Layout-engine check |
| `--wd-portrait-single-col-max-width` | Portrait single-column max width | — | 1024px | — | px | Proposal | Layout-engine check |
| `--wd-hero-max-width` | Hero panel max-width | — | — | 720px | px | Settled 2026-11-25 | Layout-engine check |
| `--wd-hero-min-height` | Hero panel min-height | 240px | `45vh` | 520px | px / vh | Settled 2026-11-25 | CSS var + clamp |
| `--wd-image-max-height` | Image max-height | — | `min(45vh, 1000px)` | 1000px | px / vh | Settled 2026-11-25; cap raised 2026-12-05 (#213) | CSS var; layout-engine check |
| `--wd-image-min-size` | Image minimum useful size | 200×120px | — | — | px | Proposal | Layout-engine check |
| `--wd-code-max-height` | Code block max-height | — | `40vh` | — | vh | Proposal | CSS var |
| `--wd-nav-menu-max-height` | Navigation menu max-height | — | `min(50vh, 1125px)` | 1125px | px / vh | Proposal | CSS var |
| `--wd-stack-offset` | Stack peek offset per level | — | `10px` | — | px | Proposal | CSS var |
| `--wd-stack-scale-step` | Stack scale-down per level | — | `0.03` | — | unitless | Proposal | CSS var |
| `--wd-stack-shade-step` | Stack brightness loss per level | — | `0.07` | — | unitless | Proposal | CSS var |
| `--wd-stack-visible-behind` | Stack cards visible behind the front card | — | `2` | — | count | Proposal | CSS var |
| `--wd-safe-area` | Safe-area padding | `env(safe-area-inset-*)` | `max(policy, safe-area)` | — | px | Proposal | CSS var |

Reading the table: "Preferred" is the formula the renderer
evaluates; "Min" and "Max" are the clamp bounds. A dash means
the bound does not apply (e.g. a maximum-only policy has no
minimum). Where a row's Status is **Settled**, the structured
form MUST reproduce the settled value exactly — the conversion
step is not allowed to "improve" it. Where it is Proposal, the
conversion step takes the value from here unless Samir changes
it in a later review. The §9 items are settled (2026-11-25) and
their values are final.

### 8.1 Proposal-token dispositions — v0.2 triage (2026-12-06, issue #255)

Every token whose §8 Status is Proposal has a disposition
below. Status in the JSON and in the §8 table is unchanged —
all 23 stay `proposal` (the generator still marks them
`PROPOSAL`); a disposition is a decision about the token's
future, not a re-marking. "Deferred to v0.2" means the value
ships as-is in v0.1 and v0.2 settles it (or drops it). Three
tokens are declared but not consumed in code
(`--wd-image-min-size`, `--wd-code-max-height`,
`--wd-safe-area` — see the generated file's header in
`packages/core/src/tokens.generated.ts`); their dispositions
say wire-or-drop.

| Token | Value in use | Disposition |
| ----- | ------------ | ----------- |
| `--wd-font-code` | ×0.85 of fitted body, floor 14px | Deferred to v0.2 — in use since the code scale shipped (§2.1; code follows body 0.85×, issue #136); never explicitly settled by Samir — v0.2 settles it by eye on code-heavy screens. |
| `--wd-font-small` | 14px fixed | Deferred to v0.2 — in use; the floor raise made min = max, so the value is forced by the 14px floor — v0.2 confirms the fixed 14px (nothing to tune unless the floor moves). |
| `--wd-line-height-body` | 1.55 | Deferred to v0.2 — in use in the fit (§2.2); never explicitly settled — v0.2 settles it by reading dense screens. |
| `--wd-line-height-title` | 1.1 | Deferred to v0.2 — in use; never explicitly settled — v0.2 settles it with two-line titles at the 120px ceiling. |
| `--wd-space` | `clamp(8px, 1vw + 4px, 44px)` | Deferred to v0.2 — in use as the base unit; the #213 audit moved its cap (16 → 44px) without a Samir ruling on the scale as a whole — v0.2 settles the scale by eye. |
| `--wd-space-screen-x` | `clamp(16px, 4vw + 4px, 164px)` | Deferred to v0.2 — in use; cap raised by #213 (48 → 164px) — v0.2 settles it by eye on wide screens. |
| `--wd-space-screen-y` | `clamp(16px, 3vh + 8px, 75px)` | Deferred to v0.2 — in use; cap raised by #213 — v0.2 settles it by eye on tall screens. |
| `--wd-gap-panel` | `clamp(12px, 2vw + 4px, 84px)` | Deferred to v0.2 — in use; cap raised by #213 (32 → 84px) — v0.2 settles it by eye; §4.1 already notes Samir has not settled these numbers and judges them by eye on the live demo. |
| `--wd-gap-title` | `clamp(16px, 2.5vw + 6px, 106px)` | Deferred to v0.2 — in use; cap raised by #213 (36 → 106px) — v0.2 settles it by eye. |
| `--wd-pad-panel` | `clamp(16px, 2vw + 8px, 88px)` | Deferred to v0.2 — in use; cap raised by #213 (32 → 88px) — v0.2 settles it by eye; same §4.1 note as `--wd-gap-panel`. |
| `--wd-shadow-blur` | `clamp(8px, 1vw + 4px, 44px)` | Deferred to v0.2 — tokenized by #213 (was a hardcoded literal; cap 16 → 44px) — v0.2 settles it by eye on panel and nav-menu shadows. |
| `--wd-panel-min-width` | 260px (range 240–280px Settled) | Deferred to v0.2 — the range is settled (§0, §4.1); the exact 260px inside it is not — v0.2 confirms 260px or moves it inside the settled range. Enforced by the layout engine either way. |
| `--wd-portrait-single-col-max-width` | 1024px | Deferred to v0.2 — in use since issue #200; the value is the widest iPad in portrait — v0.2 settles it after Samir's iPad-portrait eye check (still owed). |
| `--wd-image-min-size` | 200×120px | Deferred to v0.2 — declared but NOT enforced in code (generated file header; `policies/README.md` "at least" rule only) — v0.2 wires it into the layout engine or drops the token. |
| `--wd-code-max-height` | `40vh` | Deferred to v0.2 — declared but NOT consumed in code (`<pre>` has no max-height, so long code grows the panel instead of scrolling inside it as §4.4 describes) — v0.2 wires it in or drops the token. |
| `--wd-nav-menu-max-height` | `min(50vh, 1125px)` | Deferred to v0.2 — in use; the 1125px cap came from #213 — v0.2 settles it with a long-deck menu check. |
| `--wd-stack-offset` | 10px | Deferred to v0.2 — in use in the stack effect (§4.2, issue #71); never explicitly settled — v0.2 settles it by eye on the stack pile. |
| `--wd-stack-scale-step` | 0.03 | Deferred to v0.2 — in use in the stack effect; never explicitly settled — v0.2 settles it by eye on the stack pile. |
| `--wd-stack-shade-step` | 0.07 | Deferred to v0.2 — in use in the stack effect; never explicitly settled — v0.2 settles it by eye on the stack pile. |
| `--wd-stack-visible-behind` | 2 | Deferred to v0.2 — in use in the stack effect; never explicitly settled — v0.2 settles it by eye on the stack pile. |
| `--wd-safe-area` | `max(policy, env(safe-area-inset-*))` | Deferred to v0.2 — declared but NOT consumed in code (no safe-area handling yet) — v0.2 wires it in (with a real notched-device check) or drops the token. |
| `--wd-panel-border-width` | 1px (2px in rose) | Deferred to v0.2 as a status flip — the values are Samir-directed (Rose 2px, 2026-12-05, issue #226, PR #228) and not in question; the status stays Proposal in this docs-only PR and flips to settled in v0.2. |
| `--wd-color-thumb` | `#7A7A7A` (`#5A5A5A` ocean) | Deferred to v0.2 — the values ship inside the settled palettes (#240) but the thumb value itself was never explicitly settled (`policies/README.md`; issue #80, F9) — v0.2 confirms or adjusts it. All values clear the 3:1 non-text bar (measured, issue #252: 3.39–4.57). |

## 9. Settled 2026-11-25 — Samir accepted all recommended defaults

Samir settled all ten questions on 2026-11-25 with a one-word
reply ("Defaults"), accepting every recommended default as
written. No recommended value was changed. Each item below
records the settled value. One item has since been superseded
— item 2, maximum content width, removed 2026-11-30 (see the
item).

1. **Root font size.** The formulas above assume a 16px root
   (`html { font-size: 16px }`), with `rem` used wherever a
   size is relative to the root rather than the container.
   *Settled value: 16px.* If the root were 14px or 18px,
   every `rem`-based value in a theme would shift with it.
2. **Maximum content width: none (§4.1).** *Superseded 2026-11-30: the Settled 2026-11-25 value of 1200px is removed.* The content fills the container width minus screen padding; on a very wide screen the columns and panels grow with it.
3. **Maximum columns: 3 by default (§4.2).** Eight panels lay out as
   3 + 3 + 2. *Settled value: 3 for v0.1.* Four columns
   would need a content width over 1000px to stay readable,
   which leaves almost no width where four columns help.
   *Superseded 2026-12-01 (issue #154): the default stays 3,
   but an author may raise the cap to 4 with `columns:` —
   the "four columns is a question for v0.2" line is answered.*
4. **Image max-height: `min(45vh, 1000px)` (§5).** *Settled value: as written — the cap was 420px until the scaling audit (issue #213) raised it to 1000px; Samir's ruling on that change is the merge of the audit's PR.* A taller cap (60vh) would let images
   dominate; a shorter one (35vh) would make image panels
   feel cramped.
5. **Corner radius scaling with the container (§4.1).**
   *Settled value: the viewport-proportional clamp as written*
   (`8px` to `64px`). The alternative is a fixed 12px radius
   everywhere — simpler, but a phone card and a desktop card
   would share a radius that suits neither quite as well.
6. **Breakpoints vs pure fluid layout (§6, spec §7.1).**
   *Settled value: fluid as the primary mechanism,*
   with coarse tiers (phone / tablet / desktop) only for
   behaviour that genuinely differs, such as swipe vs
   keyboard hints. The column table in §4.2 is an outcome
   of the min-width rule, not a breakpoint rule.
7. **Hero max-width 720px and min-height `45vh` (§4.3).**
   *Settled value: as written.* A wider hero would make
   the title card sprawl across the full width instead of
   reading as one centred unit; a taller one would leave
   too much empty space on tall monitors. (The 75ch
   line-length bound does not constrain the hero — at
   720px it holds 13–14ch; issue #211.)
8. **Zoom step: ×1.1 multiplicative, ±4 steps (§2.4).**
   *Settled value: as written, confirming the spec's
   "~10%".* The alternative is additive 10% steps, which
   feel progressively smaller as you zoom in.
9. **Line length: 45–75ch for hero / single-column text,
   30ch minimum for multi-column panels (§2.3).**
   *Settled value: as written; re-scoped 2026-12-04 (issue
   #211): the 45–75ch range is a design note, not enforced
   on the fitted result (the hero holds 13–14ch, a phone at
   most 41ch, dense screens reach 93ch). The panel minimum
   is the enforced half, and it is the one that constrains
   the grid — raising it would force wider minimum columns.
   It holds to 850px wide; above that it erodes (29ch at
   905px, 28 at 1200px, 26 at 1440px, 23 at 1920px), and
   that erosion is accepted behaviour (2026-12-05, issue
   #221): the 30ch floor guards readability where it
   matters — narrow screens, where it holds — and the
   width-aware alternative was rejected (it would drop
   columns on wide screens and put a font-size↔column-width
   feedback loop in the layout engine).*
10. **Image focal point.** `object-fit: cover` crops from the
    centre in v0.1 (§5). Should v0.1 let an author set a
    focal point (e.g. `object-position` via a class), or is
    centre-crop acceptable until v0.2? *Settled value:
    centre-crop for v0.1; focal point in v0.2.* It is a real
    limitation for portrait photos, and worth naming now
    rather than discovering later.

---

*Next: §9 is settled (2026-11-25). Turn §8 into structured policies
that can be implemented in code and enforced — one row at a
time, with the token names above as the stable identifiers.
Nothing in this document changes the spec on its own; the spec
changes only when a follow-up PR folds the approved policies
into it.*
