# Walkdown — Specification (Phase 1)

- **Status:** Draft for review — v0.1 spec
- **Date:** 2026-11-23
- **Owner:** Samir Damle
- **Author:** Neo (with Samir)
- **Repo:** `samirdamle/walkdown` (public, MIT, default branch `develop`)
- **Tracking:** Issue [#4](https://github.com/samirdamle/walkdown/issues/4) and
  [#6](https://github.com/samirdamle/walkdown/issues/6) (defaults cascade, inline
  CSS + classes, external stylesheet); builds on
  [docs/product-brief.md](product-brief.md) (issue #1, settled §15 answers
  folded into the brief body, issue #3)
- **Normative language:** the key words **MUST**, **MUST NOT**, **SHOULD**,
  **SHOULD NOT**, and **MAY** are to be interpreted as in RFC 2119.

## 0. Scope

This document is the normative spec for Walkdown v0.1: what a Markdown
deck *means*. Any renderer that implements this spec MUST render the
same deck the same way, within the tolerance of its platform. The
reference renderer (vanilla TypeScript + Web Components — settled,
brief §15.1) is one implementation of this spec; the spec is the
headline alongside it, not underneath it (brief §15.9).

Out of scope for v0.1: presenter mode, speaker notes, timers, live
collaboration, a visual editor, export to PowerPoint / PDF, per-panel
layout directives, per-panel classes, plugins, native
mobile apps. See brief §12.

Scope change (2026-11-24, issue #6): custom themes are IN scope for
v0.1 — an external stylesheet via frontmatter (§2.1, §11.4) and an
inline CSS block with classes (§2.8, §11). They were out of scope in
the first draft; Samir moved them in deliberately, with the scoping
and degradation rules in §11.

Scope change (2026-12-02, issue #162): presenter mode, speaker
notes, and timers are IN scope — a `notes:` comment per screen
(§4.4) and a presenter view in a second window (§6.7). They were
out of scope in the first draft; the presenter workflow is the
first presenting feature (brief §12), and it arrives with the
sync and timing rules in §6.7.

Parked (2026-12-03, issue #190): the presenter view has no
button and no keybinding for now — `P` is Pause — while the
implementation stays in the repo, unreachable (§6.7).

Scope addition (2026-12-14, epic #371, issue #374; notation
replaced 2026-12-15): the **delimiter and layout notation
standard** is specified in §2.2, §2.4, §2.5, and §2.9 —
`**** Title` Sections, `***` screens, `**` multi-block
panels, `*` bullet panels, `-`/`+` plain lists, and authored
layout regions (`:::: ratio` with `:::` column separators).
Approach E (D1–D13) was locked 2026-12-14; Samir selected
**Approach F (asterisks, Q1–Q12)** on 2026-12-15 for
simplicity, consistent hierarchy, not clashing with the
existing horizontal rule, and overall elegance. Rationale,
rejected alternatives, and collision analysis live in
`docs/prd/delimiter-standard.md`, which this spec
cross-references rather than duplicates. Implementation
state, honestly: develop currently implements E symbols
(#377 merged); F implementation is queued under epic #371,
and until it lands these sections are the normative target,
in the same way §12 was for deck variables. F is a hard
switch with no aliases — existing decks migrate (§2.2);
inside code fences structural symbols remain literal
forever.

Scope addition (2026-12-08, issues #301 and #303): **deck
variables** are specified in §12 — placeholders in Markdown,
frontmatter, markers, CSS, stylesheet attachment, embedded
content, and structure, resolved from host-supplied values.
The approved plan is `docs/prd/deck-variables-plan.md`;
implementation is phased across issues #304–#312. Until those
phases land, §12 is the normative target and the deck-variables
fixture decks in §9 are explicitly pending, not conformance
evidence for the current parser/renderer.

## 1. Model

### 1.1 Structure

A deck compiles to this model before anything is rendered. The model
is the contract between parser, layout engine, and renderer.

```
Deck
 ├─ title?: string
 ├─ author?: string
 ├─ theme: 'light' | 'dark' | 'ocean' | 'rose' | 'terracotta'
                                        // default 'light'; ocean, rose and
                                        // terracotta are PROPOSAL palettes (§2.1)
 ├─ stylesheets: string[]             // frontmatter §2.1, loaded §11.4
 ├─ styles: string                    // inline CSS block §2.8 ('' if none)
 └─ sections: Section[]                // one or more; a deck with no
                                        // section markers is one unnamed Section
     ├─ title?: string
     ├─ classNames: string[]           // `class:` on the section marker (§2.4)
     └─ screens: Screen[]              // one or more
         ├─ title?: string
         ├─ classNames: string[]       // its Section's `class:` (§2.4), then its own on the reveal marker (§4.2, §11.3)
         ├─ background?: ScreenBackground // `background:` on the reveal marker (§4.2) — a colour or an image, painted behind the panels
         ├─ notes?: string             // speaker notes (§4.4) — never rendered in the deck
         ├─ panels: Panel[]            // one or more, flat document order
         │   ├─ kind: 'text' | 'image' | 'code' | 'quote'
         │   ├─ content: <parsed Markdown AST>
         │   ├─ reveal: 'on-arrival' | 'step'
         │   └─ classNames: string[]   // panel-run scope, then inline `class:` (#416)
         ├─ layout?: LayoutRegion[]    // authored layout (§2.9); absent = engine grid
         │   ├─ shares: number[]       // one per column, authored order (§2.9)
         │   └─ columns: LayoutColumn[] // columns of panels (rows); the same
         │       ├─ panels: Panel[]    // Panel objects as in `panels`, grouped
         │       └─ revealAll?: boolean // column-top `reveal: all` (§4.1, D6)
         └─ reveal: Reveal             // screen-level reveal settings (§4),
                                        // fully resolved by the defaults cascade (§4.3)
```

- A **deck** is one Markdown file.
- A **Section** is a group of screens — a chapter or act. Sections
  are a grouping only: they do not change navigation, steps, or
  layout. They exist so a long deck can be named in parts and so a
  progress indicator can show them. A Section MAY carry reveal
  defaults for its screens (§4.3) and a `class:` (§2.4), which
  its screens inherit (§11.3); neither changes the step count.
  A Section MUST contain at least one screen.
- A **screen** is one unit of the walk. A screen MUST contain at
  least one panel. A screen with no panels (e.g. an empty stretch
  between two `***` lines) MUST be dropped by the parser, not
  rendered as a blank screen.
- A **panel** is one tile / card inside a screen. A panel MUST
  contain at least one block of content. A panel is authored
  as a top-level `*` bullet, a screen-level block, or a
  `**`-separated run of blocks (§2.5).
- A **plain list** is a top-level `-` or `+` list: bullets
  rendered directly on the screen background, no card, one
  reveal unit in document order among panels (§2.5). Only
  `*` makes panels.
- A **layout region** is an authored arrangement of some of a
  screen's panels into columns (§2.9): `:::: ratio` opens it,
  `:::` separates columns, `::::` closes it. Panels before or
  after a region are full-width. A screen MAY contain more
  than one region; columns MUST NOT nest inside columns (one
  level, decision D4 in `docs/prd/delimiter-standard.md` §8).
  The flat `panels` list stays the screen's document order —
  reveal, `sequence`, and step derivation address panels by
  that flat order; `layout` only groups them for arrangement.
- A **step** is one atomic advance of the walk. Steps are derived,
  never authored (§1.3).

### 1.2 State

The entire walk state is two numbers plus a zoom level:

```
state = (screenIndex, stepIndex, zoom)
```

- `screenIndex` is 0-based, over the deck's screens in flat order
  (sections are flattened for addressing; a screen's identity is
  its position in the deck, not its position in its Section).
- `stepIndex` is 0-based, over the steps of the current screen.
- `zoom` is the reader's type zoom (§7.3), default 0. It persists
  across screens within a session.

Everything else — which panels are visible, what animates, what
the URL says — is derived from these three values. A renderer MUST
be able to restore a walk from `(screenIndex, stepIndex)` alone.

### 1.3 Steps are derived

For a screen with `reveal.mode = 'all'`, the screen contributes
exactly **one** step: arrive, everything visible.

For a screen with `reveal.mode = 'step'` and *n* panels, it
contributes **n** steps: step 0 shows the first panel (in reveal
sequence, §4.2), step 1 shows the first two, …, step *n* − 1 shows
all *n*. The last step of a screen is always the fully-revealed
screen, so Next from a fully-revealed screen always moves to the
next screen.

One refinement (issue #374, decision D6): a column of an
authored layout region (§2.9) MAY be a single **reveal unit**
— `<!-- reveal: all -->` at the top of the column makes all
its panels arrive in one step (§4.1). A stepped screen then
contributes one step per reveal unit, where a unit is a panel
or a whole column; without the marker, columns reveal
panel-by-panel and the count is *n* as above. Either way the
last step is the fully-revealed screen.

**Total steps** = sum of per-screen steps over the deck. The progress
bar MUST count steps, not screens, so a stepped screen honestly
reports its length; the pill in the bottom nav shows the screen
count instead (issue #282).

### 1.4 Deep links

A walk position is addressable as `#/<screen>/<step>`, both
1-based: `#/3/2` is screen 3, step 2. A renderer MUST:

- update the URL on every step change (without reloading);
- restore `(screenIndex, stepIndex)` from the URL on load;
- clamp an out-of-range URL to the nearest valid position
  (a step past the end of a screen lands on that screen's last
  step; a screen past the end lands on the deck's last step);
- treat a bare `#/3` as screen 3, step 1.

## 2. Input: Markdown in

The structural notation is one asterisk hierarchy plus the
colon layout forms — `****` Section, `***` screen, `**`
panel separator, `*` bullet panel, `::::` layout region,
`:::` column separator — plus numbers for ratios. More
asterisks, bigger division. No English keyword appears
anywhere in the structure, so an author needs no English
vocabulary to lay out a deck; English lives only in optional
attributes (frontmatter keys, marker comments), as it does in
HTML/CSS. Separators go *between* things, never before the
first thing: the first Section, screen, panel, and column
are implicit (wrapper-style `**` is tolerated — empty runs
create no blank panel, §2.5). Marker comments are the sole
attribute channel (§4). `---` is a horizontal rule only, as
in Markdown; `-----` and `+++` have no structural meaning
and no aliases. This is the locked standard of epic #371
(`docs/prd/delimiter-standard.md` §8–§9, Approach F); the
sections below are its normative form. Exact spellings only:
column 0, optional trailing spaces, no spaced forms
(`* * *` stays a horizontal rule / literal), five or more
asterisks are literal text, and structural symbols inside
fenced code, blockquotes, table cells, and list items are
literal — the loose-fence guard applies to all of them.

### 2.1 Frontmatter

A deck MAY start with a YAML frontmatter block delimited by `---`
lines at the very start of the file. Frontmatter is deck-level
only in v0.1. Known keys:

| Key | Type | Default |
| --- | ---- | ------- |
| `title` | string | first `#` heading, or unset |
| `author` | string | unset |
| `theme` | `light` \| `dark` \| `ocean` \| `rose` \| `terracotta` | `light` |
| `columns` | integer 1–4 | `3` (the token default cap, §7.2) |
| `auto-advance` | seconds (number, optional `s` suffix) or `off` | none (the deck never advances on its own) |
| `controls` | `auto` \| `always` | `auto` |
| `defaults` | map: `reveal` (`step` \| `all`), `effect`, `duration`, `direction` | no deck defaults (spec §4.3) |
| `stylesheets` | list of strings (URLs / paths) | empty (no external stylesheet) |
| `variables` | map of variable declarations (§12.3) | empty (placeholders auto-discovered, §12.3) |

```yaml
---
title: My deck
columns: 2
defaults:
  reveal: step
  effect: fade-in
  duration: 500ms
stylesheets:
  - ./theme.css
---
```

- `theme` picks one of the built-in palettes (issues #164,
  #223, #226, #227). `light` is the default. `dark` is the dark palette.
  `ocean` is a light-scheme palette — a pale aqua background
  with a deep ocean-navy font, its colours taken from Samir's
  photo of turquoise shallows and white sand (issue #227) —
  and `rose` is a light-scheme palette with 2px panel borders
  (issue #226); `terracotta` is a dark-scheme palette — a dark
  terracotta-orange background (hue ~19deg, issue #400: more orange than brown) with a light cream font. Headings
  are Merriweather and body text Inter in every theme (issue
  #397; the library never fetches fonts — hosts load them or
  the Georgia/system-ui fallbacks apply). All three are PROPOSAL: Samir has not settled them. Their
  backgrounds are not flat: each carries a circular radial
  gradient (`--wd-bg-image`, issues #394/#397) — very light at
  the centre, clearly darker towards the border (centre +12,
  edge −10 HSL lightness, edge stop at 80%), smooth multi-stop —
  painted on the deck and on every screen element over the flat
  `--wd-color-bg` base colour; `light` and `dark`
  stay flat (`none`). Pinned per-screen theme classes (§11.3)
  carry the same gradient from the same token map. Each theme is a token
  set (background / background image / panel / ink / muted / border / accent,
  plus its font stacks and its panel border width) from
  `policies/design-tokens.json`; the generator fails loudly if
  any colour token lacks a value for any listed theme, and the
  `Theme` type in core is the same list, so a theme added in
  one place without the other fails the build. Every palette
  passes AA on the pairs that matter — ink and accent on panel
  and on background, muted on background — computed from the
  token values, not asserted as strings (the test recomputes
  the WCAG ratios): ocean 8.0 / 5.7 ink / accent on bg,
  rose 9.4 / 6.5, terracotta 12.7 / 7.4. The gradient stops keep
  AA too: ink / muted / accent at the centre and edge stops are
  ocean 9.9/7.2/7.1 and 6.6/4.8/4.7, rose 10.6/7.4/7.3 and
  6.8/4.8/4.7, terracotta 7.8/4.9/4.6 and 17.1/10.7/10.0. A `theme:` value that is
  not a built-in name MUST be ignored (the default `light`
  applies) and MUST NOT be an error (§3.3). A theme composes
  with `class:` overrides (§11.3): a class still wins over the
  theme for its screen — `class: dark` always means the dark
  palette, whatever the deck theme is, and the built-in
  per-screen theme classes (§11.3) pin a whole theme to a
  screen. There is no theme-switcher UI in v0.1: the central
  theme is frontmatter-only.

- `columns` is the deck-level column maximum (§4.2, §7.2): the
  largest column count the layout may use, 1–4. It is a
  maximum, not an exact count — a narrow container still
  falls back by width, so `columns: 4` on a phone renders one
  column, and a portrait tablet renders one column whatever
  the author's maximum is (§7.2 rule 3). It is a top-level key, NOT part of `defaults:` (a
  `columns` key inside `defaults:` MUST be ignored). A
  Section marker (§2.4) or a screen marker (§4.1) may
  override it per Section or per screen; a malformed value
  MUST be ignored and an out-of-range integer MUST clamp
  into 1–4 (`0` → 1, `9` → 4).

- `auto-advance` is the deck-level auto-advance delay (§6.8):
  the number of seconds between steps, e.g. `10` or `10s`.
  It is a top-level key, NOT part of `defaults:` (an
  `auto-advance` key inside `defaults:` MUST be ignored). A
  screen marker's `auto-advance:` (§4.2) may override it per
  screen — screen wins over deck, per property. `off` (or `0`)
  means off for that screen even when the deck has a default.
  A malformed value MUST be ignored and a delay above one
  hour MUST clamp into 0–3600s (§3.3).

- `controls` is the nav-bar behaviour (§6.5): `auto` (the
  default) hides the bar from the first paint and shows it on
  pointer activity; `always` keeps the old behaviour — visible
  on load, auto-hide after idle on desktop, never auto-hide on
  touch. It is a top-level key, NOT part of `defaults:` (a
  `controls` key inside `defaults:` MUST be ignored). A
  malformed value MUST be ignored (§3.3) and the default
  `auto` applies.

- `defaults` is the deck-level reveal default (§4.3). It holds
  only `reveal`, `effect`, `duration`, and `direction` —
  `sequence` is never a deck default, because it is per-screen
  (§4.2). An unknown key inside `defaults` MUST be ignored.
- `stylesheets` is the canonical key for an external stylesheet
  (§11.4). There is no singular `stylesheet` key: one stylesheet
  is a one-item list. Relative paths resolve against the deck's
  URL; remote URLs MUST be `https`. Stylesheets are listed in
  load order; the first listed loads first.
- `variables` declares deck variables (§12.3): types, defaults,
  labels, validation, and formatting for placeholders elsewhere
  in the deck. Declarations are optional; undeclared placeholders
  are auto-discovered. Frontmatter values other than the
  `variables:` declarations themselves MAY contain placeholders
  (§12.4), resolved before the key's ordinary validation.
- Unknown keys MUST be ignored, never an error. If both frontmatter
  `title` and a first `#` heading exist, frontmatter wins.

Note: a frontmatter block is not a screen boundary. The `---` that
closes frontmatter is a YAML fence, not structure (§2.2).

### 2.2 Screen delimiter

`***` on its own line (column 0, optional trailing spaces)
starts a new screen (epic #371, Approach F). Headings do NOT
start a new screen. A file with no `***` is a one-screen
deck. Consecutive `***` lines with nothing between them
produce no empty screen (§1.1). A `****` Section separator
(§2.4) also implies a screen break. Inside a fenced code
block, `***` is literal code, never a delimiter — as are all
the structural symbols in this section.

`---` is a horizontal rule only, exactly as in Markdown: it
renders as a rule inside a panel or screen and never starts
a screen. There is no alias: decks written with `---`
screens, `-----` sections, or `+++` panels (Approach E)
migrate to `***` / `****` / `**` — a hard switch, accepted
pre-1.0 (Q3–Q4 in `docs/prd/delimiter-standard.md` §9).

### 2.3 Screen titles

The first `#` or `##` heading inside a screen, if any, is the
screen's title. A screen MAY have no title. The title is removed
from the panel flow — it is the screen heading, not a panel.

Exception: the deck's first `#` heading, when it is also the deck
title (§2.1), is both deck title and first screen's title.

### 2.4 Sections

A Section is opened with a four-asterisk separator carrying
its title (epic #371, Approach F, Q5):

```markdown
**** Why it matters

# Why it matters

* ...
```

- `**** <title>` starts a new Section with the given title and
  implies a screen break: the content after it is the Section's
  first screen. Parameters ride after a semicolon in marker
  grammar (§4.1): `**** Proof; class: dark; reveal: step` —
  the same parameters, cascade, and class inheritance as the
  legacy marker below. A bare `****` with no title opens an
  unnamed Section.
- The legacy HTML comment marker means the same and is kept
  forever (decision D8):

  ```markdown
  <!-- section: Why it matters -->

  # Why it matters

  * ...
  ```

- `<!-- section: <title> -->` starts a new Section with the given
  title. The marker MUST appear before any content of the screen
  it opens (at the top of a screen, or at the top of the file).
- The marker MAY carry semicolon-separated parameters, in the same
  grammar as reveal markers (§4.1): `reveal`, `effect`, `duration`,
  `direction`, `columns`, and `class`. These are the Section's reveal defaults (§4.3), its column
  maximum (§4.2), and its class (§11.3):

  ```markdown
  <!-- section: Why it matters; reveal: step; effect: slide-in; duration: 250ms; columns: 2; class: dark -->
  ```

  The first value is always the Section title; there is no bare
  mode value in a section marker, so the mode is set with the
  `reveal:` key. `sequence` is NOT a section parameter — it is
  per-screen only (§4.2).
- A Section title is plain text; Markdown formatting inside a
  Section title is not supported. On the legacy marker it MUST
  be non-empty; on the separator, an absent title means an
  unnamed Section.
- A deck with no Section separator or `section:` marker is a
  single unnamed Section containing all screens.
- A second Section opener (separator or marker) before any
  screen content of the current Section (i.e. two openers in
  a row) is an author error the parser MUST tolerate: the
  later opener wins, the earlier empty Section is dropped.

### 2.5 Panels

Panels are the top-level blocks of a screen, in document order.

- The top-level `*` list items of a screen become its panels,
  in order. Three `*` bullets → three panels. Six → six.
  Only `*` makes panels (Approach F, Q2/Q11).
- A top-level `-` or `+` list is a **plain list**: bullets
  rendered directly on the screen background, no card, one
  block revealed as one step, in document order among
  panels (Q9). A list is all-plain or all-panel: a marker
  change mid-list starts a new block; nested sub-bullets
  keep their parent's kind regardless of marker (Q10).
  Ordered lists (`1.` / `1)`) are plain lists like `-`.
- A paragraph, image, blockquote, code block, or table at screen level
  (not inside a list) is a panel too, in document order. Mixed
  lists and prose in one screen are allowed; order is document
  order.
- A `**` line separates multi-block panels (epic #371,
  Approach F, Q1): every block after it, up to the next
  `**`, `***`, `****`, layout fence (§2.9), or end of
  screen, belongs to that one panel — a multi-block panel
  with no list indentation. Separator semantics: the first
  panel on a screen needs no introducer, and `**` appears
  only between panels. Wrapper-style use is tolerated:
  empty runs before, after, or between consecutive `**`
  separators create no blank panel (§3.3). Inside a layout
  column, `**` separates that column's panels (its rows)
  exactly as on a screen. A `**` panel's kind is determined
  by its dominant content, as for list items below.
  Per-panel attributes use the existing markers (§4.1–§4.2)
  placed before the panel.
- An image at screen level renders directly on the screen
  (issue #361): no panel card chrome, the whole image visible
  and uncropped (`object-fit: contain`), spanning the full
  content width in document order as its own step; a single
  such image fills the content area under the title. Its title
  (`![alt](src "Title")`) is a visible caption under the image;
  the alt stays alt text. An image inside a list item stays in
  that item's card, cropped as before — the author chose a card
  by putting it in a `*` bullet.
- A table at screen level is one panel (issue #338): its own step,
  with a `<caption>` carrying the screen's title. A table inside
  a list item stays in that item's panel — no caption there, and
  the parser MUST NOT split it into an extra panel.
- A heading immediately followed by a paragraph — blank lines
  allowed, no other block between — is one panel, not two: the
  heading is the panel's lead-in and the paragraph its body.
  The panel's text is the two blocks' text together, so the
  font fit counts both. A comment between them breaks the
  grouping, so a per-panel reveal marker there still addresses
  the paragraph's own panel.
- A list item's **kind** is determined by its dominant content:
  an item containing only an image is an `image` panel; an item
  containing a fenced code block is a `code` panel; an item
  containing only a blockquote is a `quote` panel; anything else
  is a `text` panel. A panel's kind is a hint to the layout
  engine and renderer, not a separate layout mode.
- A `<!-- video: <url> -->` line on its own is a video panel
  (§3.2): the URL becomes a player — a YouTube/Vimeo URL an
  `<iframe>`, a local .mp4/.webm a `<video>`. A non-allowlisted
  URL is a text panel with the URL as a link, never an embed.
  A paragraph and a fenced code block that follow the marker
  with no blank line between join the video's panel (issue
  #234) — a caption and its snippet sit in the same card as
  the player. A blank line ends the panel, like it ends a
  paragraph; any other block (another video, a heading, a
  list, a comment) ends it too. A `video:` marker inside a
  list item is literal text, not a player.
- A list item MAY contain inline Markdown (bold, italic, code,
  links) and at most one block element (one paragraph, one image,
  or one code block) in v0.1. Further blocks inside one item are
  rendered inside the same panel in order; the parser MUST NOT
  split them into extra panels.

### 2.6 Nested lists

Nested lists render inside their parent panel (settled, brief
§15.7). A nested list is never a panel of its own and never a
step of its own in v0.1. The parent panel renders its nested list
as a sub-list, with the renderer's standard nested-list styling.

### 2.7 What the parser MUST NOT do in v0.1

- Speaker notes ARE parsed (§4.4): a `notes:` comment at the top
  of a screen lands on `Screen.notes` and is shown only in the
  presenter view (§6.7) — never in the deck. Presenter mode and
  timers are renderer features (§6.7), not parser features.
- Per-panel layout directives (`layout: 2-col`, `size: large`):
  not supported. Authored layout exists only as the symbol
  notation of §2.9 (`::::`/`:::`), never as English keywords
  or per-panel size directives. Outside an authored region
  the engine decides layout; the author decides content and
  order.
- HTML embeds (other than the `section:`, `reveal:`, and `video:`
  comment markers defined here), plugins: not supported by the
  spec. A renderer MAY pass through raw HTML at its own risk; the
  spec does not bless it and a second renderer is not required to
  match it. Video embeds ARE supported — via the `video:` marker
  (§3.2), not via raw HTML. Custom CSS classes ARE supported — via style scope by position
  (#416): one `<!-- class: ... -->` form at document/section/
  screen/panel/column level (`docs/prd/style-scope.md`), plus the
  inline CSS block (§2.8). `panel-class:` is removed and diagnosed.
- Tables are supported (§3.2): a GFM pipe table renders as content
  *inside* a panel, in a horizontally scrolling wrapper (§7.4).
  Footnotes and math: if the Markdown parser supports them, they
  render as content *inside* a panel. Layout does not special-case
  them in v0.1.

### 2.8 Inline CSS block

A fenced ```css block as the LAST block in the file is the deck's
inline stylesheet:

````markdown
```css
.hero { background: #111; color: #fff; }
```
````

- The renderer MUST extract the block's text into `Deck.styles`
  (§1.1) and remove the block from the content: it never becomes
  a screen or a panel, and it MUST NOT count as content for
  layout (§7).
- Only one such block is recognised. If a ```css block is not
  the last block in the file, it is ignored as a stylesheet and
  renders as an ordinary code block (error-tolerant, §3.3). A
  deck with no trailing ```css block has `styles` = `''`.
- Inside the block, `@import` rules and `url()` references to
  external resources MUST be ignored by the renderer in v0.1 —
  not an error, the deck still renders. The external stylesheet
  (§11.4) is the way to load outside CSS.
- The block is presentation only (§11.2): it MUST NOT hide
  panels or change the step count.
- The trailing CSS block is a deck-variables context (§12.4):
  placeholders in selectors, declaration values, and explicit
  CSS fragments MUST be resolved and validated before the
  stylesheet is sanitised (§11.2, §12.9). This is the one
  fenced-code context that is not literal, because the block is
  a stylesheet, not displayed code; ordinary code spans and
  code blocks remain literal (§12.2).

### 2.9 Authored layout — columns and rows

When a screen needs authored layout — unequal columns, a
column subdivided into rows — the author opens a layout
region (epic #371, decisions D4–D6, D9–D11, D13):

```markdown
<!-- reveal: step -->

# The offer

:::: 2:1
## Everything in one file

Write Markdown. Walkdown lays it out for the rectangle you
actually have — phone, tablet, or projector.

:::
**Proof** — 27 screens, one file.

**

**Price** — free and open source.

**

**Plan** — write, walk, share.
::::
```

- `::::` on its own line opens a region and `::::` closes it —
  the only paired construct in the notation, necessary so the
  parser knows where authored layout ends and full-width
  panels resume. Ratios ride on the opening fence as shares:
  `:::: 2:1` (normalised; absent = equal shares; one share per
  column, in authored order). Shares are relative — `2:1`,
  `4:2`, and `66:33` are the same layout. Percentages are not
  part of the notation.
- Inside a region, `:::` on its own line is a pure column
  separator: it appears only *between* columns, never before
  the first — the first column is implicit, exactly as the
  first panel is (§2.5). Column contents are ordinary panels
  — `*` bullets, screen-level blocks, `**`-separated runs,
  and plain `-`/`+` lists —
  stacking as rows, sized to content (decision D11: no row
  shares). A `:::` outside a region is literal text (§3.3).
- One level of columns per region (decision D4): columns
  inside columns are not part of the notation. A screen MAY
  contain more than one region. Panels before a region are
  full-width above it and panels after it are full-width
  below it (decision D10).
- Authored columns win over the `columns:` cap (decision
  D9): the cap (§4.2) governs only the engine grid. The
  minimum readable column width and the portrait collapse
  still apply (§7.2): authored columns hold while every
  column stays at or above the 260px minimum and the
  container is not portrait ≤1024px; otherwise columns stack
  in document order, ratios are ignored, rows become ordinary
  panels, and the screen scrolls internally as today (§7.4).
- Direction (decision D13): authored order is reading order.
  In a right-to-left deck the first-authored column sits on
  the right and reveals first, and each ratio share binds to
  its column in authored order — the `2` in `:::: 2:1`
  belongs to the first-authored column, not the leftmost one.
  Implementation MUST use logical flow and MUST NOT pin
  explicit left-to-right placement. Ratio digits are ASCII,
  as in Markdown itself.
- Reveal: steps reveal panels in document order (full-width
  panels and column panels interleaved as written; within a
  region, column-major). `<!-- reveal: all -->` at the top of
  a column makes that column a single reveal unit (§1.3,
  §4.1); the default is panel-by-panel (decision D6).
  `sequence:` continues to address panels by flat document
  index (§4.2). A marker comment at the top of a column
  describes that column; marker comments remain the sole
  attribute channel (decision D7) — there are no fence
  attributes and no `**`-line parameters.
- Font-fit is computed once per screen from total content
  (§7.2 rule 4), with characters-per-line measured at each
  panel's resolved width — its column's share at wide sizes,
  full width when stacked. The fit uses the current
  arrangement, re-runs on resize, and never changes on step
  change. The 14px floor and 80px ceiling are untouched.
- Errors (§3.3): an unclosed `::::` region closes at the next
  `***`, `****`, or end of file. A ratio whose share count
  differs from the column count is normalised over the
  columns present (missing shares = 1). Empty panels,
  columns, and regions are dropped. Nothing swallows content.

## 3. Parsing

### 3.1 Pipeline

```
Markdown text
  → frontmatter extraction (§2.1)
  → inline CSS block extraction (§2.8)
  → Section/screen splitting on `****` / `***` (§2.2, §2.4)
  → per-screen: section marker, title, reveal marker, blocks
  → blocks → panels (§2.5, §2.6), layout regions grouped (§2.9)
  → defaults resolution (§4.3) — each Screen.reveal fully computed
  → steps derived (§1.3)
  → Deck model (§1.1)
```

The parser MUST be a pure function of the Markdown text: no DOM,
no viewport, no network. The same text MUST always produce the
same model. Deck-variables compilation (§12.5) is likewise a
pure function of template text plus supplied values: it resolves
placeholders contextually and then uses this pipeline for the
resolved deck. Stylesheet *fetching* is not parsing: the parser
records the `stylesheets` list from frontmatter, and the renderer
fetches those URLs (§11.4). The parser never fetches anything.

### 3.2 Markdown parser choice

Settled (see §10.1): a hand-rolled parser over a small
Markdown subset (`packages/core/src/parser.ts`, with
`markdown.ts` and `marker.ts`). The parser MUST support:
CommonMark headings, lists (including nested), emphasis, inline
code, fenced code blocks, links, images, blockquotes, and thematic
breaks.

A `#` heading inside a panel MUST render as `<h2>`, never `<h1>`:
the screen title is the only `<h1>` (§2.3), so panel content MUST
NOT contain an `<h1>` (issue #90). Deeper heading levels are
unchanged.

Links are a trust boundary: only `http:`, `https:`, `mailto:`,
relative, and fragment URLs become live links. Any other scheme
(`javascript:`, `data:`, `vbscript:`, …) MUST render as plain text
— the link text stays, the URL is dropped, no `<a>` is emitted
(issue #83). A third-party deck loaded via `src` MUST NOT be able
to produce a live `javascript:` link. A link URL MAY contain
balanced parentheses: the destination runs to the `)` that closes
the outermost pair, so `[a](https://example.com/a_(b))` is one link
to the full URL with no stray `)` left over (issue #106). A link
MAY carry a double-quoted title after the destination:
`[text](https://example.com "Title")` renders a live link with a
`title="Title"` attribute (issue #107). The allowlist check applies
to the full URL, title or not — a titled `javascript:` link MUST
still render as plain text.

An image MAY carry a double-quoted title after its source:
`![alt](src "title")` MUST render as an `<img>` with `alt`,
`src`, and `title` attributes (issue #124). A malformed title
means no image at all — the text stays literal (§3.3). An image
source MAY contain balanced parentheses: the source runs to the
`)` that closes the outermost pair, so
`![alt](https://example.com/a_(b).png)` is one image with the
full source and no stray `)` left over (issue #126). An image
source is tokenised before the emphasis passes, so an underscore
pair in the source is not rewritten into emphasis:
`![alt](https://example.com/a_b_c.png)` renders with the full
source intact (issue #128).

Hard breaks (issue #336): a line ending in two or more spaces, or
in a single trailing backslash, is a hard break — it renders as
`<br><br>`: a line break plus one blank line (issue #341). The
blank line is markup, not CSS: no CSS on a `<br>` can create it —
`display`, `margin`, `height`, `content`, and `::after` on a
`<br>` are all ignored by Chromium (probed 2026-12-11: every
spelling leaves the sentence gap at exactly one line-height),
so a second `<br>` is the only mechanism that renders the gap
in every browser. A plain single newline still collapses to a
space, as before. A raw `<br>` in deck text stays escaped literal
text, never an element. A trailing backslash at the end of a
block — no following line — stays literal, as does an even number
of trailing backslashes (the first escapes the second, so `foo\\`
at a line end is a literal backslash, not a break). Hard breaks
apply in list items and paragraphs, including inside blockquotes,
which render through the same path; fenced code blocks and inline
code spans are unaffected. Trailing spaces are invisible in most
editors and some tools strip them on save — the backslash
spelling is the visible alternative, and authors who edit in such
a tool should use it. The font-fit counts one extra line-height
of height per hard break (§7.2, issue #341): a break is a blank
line in the rendered panel, so the estimate must count it or the
fit picks a size that overflows.

Tables (issue #338): GFM pipe tables. A table is a header row, a
separator row, and zero or more body rows, one row per line; every
row line MUST start with a `|` (a trailing `|` is optional). The
separator row's cells are dashes with optional colons — `:---`
left, `:---:` centre, `---:` right, `---` left (the default) —
and its cell count MUST match the header's, or the lines are not
a table at all and stay literal text (§3.3). A cell's text is
inline Markdown (bold, italic, code, links, images); a `\|`
inside a cell is a literal pipe, and a `|` inside a code span
does not split the cell. There are no rowspans, colspans, or
nested tables: a row with fewer cells than the header is padded
with empty cells, extra cells are dropped. A table interrupts a
paragraph — no blank line is needed before it — and a blank line
ends it. Tables render inside a panel (§2.5): a standalone table
is one panel with a `<caption>` carrying the screen's title; a
table inside a list item stays in that item's panel, with no
caption. Raw HTML table tags in deck text stay escaped literal
text, never elements.

A video marker is a `<!-- video: <url> -->` comment line on its
own (§2.5, issue #163): the URL becomes a player. The paragraph
and fenced code block that follow it with no blank line between
join the same panel (§2.5, issue #234). A YouTube URL
(`youtube.com/watch`, `youtu.be`, `/embed/`, `/v/`, `/shorts/`)
or a Vimeo URL (`vimeo.com`, `player.vimeo.com/video/`) renders
an `<iframe>` to the privacy-enhanced embed
(`youtube-nocookie.com`, `player.vimeo.com`); a local relative
path to an `.mp4` or `.webm` renders a `<video>` element with
native controls. The allowlist is https only, and only those
hosts and those local paths: any other URL — an http video URL,
a remote .mp4, a non-video host — MUST render as a text panel
with the URL as a link, never an embed (the link allowlist above
still applies, so a `javascript:` URL renders as plain text).
The player is 16:9 at full panel width, capped at the image
max-height (`min(45vh, 1000px)`), and loads lazily — the iframe
and the `<video>` carry `loading="lazy"`, the `<video>` also
`preload="metadata"`, so nothing downloads until the screen is
showing and the reader presses play. A local clip MAY ship a
poster image named `<name>-poster.jpg` beside the clip; when
present it is the `<video>`'s `poster`, so the player shows the
clip's title card instead of a black box before first play
(§2.5, issue #181). The URL is the first
whitespace-separated token after `video:`; anything after it is
ignored.

### 3.3 Error tolerance

Walkdown is a reader's tool: a deck with a mistake in it MUST
still render as far as possible.

- An unclosed HTML comment marker is treated as plain text, not
  a marker.
- A malformed `reveal:` or `section:` marker (bad syntax, unknown
  values) is ignored for that marker only, with the defaults of
  §4.3 applying. The rest of the deck parses normally. A malformed
  `defaults:` map in frontmatter is ignored for the bad key only.
  A `video:` marker with an empty URL is ignored (§3.2); a
  `video:` marker with a non-allowlisted URL is not an error —
  it renders as a text panel with the URL as a link.
- A ```css block that is not the last block in the file is
  ignored as a stylesheet (§2.8). `@import` and external `url()`
  inside the inline block are ignored (§2.8). A stylesheet that
  cannot be fetched is a renderer degradation (§11.4), not a
  parser error — the deck still renders.
- Unknown frontmatter keys are ignored (§2.1). Unknown reveal
  parameters are ignored (§4.2).
- Delimiter mistakes degrade, never swallow content (§2.9):
  empty runs around `**` separators create no blank panel;
  an unclosed `::::` region closes at the next `***`,
  `****`, or end of
  file; a `:::` outside a region is literal text; a ratio
  whose share count differs from the column count is
  normalised over the columns present (missing shares = 1);
  empty panels, columns, regions, and Sections are dropped.
  Inside fenced code blocks every structural symbol is
  literal.
- A deck that parses to zero screens (empty file, frontmatter
  only) is an error the renderer MUST surface as an empty-deck
  state, not a blank page and not a crash.
- A missing, invalid, or unresolvable deck variable MUST NOT
  throw or blank the deck while presenting. It produces a
  diagnostic and the degradation in §12.7; strict export MAY
  fail instead (§12.12).

## 4. Reveal markers — grammar

### 4.1 Form

A reveal marker is an HTML comment at the top of a screen (before
its first panel), with `key: value` pairs separated by semicolons.
Commas are used only inside a property's value — for the
`sequence` list (see §4.2). One character does one job: `;`
separates properties, `,` separates values inside a list.

```
<!-- reveal: step; effect: fade-in; duration: 1s -->
```

Formally:

```
marker    := "<!--" WS "reveal" ":" param-list WS "-->"
param-list:= param (";" param)*
param     := key ":" value | bare-value
bare-value:= "step" | "all"
key       := "sequence" | "effect" | "duration" | "direction" | "columns" | "class" | "background" | "id"
value     := <text up to the next ";" or "-->">
```

Rules:

- The **first** parameter MAY be a bare value (`step` or `all`);
  it sets the mode. If no bare value is given, the mode is `step`
  when any other parameter is present, and `all` when the marker
  is absent entirely. `columns` is the exception: it is a layout
  setting, not a reveal parameter (§4.2), so a marker with only
  `columns:` leaves the mode at its default — like `class:` and
  `background:`, they must not flip a screen into step-reveal on
  their own.
- A `sequence` value is a comma-separated list of 1-based panel
  indices, e.g. `sequence: 3, 1, 2`. The commas inside it are
  part of that one value; they do not start a new parameter.
  Every other parameter takes a single value with no commas.
- Whitespace around keys, colons, semicolons, commas, and values
  is ignored. Keys are case-insensitive; values are
  case-insensitive where they are names (`fade-in`),
  case-sensitive where they are durations or numbers.
- A screen MUST have at most one reveal marker; if two appear,
  the first wins and the second is ignored.
- A `reveal:` comment line anywhere else in a screen — after
  the title, or between panels — is a **panel marker**: it
  applies to the next panel only, and only its `effect`,
  `duration`, and `id` (§12.8) take effect. `mode`, `sequence`, `direction`,
  `columns` and `background` in a panel marker are ignored; `class` obeys position scope (#416):
  they are screen-level settings. `stack` as a panel marker's
  effect is likewise ignored — `stack` is screen-level only
  (§4.2): the panel falls back to the screen's effect, while a
  duration in the same marker still applies. A panel marker
  before the first panel of a screen is the screen's marker
  instead (it sits at the top of the screen), so a panel marker
  for the first panel goes after the screen title. A panel with
  no marker inherits the screen's effect and duration.

  A panel's own classes are NOT part of a reveal marker: a
  `class:` key inside a panel marker is ignored, like the other
  screen-level keys above. Per-panel classes have their own
  comment, `<!-- class: ... -->` (§4.2) — on the panel's own
  lines, or on its own line immediately before the panel.

- A `reveal:` comment at the top of a layout column (§2.9) —
  the first thing in the column, before its first panel — is
  a **column marker**: `<!-- reveal: all -->` there makes the
  whole column a single reveal unit (§1.3, decision D6).
  It is the one position where a bare `all` below screen
  level takes effect; in an ordinary panel marker the mode
  stays ignored, as above. Other parameters in a column
  marker follow panel-marker rules (effect/duration apply to
  the unit's arrival). Marker comments are the sole attribute
  channel at every level — Section, screen, panel, column
  (decision D7).

### 4.2 Parameters

| Parameter | Values | Default |
| --------- | ------ | ------- |
| mode (bare first value) | `step` \| `all` | `all` (no marker) |
| `sequence` | list of 1-based panel indices, e.g. `2, 1, 3` | document order (`1, 2, 3, …`) |
| `effect` | `fade-in` \| `slide-in` \| `zoom-in` \| `stack` \| `none` | `fade-in` |
| `duration` | CSS time, e.g. `1s`, `250ms` | `300ms` |
| `direction` | `left` \| `right` \| `up` \| `down` | `left` |
| `columns` | integer 1–4 | `3` (the token default cap) |
| `class` | space-separated class names, e.g. `hero dark` | none |
| `panel-class` | removed (#416): diagnostic, ignored; use `<!-- class: ... -->` above the first panel | none |
| `background` | a CSS colour or an image URL, e.g. `#0B2545` or `./images/title.jpg` | none |
| `auto-advance` | seconds (number, optional `s` suffix) or `off` | none |
| `id` | identity token (`[A-Za-z0-9][A-Za-z0-9._-]*`), structural identity (§12.8) | source position |

- `sequence` lists the order panels reveal in. It MUST contain
  each panel index exactly once to be valid; an invalid sequence
  (missing, duplicate, or out-of-range index) is ignored in full
  and document order is used. The sequence does not change panel
  positions on the screen — only the order they appear in.
  Indices are flat document order, including panels inside
  layout regions (§2.9); a column reveal unit (§4.1) arrives
  when its first panel's turn comes, bringing the whole
  column with it.
  Example: `<!-- reveal: step; sequence: 3, 1, 2; effect: fade-in; duration: 1s -->`
  reveals panel 3 first, then panel 1, then panel 2.
- `effect` names the enter animation (§8). `none` means panels
  appear instantly; steps still advance. A single panel can
  override the effect (and the duration) with its own reveal
  marker (§4.1); the screen's effect is the fallback.
  `stack` is the one effect a single panel CANNOT take: it is
  screen-level only (§4.1, §8).
- `direction` is the direction a `stack` front card flies when
  it is dismissed (§8): `left`, `right`, `up`, or `down`. It
  cascades like `effect` and `duration` (§4.3) and defaults to
  `left`. An invalid value is ignored and the default used. On
  any screen whose effect is not `stack`, `direction` is
  ignored — it changes nothing.
- `columns` is the maximum column count the layout may use
  for this screen (§7.2 rule 3): an integer 1–4, default 3
  (the token cap). It is a MAXIMUM, not an exact count — the
  layout still picks the largest count up to it where each
  column stays above the minimum readable width, so
  `columns: 4` on a phone renders one column and a 2-panel
  screen never renders more than two. A portrait tablet also
  renders one column whatever the author's maximum is (§7.2
  rule 3). It cascades like the
  reveal settings (§4.3): frontmatter `columns:` (§2.1) sets
  the deck default, a Section marker's `columns:` (§2.4) the
  Section's, a screen marker's `columns:` the screen's —
  screen wins over Section over deck, per property. A
  malformed value MUST be ignored and an out-of-range integer
  MUST clamp into 1–4 (`0` → 1, `9` → 4). Fewer columns mean
  more rows and smaller fitted type (§7.2 rule 4); a hero
  screen (one panel) and a `stack` screen (one column by
  construction) are unaffected by it. It is a layout setting,
  not a reveal setting: it never changes mode, sequence,
  effect, or duration — and, unlike the reveal parameters, a
  marker with only `columns:` does not flip the mode to `step`
  (§4.1). Authored layout regions (§2.9) are exempt from the
  cap (decision D9): an author who wrote three columns asked
  for three columns, and the cap governs only the engine
  grid — the 260px minimum and portrait collapse (§7.2)
  still apply to authored columns.
- `stack` lays a screen's panels out as a pile — a card deck —
  instead of a grid (§8): the front card is in flow, the cards
  behind peek at the top edge, scaled down and shaded darker
  per level, and only the front card plus two behind are ever
  visibly distinct. The pile fills the screen's available
  width and height above the bottom nav bar: the pile
  stretches to fill the height, the front card stretches to
  fill the pile, the cards behind stretch to the front card's
  height, and each card's content is centred vertically in
  the card. The type is sized for the LONGEST panel alone
  (§7.2 rule 8), not the total text of all panels. The pile
  order follows the reveal order:
  the first panel in `sequence` order is on top, so a stack
  screen with a `sequence` deals its cards in sequence order.
  Step count is unchanged: step *k* of a stack screen shows
  the pile with the first *k* cards already dismissed (§5).
- `duration` is the enter animation duration for each panel.
  Values outside 0–2000ms MUST be clamped into that range.
  A malformed duration is ignored and the default used. A
  `stack` screen's step runs at half this duration (§8, issue
  #147): the dismiss, the promote, and the level shift share
  the halved duration.
- `class` is style scope by position (#416, `docs/prd/style-scope.md`):
  above the first delimiter = document (document wins, whatever
  the delimiter); above `****` = that section; above `***` =
  exactly that screen; inside a container = that container only;
  above a panel = that panel and following panels on the
  screen/column (panel-run asymmetry); inline = that panel only;
  above `::::`/`:::` = region/following column. Classes stack
  outer to inner, deduped; theme pins innermost-scope-wins.
  `panel-class:` is removed: diagnostic, ignored. Class names are
  space-separated; invalid tokens MUST be ignored. Discoverability
  (Q9): the Markdown preview shows a scope chip per screen/panel
  naming active classes by origin level; a scope covering zero
  containers MUST warn (`style-scope-empty` on `Deck.diagnostics`)
  and apply nowhere.
- `background` paints a full-bleed image or colour behind a
  screen (§2.5, issue #166), for title screens and section
  dividers — a first-class author control instead of hand-written
  CSS. A `#hex`, functional (`rgb(`, `hsl(`, …), or named colour
  is a colour; anything else is an image URL. The value is
  emitted verbatim into `background-image: url(…)` (an optional
  `url(…)` wrapper is unwrapped first) and resolves against the
  page URL, exactly like image and video sources (§2.5) — a
  relative path is relative to the page serving the deck, not
  to the deck file. A remote image MUST be `https:`; `http:`,
  protocol-relative (`//host/…`), and `data:` values are
  ignored. A value that is neither a colour nor an image URL
  MUST be ignored, never an error (§3.3). The background is
  behind the content, not part of the layout: it MUST NOT change
  the fit (§7.2) — the same screen fits at the same size with
  or without one. It is screen-level only: it does not cascade
  from Sections and is not a frontmatter default. **Text
  contrast is the author's responsibility**: the renderer does
  not lighten panels or text over a background — an author
  choosing a dark image MUST make the title and panels readable
  on it (a light panel over the image, or a `class:` that
  restyles the screen). **Exception (§7.4, issue #237): a hero
  (single-panel) screen's image background is not painted under
  a dark-scheme theme** — the hero title's colour is the theme's,
  not the author's, so a light image under a dark theme leaves
  the title unreadable (the demo cover's pale title-bg.svg under
  terracotta put cream `#FFF3E0` on pale aqua, ≈ 1.0:1); the
  screen falls back to the theme background instead, and the
  title stays legible (cream on the terracotta background is
  13.3:1). Colour backgrounds still paint on heroes, and image
  backgrounds still paint on non-hero screens: a colour is the
  author's explicit choice, and on other screens the author
  owns the contrast. Entering a background-image screen
  MUST NOT bring back the white flash: the deck-background sync
  (§8, issue #159) paints the deck with the same image while
  the screen fades in, so the bleed-through matches the
  incoming screen.
- `auto-advance` sets the delay between steps for this screen
  (§6.8): a number of seconds, with an optional `s` suffix
  (`10`, `10s`, `2.5`). It overrides the deck frontmatter
  default (§2.1) per property — a screen that sets only
  `auto-advance` overrides only that. `off` (or `0`) means
  this screen never advances on its own, even when the deck
  has a default. A malformed value MUST be ignored (the deck
  default applies) and a delay above one hour MUST clamp into
  0–3600s, never an error (§3.3). It is a behaviour setting,
  not a reveal setting: it never changes mode, sequence,
  effect, or duration — and, like `columns:`, a marker with
  only `auto-advance:` does not flip the mode to `step`
  (§4.1). It is screen-level only: it does not cascade from
  Sections and is not part of `defaults:`.
- A panel's own class (§11.3, issue #165) puts class names on
  one panel only: `<!-- class: highlight -->`, either inline at
  the end of the bullet's own lines (`* point <!-- class:
  highlight -->`) or on its own line immediately before the
  panel (the same position as a per-panel reveal marker, §4.1).
  The two forms are the same marker: a class comment on a
  bullet's lines, and a class comment on its own line before
  any panel kind — paragraph, image, code, quote, or video.
  The marker is stripped before the panel is rendered, so it
  never reaches the panel's text or HTML. A `class:` comment
  inside a backtick code span is displayed text, not a marker.
  Unlike a `video:` marker, which creates a panel and MUST
  stand on its own line, a `class:` marker annotates the panel
  it rides on — that is why the inline form exists for classes
  and not for videos. A class comment before the screen title
  scopes inside the screen (#416); a panel-run class goes after
  the title, above the first panel. The panel element carries
  panel-run classes first, then its own inline classes. An
  inline class MUST NOT change its neighbours.
- Unknown keys MUST be ignored, never an error — this is how
  the grammar extends without breaking old decks.

### 4.3 Defaults — the behaviour cascade

Reveal settings cascade from the deck down to the screen. The
two cascades in this spec are separate: this is the *behaviour*
cascade (which panels reveal, how, how fast). The *style*
cascade (which CSS applies) is §11.2. Do not conflate them.

Precedence, most local wins, **per property** (not whole-object
replace):

| Level | Source | Sets |
| ----- | ------ | ---- |
| 1 (lowest) | Spec base defaults | mode `all`, effect `fade-in`, duration `300ms`, direction `left`, sequence = document order |
| 2 | Frontmatter `defaults:` (§2.1) | `reveal`, `effect`, `duration`, `direction` |
| 3 | Section marker (§2.4) | `reveal`, `effect`, `duration`, `direction` |
| 4 (highest) | Screen reveal marker (§4.1) | mode, `sequence`, `effect`, `duration`, `direction` |

Rules:

- A level that sets only one property overrides only that
  property. Example: deck defaults say `effect: fade-in;
  duration: 500ms`, a Section says `duration: 250ms`, a
  screen says nothing — that screen reveals with `fade-in`
  at `250ms`. A screen that says `duration: 1s` keeps the
  deck's `fade-in`.
- `sequence` is NOT inheritable: only the screen's own reveal
  marker sets it, and it is validated per §4.2. A `sequence`
  key in frontmatter `defaults:` or in a section marker MUST
  be ignored.
- `columns` cascades the same way, per property, but it is a
  layout setting, not a reveal setting (§4.2): frontmatter
  `columns:` (§2.1) is the deck default, a Section marker's
  `columns:` (§2.4) the Section's, a screen marker's
  `columns:` (§4.1) the screen's — screen wins over Section
  over deck. The parser MUST resolve it at parse time like the
  reveal settings: `Screen.maxColumns` in the model (§1.1)
  carries the resolved value (absent = the default cap of 3),
  and the renderer MUST NOT re-resolve it.
- `auto-advance` cascades the same way, per property, but
  with only two levels (§6.8): frontmatter `auto-advance:`
  (§2.1) is the deck default, a screen marker's
  `auto-advance:` (§4.1) the screen's — screen wins over
  deck. There is no Section level and no `defaults:` level.
  The parser MUST resolve it at parse time like the reveal
  settings: `Screen.autoAdvanceMs` in the model (§1.1)
  carries the resolved value in milliseconds (0 = this screen
  is off, absent = no auto-advance anywhere), and the
  renderer MUST NOT re-resolve it.
- Style scope (#416) is separate from reveal: document, section,
  screen, panel-run, and inline classes stack outer to inner.
  It never changes mode, sequence, effect, or duration.
- The parser MUST resolve the cascade at parse time (§3.1):
  `Screen.reveal` in the model (§1.1) is fully computed, and
  the renderer MUST NOT re-resolve defaults. A fixture deck
  MUST parse to the expected resolved reveal settings (§9).

Base case, with no frontmatter defaults, no section parameters,
and no screen marker (or `<!-- reveal: all -->`): all panels
visible on arrival, one step for the screen. `<!-- reveal:
step -->`: one panel per step, `fade-in`, `300ms`, document
order, direction `left` (irrelevant unless the effect is
`stack`).

### 4.4 Speaker notes

A screen MAY carry speaker notes: author text (Markdown) for the
presenter, shown only in the presenter view (§6.7) and never in
the deck itself.

```
<!-- notes: Welcome the room: this deck explains Walkdown itself. -->
```

- **Form:** an HTML comment at the top of a screen (before its
  first panel), alongside the section and reveal markers — `notes:`
  followed by the note text. The text is taken verbatim, so
  semicolons and colons inside a note are just text: a note is
  NOT a reveal marker, and it does not split on `;` (§4.1).
- **One per screen:** the first `notes:` comment wins; a second
  is ignored. A `notes:` comment anywhere else in a screen —
  after the title, or between panels — is ignored.
- **Empty:** a `notes:` comment with no text means no notes
  (`Screen.notes` is absent).
- **Model:** the note lands on `Screen.notes` (§1.1) as raw
  Markdown; the presenter view renders it. Notes never become
  panels, never change the step count, and never appear in the
  deck's rendered HTML — a fixture deck with notes MUST parse
  to the same panels and steps as the same deck without them
  (§9).

## 5. Steps and reveal (runtime)

- Step *k* of a `step` screen shows the first *k* + 1 panels in
  reveal sequence; all other panels are hidden (not rendered
  off-screen, not merely transparent — hidden, so they take no
  space and are not focusable). Where a layout column is a
  reveal unit (§2.9, §4.1), the unit counts as one step and
  its panels arrive together; hidden column panels likewise
  take no space, so a column grows as its rows arrive and
  neighbouring columns do not move.
- The most recently revealed panel carries the
  `wd-panel--current` class (issue #297): on a step forward it is
  the newly revealed panel; on a jump it is the last panel in the
  reveal sequence up to the target step; on a step backward it is
  the last still-visible panel; on entering a new screen it is the
  screen's first panel; on a `stack` screen it is the front card.
  Exactly one visible panel carries it at a time. It is a hook
  with no default styling — authors opt in through their own deck
  stylesheet, e.g. `.wd-panel--current { outline: 2px solid
  var(--wd-color-accent); }`. The no-JS static render has no
  "current" panel and never emits the class.
- Moving **forward** one step reveals the next panel with its
  enter animation (§8).
- Moving **backward** one step hides the last revealed panel
  with the reverse of its enter animation, then — on the next
  backward step — moves to the previous screen at its last step
  (fully revealed).
- Focus survives a re-render: the panels rebuild on every step and
  screen change, so if focus is inside a panel when one happens,
  the renderer restores it afterwards — to the same element when
  its panel is still visible, otherwise to the screen region. On a
  stack screen the same rule covers the dismiss swap: a focused
  card that flies away leaves focus on the screen region (issue #79).
- On a `stack` screen (§4.2, §8) the step model is the same
  count with a different picture: step *k* shows the pile with
  the first *k* cards dismissed. Moving forward dismisses the
  front card — it flies away in the screen's `direction` over
  the screen's `durationMs` — and the next card rises to the
  front; moving backward re-deals the dismissed card, flying
  it back in from the same direction while the front card
  settles back down. The pile is a pure function of (screen,
  stepIndex): entering a stack screen, jumping to it, or
  deep-linking to `#/<screen>/<step>` shows the pile with the
  first *stepIndex* cards already dismissed, with NO animation.
  Animation happens only on a genuine step forward/back.
  A stack screen never scrolls on a step: the pile does not
  move vertically, so there is no reveal-scroll (§7.4) for it.
- Jumping (Start / End / deep link / dots) shows the target
  position with no per-panel animation: panels simply appear
  in their final state. A jump MUST NOT play *n* reveal
  animations in sequence.
- Re-entering a screen forward (after having left it) restores
  it at its last step (fully revealed), not at step 0 — unless
  the walk arrived there by Previous, in which case §6 applies.

## 6. Navigation — state machine

### 6.1 Inputs and their one job

Scroll and advance are separate inputs by design (settled, brief
§15.4). No input does both jobs.

| Input | Job |
| ----- | --- |
| Scroll wheel | Scroll within the current screen |
| `ArrowUp` / `ArrowDown` | Scroll within the current screen |
| Vertical swipe / drag | Scroll within the current screen |
| `ArrowRight` | Advance one step (Next) |
| `ArrowLeft` | Retreat one step (Previous) |
| `Space` | Advance one step (Next) — only when focus is on the screen region or the deck itself; when focus is on a control (button, link, menu item, media player, …) Space activates that control instead (issue #73; a focused video's Space toggles play, issue #181) |
| `PageDown` | Advance one step (Next) |
| `PageUp` | Retreat one step (Previous) |
| Click / tap, right half | Advance one step (Next) |
| Click / tap, left half | Retreat one step (Previous) |
| Horizontal swipe left | Advance one step (Next) |
| Horizontal swipe right | Retreat one step (Previous) |
| `Home` | Start — first step of the first screen |
| `End` | End — last step of the last screen |
| Click the step count | Open the navigation menu (§6.6) |
| `/` | Open the navigation menu (§6.6) — from any focus spot except a text input (`input`, `textarea`, `select`, contenteditable), where `/` types instead (issue #278 follow-up); the other single-letter shortcuts keep the non-interactive scoping below |
| `+` / `-` | Zoom type in / out (§7.3) |
| `P` | Pause / resume auto-advance (§6.8) — the same latched pause as the Pause / Resume button — only when focus is not on a control (button, link, input, media player, …), like Space (§6.1, issue #73) |
| `B` | Blank the screen to black (§6.9) — only when focus is not on a control (button, link, input, media player, …), like Space and `P` (§6.1, issue #73) |
| `W` | Blank the screen to white (§6.9) — same scoping as `B` |
| `O` | Open the overview grid (§6.10) — only when focus is not on a control (button, link, input, media player, …), like Space and `P` (§6.1, issue #73). The navigation menu's "All screens (O)" item (§6.6) opens it on touch, where there is no `O` key (issue #328) |
| `M` | Toggle Markdown mode (§6.13) — enter from the deck, exit from Markdown mode outside the editor; only when focus is not on a control (button, link, input, media player, …), like Space and `P` (§6.1, issue #73), except the mode's own Walkdown button, where `M` exits. Inside the editor `M` types. The navigation menu's "View markdown (M)" item (§6.6) enters it on touch (issue #329) |
| `?` | Open the shortcut help overlay (§6.12) — only when focus is not on a control (button, link, input, media player, …), like Space and `P` (§6.1, issue #73) |
| Digits `0`–`9` | Type a screen number to jump to (§6.11) — only when focus is not on a control (button, link, input, media player, …), like Space and `P` (§6.1, issue #73) |
| `Enter` | Confirm the pending jump number (§6.11) — jumps to that screen's first step; with no pending number, does nothing |
| `Escape` | Close the topmost overlay — menu, overview or help — exit Markdown mode, un-blank the screen, or cancel a pending jump number (§6.6, §6.9, §6.10, §6.11, §6.12, §6.13) |
| Pause / Resume button (in the controls, only on auto-advance decks) | Pause or resume the auto-advance countdown (§6.8) — `P` does the same from the keyboard |

- The deck host is a delegating tab stop, not a bare one: the
  shadow root is attached with `delegatesFocus: true`, so
  focusing the host — by Tab, by click, or by `focus()` —
  moves focus to the first focusable element inside, the
  screen region (§5, labelled `Screen N of M: …`), and Tab
  never stops on the host itself, which has no role and no
  name (issue #81). The host keeps `tabindex="0"` so the
  delegating stop exists in the tab order at all. The screen
  region carries no `aria-roledescription`, so it announces as
  'region' (issue #91): 'presentation' would replace the
  announced role with a word that in ARIA means no semantics
  at all.

### 6.2 Transitions

Let the current state be `(s, k)` — screen *s*, step *k* — with
`steps(s)` the step count of screen *s*.

- **Next:** if `k + 1 < steps(s)`, go to `(s, k + 1)` (reveal
  the next panel). Else if `s + 1 < screenCount`, go to
  `(s + 1, 0)`. Else (last step of the last screen): no-op,
  and the renderer SHOULD show an end state (e.g. a "Start over"
  button that returns to the first step). Looping is NOT the default; an
  author opt-in for looping is deferred to v0.2.
- **Previous:** if `k > 0`, go to `(s, k − 1)` (hide the last
  revealed panel). Else if `s > 0`, go to `(s − 1,
  steps(s − 1) − 1)` (previous screen, fully revealed). Else
  (first step of the first screen): no-op.
- **Start:** go to `(0, 0)`.
- **End:** go to `(lastScreen, steps(lastScreen) − 1)`.
- **Jump to screen *s*:** go to `(s, 0)` if arriving forward,
  `(s, steps(s) − 1)` if arriving backward. A jump shows the
  target with no reveal animation (§5).
- **Document title:** when the element carries the
  `document-title` attribute, a screen change MUST update
  `document.title` to "`<screen title>` — `<deck title>`" (the
  screen title alone when the deck has no title); when the
  screen has no title the document title MUST be left alone. A
  step change within a screen does not change the title: it is
  per screen. Without the attribute the element MUST NOT touch
  `document.title` — an embedded deck never hijacks its host
  page's title (issue #86). The update is guarded so a missing
  or restricted `document` cannot break navigation.

### 6.3 Click halves

- The screen is divided into left and right halves at its
  horizontal midpoint. Click / tap in the right half advances;
  in the left half retreats.
- A click MUST NOT navigate when the user is selecting text,
  clicking a link, button, or other control, or starting a
  scroll / drag. A media element is a control for this purpose:
  a tap or swipe starting on a `<video>` or `<audio>` element
  MUST NOT navigate — its own controls own the gesture (issue
  #181). The keyboard half is §6.1: Space on a focused media
  element toggles play, it does not walk the deck. The renderer
  MUST distinguish a tap from a drag (pointer movement beyond a
  small threshold cancels the tap) and from text selection (a
  click that extends or starts a selection does nothing).
- On-screen Previous / Next chevron controls, where shown,
  are ordinary buttons and are exempt from the half rule —
  they do what they say.

### 6.4 Touch

- Vertical swipe scrolls within a screen; horizontal swipe
  advances / retreats. The renderer MUST decide the gesture
  direction from the initial movement and stick to it:
  once a gesture is vertical, it stays a scroll; once
  horizontal, it stays a step. The two gestures MUST NOT
  fight.
- A swipe that advances MUST require a deliberate horizontal
  movement (threshold: at least ~48 CSS px, or 1/8 of the
  screen width, whichever is smaller — exact value is a
  renderer tuning constant, recorded when implemented).
- The screen MUST NOT let a gesture escape to the browser or
  the page behind it: `overscroll-behavior-x: none` keeps a
  horizontal edge swipe from chaining into the browser's
  back/forward navigation gesture, and
  `overscroll-behavior-y: contain` keeps a vertical scroll at
  the top or bottom from chaining to the page behind an
  embedded deck. (Partial on iOS Safari: edge swipes can
  still reach the browser there.)

### 6.5 Controls

- On-screen controls are minimal: Previous / Next chevrons,
  a progress indicator, and Start / End in the navigation
  menu (§6.6) — not four loud buttons. The one exception is
  the auto-advance Pause / Resume control (§6.8): it appears
  only on decks that configure auto-advance, parked left of
  Next so the three-slot row keeps its layout.
- Controls auto-hide on idle (§6.5, issue #169): the nav bar
  is hidden by default: the deck starts idle (`wd-deck--idle`
  on load), on desktop and on touch. Only the Previous / Next
  chevrons and the Pause / Resume control hide (issue #201) —
  the N-of-M pill stays visible while idle: small, centred,
  showing position, and it is the reveal path — tapping it
  opens the section menu, which brings the full bar back. The
  scroll cue stays visible with the pill (issue #208): it only
  ever appears when there is more to scroll, and it hides
  itself at the bottom. A
  mouse move shows the bar; a tap on the screen does NOT — it
  navigates and the bar stays hidden while presenting. The bar
  hides again 2.5s after the last pointer activity. The idle
  timer runs on all pointers: the old reason for exempting
  touch ("no hover to bring them back") no longer holds,
  because the pill is the reveal path on touch.
- Frontmatter `controls: always` (§2.1) keeps the old
  behaviour: visible on load, auto-hide after idle on
  desktop, never auto-hide on touch. The default is `auto`.
- While idle-hidden the hidden controls MUST NOT be
  focusable: the chevrons and the pause control are
  `visibility: hidden` — not merely transparent — so Tab
  skips them and no invisible focus ring can land on them.
  The pill stays visible and stays in the tab order: it is a
  visible button, and Tab reaches it like any other button.
  The hide is still a 300ms opacity fade (visibility flips
  only after the fade completes), and the controls keep their
  height while hidden, so the bottom reserve (§7.2) is
  unchanged.
- Keyboard use re-shows the controls only through Tab and
  focus: Tab, and any focus entering the deck, re-arms the
  idle timer (issue #77 — a keyboard user tabbing through an
  idle deck brings the controls back). Navigation keys
  (arrows, Space, PageUp/Down, Home/End, +/-) MUST NOT show
  the bar: the deck stays clean while presenting.
- While the deck is idle the mouse cursor hides too
  (`cursor: none` on `.wd-deck--idle`) — the same idle state,
  the same goal, a clean screen while presenting. The cursor
  MUST NOT hide over the open menu: the menu is not idle
  (§6.6), and the deck never goes idle while the menu is open.
- The auto-advance Pause / Resume control (§6.8) is part of
  the nav bar unit: it hides with the bar. The consequence is
  plain — a kiosk deck auto-advancing with its bar hidden
  gives no visible pause control — and the remedy is the
  same as the bar's: a mouse move (or Tab) reveals the bar
  and the control with it, and on touch tapping the pill
  opens the menu and brings the bar back. The keyboard remedy
  is `P` (§6.1, issue #190): it toggles the same latched pause
  as the button, works while the bar is hidden, and — like
  the navigation keys — does NOT reveal the bar.
- The progress bar shows steps, not screens (§1.3): a thin progress
  bar in v0.1 (settled, §10.4 — dots were the alternative, not
  chosen). The pill shows the screen count (issue #282). The overview
  grid (§6.10) shipped in v0.1 (issue #171).

### 6.6 Navigation menu

The screen-count indicator in the bottom nav is a button. It
opens a menu that jumps across the deck without stepping
through it — the way Start and End are reached on screen.

- **Trigger:** clicking (or tapping) the indicator toggles
  the menu; clicking it again closes it. `/` opens it from
  the keyboard (§6.1) — from any focus spot except a text
  input, where `/` types instead. Opening from a hidden bar
  shows the bar (§6.5). The indicator stays visible while the
  bar is idle-hidden (§6.5, issue #201): it is the way back
  to the bar on touch. The trigger is a real `<button>` with
  `aria-haspopup="menu"` and `aria-expanded` reflecting the
  menu's state.
- **Caret (issue #332):** the indicator reads `N / M` followed
  by an up caret, so it is clear it opens a menu above it. The
  caret is a decorative inline SVG chevron-up
  (`aria-hidden="true"`, `currentColor`, vertically centred
  beside the count) — never the keyboard `^` character or a
  Unicode glyph, whose font metrics do not align with the
  count. It carries no text, so the accessible name stays
  exactly `N / M`.
- **Accessible name (WCAG 2.5.3 Label in Name, issue #82):**
  the indicator's accessible name MUST be its visible text
  (`N / M` — the screen count), so a voice-control user saying
  "click 23 / 26" matches it. The extra context ("Screen N of
  M. Activate to jump to a screen.") MUST NOT be packed into
  the label; it is an accessible description, via
  `aria-describedby` pointing at a visually-hidden element,
  announced after the name.
- **Contents, in order:** "View markdown (M)", "All
  screens (O)", "First screen (Home)", one item per
  Section, "Last screen (End)" (issues #328, #329, #359). The
  parenthesised shortcut is part of the visible label,
  rendered muted, and each of those four items carries
  `aria-keyshortcuts` naming its key (`m`, `o`, `Home`,
  `End` — §6.1, §6.10, §6.13). A Section's item carries the
  Section's name as its text. A Section with no title
  (§2.4) is labelled `Section N`, counting Sections from
  1. "View markdown (M)" and "All screens (O)" are real
  `<button>`s: activating "View markdown (M)" closes the
  menu and enters Markdown mode (§6.13), exactly as `M`
  does; activating "All screens (O)" closes the menu and
  opens the overview grid (§6.10), exactly as `O` does —
  they are the touch triggers, since touch has no `O` or
  `M` key. Every
  other item is a real anchor to the deck's deep link
  (§1.4) — `#/N/1` for the first step of a screen — and
  carries NO handler of any kind: no click, no focus, no
  blur, nothing (issue #287). Navigation is the browser's
  native anchor activation plus the deck's hash router;
  the menu never navigates by code.
- **Targets:** "All screens (O)" opens the overview grid
  (§6.10) and does not move the walk. "First screen
  (Home)" goes to the first step of the first screen (the
  same as Start, §6.2); a Section goes to the first step
  of that Section's first screen; "Last screen (End)" goes
  to the last step of the last screen (the same as End,
  §6.2) — its anchor carries the last step number, not
  step 1. "View markdown (M)" enters Markdown mode
  (§6.13) and does not move the walk. A jump shows the
  target with no reveal animation (§5). Selecting any
  item closes the menu.
- **Positioning:** the menu sits just above the bottom nav —
  its bottom edge aligned to the top edge of the controls
  bar with one `--wd-space` of margin between. The gap is
  token-derived (the bottom reserve plus half the space
  unit), never a fixed pixel value, so it scales with the
  screen like the rest of the chrome (§7). The menu MUST
  NOT overlap the controls bar.
- **Scrolling:** the menu's height is capped at
  `--wd-nav-menu-max-height` (`min(50vh, 1125px)`) and it
  scrolls within itself (`overflow-y: auto`), so a deck with
  many Sections never grows the menu past the screen.
- **Item size and current highlight:** each item is a touch
  target at least 48px tall — a touch above the 44px floor
  (§7.3) — with type at 16–20px, both scaling with the
  viewport. Every item is the same height with its label
  vertically centred — equal space above and below the text
  — and consecutive items sit flush, so the gap between
  labels is uniform (issue #368). Buttons and anchors share
  one item style that centres the label by layout; as plain
  blocks they disagreed (a button centres its label in the
  min-height box, an anchor top-aligns it). A decorative
  divider line separates the two actions ("View markdown
  (M)", "All screens (O)") from the screen links: 1px in the
  theme border colour, inset to the label edge,
  `aria-hidden`, never focusable, and skipped by keyboard
  navigation. The current item is distinguished by its
  background highlight only, an ocean-green tint in both
  themes: no border, no rounded corners.
- **Closing:** the menu closes on exactly these, and on
  nothing else. A click anywhere inside the menu closes it
  (one menu-level listener — the anchor's default action
  runs regardless, because the click was already generated
  before the menu hid); a hash change closes it (navigation
  happened); Escape closes it and returns focus to the
  indicator; Tab pressed inside the menu closes it WITHOUT
  moving focus, so Tab's default moves focus on naturally
  from the item; clicking the indicator toggles it shut;
  clicking or tapping outside the deck closes it; tapping
  the screen while the menu is open only closes it (it MUST
  NOT also navigate). There is NO focus-based close for the
  menu — no focusout close, no focusin close (issue #287):
  a tap's blur, with any destination or none, can never hide
  the menu before the click, because nothing is listening
  for it. Any other navigation (Next, Previous, Home, End, a
  deep link) also closes it.
- **Focus and current state:** when the menu opens, focus
  moves into it — to the current Section's item, or the
  first item if the current screen has no Section. When the
  menu closes, focus returns to the indicator — except on
  Tab, which closes without moving focus (see Closing
  above). The item for the Section containing the current
  screen is marked `aria-current="true"` and visually
  highlighted, so the reader can see where they are.
- **Keyboard:** the menu carries `role="menu"` and its items
  `role="menuitem"`, so it MUST honour the menu keyboard
  contract: ArrowDown/ArrowUp move focus between items,
  wrapping at the ends; Home/End jump to the first/last
  item. While the menu is open, ArrowUp/ArrowDown/Home/End
  MUST NOT scroll the screen or jump the deck — the host's
  walk keys are suspended for those keys until the menu
  closes. The menu keys work from any focus spot while the
  menu is open: with focus on an item they move between
  items; with focus elsewhere (e.g. on the indicator) they
  move focus into the menu — first item for ArrowDown/Home,
  last item for ArrowUp/End (issue #278 follow-up).
  Focusing an item scrolls it into view, so the
  menu's own scroll is reachable by keyboard. Enter/Space
  activate an item natively — the browser follows the
  anchor, or clicks the "All screens (O)" button, which
  opens the grid (§6.10), or the "View markdown (M)"
  button, which enters Markdown mode (§6.13). Tab closes
  the menu without moving focus (see Closing above).
- **Idle:** while the menu is open the controls MUST NOT
  auto-hide (§6.5) — the menu is anchored to them. The deck
  never goes idle while the menu is open, and closing the
  menu re-arms the idle timer, so the bar hides again after
  the interval instead of sticking visible.
- **Popover API (issue #92, decided — see ADR-0001):** the menu MUST
  NOT use the Popover API (`popover="auto"`). It stays a plain
  absolutely-positioned element inside `.wd-deck`, anchored to the
  controls bar as above. The top layer would resolve that
  positioning against the viewport, not the deck — without CSS
  anchor positioning (Limited availability; Firefox unsupported) a
  popover falls back to viewport-centred placement, which violates
  the positioning rule above; native light-dismiss would also break
  the tap-dismisses-without-navigating rule (it hides the menu on
  pointerdown, before the pointerup that must see it still open).
  Revisit only when anchor positioning is Baseline widely available
  and the repo can test top-layer behaviour in a real browser.

### 6.7 Presenter view

The presenter view is a second window for laptop-to-projector
presenting: the current screen (live, navigable), the next screen
as a preview, the current screen's speaker notes (§4.4), and two
timers — elapsed time and time on the current screen. It is the
first presenting feature (brief §12); it turns the deck from a
viewer into a presentation tool.

- **Opening — parked (issue #190):** the presenter view is
  parked for now: the demo page's Presenter view button was
  removed, and `P` no longer opens it either (`P` pauses and
  resumes auto-advance now, §6.8). `openPresenter()` remains
  the element API — a host page can still open the window
  from its own code — and the implementation
  (`demo/presenter.html`, the BroadcastChannel sync, the
  element API) stays in the repo, unreachable, until Samir
  rethinks the presenter. Opening reuses the open window
  (focusing it) instead of opening a second one. When the popup
  is blocked, `openPresenter()` returns null and the deck is
  unaffected. The presenter view needs a loaded deck: opening
  it on an empty deck shows the presenter page's waiting
  message, not an empty deck.
- **Layout:** the current screen is a live `<walkdown-deck>`
  element — the same element, the same rendering, the same
  keyboard and tap navigation — so what the presenter sees is
  what the room sees, one step behind or ahead only by the
  state. The next screen is a content preview (its title and
  every panel, rendered from the model), not a second live deck.
  The notes are the current screen's `notes:` (§4.4), rendered
  as Markdown; a screen with no notes says so. The position
  reads "Screen N of M".
- **Sync:** the two windows share state over a `BroadcastChannel`
  (one channel per presenter session, so two decks presenting at
  once never share a channel). The deck window answers the
  presenter's `hello` with the parsed deck, the deck's URL
  (stylesheet resolution, §11.4), the current state, and the
  presentation start time. Either window may navigate: a local
  navigation broadcasts the new state, and the other window
  applies it as a jump — no reveal animation (§6.2) — and never
  re-broadcasts it, so the two windows cannot ping-pong the same
  state. Zoom is part of the state (§1.2) and syncs like any
  navigation.
- **Timers:** elapsed time counts from when the deck loaded in
  the deck window (a new deck is a new presentation), not from
  when the presenter window opened. Time on the current screen
  resets on every screen change. Both tick once a second and
  read `m:ss` (`h:mm:ss` past an hour).
- **Reduced motion:** the presenter window respects
  `prefers-reduced-motion` exactly as the deck window does —
  the deck element inside it is the same element with the same
  rules, and remote states arrive as jumps, never as animated
  reveals. The presenter page's own chrome has no animations.
- **Failure:** the presenter page never fetches the deck
  itself — it receives the parsed model over the channel — so a
  deck window that closes (or never answers `hello`) leaves the
  presenter page showing its waiting message, not a stale deck.
  Closing the deck window's element leaves the channel; the
  presenter window keeps its last state.

### 6.8 Auto-advance

For kiosk and lobby displays, a deck MAY advance on its own
(issue #167): after a delay the renderer advances one step,
then re-arms for the next — until the last step, where it
stops and never loops. Looping is out of scope for v0.1.

```yaml
---
auto-advance: 10
---
```

- **Syntax:** `auto-advance: <seconds>` in frontmatter (§2.1,
  the deck default) and/or in the screen marker (§4.2, the
  per-screen override). Seconds are a number with an optional
  `s` suffix (`10`, `10s`, `2.5`); `off` (or `0`) turns a
  screen off even when the deck has a default. The parser
  resolves it at parse time onto `Screen.autoAdvanceMs`
  (milliseconds; 0 = this screen is off, absent = no
  auto-advance anywhere) — screen wins over deck, per
  property (§4.3). A malformed value MUST be ignored and a
  delay above one hour MUST clamp into 0–3600s, never an
  error (§3.3).
- **One step at a time:** the timer advances one STEP, not
  one screen — a stepped screen reveals panel by panel at
  the cadence, exactly as if the reader pressed Next each
  time. Each firing re-arms with the new screen's delay, so
  a screen with a longer delay slows the walk there and a
  screen with `off` holds it.
- **Manual navigation resets the timer:** Next, Previous, a
  tap, a key, a swipe, or a presenter navigation (§6.7) is a
  fresh delay from the new state — the countdown never
  inherits time already spent on the old screen.
- **User interaction pauses:** any activity — a key, focus
  entering the deck, a pointer move, a press, a wheel turn —
  clears the countdown at once, and a resume timer re-arms
  it with a fresh delay after the deck's idle interval
  (2.5s, §6.5) with no further activity. A tap that only
  reads pauses briefly; it does not stop the kiosk. The
  resume uses its own timer, not the idle timer's: the idle
  timer never runs on coarse pointers (touch never idles),
  but a touched kiosk must still resume.
- **A visible Pause / Resume control:** a deck that
  configures auto-advance shows a Pause button in the
  controls (§6.5), next to the content it stops (WCAG 2.2.2
  Pause, Stop, Hide — the motion guide: auto-running content
  needs a visible control to pause it, and
  `prefers-reduced-motion` does not replace the control).
  The pause is latched: it wins over the resume timer and
  over manual navigation — navigating while paused moves
  but does not re-arm — until Play is pressed, which re-arms
  with a fresh delay. The button's label changes between
  "Pause auto-advance" and "Resume auto-advance"; it carries
  no `aria-pressed` (the motion guide: a pressed "Play"
  would be announced). It is disabled at the last step,
  where there is nothing to advance to, and hidden on decks
  without auto-advance. `P` (§6.1) toggles the same latched
  pause from the keyboard: the button's label and icon follow
  it, exactly as if the button had been pressed. `P` works
  while the nav bar is hidden and does not reveal it (§6.5);
  it is a no-op on decks without auto-advance, under reduced
  motion, and on a joined presenter window. While the screen
  is blanked `P` is swallowed (§6.9), so blanking owns the
  pause until the deck is un-blanked.
- **Reduced motion: absolute off.** Under
  `prefers-reduced-motion` auto-advance never runs — the
  countdown is never armed and the control is hidden. There
  is no author override: the preference is a user
  accessibility setting, not a deck styling choice. The
  renderer reuses the same detection that disables the
  animations (§8).
- **A hidden tab pauses:** the countdown clears when the tab
  hides (throttled timers would fire late anyway) and re-arms
  with a fresh delay when it becomes visible again.
- **The presenter window never runs it:** an element that
  joined a presenter channel as the non-owner (§6.7) is a
  control surface, not a display — it never advances on its
  own, and its control is hidden. The owner window keeps its
  countdown, and a navigation from either window resets it
  (it is a navigation, §6.2).
- **It stops at the end:** at the last step of the last
  screen there is nothing to arm — the deck stops, it never
  loops, and the Start over control (§6.2) is the way back.
- **Blanking pauses it (§6.9):** while the screen is blanked
  the countdown never fires — blanking clears it at once,
  and the delay gate keeps the resume timer from re-arming
  it underneath, so a deck blanked longer than the 2.5s idle
  interval still does not advance. Un-blanking re-arms with
  a fresh delay from the current screen.
- **The overview pauses it (§6.10):** while the grid is open
  the countdown never fires — opening clears it at once,
  and the delay gate keeps the resume timer from re-arming
  it underneath, so a deck left open on the grid longer than
  the 2.5s idle interval still does not advance underneath a
  presenter quietly picking a screen. Closing the grid
  re-arms with a fresh delay from the current screen.
- **The demo deck MUST NOT auto-advance:** a walking demo
  that runs away from the reader is hostile. Auto-advance is
  proven by tests and by the example above, not by a change
  to the shipped demo deck.

### 6.9 Blank screen

The standard "pause attention" tool in PowerPoint, Keynote
and Reveal.js (issue #170): `B` blanks the screen to black,
`W` to white, and the deck returns exactly where it left
off — blanking never changes the state.

- **Keys:** `B` toggles a full-screen black overlay, `W` a
  full-screen white one (§6.1). The overlay covers
  everything — screen, panels, nav bar, menu, end note — a
  plain layer, no animation. Pressing the same key again
  dismisses it; pressing the other key switches colour
  (black → white or white → black) instead of dismissing.
- **Resume:** Escape, any navigation key (`ArrowRight` /
  `ArrowLeft` / `ArrowUp` / `ArrowDown`, Space, `PageUp` /
  `PageDown`, `Home` / `End`), Tab, or a click on the overlay
  dismisses the blank. A navigation keypress dismisses ONLY
  — it does not move: the first press un-blanks, a second
  press walks. A click un-blanks only, it does not navigate
  (the tap-to-navigate handler never sees it — the overlay
  covers the screen).
- **Scoping:** `B` / `W` are scoped to non-interactive
  targets (issue #73, §6.1): they MUST type in an input,
  link or other interactive target, not blank the screen.
  The resume keys are not scoped — a blanked deck is not a
  place to type.
- **Menu precedence:** blanking closes the section menu if
  it is open (an open menu under the overlay would be
  invisible and unreachable); Escape while blanked
  un-blanks and does nothing else. The menu cannot open
  while blanked, and zoom / pause (`P`) keys do nothing while
  blanked either.
- **Auto-advance pauses (§6.8):** blanking clears the
  countdown at once, and the delay gate keeps the resume
  timer from re-arming it underneath. Un-blanking re-arms
  with a fresh delay from the current screen.
- **Presenter view is untouched (§6.7):** blanking is local
  to the deck window — the presenter window keeps showing
  the current screen, which is the point: the audience sees
  black, the presenter still sees where they are.
  Presenter blank sync is a possible follow-up, not built
  here.
- **Reduced motion:** blanking is not motion — it is an
  instant layer, not an animation — so
  `prefers-reduced-motion` changes nothing.
- **Accessibility:** the overlay is a plain decorative layer
  (`aria-hidden="true"`), no animation, no AT semantics of
  its own; the underlying deck content stays in the DOM
  as-is. Blanking is a visual blackout, not an AT blackout
  — a screen reader can still read the deck while it is
  blanked, which is what a presenter using one needs. The
  accessibility guide's `inert` rule for custom overlays was
  checked and deliberately not applied: making the focused
  screen region inert would blur focus out of the deck and
  risk breaking the keyboard un-blank path, and the guide's
  scenario (an overlay with contents to navigate) does not
  fit a content-less blackout. Tab un-blanks first, so focus
  never moves invisibly under the blank.
- **Shortcut help:** `B` / `W` are documented here and in
  §6.1; the shortcut table (§6.12) lists them.

### 6.10 Overview grid

The bird's-eye grid of Reveal.js (issue #171): `O` opens a
grid of all screens to jump to one you can picture. The
section menu (§6.6) is text-only — there is no way to jump
to a screen visually — so the grid is the visual jump.

- **Trigger:** `O` toggles the overview (§6.1), and the
  navigation menu's "All screens (O)" item (§6.6, issue
  #328) opens it — the touch path, since touch has no `O`
  key. Activating the item closes the menu and opens the
  grid with focus on the current screen's tile, exactly as
  `O` does; while blanked it does not open the grid (the
  blank owns the screen, see Overlay precedence below).

- **Keys:** `O` toggles the overview (§6.1); Escape closes
  it (`O` toggles it too). While the grid is open, the
  deck's navigation keys belong to the grid (the menu's
  pattern, §6.6): arrows move the tile selection, Enter
  activates the focused tile natively (the browser follows
  its anchor), Home / End jump to the first / last tile,
  PageUp / PageDown move one visible page, Space activates
  the selected tile (Space does not natively activate a
  link). Enter or Space with focus outside the grid jump to
  the selected tile the same way. The deck underneath does
  not move — an arrow while the grid is open never navigates
  the deck. Each tile is a real anchor to the deck's deep
  link (§1.4) — `#/N/1` for the first step of a screen —
  and carries NO handler of any kind (issue #290).
  Navigation is the browser's native anchor activation plus
  the deck's hash router; the grid never navigates by code.
- **Tile content:** title tiles, not live mini-renders. Each
  tile shows the screen number, the screen title, and the
  Section label. A screen without a title takes its first
  non-empty panel's plain text, truncated to 80 characters
  with an ellipsis; a screen with no text at all (a
  video-only screen) takes `Screen N`. Live mini-renders
  were rejected: 22 render passes (or scaled clones) on
  every open, against the fit, with static snapshots of
  video panels, timers and stack piles to keep inert —
  while the titles are what a presenter navigates by, and
  every demo screen has one. Mini-renders are a possible
  follow-up, not built here.
- **Jump semantics:** a jump goes to the screen's FIRST
  step (step 0) — the grid jumps between screens, not
  steps. The deck state is unchanged until a jump: opening
  the grid never moves the walk. Jumping to the current
  screen just closes the grid.
- **Focus:** opening moves focus into the grid, onto the
  current screen's tile; closing returns focus to the
  screen region. Escape closes and returns focus. Tab
  pressed inside the grid closes it WITHOUT moving focus,
  so Tab's default moves focus on naturally (the menu's
  rule, §6.6). A click on a tile jumps; a click anywhere
  that is not a tile (the backdrop) closes the grid without
  jumping.
- **Closing:** the grid closes on exactly these, and on
  nothing else. A click anywhere inside the dialog closes
  it (one grid-level listener — a tile click's anchor
  activation runs regardless, because the click was already
  generated before the grid hid; a backdrop click just
  closes it). A hash change closes it (navigation
  happened). Escape closes it and returns focus to the
  screen region. Tab pressed inside it closes it WITHOUT
  moving focus (see Focus above). `O` toggles it shut.
  There is NO focus-based close for the grid — no focusout
  close, no focusin close (issue #290): a tap's blur, with
  any destination or none, can never hide the grid before
  the click, because nothing is listening for it. The
  dialog covers the deck, so every click while it is open
  lands inside it — tile or backdrop.
- **Keyboard model (spatial):** the grid is a 2D spatial
  widget, so the keys move by visual position —
  Left / Right stay inside the visual row (they do NOT
  cross a row boundary: at a row's end there is no
  candidate, so the key is not prevented and the grid
  scrolls natively), Up / Down move one visual row (the
  live column count, from the grid's own geometry at
  keypress time, never a cached assumption), PageUp /
  PageDown move one visible page (columns × visible rows).
  Selection is a roving tabindex (the selected tile `0`,
  the rest `-1`); a focused tile scrolls into view.
  Modifier keys are never intercepted.
- **Scoping:** `O` is scoped to non-interactive targets
  (issue #73, §6.1): it MUST type in an input, link or
  other interactive target, not open the grid.
- **Overlay precedence:** one overlay at a time. Opening
  the grid closes the section menu if it is open (the
  blanking precedent, §6.9). `O` while blanked is
  swallowed — the grid cannot open under the blank.
  `B` / `W` while the grid is open close the grid AND
  blank (the presenter wants the deck hidden, not a grid
  hidden under a blank). Escape while the grid is open
  closes the grid and does nothing else. Any navigation
  from anywhere else (presenter, timer, deep link) closes
  the grid — the walk has moved on, and the highlight
  would be stale. The grid survives a deck load (the
  menu's rule): its tiles rebuild for the new deck.
- **Auto-advance pauses (§6.8):** opening the grid clears
  the countdown at once, and the delay gate keeps the
  resume timer from re-arming it underneath. Closing the
  grid re-arms with a fresh delay from the current screen.
- **Reduced motion:** the grid has no enter animation, so
  `prefers-reduced-motion` changes nothing.
- **Accessibility:** the grid is a deck-scoped overlay, not
  a page modal — it is a `div` with `role="dialog"`,
  `aria-modal="true"` and `aria-label="Overview"`, NOT a
  native `<dialog>`: the top layer would escape the deck
  box for embedded decks, and it is inconsistent with the
  menu / blank custom-div overlays. The dialog is named,
  initial focus lands on the current tile, Escape closes
  it, focus returns on close, a backdrop click closes it,
  and the container carries `overscroll-behavior: contain`
  (the dialog guide's applicable rules). Tiles are real
  `<a>` anchors with roving tabindex; the current screen's
  tile carries `aria-current="true"` and a background
  highlight (the menu's current-item treatment, §6.6).
  There is NO `role="grid"`: no honest row structure
  exists for a responsive auto-fill grid — row wrappers
  would assert a false structure. A tile's accessible name
  is its visible text (number + title + Section), so the
  Label in Name rule holds. The guide's `inert` rule for
  custom overlays was checked and deliberately not
  applied: the component cannot inert the host page, and
  making the deck inert would blur focus out of it and
  risk breaking the keyboard jump path; there is no
  focusout-close for the grid (issue #290) — the
  containment is Tab, Escape, a click, or a hash change.
  (The menu does not use it either — issue #287: it has
  no focus-based close at all.)
- **Shortcut help:** `O` is documented here and in §6.1;
  the shortcut table (§6.12) lists it.

### 6.11 Jump by number

PowerPoint's fast way to a screen (issue #172): type its
number, press Enter. Walkdown has Home / End and the
section menu, but no number jump — getting to screen 14
means paging through or opening the menu.

- **Keys:** digits accumulate a screen number (1-based,
  like the pill); Enter jumps to that screen's first step;
  Escape cancels without jumping; any other key cancels
  and behaves normally (§6.1). There is no timeout: the
  pending number stays until Enter, Escape, or a
  cancelling key.
- **Feedback:** the pending number shows in a small pill
  of its own (`.wd-jump`), bottom-centred above the
  controls band — NOT in the progress pill: the progress
  pill keeps showing the screen count, and a typed number
  would overwrite it. The jump indicator is visible while
  typing whether or not the bar is showing — a digit never
  reveals the bar (§6.5).
  The indicator is `role="status"` (the polite live
  region, §8 of the accessibility guide): a screen reader
  announces the digits as they are typed, at the next
  graceful break. It is not a control and never a tab
  stop; taps pass through it (`pointer-events: none`), so
  a tap on it still navigates.
- **Bounds:** clamp, PowerPoint-like — a number past the
  last screen lands on the last screen, and "0" lands on
  the first. A leading zero is just a zero ("05" is 5).
- **Cancel semantics:** a cancelling key behaves normally
  — an arrow navigates, B blanks, O opens the overview.
  Unlike the blank screen (§6.9), where a resume key
  dismisses WITHOUT navigating: the pending number is a
  prefix, not a mode, so the key that cancels it is the
  key the presenter meant.
- **Scoping:** digits — and Enter as the confirm — are
  scoped to non-interactive targets (issue #73, §6.1):
  digits typed in an input must not start a jump. Enter
  on a control activates the control instead, and the
  pending number stays — Escape cancels it. A digit with
  a modifier (Ctrl+1 switches browser tabs) is the
  browser's key, not the deck's: it neither starts, nor
  extends, nor cancels a jump.
- **Jump semantics:** the jump reuses `goTo` and goes to
  the screen's FIRST step (like the overview jump,
  §6.10). The pending number clears on jump. Auto-advance
  re-arms from the new screen like any other navigation
  (§6.8).
- **Overlay precedence:** one overlay at a time. Opening
  the section menu, the overview grid, or the blank
  clears a pending number; digits are swallowed while the
  menu, the overview, or the blank is open (the menu's and
  the overview's own key handling, §6.6 / §6.10; the blank
  swallows everything but its resume keys, §6.9).
- **Reduced motion:** the jump has no animation of its
  own (`goTo` with `jump: true`), so
  `prefers-reduced-motion` changes nothing.
- **Shortcut help:** digits and Enter are documented here
  and in §6.1; the shortcut table (§6.12) lists them.

### 6.12 Shortcut help

Walkdown has many keyboard shortcuts (§6.1) and nowhere to
learn them — Reveal.js shows them all with `?`. The deck
answers `?` with a static list of every shortcut (issue
#173).

- **Keys:** `?` (Shift+/ on US layouts; `/` without Shift
  opens the menu, §6.6) opens the overlay; `Escape` or `?`
  again closes it. `?` is scoped to non-interactive targets
  (issue #73, §6.1): `?` typed in an input must not open the
  help. With no deck there is nothing to help with.
- **The list is one table:** `SHORTCUTS` in
  `packages/renderer/src/shortcuts.ts` — one row per shortcut
  (`keys`, the label as shown, the action as shown) — is the
  single source for the help list. The overlay renders its
  rows from the table, in table order, as a definition list:
  the key in a `<kbd>`, the action in plain text. The key
  handling itself keeps its switch (`_onKeyDown`): each case
  carries its own scoping and state (the blank/overview/
  pending-jump branches, Escape's context-dependent action),
  so full unification into a dispatch table would be a big
  refactor for no user gain — the contract is the drift test
  instead (`test/shortcuts.test.ts`): the table's key union
  must equal exactly the key set `_onKeyDown` handles, so a
  binding added to the handler without a table row (or a row
  without a binding) fails the suite.
- **Inclusion rule:** the table lists exactly the keys
  `_onKeyDown` handles, plus their shifted variants — arrows,
  Space, PageUp/Down, Home/End, +/-, Escape, `/`, B, W, O, M,
  digits+Enter, and P, which pauses and resumes auto-advance
  (issue #190 rebound it from opening the presenter view —
  the job was a one-row change here, the P row's action, not
  a new table). NOT listed: Tab (browser focus movement, not
  a deck shortcut), the auto-advance Pause/Resume button (a
  button, not a key — `P` is its keyboard twin), mouse/touch
  gestures (click halves, swipe — not keyboard shortcuts).
- **Escape's row describes its context-dependent behaviour**
  (close the menu, overview or help; exit Markdown mode;
  un-blank the screen; cancel a pending number), not a
  single flat action — the
  list says what the key does where it is pressed, and the
  help's own Escape closes only the help.
- **Overlay precedence:** one overlay at a time. Opening the
  help closes the menu first (the #171 precedent: opening an
  overlay closes the menu — `?` from the menu opens the
  help) and clears a pending jump number (digits are
  swallowed while the help is open, §6.11, so no jump can
  start under it). `?` is swallowed while the overview is
  open or blanked: the open overlay owns the keys (§6.9,
  §6.10). B/W close the help AND blank (the #171 rule: B/W
  close the grid AND blank — the same rule here). Escape
  closes only the help and does nothing else. Every other
  key is swallowed while the help is open — arrows, Space,
  PageUp/Down, Home/End, zoom, pause, menu, overview,
  digits — no key walks the deck or opens another overlay
  while the presenter reads the list.
- **Focus:** opening moves focus into the overlay (its
  container, `tabindex="-1"` — the list is static text, so
  there is no close element to focus); closing returns focus
  to the screen region (the menu's focus pattern, §6.6). Tab
  leaving the overlay closes it via focusout on the shadow root
  (issue #268): the overlay owns the focus
  while open, so focus moving anywhere outside it — another
  deck element or outside the deck — closes it. A click
  anywhere on the overlay closes it: the list is static text,
  so the overlay is its own backdrop.
- **Auto-advance:** opening the help clears the countdown at
  once, and a gate in `_autoAdvanceDelayMs` (help open →
  undefined, like the blank and overview gates) keeps the
  resume timer from re-arming underneath it — the deck must
  not advance underneath a presenter reading the list.
  Closing re-arms with a fresh delay from the current screen.
  The help survives a navigation and a deck load: its content
  is deck-independent, so unlike the overview (§6.10) there
  is no stale highlight to close for.
- **Structure:** a `role="dialog"` with `aria-modal="true"`
  and `aria-labelledby` to its heading, `tabindex="-1"`, at
  z-index 7 (above the overview's 6, the blank's 5, the
  menu's 4, the controls' 3; below Markdown mode's 8,
  §6.13), the idle cursor
  guard extended so the cursor stays visible over it (§6.5),
  hidden with the rest of the chrome on an empty deck.
- **Accessibility:** the help is a deck-scoped overlay, not
  a page modal — it is a `div` with `role="dialog"`,
  `aria-modal="true"` and `aria-labelledby="wd-help-title"`,
  NOT a native `<dialog>`: the top layer would escape the
  deck box for embedded decks, and it is inconsistent with
  the menu / blank / overview custom-div overlays. The dialog
  is named, initial focus lands on the container, Escape
  closes it, focus returns to the screen region on close, a
  click anywhere on it closes it, and the container carries
  `overscroll-behavior: contain` (the dialog guide's
  applicable rules). The list itself is a definition list
  (`<dl>`), the key in a `<kbd>` — a name/value list, not a
  list of buttons. The guide's `inert` rule for custom
  overlays was checked and deliberately not applied: the
  component cannot inert the host page, and making the deck
  inert would blur focus out of it and risk breaking the
  keyboard un-help path; focusout-close (on the shadow root,
  issue #268) is the containment. (Neither the menu —
  issue #287 — nor the overview — issue #290 — uses it:
  neither has a focus-based close at all.) The
  `role="status"` live region of the jump pill (§6.11) is
  untouched: a pending number is cleared when the help
  opens, so the two never speak at once.
- **Reduced motion:** the help has no animation of its own,
  so `prefers-reduced-motion` changes nothing.

### 6.13 Markdown mode

The deck's Markdown, read as a preview and edited in
place (issue #329; restyled as a reader-first editor in
issue #344; View became a rendered preview in issue
#349): "View markdown (M)" in the navigation menu
(§6.6), or `M` from the keyboard, replaces the
presentation with the deck's Markdown; the **Walkdown**
button switches back. No editor library, no new
dependencies — native selection, undo, and mobile
keyboards do the editing (in Edit mode, the plain
`<textarea>`; in View mode, a rendered preview of the
resolved deck, not raw text — see Preview). Edit works
with Walkdown Code On or Off: with Code Off the textarea
shows the folded projection, and edits reconcile
line-by-line into the buffer (see Editing while folded).

- **Entry:** the menu's first item, "View markdown (M)"
  (§6.6), or `M` (§6.1, scoped to non-interactive targets
  like `O`/`P`/`B`/`W`). Entering closes the menu, clears
  a pending jump number, resets to View mode with
  Walkdown Code Off (see below), and moves focus into the
  read-only view. With no deck and no Markdown source
  there is nothing to edit and `M` does nothing; a deck
  edited down to empty keeps its source, so `M` still
  re-enters to repair it.
- **View / Edit:** a **View / Edit** button (first in the
  mode's top bar, current-state label) toggles the mode;
  View is the default. View is clean and read-only: the
  rendered preview (see Preview), not the raw source.
  Edit shows the source in the plain `<textarea>`,
  editable, with Walkdown Code On or Off — flipping Code
  Off while in Edit stays in Edit, showing the folded
  projection as the edit surface (see Editing while
  folded). Switching to Edit moves focus into the
  textarea; switching back to View moves focus into the
  view.
- **Preview:** View renders the resolved deck as one
  continuous document — the core's static render (§7.5,
  `renderStatic`), the same linear document the noscript
  fallback embeds, so the preview can never drift from
  the presentation: the deck title as the only `<h1>`,
  each screen title as an `<h2>`, each panel's blocks in
  flow, all panels visible. The section/screen/panel
  wrappers flatten away (`display: contents`) — no cards,
  no screen breaks, no reveal sequencing, no pill, no
  step navigation; `***`/`****`/`**` separators do not
  render as breaks (`---` horizontal rules render as
  rules, as in Markdown). Headings, lists, code, tables, hard breaks,
  images, and video render with the Walkdown rules and
  the mode's neutral palette; `{{…}}` placeholders render
  resolved, as in the deck. Reveal markers, `class:`
  comments, frontmatter, and the trailing CSS fence do
  not render at all — plumbing stays hidden naturally,
  which is why the Walkdown Code toggle has nothing to do
  in View and is hidden there. Links are live, as in the
  deck. The preview follows the applied deck: entering
  View flushes any pending edit first, and a resolved-deck
  apply while in View re-renders it, so an edit in Edit
  mode shows in the preview when switching back. A deck
  with no screens (an edit down to empty) keeps the last
  good preview instead of blanking — malformed Markdown
  parses tolerantly (§3.3), so it renders as literal text
  rather than failing.
- **Walkdown Code — folding, not filtering:** a
  **Walkdown Code Off/On** button (current-state label;
  Off = code hidden), second in the bar, default Off.
  "Code" is deck plumbing only: HTML comments that occupy
  whole lines (reveal markers, `class:` comments,
  multi-line comment blocks), the frontmatter block
  (§2.1), and the trailing CSS fence (§2.8). A comment
  that shares its line with content (for example a
  `class:` comment after a bullet) is content's line and
  is never folded. Fenced code blocks in the deck are
  content and stay visible; `{{…}}` placeholders stay
  too. Folding, not filtering: hidden lines stay in the
  document buffer, collapsed — the folded ranges are
  simply absent from the folded Edit projection — never
  removed and spliced back. Filter-and-write-back is
  rejected: backspace at a sentence start can merge into
  a hidden reveal marker, a paste across a hidden
  boundary can swallow frontmatter, and a deleted line
  shifts line numbers — all silently. The underlying
  Markdown never changes except by the user's own edits;
  toggling Code Off/On is a byte-identical round-trip.
  In View the button is hidden: the preview never shows
  plumbing, so there is nothing to toggle (see Preview).
  Rhythm (issue #348): in the folded Edit projection,
  blank lines between two consecutive folds are not rows,
  so the content lines either side of a folded run are
  consecutive lines in the textarea — one line-height
  apart, like consecutive lines. Blank lines between a
  fold and content, and between content lines, still
  render as empty rows, as the source reads them; every
  blank line stays in the buffer, and Code On shows the
  whole source.
- **Editing while folded:** the mode owns one buffer —
  the whole source — and the textarea is a surface onto
  it. With Code Off, the textarea holds the folded
  projection: one line per visible source line, each
  bound to its source line number; folded ranges are
  simply absent, never removed from the buffer. Every
  input reconciles by a line diff against the previous
  projection (common prefix/suffix, then an LCS walk over
  the middle, so two edits in one input — a paste, a
  programmatic whole-value set — stay two hunks instead
  of one span that spuriously crosses a fold): each
  changed hunk splices into the buffer at the mapped
  source lines.
  The one guard, enforced in the reconcile step so it
  covers typing, paste, drag, IME, and programmatic
  sets alike: an edit whose source span intersects a
  folded range is refused and the projected text and
  caret are restored — a merge across a fold can never
  eat plumbing. Backspace at a line start and Delete at
  a line end next to a fold are caught earlier, at
  keydown: instead of merging, the caret moves to the
  end of the previous visible line / the start of the
  next one. A pure insertion at a fold boundary lands
  deterministically: before the following fold, except
  an insertion at the very start of the source lands
  after a doc-start frontmatter fold, so the frontmatter
  always still starts at line 0. An edit that creates
  or destroys a foldable line (typing a whole-line
  comment, say) re-renders the projection and restores
  the caret by source line; ordinary typing never
  re-renders, so native undo and IME composition are
  untouched. The edited source — folds included — is
  what the element's `markdown` property reads and what
  `markdown-change` carries.
- **Table grid editor (issue #417):** in Edit (Code On or
  Off; tables are content, never folded), the caret
  entering a valid pipe table (§3.2) — by tap/click, or by
  keyboard caret movement from outside it — opens an
  editable grid overlay: one text input per cell holding
  the cell's inline Markdown, with Add/Delete/Move row and
  Add/Delete column controls (the header row cannot be
  deleted or moved; the last column cannot be deleted).
  Typing never opens it, an incomplete table never opens
  it, and table-like lines inside a fence or folded
  plumbing stay literal. Tab/Shift+Tab move cell to cell,
  Enter moves down (adding a row from the last row),
  Escape cancels; wide tables scroll horizontally inside
  the overlay with a minimum cell width. **Explicit Save**
  confirms and Cancel discards — no silent auto-write. A
  save rewrites only the table's lines (everything else
  byte-identical, header indent kept), preserves alignment
  markers per column, round-trips escaped pipes, and
  applies through the normal debounced edit path. After
  Save or Cancel the caret returns inside the table
  without reopening; the grid opens again only after the
  caret leaves and re-enters. View is unchanged. Full
  design: `docs/prd/table-editor.md`.
- **State model:** View is always read-only and shows the
  rendered preview; the Walkdown Code button is hidden in
  View. Edit is editable with Code On or Off. Flipping Code
  Off while in Edit stays in Edit. The only refused
  edit is a merge across a folded range (see Editing
  while folded); it is refused with the text restored,
  never applied. The mode's state is readable via the
  element's `markdownEditMode` (`'view' | 'edit'`),
  `markdownCodeVisible`, and `markdownScheme`
  (`'light' | 'dark'`) getters.
- **Theme:** the mode is decoupled from the deck theme
  (no Ocean/Rose/Terracotta in the editor): a neutral
  light/dark background — light bg `#FAFAF7` / ink
  `#1B1B18`, dark bg `#18181C` / ink `#F5F5F0` (AAA, the
  light/dark theme tokens) — with the Walkdown heading
  font (serif) for heading lines and body font for the
  editor and view lines; lines inside fenced code blocks
  keep the monospace stack, so raw Markdown structure
  (`---`, `<!-- -->`, indentation) stays readable. A
  **Dark / Light** toggle (current-state label), third in
  the bar, switches the scheme; the default follows the
  current Walkdown theme's light/dark scheme
  (`THEME_SCHEMES`), so entering the mode never flashes a
  different scheme; an explicit toggle choice persists per
  host (localStorage `walkdown:markdown-scheme`, guarded
  — a host that blocks storage simply defaults on every
  entry).
- **Layout:** full screen, scrollable, standard padding —
  `clamp(16px, 3vw, 24px)` (16px on a phone, 24px on a
  desktop, fluid between), content column capped ~900px
  and centred. Bar order, left to right: View / Edit ·
  Walkdown Code · Dark / Light · Walkdown (M).
- **Compact bar (issue #347):** the four bar buttons fit
  one row at 390px inside the mode's 16px side padding,
  and the bar never overflows horizontally (`scrollWidth`
  equals `clientWidth`) down to 320px, wrapping as a
  backstop. Below 480px the buttons are compact — 13px,
  40px min-height, 10px/8px padding, 20px radius, 6px
  gaps. Below 480px the Code button shows the short label
  "Code Off/On", swapped in by a `matchMedia` listener in
  the mode so the button's text is always exactly one
  label; its accessible name keeps the full
  "Walkdown Code Off/On", so screen readers and the state
  model are unchanged, and the visible short label is
  contained in the name (Label in Name, §6.6).
- **Source:** the editor shows the current template source
  — deck-variable placeholders (`{{…}}`, §12) intact,
  never resolved values. A deck loaded from a parsed model
  with no Markdown source shows an empty editor; editing
  then authors a new source.
- **Exit:** the always-visible **Walkdown (M)** button in
  the mode's top bar, `M` pressed outside the editor
  (including from the view or any bar button), or Escape.
  Inside the editor `M` types, like every other
  character. Exiting flushes any pending edit first, then
  returns focus to the screen region; the walk resumes at
  the preserved place (see Edits).
- **Edits:** edits apply live to the deck in memory,
  debounced, through the same resolved-deck path as a
  variables update (§12.8): presenter place is preserved
  by structural identity where possible, clamped
  otherwise; zoom, blank, pause latch, and timer origin
  survive. The edited source is readable via the element's
  `markdown` property, and each applied edit fires a
  `markdown-change` event whose detail carries the new
  source. No file saving — hosts own persistence.
  Malformed Markdown never blanks the deck: the parser is
  tolerant (§3.3), an edit down to empty shows the empty
  state on exit and the editor stays open while editing,
  and deck CSS sanitisation (§11) is unchanged.
- **Keys while editing:** typing never triggers deck
  shortcuts — arrows, `/`, digits, Home/End, `M`, Space
  all belong to the editor. Tab moves focus natively
  (view/editor ↔ bar buttons ↔ out of the deck); there is
  no focus trap and no focus-based close. Typing in the
  view does nothing — it is read-only.
- **Overlay precedence:** one surface at a time. Entering
  Markdown mode closes the menu; `M` is swallowed while
  blanked, while the overview grid is open, or while the
  help is open — the open surface owns the keys (§6.9,
  §6.10, §6.12), and the menu item cannot be reached
  under the blank. While in Markdown mode the presentation
  chrome is hidden, so no other overlay can open over the
  editor. A host loading a new deck (`markdown`, `src`, or
  a parsed model) exits the mode without flushing pending
  edits — the new source wins.
- **Auto-advance pauses (§6.8):** entering clears the
  countdown at once, and the delay gate keeps the resume
  timer from re-arming underneath the editor. Exiting
  re-arms with a fresh delay from the current screen.
- **Accessibility:** the mode is a labelled region
  (`role="region"`, "Markdown mode"), the editor carries
  its own label ("Deck Markdown"), the view carries its
  own label ("Deck preview, read-only"), focus lands in
  the view on entry and returns to the screen region on
  exit, and the Walkdown button's visible label includes
  its shortcut ("Walkdown (M)", muted suffix,
  `aria-keyshortcuts="m"` — Label in Name, §6.6). The
  three toggle buttons carry `aria-pressed` and their
  visible label is their current state. It is
  not a modal dialog: Tab is not trapped.
- **Shortcut help:** `M` is documented here and in §6.1;
  the shortcut table (§6.12) lists it.

### 6.14 Image zoom

Double-click / double-tap a panel image — a direct image
(§2.5, issue #361) included; a screen background is not a
content image and never zooms — and it opens in a full-screen
lightbox (issue #360). The deck underneath is untouched.

- **Toggle:** double-tap/click zooms to 2.5x centred on the
  tap point (clamped, no empty space); again returns to fit.
  ~250ms, reduced-motion honoured.
- **Pinch:** continuous 1x-5x around the pinch midpoint,
  two-finger drag pans; releasing below 1x snaps back to fit.
- **Pan:** drag pans when zoomed, clamped at the edges; at
  fit a drag does nothing. While open the lightbox owns every
  gesture and key — no tap, swipe, wheel, or key walks the
  deck.
- **Wheel:** Cmd/Ctrl+wheel and plain wheel zoom around the
  cursor (trackpad pinch arrives as Ctrl+wheel).
- **Controls:** top-right Zoom out / Zoom in / Reset / Close
  icon buttons, 44px targets; a step is x/divide 1.5 around
  the centre; Reset returns to fit without closing; buttons
  disable at the limits.
- **Exits:** Escape, the close button, a tap on the backdrop;
  an arrow key at fit closes first instead of navigating.
  Zoom resets on every open.
- **Keyboard:** panel images are focusable; Enter/Space
  opens; `+`/`-` zoom; arrows pan when zoomed; Tab cycles
  the controls; the overlay is a labelled modal dialog and
  focus returns to the image on close.
- **Cursors:** `zoom-in` on panel images, `grab`/`grabbing`
  in the lightbox. A linked image keeps its link and does
  not zoom.

## 7. Responsive layout

### 7.1 What adapts

| Adapts | Mechanism |
| ------ | --------- |
| Font size | Fluid type: `clamp()` between a floor and a ceiling, driven by container width *and* height, plus panel count. A 6-panel screen uses a smaller base size than a 1-panel screen at the same viewport. |
| Panel arrangement | CSS grid with `auto-fit` / `auto-fill` + container queries. Column count is chosen from (container aspect, panel count, panel content length) — unless the author wrote a layout region (§2.9), whose columns and shares are theirs, stacking when they no longer fit (§7.2 rule 3). |
| Padding / margins / gaps | Fluid spacing scale (same `clamp()` family as type). Gutters shrink before type does; type shrinks before layout degrades. |
| Panel height | Panels in a row share a row height; a screen is a grid that fills the container height, not a fixed-height slide scaled down. |
| Overflow | If content still does not fit after all adaptation, the *screen* scrolls internally (§7.4). Never the page. |

No fixed breakpoints as the primary mechanism. Breakpoints are
a fallback / coarse tier (phone / tablet / desktop) for behaviour
that genuinely differs — e.g. swipe vs. keyboard hints — not for
layout itself. Layout is continuous.

### 7.2 Layout algorithm

The layout engine is a pure function of (panel count, content
lengths, container size) → CSS variables + column count. It MUST:

1. Measure the **container** (the element the deck is mounted
   in, not necessarily the window — so a deck can be embedded
   in a page, a card, or an iframe and still adapt).
2. Count panels; measure their content length (characters /
   lines, image aspect if present).
3. Choose a column count: the largest *c* such that each
   column's rendered width — the content width minus the gaps
   between columns, divided by *c* — stays above the minimum
   readable width (260px preferred, ~240–280 CSS px range for
   text panels, less for short labels), the row count stays
   reasonable, and *c* does not exceed the screen's maximum
   columns — the author's `columns:` (§4.2), default 3.
   **Authored layout regions (§2.9) are exempt from this
   choice and from the cap** (decision D9): their column
   count and shares are the author's. They hold while every
   column — content width minus gaps, split by shares —
   stays at or above the 260px minimum and the container is
   not portrait ≤1024px; otherwise the region's columns
   stack in document order with ratios ignored. Columns are
   laid out in logical flow, so in a right-to-left deck the
   first-authored column is rightmost (decision D13); the
   engine MUST NOT pin physical left-to-right placement.
   The minimum is measured on the width the columns actually
   occupy, not on the full container width: padding and gaps
   come off first, so a column count that would leave panels
   below the minimum is never chosen (issue #200 — before
   this, 820px rendered three 233px columns, below the
   minimum the rule claimed to enforce). When the container
   is portrait (height > width) and its width is at most the
   `--wd-portrait-single-col-max-width` token (1024px,
   Proposal), the count is 1 — a portrait tablet reads one
   wide column instead of two or three narrow ones (issue
   #200). The portrait cap composes with the author's
   maximum: the effective maximum is the smaller of the two.
   Reference arrangements (not hard rules — the engine MUST
   produce these at the stated sizes, and SHOULD generalise
   from them): 3 panels → 3 columns on wide,
   1 column on narrow. 6 panels → 3×2 on wide, 2×3 on medium
   landscape, 1×6 on narrow — and 1×6 on portrait tablets.
4. Choose a type scale: the largest body size that fits the
   *total* content of the screen — all panels, visible or not
   yet revealed — in the container (content-fit — the fit is
   computed once per screen from the total text of all its
   panels, between the 14px floor in §7.3 and the 80px
   ceiling), then measure real overflow of the full content
   after rendering — vertical or horizontal, of the screen
   AND of each panel — and shrink further if the estimate
   was optimistic. Vertical overflow shrinks only while the
   estimate says the size should fit (issue #269): the fit
   solves against the unzoomed title and zoom multiplies body
   and title alike (§7.3), so at zoom > 0 the rendered
   content is taller than the fit promised by construction —
   shrinking for that would undo the zoom, so the screen
   degrades to internal scroll instead. Horizontal overflow —
   a word past its card's edge — always shrinks, because it
   cannot scroll away. A word spilling past its card does not
   widen the screen (the grid is minmax(0, 1fr), the panel
   min-width: 0), so a screen-only check never sees it
   (issue #178): the pass MUST check each panel's own
   overflow too. The estimate MUST
   be honest about the rendered size (issue #143):
   characters-per-line counts the content width inside the
   panel padding, not the full column width; a hero screen's
   panel is estimated at its rendered 1.15× size against the
   720px hero box; and the longest unbreakable word on the
   screen caps the fit, so a single long word cannot clip —
   the cap never takes the fit below the floor. Each hard break
   adds one blank line — one extra line-height — to its panel's
   estimated height (issue #341): a break renders as
   `<br><br>`, so the panel is one line taller per break than
   its plain-text length alone says. The longest
   HEADING word caps it too, at the bold advance (issue
   #178): headings in panels have explicit sizes (h2 1.25em,
   §2.1) and render bold, so a heading word is wider per
   character than body text and bounding it at the body
   average clips it. A video panel
   counts at its fixed player height — 16:9 at full panel
   width, capped at the image max-height (`min(45vh, 1000px)`)
   — not at its (empty) text length, so the player never
   overflows the screen it was fitted for. On a stack screen
   the fit sizes type from the text panels only (rule 8): the
   pile stretches and scrolls, so a video card's fixed height
   is handled by the pile, not the fit. Code is not
   fitted separately: it renders at
   0.85 × the fitted body size (§7.3), and the measurement
   pass shrinks it in lockstep with the body, so code never
   exceeds the body. The fitted size is FIXED for the screen: it
   MUST NOT change as steps reveal more panels. On a screen
   with authored layout regions (§2.9), characters-per-line
   is measured at each panel's resolved width — its column's
   share at wide sizes, full width when stacked; the fit
   uses the current arrangement and re-runs on resize (rule
   6), never on step change. The renderer
   MUST NOT grow type past the fit; growing is the fit's job,
   on the next layout pass.
5. Emit layout as CSS variables (`--wd-cols`, `--wd-font`,
   `--wd-gap`, …); CSS does the distribution. No JS measuring
   per frame.
6. Re-run on resize / orientation change / container change
   (`ResizeObserver`), debounced, on screen change, on
   zoom change, and when the webfonts settle
   (`document.fonts.ready` — the first layout can run before
   the webfont loads, so the fit and the measurement pass run
   against the fallback font's metrics until the re-run;
   issue #143). NEVER on step change. No layout shift after
   the first paint if the first measurement happens before paint.
7. Reserve the bottom controls: the navigation controls
   (progress bar + screen count + Previous/Next) overlay the
   bottom of the screen, so the fit MUST subtract their height
   plus a small clearance from the available height before
   sizing, and the screen's scrollable content MUST end with
   that much clearance, so panels never sit underneath the
   controls — including when scrolled to the bottom. The
   clearance MUST be part of the scrollable content (a trailing
   in-flow spacer), NOT bottom padding on the screen: padding
   on a flex scroll container is not scrollable in
   Safari/WebKit, so a padding-based clearance lets the last
   panel scroll only as far as the container's bottom edge —
   underneath the controls. Auto-hide on idle does NOT vary
   the controls' height: hiding changes opacity and visibility
   only, never layout, so the reserve is identical whether the
   bar is visible or hidden (issue #203) — and the fit MUST NOT
   be re-checked when the controls show or hide, because any
   input that differed between passes would move the fitted
   size and the panels would jump. The fit is re-checked where
   layout can actually change: resize, webfont load, screen
   change, zoom change.
8. A `stack` screen (§4.2) lays its panels out as a pile, not
   a grid: the pile stretches to fill the screen's available
   width and height above the bottom nav bar (the width was
   already full — the pile is the content width; the height is
   the change), the front card is in flow and stretches to
   fill the pile, the cards behind are absolutely positioned
   over it, aligned with the front card's top edge and lifted
   by a per-level peek offset, so their top edges show, and
   stretched to the front card's height, so a promotion never
   changes the pile's height. Each card's content is centred
   vertically in the card. The pile container carries top
   padding equal to the full peek (the number of visible cards
   behind × the offset), so the peek never overflows the
   screen's scroll container — the screen needs no overflow
   change. The pile never shrinks below its content: a pile
   taller than the screen keeps its content height and the
   screen scrolls, as usual (§7.4). The font-fit (rule 4) does
   NOT count the total text of ALL panels on a stack screen:
   the pile shows one card at a time, so the fit sizes the
   type for the LONGEST panel alone — one column, full content
   width. The longest panel is the tallest front card across
   steps, so the fitted size is still fixed for the screen.
   The measurement pass measures the pile as rendered: its
   height is the front card's (a taller card behind still
   counts, because its content extends the pile's scrollable
   overflow — the pass shrinks type until the tallest pile
   card fits). The pass MUST NOT count dismissed cards: they
   are translated far off the pile, and an up/down dismissal
   would otherwise inflate the scrollable overflow and shrink
   the font for a pile that fits. A later, taller front card
   that still overflows at the floor scrolls internally, as
   usual (§7.4).
9. Measure line length — and pin what it is, not what the
   token wishes it were (issue #211). The estimator counts
   characters-per-line from the content width inside the
   panel padding at the fitted body size
   (`charsPerLine(columnWidth, padPanelPx, fontBodyPx)` in
   `packages/core/src/layout.ts` — the function the height
   estimate counts lines with, exported from the package
   index with the four `LINE_LENGTH_*` constants). The
   single-column range `--wd-line-length` (45–75ch, ideal
   60) is a design note (design-policies §2.3), NOT asserted
   by the engine: the fit sizes type from the total text
   (rule 4), so line length is its output, and on the demo
   deck it does not hold — the hero holds 13–14ch at every
   reference width, the stack 13–43ch, a phone at most 41ch
   on any screen, and two dense screens reach 93ch at 768px.
   The panel half IS checked, by the test suite's
   layout-engine check (`packages/core/test/layout.test.ts`,
   "line length (§2.3, issue #211)"): a 260px minimum column
   holds at least `--wd-line-length-panel` (30ch) at the
   14px floor up to 850px wide, eroding above that as the
   fluid panel padding grows (29ch at 905px, 28 at 1200px,
   26 at 1440px, 23 at 1920px), and every multi-column
   column of the demo deck clears 30ch at the floor
   (narrowest 50ch at 1440px, 69ch at 1920px). The check is
   a test, not a runtime assertion: the fitted line length
   is an output the engine cannot control, so a runtime
   throw on it would break decks instead of protecting
   them. Accepted 2026-12-05 (issue #221; Samir: "go with
   your expert recommendation"): the erosion above 850px
   is the design, and the width-aware alternative was
   rejected — it would drop columns on wide screens and
   make the minimum a function of the fitted font size,
   which is itself fitted from content width, which
   depends on column count: a feedback loop in the layout
   engine, to preserve a number only ever exact at the
   14px floor.

### 7.3 Type floor and zoom

- **Type floor (settled, Samir's decision 2026-11-26, superseding brief §15.6's 12px): 14px minimum.**
  Body text MUST NOT render below 14px on any container. The
  engine degrades to scroll (§7.4) sooner rather than shrink
  type below the floor. The floor is 14px on every
  container; what grows on larger containers is the *fit* — a
  sparse screen grows toward the 80px ceiling instead of
  sitting at a formula floor.
- **Body ceiling (settled, Samir's decision 2026-11-30, presentation/projector legibility): 80px maximum.**
  Body text MUST NOT render above 80px at the 16px default root
  (the ceiling scales with the root like the floor, below); the
  fit only reaches it on sparse screens on large viewports, and
  a dense screen stays small. A one-word panel may render at
  the 80px ceiling — that is intended — when the word fits one
  line at that size; a word wider than the line caps the fit
  below the ceiling (issue #143), and the cap never takes the
  fit below the floor.
- **Code follows the fitted body size (Samir's decision 2026-11-30, issue #136): 0.85 × the fitted body size, floored at 14px.**
  Code is not a viewport clamp: inline code and code blocks
  render at 0.85 × the screen's fitted body size — 68px when
  the body fits at the 80px ceiling, 20.1px when it fits at
  23.6px, 14px at the floor — and never above the body. The
  ratio keeps code's effective advance (~0.85 × 0.6em ≈ 0.51em
  per character) in line with the fit's 0.5em assumption, so
  the fit stays honest on code-heavy panels. Root scaling and
  zoom are inherited from the body — never applied a second
  time. It has no ceiling of its own: it inherits the body's
  ceiling. If long code lines overflow, the measurement pass
  (§7.2) shrinks body and code together, in lockstep.
- **Root font size (settled 2026-11-26, issue #76): the fitted
  type scales with the user's root font size.** The renderer
  reads `getComputedStyle(document.documentElement).fontSize`
  on every layout pass, and the engine multiplies the fitted
  sizes by `(rootPx / 16)` — floor, ceiling, title, code and
  small text alike, so the fitted range keeps its 5.71× ratio
  at any root. The factor is never below 1: a smaller root
  still gets the settled 14px / 80px sizes. At the 16px
  default root the sizes are unchanged. Zoom still multiplies
  on top of the scaled size, bounded by the scaled floor
  below. The demo opts into OS text scaling with
  `<meta name="text-scale" content="scale">` (Chrome 146+;
  Safari/Firefox ignore it), so the root the fit reads already
  carries the user's OS preference where the browser supports
  it.
- **Zoom:** `+` zooms type in, `-` zooms type out. Zoom is a
  reader control, not an author setting. It MUST persist across
  screens within a session, apply on top of the fluid type
  scale (zoom is a multiplier on the computed base size), and
  be bounded (at least ±4 steps from default, each step ~10%).
  Zoom MUST NOT break the layout: zooming in re-runs layout
  and may push a screen into internal scroll — that is correct
  behaviour, not a bug. The measurement pass MUST NOT shrink
  the body to force such a screen to fit (issue #269):
  zooming in MUST grow the body at every step — screen 7
  reads 17.9px at zoom 0, 20.7px at +1, 27.6px at +4 — and
  the overflow degrades to scroll with its cue.

### 7.4 Scrolling within a screen

- A screen is a scroll container. If its panels (at minimum
  readable size) exceed the container height, the screen scrolls
  vertically; the deck itself does not page-scroll.
- Scroll affordance MUST be visible: the cue sits in the controls
  band, immediately right of the screen-count pill, reading "Scroll"
  with a down chevron at the pill's height; it shows only when a
  screen is scrollable and not yet at its bottom. A reader MUST
  never wonder whether there is more (issue #208). The cue is
  bare text, not a second chip: the pill is the control, the cue
  is guidance. The cue stays visible while the bar is idle, with
  the pill — it only ever appears when there is more to scroll,
  and it hides itself at the bottom.
- On a screen carrying the `dark` class, the chrome that sits on
  the screen background MUST use the dark theme: the cue text and
  the section label use the dark theme's muted (7.5:1 on the dark
  background, AAA; 6.9:1 on the dark panel). The light muted (2.63:1
  on dark) MUST NOT be used there (issue #74). The cue sits on the
  deck background, which the renderer paints to match the screen,
  so the dark muted applies to it there too (issue #208).
- On a screen carrying the `dark` class, the panels MUST use the
  dark theme too: the panel background is the dark panel, and
  the panel text, blockquotes, code and links use the dark ink,
  muted and accent (dark ink is 14.84:1 on the dark panel, AAA;
  dark muted 6.86:1; dark accent 8.39:1). A light panel background
  with dark-ink text MUST NOT occur on a dark screen (issue
  #111). The bottom controls are unchanged by this: they sit on
  the screen, not in a panel, and are already readable.
- The scrollbar thumb MUST clear 3:1 against the screen
  background in both themes — including on a dark screen in a
  light deck, whose background is dark. The thumb has its own
  colour token (`--wd-color-thumb`, #7A7A7A in both themes:
  4.10:1 on the light background, 4.12:1 on the dark
  background); the border colour MUST NOT be used for it (it
  was 1.21:1 on light, 1.31:1 on dark) (issue #80).
- Reveal scrolls to the newly revealed panel: when a step
  reveals a panel that is not fully visible in the screen's
  scroll viewport, the renderer scrolls the screen just far
  enough to bring that panel into view, clear of the bottom
  controls — the minimal-scroll (`scrollIntoView({
  block: 'nearest' })`) semantics: no scroll at all when the
  panel is already fully visible, and only as far as needed
  otherwise. The scroll is smooth unless
  `prefers-reduced-motion` is set, in which case it is
  instant (§8). It MUST NOT run during the font-fit
  measurement pass (§7.2), which reveals all panels
  synchronously.
- Panel content is top- and left-aligned, always: panels
  start at the top of the screen and the first column starts
  at the left edge, so revealing another panel never moves the
  panels already visible. (This reverses the first draft,
  which centred content when there was spare height — that
  made the whole screen jump on every reveal, which is
  distracting while reading.) The one exception is the hero
  (§7.4, below): a single panel is centred, because nothing
  is ever revealed into it.
- Images in panels: `object-fit: cover` within the panel,
  aspect preserved, never stretched. Code in panels: monospace,
  own scroll if long, never breaking the panel.
- Tables in panels (issues #338, #355): a table renders in a
  `.wd-table` wrapper with `overflow-x: auto`. The table is
  the panel width (`width: 100%`): columns share the available
  width and cells wrap, so a table that can fit never clips a
  column. Horizontal scroll inside the panel is only the
  fallback when the table's minimum content genuinely cannot
  fit — the panel never forces the screen wide. The
  measurement pass shrinks type for an overflowing table only
  when shrinking makes it fit above the type floor (a table's
  width is proportional to its type size); a table that would
  still scroll at the floor keeps the fitted size and scrolls.
  A single-panel (hero) screen whose panel holds a table is
  not hero-capped: the panel spans the whole content width,
  because the 720px hero cap is a prose line-length ideal and
  a table's columns need the width the screen has. The
  panel's height is the table's height: there
  is no vertical scroll inside the panel, and a table taller
  than the screen scrolls the screen vertically, like any other
  tall content. A horizontal drag that starts inside a table
  scrolls the table — it MUST NOT advance or retreat the deck,
  and a tap inside a table MUST NOT navigate either. A vertical
  drag inside a table scrolls the screen, as usual. Table text
  is body type (the 14px floor applies); the header row is bold.
- Empty / single-panel screens: a single panel becomes a hero —
  larger type, centred, more breathing room.

### 7.5 Degradation ladder

Applied in order; each rung MUST still look designed:

1. **Full:** grid + fluid type + animations.
2. **Tight:** fewer columns, smaller type (to the floor),
   tighter gaps.
3. **Stacked:** one column, vertical flow, internal scroll.
   This is the phone default, not a failure.
4. **Static:** `prefers-reduced-motion`, or no animation
   support — all panels visible, steps still work (Next
   jumps, nothing fades).
5. **No-JS / print:** the deck renders as a linear document —
   screens as sections, panels as cards / list items, all
   visible. A printed deck is a handout, not a blank page.
   The linear document is a pure function over the parsed
   model (core `renderStatic`, issue #246): every panel
   renders (no stepping without JS), speaker notes never
   appear, and the block HTML is reused verbatim. Authored
   layout regions (§2.9) render in document order — columns
   in authored order, rows within them — so the linear
   document is the reading order, in RTL decks too; the
   Markdown-mode View preview (§6.13) shows the same order.
   A `javascript:` URL is plain text and a video marker is the
   same player markup as the walking deck. Screen backgrounds
   are not painted in it (presentation, not content). The demo
   page carries the render inside `<noscript>`, generated at
   build time (`scripts/build-noscript.mjs`); the build fails
   if the embedded payload is stale. The demo page's print
   stylesheet (`@media print` in `demo/index.html`, issue
   #247) styles only the linear document: theme colours
   flatten to black on white, links show their URLs, a panel
   never splits across a page break and a heading never
   orphans, code wraps instead of clipping, and video players
   are hidden — an iframe and a `<video>` both print as an
   empty box with player chrome, and the code block beneath
   them already gives the URL. The walking deck's print behaviour is unchanged —
   the un-upgraded deck element is already hidden by
   `walkdown-deck:not(:defined)`.

What degradation MUST NEVER do: clip text, overlap panels, drop
a panel, or show a horizontal scrollbar on the screen. If a rung
cannot be met, go one rung down.

## 8. Animation

- **Enter (default `fade-in`):** panels fade + rise a short
  distance (`translateY(8–12px) → 0`, `opacity 0 → 1`,
  duration from the reveal marker, default 300ms, ease-out).
  One motion language for the whole deck.
- **Enter (`slide-in`):** the panel slides in from the right
  on a forward step, from the left on a backward step, with a
  short fade. Distance: 2em of the fitted body size (issue
  #168) — 28px at the 14px floor, 160px at the 80px ceiling
  (184px on a hero panel, whose type is 1.15x body) — so the
  slide reads at every size. The screen itself enters with
  the same direction at 1.5em (21px at the floor, 120px at
  the ceiling). Durations and easing are unchanged: the panel
  uses the reveal duration (default 300ms), the screen 200ms,
  both ease-out.
- **Enter (`zoom-in`):** the panel grows from slightly smaller
  (scale ~0.92) with a fade. Transform + opacity only, like
  the other effects.
- **Enter (`stack`):** the screen is a pile (§4.2, §7.2), not a
  grid. Per level behind the front card: the card is lifted
  10px (its top edge peeks above the front card), scaled down
  by 0.03, and shaded darker by 0.07 brightness. Only the
  front card plus 2 behind are ever visibly distinct — deeper
  cards share the third level's transform, so a long screen
  does not spread the pile. Advancing a step dismisses the
  front card: it flies away in the screen's `direction`
  (default `left`) — translating 130% of its own size in that
  direction, rotating ±6°, fading to 0 — over half the
  screen's `durationMs`, ease-in: the step runs at twice the
  reveal duration's speed (issue #147), and the next card
  rises to the front (scale to 1, shade to full, ease-out)
  over the same halved duration while the card behind it
  shifts up one level (ease-in-out) — the dismiss and the
  promote are one coordinated handoff, so they share one
  duration. Going back re-deals the dismissed card: it flies
  back in from the same direction, ease-out, over the same
  halved duration, and the front card settles back down a
  level. The pile is a pure function of (screen, stepIndex)
  (§5): entering or jumping to a stack screen shows the pile
  with the first `stepIndex` cards already dismissed, with no
  animation. The pile numbers (10px, 0.03, 0.07, 2) are
  Proposal tokens (`--wd-stack-*`, §11.2) — the pile's look is
  not settled.
- **Enter (`none`):** the panel appears instantly.
- **Exit:** the reverse of entry on Previous — the panel plays
  its enter animation backwards. Screens cross-fade / slide a
  short distance on screen change; the direction follows the
  walk (forward = in from the right, back = in from the left).
  The screen change fades the incoming screen in from
  transparent, so the deck behind it shows through: the deck
  background follows the incoming screen's own background
  (issue #159) — on a screen change the renderer paints the
  deck the screen's computed background colour (the deck CSS
  that paints a dark screen — the `.dark` rule, a custom screen
  class — is the source of truth), falling back to the theme
  background when the screen has none. A dark screen therefore
  never flashes light while it fades in.
- **Reduced motion:** `prefers-reduced-motion: reduce` → no
  enter / exit animation at all. Steps still advance; content
  simply appears. Reveal auto-scroll is instant, never smooth,
  under reduced motion. This is not optional. The enter class
  is never added under reduced motion in the first place, so no
  stale class can linger and toggling reduced motion off
  mid-session replays nothing. On a `stack`
  screen the fly/zoom transitions are instant in the same way
  — the state changes immediately — but the pile layout itself
  (peek, shade, perspective) is not motion and stays.
- **Performance:** transform + opacity only (compositor-
  friendly). No layout animation. Animations MUST hold 60 fps
  on a mid-range phone; if they cannot, the engine drops to
  the static rung (§7.5). The one exception is the `stack`
  promote: it also animates `filter: brightness()` by a single
  0.07 step, so the card lightens as it rises to the front —
  the shade is the card's rest state, and a separate shade
  overlay would add a node per panel.

## 9. Conformance and testing

A renderer conforms to this spec when, for every fixture deck:

- the parsed model matches the expected model exactly
  (screens, Sections, panels, reveal settings, steps) —
  including resolved reveal settings from the defaults
  cascade (§4.3), class names (§11.3), the `stylesheets`
  list, and the inline `styles` text (§2.8);
- the walk state machine (§6.2) produces the expected
  `(screenIndex, stepIndex)` for a scripted input sequence;
- at 360 px, 768 px, and 1440 px widths, 1–8 panels per screen
  lay out with no clipping, no overlap, no horizontal scroll,
  and type at or above the floor;
- internal scroll, stepwise reveal, Next / Previous / Start /
  End, keyboard + swipe, deep links, and reduced-motion all
  work;
- a stylesheet that cannot be fetched degrades to the default
  theme and never produces a blank deck (§11.4), and deck CSS
  stays scoped to the deck container and never hides a panel
  (§11.2);
- the presenter view (§6.7) shows the current screen, the
  next-screen preview, the current screen's notes, and both
  timers, and stays in sync with the deck window in both
  directions; notes never appear in the deck itself (§4.4).
  PARKED (issue #190): conformance does NOT require the
  presenter view while it is parked — the demo page's button
  was removed, `P` pauses instead, and the implementation
  stays in the repo, unreachable (§6.7). If the presenter is
  unparked, this bullet applies again as written.
- the no-JS render is a readable linear document;
- for a deck using the delimiter standard (§2.9): `****`
  Sections, `***` screens, `**`/`*` panels, `-`/`+` plain
  lists, and `::::`/`:::` layout regions
  parse to the expected model, authored columns hold or
  stack per §7.2 rule 3, reveal units count steps per §1.3,
  and RTL decks mirror with shares bound to authored order
  (evidence: `examples/fixtures/delimiter-standard.md` and
  the demo deck's Layout showcase, asserted by the core
  delimiter, layout-region, reveal-unit, static, and
  sample-deck tests under epic #371);
- for a deck with variables, resolution follows §12: context
  encoding/validation, diagnostics, live-update state
  preservation, dynamic stylesheet behaviour, embedded
  Markdown placement, and resolved-snapshot export.

Fixture decks (written against this spec; the nine in
`examples/fixtures/` were added in Phase 4, issue #248, and
the delimiter-standard fixture in issue #377, and
are asserted by `packages/core/test/fixture-decks.test.ts`):

- `examples/walkdown-itself.md` — the first real deck, a deck
  explaining Walkdown itself (brief §15.10). It is also the
  demo deck on GitHub Pages.
- `examples/fixtures/hero.md` — a 1-panel hero deck;
  `examples/fixtures/three-panels.md` — a 3-panel deck;
  `examples/fixtures/six-panels.md` — a 6-panel deck;
  `examples/fixtures/stepped-reveal.md` — a stepped-reveal
  deck (with `effect` / `duration` / `sequence`);
  `examples/fixtures/long-content.md` — a long-content deck
  that must scroll internally; `examples/fixtures/multi-section.md`
  — a multi-Section deck.
- `examples/fixtures/defaults-cascade.md` — a defaults-cascade
  deck (frontmatter defaults overridden by a Section and by a
  screen, with the resolved settings asserted per §4.3), and
  `examples/fixtures/styled.md` — a styled deck (external
  stylesheet + trailing ```css block + position-scoped `class:`).
- `examples/fixtures/delimiter-standard.md` — delimiter
  standard fixture (§2.4–§2.5, §2.9, epic #371), migrated to
  Approach F notation with its implementation issue, with an
  authored layout region from issue #378.

Pending deck-variables fixtures (issue #303) live in
`examples/fixtures/deck-variables/` with a `README.md` manifest.
They encode §12 for the compiler/renderer phases (#304–#308)
and are explicitly **pending**: until those phases land, they
MUST NOT be counted as conformance fixtures, added to the
asserted fixture list, or treated as ordinary decks that pass
by rendering their placeholders literally.

Screenshot review at every phase: a human eye is the gate for
"beautiful", not a test. Tests prove correctness; screenshots
prove the product.

## 10. Open questions

Every question this section once left open is now settled —
the decision is recorded under its item, with its date and
source. No open questions remain. The 10 questions in brief
§15 are settled and MUST NOT be re-asked.

1. **Markdown parser:** settled 2026-12-06 (issue #255,
   Phase 4) — a hand-rolled parser over a small Markdown
   subset, in `packages/core/src/parser.ts` (with
   `markdown.ts` and `marker.ts`), decided in practice in
   Phase 2 and recorded here. No third-party Markdown
   library is used: `marked` and `markdown-it` were the
   alternatives considered and not chosen. The parser is a
   pure function of the Markdown text (§3.1) and supports
   the subset §3.2 requires.
2. **Section marker form:** settled 2026-12-05 — `<!-- section: Title -->`
   (§2.4) is the Section form. Samir confirmed it with his
   Go on the Phase 4 plan (Q3), accepting the recommendation
   to confirm as-is; recorded here 2026-12-06 (issue #255).
   It is shipped in the demo deck
   (`examples/walkdown-itself.md`) and pinned by tests
   (`packages/core/test/marker.test.ts`, `parser.test.ts`).
   The provisional status is removed. *Extended 2026-12-14
   (epic #371): the visible Section form is `**** Title`
   (§2.4, Approach F, 2026-12-15; `----- Title` under the
   superseded Approach E never shipped in a release); the
   comment marker remains supported forever as legacy
   sugar (D8). This adds a spelling, it does not reopen
   the settlement.*
3. **Single-file standalone `.html` export:** settled
   2026-12-05 — v0.2. Samir approved the plan's Q2
   recommendation (v0.2) with his Go on the Phase 4 plan;
   recorded here 2026-12-06 (issue #255). The brief's §15 Q8
   left the export half unanswered (he answered only the
   GitHub Pages half), and the brief's packaging note already
   calls the standalone `.html` deck "the natural v0.2
   companion". The demo stays GitHub Pages.
4. **Progress indicator form:** settled — a thin progress bar
   in v0.1 (§6.5). Decided at Phase 3 implementation time;
   the renderer ships `.wd-progress-bar` (width-driven, with
   the step count). Dots were the alternative and were not
   chosen. Recorded 2026-12-06 (issue #255, Phase 4 — the
   Phase 4 plan already lists this item as settled).
5. **Per-panel classes:** settled 2026-12-02 (issue #165) —
   a class on a single card uses the `<!-- class: ... -->`
   comment, inline on the bullet's lines or on its own line
   immediately before the panel opens a panel run (#416);
   inline composes after the run. `panel-class:` removed.
6. **Deck variables:** settled 2026-12-08 (issues #301, #303) —
   the feature is **deck variables** (§12): `{{variableName}}`
   for escaped/formatted values, `{{{markdownBlock}}}` for
   embedded Markdown, code literal by default, everything
   dynamic, safe formatters only, no arbitrary JavaScript
   expressions. Logic blocks (`{{#if}}`, `{{#each}}`) and
   computed variables are reserved for a later phase (§12.13),
   not open questions for the first release.

Settled 2026-11-24, removed from the open list above: reveal-marker
properties are separated by `;` and commas are used only inside
a property's value, for the `sequence` list — e.g.
`<!-- reveal: step; sequence: 3, 1, 2; effect: fade-in; duration: 1s -->`.
`sequence` is the reveal order (panels appear in that order,
positions unchanged). This replaces the first draft's
comma-separated syntax.

## 11. Styling

### 11.1 Two cascades, kept separate

- The *behaviour* cascade (§4.3) decides reveal: mode,
  sequence, effect, duration. It is resolved by the parser.
- The *style* cascade (this section) decides CSS: which
  stylesheets load, in what order, and which classes the
  deck's elements carry. It is applied by the renderer.

A `class:` never changes reveal, and a reveal setting never
changes CSS. The two cascades share the marker grammar
(§4.1) and nothing else.

### 11.2 The style cascade

In load / application order, most deck-specific last:

1. **Renderer defaults** — the built-in themes (§2.1
   `theme`). Always present.
2. **External stylesheet(s)** — frontmatter `stylesheets:`
   (§2.1, §11.4), in listed order.
3. **Inline CSS block** — the trailing ```css block (§2.8).
   It is the most deck-specific source, so it wins over
   the external stylesheet on equal specificity.

- The renderer defaults' theme values (layer 1) are applied
  as a stylesheet layer inside the Shadow DOM, not as inline
  style: each theme variable (`--wd-color-*`,
  `--wd-font-family-*`) has a private alias (`--_wd-…`) whose
  fallback is the theme value, and the chrome reads the alias.
  A deck stylesheet (layers 2–3) can therefore set a theme
  variable on `.wd-deck` — or on a screen or a panel — and the
  override wins without `!important`; a page can likewise set
  one on an ancestor of the host element. Layout variables
  (`--wd-font-body`, `--wd-reserve-bottom`, …) are measured per
  pass and still go inline on `.wd-deck` (§7.2).

- The theme layer also tells the browser the active theme: it
  sets `color-scheme` on `.wd-deck`, so UA surfaces inside
  the deck (scrollbars, form controls, canvas) match the theme
  the deck chose. The value is the theme's *scheme*, not its
  name: `light` and the light-scheme themes (`ocean`, `rose`) declare
  `color-scheme: light`; `dark` and the dark-scheme theme
  (`terracotta`) declare `color-scheme: dark`. This is NOT automatic
  `prefers-color-scheme` switching — the value follows the
  deck's explicit `theme` (§2.1), never the system
  preference. The demo page likewise declares
  `<meta name="color-scheme" content="light dark">` so its
  canvas and root scrollbars are themed before the deck loads.

- The host element honours the `hidden` attribute: the renderer
  defaults include `:host([hidden]) { display: none; }`, because
  the `:host` rule sets `display: block`, which would otherwise
  override the attribute and leave a hidden deck visible,
  focusable and in the accessibility tree (issue #87).

Classes are hooks, not a layer: a position-scoped `class:`
(§11.3) names classes that the stylesheets above define.
An element carrying a class no stylesheet defines renders
with the renderer defaults — a missing class is never an
error.

### 11.3 Classes and scoping

- There is no section element in the v0.1 renderer: sections
  are a grouping in the model (§1.1), rendered as flat screens.
  A section's `class:` (§2.4) is therefore carried by each of
  its screens — a screen carries document, section, and screen
  classes outer to inner (#416) — and panels carry panel-run
  then inline classes.
- Deck CSS MUST be scoped to the deck container. The
  reference renderer MUST use Shadow DOM for the deck
  (it is Web Components — settled, brief §15.1); a renderer
  without Shadow DOM MUST rewrite deck selectors under the
  deck container instead. Deck CSS MUST NOT affect the
  renderer chrome or the host page, and host-page CSS MUST
  NOT leak into the deck except through the deck's own
  stylesheets.
- Deck CSS is presentation only. It MUST NOT hide panels
  (`display: none`, `visibility: hidden`, zero size) or
  change the step count. A class that hides a panel breaks
  navigation (§6) and is an author error the renderer
  SHOULD guard against where it can, and the spec does not
  bless it anywhere.
- An `animation` / `animation-name` declaration on a screen
  or panel selector MUST be dropped by the renderer: it could
  bind `@keyframes` whose end state hides the panel
  (`opacity: 0`, `display: none`, zero size) without ever
  writing a hiding declaration. `@keyframes` blocks
  themselves pass through — they cannot hide a panel without
  the binding — and deck CSS MAY still animate anything that
  is not a screen or a panel.
- An inline panel class lands on exactly that panel, after
  panel-run classes; it MUST NOT change neighbours.
- Built-in per-screen theme classes (issue #316): a screen
  carrying `wd-theme--light`, `wd-theme--dark`,
  `wd-theme--ocean`, `wd-theme--rose`, or
  `wd-theme--terracotta` (via `class:` on the screen or its
  Section) renders in that theme — background, panel, ink,
  muted, border, accent, thumb, font stacks, panel border
  width, and `color-scheme` — whatever the deck's central
  theme is. The renderer MUST generate these rules from the
  same theme token values as the central theme, never a
  hand-copied palette. Chrome outside the screen (controls,
  progress, overlays) stays on the central theme; the scroll
  cue takes the pinned theme's muted because it sits on the
  deck background synced to the screen. Deck CSS (layers
  2–3) MUST still be able to override a pinned screen: an
  author rule of equal specificity in a later layer wins.
  If a screen carries several theme classes, the one latest
  in theme order (light, dark, ocean, rose, terracotta)
  wins. The font-fit (§7.2) MUST read the pinned theme's
  font metrics: a terracotta screen in a proportional deck
  fits at monospace metrics, and a proportional pinned
  screen in a terracotta deck is not over-shrunk by them.
  The legacy `dark` class keeps its existing behaviour.

### 11.4 External stylesheet — loading

- Fetching is the renderer's job, not the parser's (§3.1).
  The parser records the `stylesheets` list; the renderer
  fetches each URL, in listed order, after parsing.
- Relative paths resolve against the deck's URL. Remote
  URLs MUST be `https`; an `http:` URL MUST be ignored
  (and the deck still renders).
- Failure degrades, never fails the deck: a stylesheet
  that cannot be fetched (404, offline, blocked) MUST be
  skipped, the deck MUST render with the default theme
  plus whatever stylesheets did load, and the renderer
  SHOULD log a console warning. A missing stylesheet
  MUST NOT produce a blank deck or an error screen.
- A stylesheet load MUST NOT block the first paint of the
  deck's content beyond what the renderer's normal
  loading state already does; the deck content is
  readable with the default theme while stylesheets load.
- When the stylesheet list is variable-driven, §12.9 adds
  diffing, caching, abort/stale handling, last-good sheets,
  and uniform sanitisation of external stylesheet CSS. A live
  swap is atomic: the previous sheets stay applied until the
  whole new list is ready, and a failed swap keeps the last
  good sheets (with a diagnostic) instead of flashing partial
  or unstyled presentation.

## 12. Deck variables

Deck variables turn a Markdown deck into a reusable, data-bound
template. The same deck MAY be personalised for an audience,
wired to live values, restyled by changing a theme, class, CSS
value, or stylesheet list, or recomposed by embedding different
Markdown blocks — without rewriting the deck. The approved plan
is `docs/prd/deck-variables-plan.md` (issue #301); this section
is the normative contract for implementation issues #304–#312.

The governing rule is: **everything can be dynamic, but every
context is resolved safely.** A placeholder is never a raw string
splice into the deck. The compiler MUST know the placeholder's
context, validate the value for that context, encode it for that
context, and only then produce the resolved deck (§12.5).

### 12.1 Terms

- A **deck template** is Markdown source containing placeholders.
- A **variable** is a named value in a JSON-like value tree:
  string, number, boolean, null, array, or plain object.
- A **placeholder** is `{{path}}` (value) or `{{{path}}}`
  (embedded Markdown), optionally with safe formatters (§12.6).
- A **declaration** is optional frontmatter metadata for a
  variable: type, default, label, validation, and formatting
  (§12.3).
- A **diagnostic** is a structured, non-throwing report of a
  missing, invalid, or degraded resolution (§12.7).
- A **resolved deck** is the ordinary `Deck` model (§1.1)
  produced after placeholders are resolved for a value snapshot.
- An **adapter** is host-side code that supplies values from a
  URL, JSON endpoint, form, file, stream, React props, or app
  state. Adapters are outside core (§12.11).

### 12.2 Syntax

Value placeholders use double braces:

```markdown
{{name}}
{{ customer.name }}
{{items[0].title}}
{{revenue | currency:USD}}
{{dueDate | date}}
{{nickname | default:"Guest"}}
```

- Double braces are REQUIRED. Single-brace `{name}` is ordinary
  text, never a placeholder.
- Whitespace inside the braces is insignificant.
- A path is dot-separated identifiers with optional array
  indexes: `customer.name`, `items[0].title`, and
  `items.0.title` are equivalent forms where they denote the
  same value. An identifier MUST match
  `[A-Za-z_$][A-Za-z0-9_$]*`; kebab-case is not a path.
- The path segments `__proto__`, `constructor`, and `prototype`
  MUST be rejected with a diagnostic. Resolution MUST read only
  own data properties of the supplied value tree; it MUST NOT
  traverse a prototype chain or invoke getters supplied by a
  host object as template code.
- Formatters (§12.6) are a small safe set chained left to right.
  There MUST NOT be arbitrary expressions, arithmetic, function
  calls, conditionals, or property access outside the supplied
  value tree in the first release.
- A malformed placeholder MUST produce a diagnostic and degrade
  per §12.7; it MUST NOT throw or blank the deck.

Markdown placeholders use triple braces:

```markdown
{{{introMarkdown}}}
```

- Triple braces mean the value is Markdown content to parse,
  not escaped text. The value MUST be a string; a non-string
  produces a diagnostic and renders nothing for that fragment.
- Placement rules are in §12.10. Raw HTML inside a fragment is
  not blessed: it MUST go through the same Markdown rendering
  and link-safety rules as authored deck content (§3.2).

Escaping and code:

- `\{{name}}` MUST render the literal text `{{name}}`, and
  `\{{{name}}}` MUST render the literal text `{{{name}}}`.
- Placeholders inside inline code spans and fenced code blocks
  MUST be literal by default. The trailing inline CSS block
  (§2.8) is the exception: it is a stylesheet context (§12.4),
  not displayed code.
- A future opt-in for placeholders in displayed code MUST be
  explicit; it is not part of the first release.

### 12.3 Declarations, defaults, and precedence

Declarations are optional. Undeclared placeholders MUST be
auto-discovered. A frontmatter `variables:` map MAY declare
metadata:

```yaml
variables:
  customer:
    type: object
    label: Customer
    description: Account shown throughout the deck
  revenue:
    type: number
    label: Revenue
    format: currency:USD
    required: true
    min: 0
  brandTheme:
    type: enum
    values: [light, dark, ocean, rose, terracotta]
    default: ocean
  stylesheets:
    type: stylesheet-list
    default: []
  intro:
    type: markdown
    default: |
      ## Welcome
```

- Supported declaration types are `string`, `number`,
  `boolean`, `date`, `enum`, `object`, `array`, `any`, `url`,
  `color`, `class-list`, `stylesheet-list`, `markdown`, and
  `css`.
- Supported declaration fields are `type`, `label`,
  `description`, `default`, `required`, `format`, `values`
  (for `enum`), `min`/`max` (numbers), and `pattern` (strings).
  Unknown declaration fields MUST be ignored with a diagnostic
  available to authoring tools; they MUST NOT fail the deck.
- The frontmatter reader remains a constrained subset: nested
  maps, scalar lists, quoted strings, numbers, booleans, null,
  and block scalars for Markdown/CSS defaults. A declaration
  `default:` MAY itself be a nested plain object or array of
  JSON-like values. YAML anchors,
  tags, and arbitrary YAML features MUST NOT be required, and
  core MUST remain zero-dependency.
- Declaration defaults are literals. They MUST NOT reference
  other variables in the first release.
- A declaration for a path that is never used is allowed. A
  placeholder with no declaration is allowed. A declaration
  whose type conflicts with the placeholder context MUST
  produce a diagnostic and degrade per §12.7.

Value precedence, highest first:

1. explicit host updates (`setVariable` / `updateVariables`,
   §12.8);
2. host-supplied initial values (`variables` property or the
   equivalent framework prop);
3. adapter values, in adapter registration order;
4. frontmatter declaration defaults;
5. formatter `default:` fallback at the placeholder site.

### 12.4 Placeholder contexts

Placeholders MAY appear in every author-controlled context
below. The compiler MUST tag each placeholder with its context
and apply that context's validation and encoding.

| Context | Example | Resolution rule |
| --- | --- | --- |
| Text, headings, notes | `Revenue is {{revenue}}` | Formatted, then Markdown-escaped so the value cannot create structure, links, or HTML |
| Link/image destination | `[Open]({{customer.url}})` | Whole-URL validation and the §3.2 link allowlist; partial URLs percent-encoded |
| Alt text / link title | `![{{chart.alt}}](chart.png)` | Attribute-escaped; cannot break out of the attribute |
| Frontmatter scalars | `theme: "{{brand.theme}}"` | Coerced and validated for the target key; invalid theme falls back as in §2.1 |
| Frontmatter lists | `stylesheets: "{{brand.stylesheets}}"` | A string becomes one item; a string array flattens in order |
| Section/screen/panel markers | `class: {{brand.class}}` | Class tokens validated; numeric/enum marker values coerced and clamped as in §4.2 |
| Backgrounds | `background: {{brand.background}}` | Classified as colour or image by the §4.2 background rules |
| CSS values | `--wd-color-accent: {{brand.accent}}` | Validated/escaped for CSS value context, then the stylesheet is sanitised |
| CSS selectors | `.wd-screen.{{brand.class}}` | Identifier-validated; an invalid selector fragment drops the rule with a diagnostic |
| CSS fragments | `{{{brand.extraCss}}}` in the trailing CSS block | Parsed as CSS text and sanitised before injection (§12.9) |
| Markdown fragments | `{{{intro}}}` | Parsed as Walkdown Markdown; may add panels/screens/sections at block boundaries (§12.10) |
| Code spans/blocks | `` `{{name}}` `` | Literal by default (§12.2) |

Additional rules:

- A placeholder in a Section title, screen title, or speaker
  note is a text context. It MUST NOT create Markdown structure
  beyond the title/note rules that already apply (§2.3, §2.4,
  §4.4).
- A placeholder in a `video:` marker URL is a URL context and
  MUST obey the video allowlist in §3.2; a non-allowlisted
  resolved URL renders as a text panel with the URL as a link,
  never an embed.
- A placeholder that resolves to an object or array in a scalar
  context MUST produce a diagnostic unless a formatter such as
  `join` or `json` explicitly renders it. `json` is for
  diagnostics/export, not ordinary presenting copy.
- Everything dynamic does not mean everything is a string
  splice. A value MUST NOT be able to inject screens, markers,
  HTML, CSS rules, or stylesheet URLs except through the
  explicit Markdown-fragment, CSS-fragment, and stylesheet-list
  contexts above, each with its own validation.

### 12.5 Compilation model

Core owns template scanning, declarations, value resolution,
diagnostics, and compilation to a resolved `Deck`. The renderer
owns live value state, DOM updates, stylesheet loading/diffing,
state preservation, and events. Adapters/hosts own data access.

The core API surface MUST include equivalents of:

```ts
parseDeckTemplate(markdown): DeckTemplate
resolveDeck(template, values?, options?): ResolvedDeck
compileDeck(markdown, values?, options?): ResolvedDeck
```

- `parseDeck(markdown)` remains the non-template API and MUST
  keep its existing behaviour for decks without variable
  compilation.
- `parseDeckTemplate` scans once: declarations, placeholders
  with contexts and source ranges, and template diagnostics.
- `resolveDeck` resolves a scanned template against a value
  snapshot and returns the resolved `Deck`, effective values,
  diagnostics, and dependency paths.
- `compileDeck` is the one-call convenience path.
- Compilation MUST be pure: no DOM, no viewport, no network,
  no fetching, no authentication, no secret storage. The same
  template and values MUST produce the same resolved deck and
  diagnostics.
- The compiler MUST NOT use naive raw-string substitution as
  its semantic model. It MAY produce resolved Markdown/frontmatter/CSS
  internally only after context-aware validation and encoding,
  and it MUST preserve enough provenance for diagnostics and
  identity mapping (§12.8).
- The resolved deck MUST then follow the ordinary parser,
  defaults cascade, layout, navigation, styling, and static
  render rules. Variable resolution MUST NOT create a second
  reveal, layout, or navigation model.

### 12.6 Values, formatters, and validation

- Values are JSON-like data (§12.1). Hosts SHOULD supply plain
  data; functions, class instances, DOM nodes, and cyclic
  structures are not valid variable values and MUST produce
  diagnostics rather than being executed or traversed without
  bound.
- Safe formatters are `number`, `currency:<code>`, `percent`,
  `date`, `time`, `datetime`, `upper`, `lower`, `title`,
  `default:"…"`, `join:", "`, and `json` (diagnostics/export
  only). Unknown formatters MUST produce a diagnostic and
  degrade per §12.7.
- Number/date/time formatting MUST be locale-aware through an
  explicit resolve/renderer option or declaration format; it
  MUST NOT depend on ambient host state in a way that makes
  core compilation non-deterministic for the same inputs.
- Declaration validation MUST check type, required presence,
  enum membership, numeric range, string pattern, URL shape,
  colour shape, class-token shape, stylesheet-list shape, and
  Markdown/CSS string shape where declared. Validation failure
  is a diagnostic, not a throw, while presenting.
- Pattern validation MUST be bounded so a hostile declaration
  or value cannot cause unbounded matching work. Implementations
  SHOULD reject or time-box patterns that cannot be evaluated
  safely.
- Oversized strings, arrays, objects, Markdown fragments, and
  CSS fragments MUST be capped with diagnostics. Caps MUST be
  documented by the implementation and covered by tests.

### 12.7 Diagnostics and degradation

A diagnostic MUST include at least:

```ts
{
  code: string;
  severity: 'error' | 'warning' | 'info';
  path?: string;
  message: string;
  source?: { start: number; end: number; line: number; column: number };
  context?: string;
}
```

- Diagnostics MUST name the variable path, context, and source
  location where available. They MUST NOT include raw secret
  values by default.
- While presenting, missing/invalid values MUST degrade, never
  throw and never blank the deck: use precedence fallbacks
  (§12.3), last-good values for live updates (§12.8), empty
  rendering for an unresolvable scalar/fragment, dropped rules
  for invalid CSS selector fragments, and ordinary fallbacks
  for invalid frontmatter/marker values.
- Authoring/preview surfaces SHOULD make unresolved required
  variables and invalid values visible. Presenting surfaces
  SHOULD NOT interrupt the walk with modal errors.
- Strict export MAY fail on required, missing, or invalid
  variables (§12.12). Strictness MUST be opt-in.

### 12.8 Renderer API and live updates

The `<walkdown-deck>` element MUST expose equivalents of:

```ts
variables: Record<string, DeckVariableValue>;
readonly variableDeclarations: Record<string, VariableDeclaration>;
readonly variableDiagnostics: VariableDiagnostic[];
setVariable(path: string, value: DeckVariableValue): void;
updateVariables(values: Record<string, DeckVariableValue>): void;
clearVariables(): void;
```

- Setting `variables` replaces host-supplied values.
  `updateVariables` merges plain objects recursively and
  replaces arrays/scalars. `setVariable('customer.health', v)`
  sets one path, creating intermediate plain objects.
- A declarative `variables` attribute containing JSON MAY be
  supported for simple embedding; the property is preferred for
  large or sensitive values. Invalid JSON in the attribute MUST
  produce a diagnostic and MUST NOT blank the deck.
- Setting `markdown` or `src` MUST keep current host values and
  resolve the new template against them.
- Events MUST include equivalents of `variables-change` after
  an accepted update, carrying changed paths, and
  `variables-diagnostics` when diagnostics change. Events MUST
  NOT carry raw secret values by default.
- A variable update MUST NOT be implemented as a fresh
  `loadDeck` that resets the presentation. It MUST preserve
  screen/step, zoom, blank state, pause state, presentation
  timer origin, pending jump where still meaningful, focus,
  scroll position where the screen survives, and URL hash,
  except where the resolved structure makes preservation
  impossible.
- Structural identity MUST be tracked for sections, screens,
  and panels: authored content by source identity plus optional
  explicit marker `id:` where authors need durability;
  embedded fragments by placeholder path plus fragment-local
  position; repeated content (later phase) by item key where
  available, otherwise index. Explicit ids are written
  `<!-- section: Title; id: intro -->`,
  `<!-- reveal: step; id: intro -->`, and for a panel
  `<!-- id: key-panel -->` (own line, inline, or in its panel
  reveal marker); an `id:` alone never flips reveal mode, and a
  variable-supplied id MUST be token-validated. Duplicate
  explicit ids degrade deterministically by occurrence order
  with a diagnostic. If the current screen disappears, the
  renderer MUST fall back to the nearest previous surviving
  screen, then clamp (§1.4); if the current panel disappears,
  to the nearest previous surviving revealed panel. Focus
  follows identity in panels, the navigation menu, and the
  overview. Hash updates from variable resolution MUST NOT
  trigger a navigation animation or steal focus.
- Rapid updates SHOULD be coalesced, no-op changes skipped, and
  re-resolution limited to depended-on paths where practical.
  Live metric updates MUST NOT cause layout thrash beyond the
  resolved content change itself.

### 12.9 Dynamic styling and stylesheets

Dynamic styling has four levers, in increasing power: theme
selection, marker classes, CSS placeholders/fragments, and
stylesheet attachment.

- `theme: "{{brand.theme}}"` selects a built-in theme after
  resolution. The host element `theme` attribute still wins
  over frontmatter, as in §2.1. An invalid resolved theme falls
  back to `light` with a diagnostic.
- Marker class placeholders MUST be token-validated (§4.2,
  §11.3). A class that no stylesheet defines remains harmless.
- CSS value, selector, and fragment placeholders in the
  trailing CSS block MUST resolve before sanitisation. The
  resulting stylesheet MUST obey §11.2: presentation only, no
  hiding screens/panels, no animation binding that can hide a
  screen/panel, no `@import`, and no external `url()` except
  `data:` where already allowed.
- The resolved `stylesheets` list MAY change live. The renderer
  MUST diff old and new lists, keep unchanged sheets applied,
  cache by resolved URL, abort or ignore superseded fetches,
  preserve listed cascade order regardless of fetch completion
  order, and keep the last good sheet on failure.
- Relative stylesheet URLs resolve against the deck URL.
  Remote stylesheet URLs MUST be `https`; `http:`,
  protocol-relative, `data:`, and `blob:` stylesheet URLs MUST
  be ignored with a diagnostic. Failure degrades per §11.4 and
  MUST NOT blank the deck.
- Because stylesheet attachment can be variable-driven,
  external stylesheet CSS MUST be sanitised with the same
  presentation-only rules as inline deck CSS before injection.
  A variable-supplied stylesheet MUST NOT be able to hide a
  screen/panel, change the step count by presentation alone, or
  import further external CSS.

### 12.10 Embedded Markdown and structure

- A triple-brace placeholder alone in a block is a block splice.
  It MAY introduce panels, screens, and sections, including
  `***` screen delimiters and section/reveal markers where
  those markers are legal in authored decks.
- A triple-brace placeholder inside a paragraph or list item is
  an inline splice. It MAY introduce inline formatting and
  links; it MUST NOT create panels, screens, or sections.
- Nested placeholders inside a fragment resolve against the
  same value tree. Recursion depth, cycle detection, and total
  expanded size MUST be capped; exceeding a cap produces a
  diagnostic and renders the last good fragment or nothing,
  never an infinite loop. An update failure — invalid fragment
  value, cycle, or cap, including one nested inside the
  fragment — keeps the last good fragment; a missing or
  intentionally emptied fragment renders empty and MUST NOT
  resurrect last-good content. Raw HTML and unsafe
  links/images inside fragments obey §3.2 exactly as authored
  content does.
- Async content is host-supplied: an adapter fetches Markdown
  and calls `setVariable`. Core MUST NOT fetch content. While a
  fragment is loading, the previous fragment SHOULD remain
  visible; first load uses the declaration default or an empty
  fragment with a diagnostic.
- Structural changes MUST update steps, progress, overview,
  navigation menu, deep-link clamping, and layout from the
  resolved deck. They MUST NOT leave stale screen/panel counts.

### 12.11 Adapters, security, privacy, and accessibility

- Adapters are outside core. Planned adapter order is host
  object/framework props, URL query, JSON endpoint/polling,
  form binding, stream, and file/local data. An adapter MUST
  push values through the same validation/diagnostic path as
  host values; it MUST NOT bypass context encoding.
- The renderer ships thin URL-query and JSON fetch/polling
  adapters (`@walkdown/renderer/adapters`, issue #309). They
  coerce values using declarations (invalid values are omitted
  with a diagnostic so lower layers/defaults show through) and
  push through the element's adapter seam, so adapter layers
  keep §12.3 precedence in registration order. JSON polling
  aborts superseded fetches, ignores stale completions, backs
  off on failure, and keeps last-good values with a diagnostic
  instead of blanking the deck. Adapter lifecycle is
  start/stop/dispose; stopping freezes last-good values,
  disposing removes the layer, and element disconnect stops
  timers/fetches.
- Hosts own fetching, authentication, authorisation, secret
  storage, and redaction. Core MUST NOT fetch data, store
  credentials, or require secrets in the deck file. Secrets
  MUST NOT be placed in URLs.
- Threat model: the deck template may be trusted, but values
  may come from a customer record, API, URL, file, or audience
  input. Values MUST be treated as untrusted data, never code.
- There MUST NOT be `eval`, arbitrary expressions, raw HTML
  injection, prototype-chain access, or unbounded traversal.
  Link/image/video/background/stylesheet URLs keep their
  existing allowlists (§3.2, §4.2, §11.4, §12.9).
- Diagnostics, events, logs, and export manifests MUST NOT
  expose raw secret values by default. Export manifests MAY
  hash or redact values (§12.12).
- The React viewer (`@walkdown/react`, issue #310) is a thin
  controlled wrapper around the element: a `variables` prop
  mirroring the host-values layer, diagnostics/change
  callbacks forwarding the element events, and no second
  variables model. It is client-only; server rendering MUST
  produce an explicit placeholder containing neither the
  Markdown nor variable values, and importing the package
  during SSR MUST NOT evaluate the custom-element class.
  Re-rendering with equal values under a new identity MUST
  NOT reset presenter state.
- The shared editor surface (`@walkdown/renderer/editor`,
  issue #311) is the framework-free layer desktop/mobile/editor
  shells consume; it is not an app shell. It ships an opt-in
  `<walkdown-variables-panel>` generated from declarations
  (label, type, default, required, validation, inline
  diagnostics; native labelled controls, keyboard-operable,
  themeable via `--wd-color-*` tokens) whose edits push through
  `setVariable` preserving presenter place, and invalid input
  diagnoses inline without overwriting last-good values. Named
  preview/sample data sets layer below host values and explicit
  edits, so switching preview never clobbers live data.
  Placeholder autocomplete helpers are pure and
  declaration-driven (auto-discovered and current-value paths
  included; escaped/code contexts complete nothing, the
  trailing CSS fence still completes). Connector wiring reuses
  the URL-query and JSON adapters and adds local-file (JSON
  values, or Markdown/CSS text bound to one declared path) and
  form (the panel) sources under one start/stop/dispose
  lifecycle. The element exposes a read-only `suppliedVariables`
  clone (adapter + host + update layers, defaults excluded)
  for editor/offline surfaces. Phone presenting MUST NOT be
  blocked by editor UI: the panel is a separate element the
  host adds only where editing belongs.
- Dynamic updates MUST NOT steal focus, reset scroll
  unexpectedly, or announce every metric change. Screen-reader
  announcements for variable changes MUST be opt-in and
  rate-limited. Reduced-motion behaviour is unchanged: value
  changes MUST NOT introduce new animation by default.

### 12.12 Export, static rendering, offline, and compatibility

- Export and static rendering use a resolved snapshot:
  compile the template with a value snapshot, then render the
  resolved `Deck` by the ordinary static/print/export rules.
  The no-JS render of a resolved deck MUST be a readable linear
  document with no unresolved placeholders.
- HTML/PDF/static export SHOULD record a manifest: template
  hash, value hash or redacted values, timestamp, diagnostics,
  and Walkdown version. Strict export MAY fail on required,
  missing, or invalid variables; normal presenting degrades
  per §12.7.
- Core ships this as `exportDeckSnapshot` /
  `exportResolvedDeck` (issue #312): static HTML from the
  resolved deck plus a `walkdown.deck-export/v1` manifest
  (Walkdown version, timestamp, SHA-256 template hash,
  diagnostics, dependencies, deck totals). `manifestValues`
  selects value recording — `'hash'` (default, hash of the
  canonical redacted effective values only), `'redacted'`
  (hash plus redacted values), or `'none'`. Credential-looking
  and host-named `secretPaths` are removed before hashing or
  embedding in every mode, so secret rotation does not change
  the values hash. `strict: true` throws `DeckExportError`
  carrying the secret-free error diagnostics and manifest;
  literal braces from escapes/code are content and pass.
  Author docs are `docs/deck-variables.md`; the dynamic
  example is `examples/dynamic-deck.md`, asserted strict-clean
  from its defaults and re-rendered from supplied values.
- Offline/desktop/mobile decks SHOULD store last-good values
  with the deck so reopening is not blank, with stale state
  visible to the host/author where appropriate. The editor
  surface's offline snapshot (issue #311) stores supplied
  values in injectable storage (localStorage by default),
  excluding credential-looking and host-named secret paths
  before serialising and again on load; corrupt, oversized, or
  wrong-version snapshots diagnose and are ignored. Restoring
  layers the snapshot above declaration defaults and below
  host values/explicit edits, so live values win on arrival,
  with explicit stale state shown to the author. Credentials
  MUST never be persisted in a snapshot or placed in a deck.
- Existing decks without placeholders MUST render identically.
  `parseDeck` remains available. Literal `{{...}}` in prose
  becomes a placeholder once variable compilation is used;
  authors escape it as `\{{...}}`. Code spans/blocks are
  already literal (§12.2).
- Unknown variables MUST NOT throw. In authoring/preview they
  are diagnosed; while presenting they use defaults/last-good
  values or render empty for that placeholder, with diagnostics
  available to the host.

### 12.13 Reserved logic and non-goals

The following are reserved for a later phase and MUST NOT be
required for the first deck-variables release:

```markdown
{{#if customer.isEnterprise}}
- Enterprise support is included.
{{/if}}

{{#each milestones}}
- {{title}} — {{date | date}}
{{/each}}
```

- Conditional blocks, repeat blocks, and computed variables are
  later-phase features. The scanner and identity model SHOULD
  NOT prevent them, but a first-release implementation MUST NOT
  silently treat them as ordinary value placeholders without a
  diagnostic.
- Non-goals remain: a general templating/programming language,
  core-owned network fetching or credentials, raw HTML
  injection, replacing CSS custom properties, and a visual
  data-binding builder in the first release.

### 12.14 Conformance fixtures

The fixtures in `examples/fixtures/deck-variables/` encode
this section and are asserted end to end (issues #304–#312):
resolved model, diagnostics, stylesheet list/order, embedded
structure, literal/code behaviour, state preservation, and
strict export failure on the invalid/missing fixture. Their
pending markers were removed when the final phase (#312)
landed. A new fixture for unimplemented behaviour MUST carry
a pending marker until the change that makes it pass, per
§9's pending-fixture rule.


---

*Next: Phase 2 — Core (parser + model + layout engine), per
brief §13. The spec is the test: fixture decks are written
against it, and the parser must produce the model it defines.*
