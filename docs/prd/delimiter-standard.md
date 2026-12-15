# Walkdown — Delimiter & Layout Notation Standard

- **Status:** LOCKED 2026-12-15 — **Approach F (Asterisks)**
  selected by Samir, superseding Approach E (locked
  2026-12-14, D1–D13). F decisions Q1–Q12 locked 2026-12-15
  (§9). Planning/specification only; implementation queued
  under epic #371
- **Date:** 2026-12-14; F selected 2026-12-15
- **Owner:** Samir Damle
- **Epic:** [#371](https://github.com/samirdamle/walkdown/issues/371)
- **This document:** [#372](https://github.com/samirdamle/walkdown/issues/372);
  E locked under #373, integrated by #374; F selected
  2026-12-15 and integrated into the spec the same day.
  Implementation queue under epic #371
- **Builds on:** [docs/spec.md](../spec.md),
  [docs/design-policies.md](../design-policies.md),
  [docs/product-brief.md](../product-brief.md),
  [examples/walkdown-itself.md](../../examples/walkdown-itself.md)
- **Normative language:** MUST / MUST NOT / SHOULD / MAY are used as in
  RFC 2119, for the *locked* standard (Approach F, §8).
  Approaches A–E are kept for documentation; E is superseded.

## 0. The brief

Samir, 2026-12-14:

> Currently we represent first level bullet points as panels in
> Walkdown. But users may want to use another delimiter for panels to
> give them more flexibility in formatting the content inside a panel.
> Like multi line with other blocks etc. It feels a bit off to add
> multi line content in bullet points.
>
> For Walkdown, we want to establish amazing, perfect standards for
> all delimiters and symbols. They should be elegant, simple,
> meaningful, and intuitive for the user, ensuring they do not
> collide with existing Markdown standards for tables, links, images,
> and so on. We want to make it really simple to view, type, and
> create these Walkdown documents using basic syntax. We need to
> provide flexibility so users can create rich Walkdown decks without
> limiting their creative capability or layouts. Existing paneling
> and features should still work, but I think we should rethink the
> delimiters and notations for panels, sections, and screens.
>
> Imagine a typical slide presentation where the left side is a full
> column with its own heading and text, and the right side is
> subdivided into two or three rows. This level of flexibility
> should be possible, but the Walkdown document should still look
> meaningful and be easy for the user to edit.

Two candidate symbols were raised in discussion and are answered here
so they do not need re-litigating:

- **`===` as a panel delimiter collides.** In CommonMark, a line of
  `=` characters directly under a paragraph is a *Setext heading*
  underline: `Title` followed by `===` is an `<h1>` in every other
  renderer. Requiring blank lines around it avoids the collision in
  theory, but authors forget blank lines, and the failure mode is
  silent and confusing (a heading appears where a panel break was
  meant). A standard whose most likely typo changes the document
  outline is not a standard. `===` is rejected in all five
  approaches below.
- **A lone `|` as a column break collides visually with tables.**
  Walkdown tables are GFM pipe tables whose every row starts with
  `|` (spec §3.2). A `|` line beside a table reads as a malformed
  table row, and authors will confuse the two. Rejected as spelled;
  the *idea* (a vertical bar means "new column") is sound and one
  approach below keeps it in a safer spelling.

Method, per the brief: §1 audits what exists today, verified against
the spec and source. §2 states principles and evaluation criteria.
§3–§6 draft **four distinct approaches** (A–D; D, square
brackets, was proposed by Samir during review and is recorded
with its vetting), each designed on its own merits, deliberately
*not* aimed at the synthesis. §7 reviews them with fresh eyes and
combines their merits into **Approach E, the synthesized**
solution. §8 lists the numbered decisions (D1–D13), each with its
recommendation — all locked 2026-12-14 when Samir accepted the
defaults.

Every approach is shown against the **same reference content**, so
the notations can be compared like for like:

- **(a) Simple deck** — two screens, bullet panels.
- **(b) Multi-block panel** — one panel holding a heading, a
  paragraph, a list, and a code block; plus a second panel.
- **(c) Unequal columns with rows** — left column twice as wide as
  the right, holding a heading and text as one full-height panel;
  right column subdivided into three stacked panels.
- **(d) Sectioned deck** — two Sections, three screens.

The reference wording is fixed across approaches:

> (a) Screen 1 "Why Walkdown": *A deck is a Markdown file.* /
> *It walks on any screen.* / *It never clips.* Screen 2
> "Responsive by construction": *Phones get a vertical stack.* /
> *Desktops get a grid.*
>
> (b) Screen "One panel, many blocks": panel 1 = heading "The
> claim", paragraph "Panels should hold real documents, not just
> bullets.", list *Paragraphs*, *Lists*, *Code*, code block
> `walkdown deck.md`. Panel 2 = "And the next panel is just the
> next panel."
>
> (c) Screen "The offer": left (2fr) heading "Everything in one
> file" + paragraph "Write Markdown. Walkdown lays it out for the
> rectangle you actually have — phone, tablet, or projector."
> Right (1fr), three rows: "Proof — 27 screens, one file." /
> "Price — free and open source." / "Plan — write, walk, share."
>
> (d) Section "Foundations": screens "Why Walkdown" and "Screens,
> not slides". Section "Proof": screen "It walks on a phone".

---

## 1. Current-state audit

Verified against `docs/spec.md` (develop `9ca9666`),
`packages/core/src/` (`parser.ts`, `scan.ts`, `markdown.ts`,
`marker.ts`), and the demo deck. This is what an author can type
today, and what each symbol costs.

### 1.1 Structural delimiters

| Symbol | Meaning today | Spec | Collision surface |
| --- | --- | --- | --- |
| `---` at file start (pair) | YAML frontmatter fences | §2.1 | The de-facto Markdown frontmatter convention (Jekyll/Hugo/GitHub). Safe *because* it is the convention. |
| `---` on its own line | New screen | §2.2 | CommonMark thematic break. Also the Marp/Slidev slide separator, so deck authors already read it as "new slide". Only the exact line `---` splits today (`scan.ts`); `----`, `***`, `___` do not. A `---` directly under a paragraph is, in CommonMark, a Setext H2 underline — Walkdown's scanner claims it as a screen break instead, which is a deliberate, documented divergence, but it means a deck previewed on GitHub can show a heading where Walkdown shows a new screen. |
| `#` / `##` first heading in a screen | Screen title (removed from panel flow) | §2.3 | Plain ATX headings. Headings do NOT start screens — a settled decision (brief §15.2). A later `#` in a panel renders as `<h2>`, never a second `<h1>` (§3.2). |
| `-`, `*`, `+`, `1.`, `1)` top-level list items | One panel per item | §2.5 | Plain Markdown lists. This is the friction that started this epic: multi-block content inside an item needs indentation discipline, continuation lines are easy to get wrong (an unindented continuation becomes a new panel), and the source reads as a list even when the panel is really a small document. |
| Indented nested list | Content inside the parent panel, never its own panel/step | §2.6 | Plain nested lists. Settled (brief §15.7). |
| Screen-level paragraph / image / quote / code / table | A panel too, in document order | §2.5 | Plain blocks. Mixed lists and prose on one screen are allowed. A heading immediately followed by a paragraph groups into one panel (lead-in + body). |
| Screen-level image | Renders directly, no card, full width, own step; title = caption | §2.5 (#361) | Plain image syntax. The one panel kind with no chrome. |
| `<!-- section: Title; … -->` | Opens a Section; carries reveal defaults, `columns`, `class` | §2.4 | HTML comment: invisible in every other renderer, so a deck degrades to a plain document elsewhere. Cost: structure is hidden when reading raw source; a Section boundary is the least visible thing in the file relative to its importance. |
| `columns: 1–4` (frontmatter / section / screen marker) | Maximum column count, not exact; layout still adapts by width | §2.1, §4.2, §7.2 | Not a delimiter — a cap. There is no way today to ask for unequal columns, a named column, or rows inside a column. Panels flow into a grid the engine chooses. |

### 1.2 Marker comments (the attribute channel)

All non-content instruction today rides in HTML comments with one
grammar: `key: value` pairs separated by `;`, commas only inside a
value (§4.1). "One character does one job."

| Marker | Where | Carries |
| --- | --- | --- |
| `<!-- reveal: step; effect: …; duration: … -->` | Top of screen | Mode, `sequence`, `effect`, `duration`, `direction`, `columns`, `class`, `panel-class`, `background`, `auto-advance`, `id` (§4.2) |
| `<!-- reveal: effect: … -->` | Before a panel / after title | Per-panel `effect`, `duration`, `id` only; screen keys ignored (§4.1) |
| `<!-- class: highlight -->` | Inline on a bullet, or own line before a panel | Per-panel classes (§4.2) |
| `<!-- section: … -->` | Before a Section's first screen | Title + defaults + `columns` + `class` (§2.4) |
| `<!-- notes: … -->` | Top of screen | Speaker notes, verbatim text (§4.4) |
| `<!-- video: <url> -->` | Own line | A video panel; following paragraph/code with no blank line joins its card (§2.5, §3.2) |

Properties worth keeping in any new standard: unknown keys are
ignored, never an error (§3.3, §4.2) — the grammar extends without
breaking old decks. Malformed markers degrade to defaults. Comments
never render in other tools. Properties worth questioning: five
marker kinds is a lot of vocabulary; position determines meaning
(the same `reveal:` comment is screen-level before the title and
panel-level after it); and none of it is visible in a rendered
preview, so an author cannot see their own structure without reading
source.

### 1.3 Content syntax Walkdown already claims

| Syntax | Meaning | Collision note |
| --- | --- | --- |
| GFM pipe tables, every row starting with `\|` | Table inside a panel; standalone table = one panel, full width, caption = screen title | §3.2, §2.5 (#338, #355). This is why a lone `\|` cannot mean "column": the pipe is taken. |
| `[text](url "title")`, `![alt](src "title")` | Links/images, allowlisted schemes, balanced parens | §3.2. Any new delimiter must not be confusable inside `(...)` destinations. |
| Trailing `\` or 2+ spaces | Hard break, renders `<br><br>` (blank line between sentences) | §3.2 (#336, #341). Invisible trailing spaces are a known authoring trap; the backslash spelling is the visible one. |
| Fenced code ` ```lang ` | Code block in a panel; a trailing ` ```css ` block as the *last* block is the deck stylesheet, removed from content | §2.8. Position-dependent meaning again: the same fence is content mid-file and stylesheet at end-of-file. |
| `{{path}}`, `{{{path}}}`, `\{{…}}` escape | Deck variables: escaped value / embedded Markdown | §12.2. Single braces are ordinary text. Placeholders in code are literal. |
| `> quote`, inline `` `code` ``, `**bold**`, `*italic*` | Ordinary inline/block Markdown inside panels | Untouched CommonMark subset (§3.2). |
| Raw HTML | Escaped literal text, except the marker comments | §2.7, §3.2. A new standard must not quietly become an HTML dialect. |

### 1.4 Layout and reveal semantics any notation must serve

- **Steps are derived, never authored** (§1.3): `all` = 1 step;
  `step` with *n* panels = *n* steps, panels appearing in document
  order or `sequence` order. Any new panel/layout notation must
  still produce a flat, ordered list of panels per screen, or must
  explicitly redefine what a step reveals (a column? a row?).
- **Font-fit is per screen, from total content, fixed across steps**
  (§7.2 rule 4): type is sized once from all panels, 14px floor,
  80px ceiling, and never changes as panels reveal — so reveals
  never reflow what is already visible. A layout notation that
  changes panel widths (unequal columns) changes the fit inputs:
  characters-per-line must be computed per column width, not per
  screen.
- **Responsive collapse is the product** (§7, design-policies §4):
  columns are chosen by a 260px minimum readable width, capped by
  the author's `columns:` maximum (default 3), one column on
  portrait ≤1024px, internal scroll instead of clipping, type floor
  before scroll. An authored layout is therefore a *preference at
  wide sizes*, never a fixed geometry: on a phone, columns must
  stack in reading order and rows must become ordinary panels.
- **Reading order is document order** — for steps, for screen
  readers, for the no-JS linear document (§7.5 rung 5), and for
  reveal-scroll. A notation whose source order differs from its
  visual order (e.g. writing all left-column content, then all
  right-column content, for a layout that reads row-wise) taxes
  every one of those.
- **Error tolerance** (§3.3): a mistake renders as far as possible.
  Unclosed comments are text, malformed markers are ignored, empty
  screens are dropped. A new delimiter must fail the same way:
  worst case, the deck still reads as a document.

### 1.5 What is actually missing

1. A **panel delimiter** for multi-block panels that does not force
   list indentation. (Workaround today: screen-level blocks are
   panels, but *each block* is its own panel — there is no way to
   say "these four blocks are one card" except a bullet.)
2. **Authored layout**: unequal columns; a column subdivided into
   rows; a full-height panel beside stacked panels. Today the grid
   is engine-chosen and uniform.
3. A **visible Section boundary** — Sections exist in the model and
   the nav menu, but in source they are an invisible comment.
4. A **single, teachable symbol system**: today an author must learn
   `---`, bullets, five comment markers, frontmatter, and the
   trailing-CSS rule as unrelated facts. The standard should make
   them feel like one language.

---

## 2. Principles and evaluation criteria

### 2.1 Principles

P1. **Markdown first.** A Walkdown deck is a Markdown document that
also walks. Every symbol must either be Markdown already, or degrade
to something harmless and readable in a plain Markdown renderer
(GitHub preview, an editor, `cat`). No symbol may turn content into
a heading, a table, a link, or code in another renderer.

P2. **One character, one job.** (Already the marker grammar's rule,
§4.1.) A symbol means the same thing everywhere it appears; position
may refine scope, never reverse meaning.

P3. **The source is the picture.** Reading the raw file top to
bottom should sketch the deck: where screens break, where panels
break, what sits beside what. Structure that matters visually must
be visible textually.

P4. **Simple things stay one line.** The common deck — headings and
bullets — must not get longer or stranger. New notation is opt-in
power, paid for only by authors who use it. Existing decks parse
identically (backward compatibility is a requirement, not a hope).

P5. **Layout is a preference, responsiveness is the law.** Authors
may ask for 2:1 columns and stacked rows; the engine still owns
collapse to one column, the type floor, and scroll. Notation
expresses *relationships* (beside, below, wider), never pixels.

P6. **Fail soft.** A typo'd delimiter degrades to a readable
document, never a blank deck, never swallowed content. Unclosed
constructs close themselves at the next screen boundary.

P7. **Typable on any keyboard.** Basic ASCII, no chords, no
look-alike Unicode. Short to type, easy to search for, easy to
delete. (`---` and `- ` pass; `<!-- … -->` is the current worst
offender and should not multiply.)

P8. **Accessible by construction.** Document order = reading order =
step order. Headings keep a sane outline. Nothing structural is
conveyed by colour or position alone in the source.

P9. **No English keywords for structure.** Markdown's structural
syntax is symbols (`#`, `-`, `>`, `---`); a Hindi- or
Japanese-speaking author must never need English vocabulary to lay
out a slide. Structure is symbols and numbers only. English may
remain where it already lives — optional attributes (frontmatter
keys, marker comments), the same place HTML/CSS keep it — but no
new structural keyword may be introduced. Direction is part of
this principle: authored order is reading order, and layout
mirrors with deck direction (see D13).

### 2.2 Evaluation criteria

Each approach in §3–§6, and Approach E in §7, is judged on:

| # | Criterion | Question it asks |
| --- | --- | --- |
| C1 | Collision safety | Does any symbol mean something else in CommonMark/GFM (Setext, thematic break, table, fence, list, quote, link/image, frontmatter)? |
| C2 | Raw readability | Can a stranger sketch the deck from the source alone? |
| C3 | Typability | Keystrokes per structural unit; keyboard reach; searchability. |
| C4 | Multi-block panels | Can one panel hold heading + paragraph + list + code + table without indentation tricks? |
| C5 | Layout expressiveness | Unequal columns; rows inside a column; full-height beside stacked; deeper nesting if wanted. |
| C6 | Reveal semantics | What is a step? Is the panel order obvious? Can a column/row reveal as a unit if wanted? |
| C7 | Responsive collapse | Phone/portrait behaviour; reading order when stacked; font-fit inputs. |
| C8 | Attributes | Where do `class`, `reveal`, `background`, `id` attach — screen, section, panel, column? |
| C9 | Error tolerance | Forgotten closer, stray delimiter, empty unit: what renders? |
| C10 | Backward compatibility | Do today's decks parse identically? Migration cost if not. |
| C11 | Degradation elsewhere | GitHub preview / plain renderer: readable document or gibberish? |
| C12 | Learnability | How many new facts? Do they form one system or a list? |
| C13 | Internationalization | Any English keyword in structure? Does layout mirror correctly for RTL decks, ratios bound to authored order? |

---

## 3. Approach A — The Separator Ladder

*Philosophy: structure is a stack of horizontal rules. Bigger break,
bigger rule. Nothing opens, so nothing needs closing.*

### 3.1 The idea

Walkdown already has one separator: `---` starts a screen. Approach
A completes the family by weight, the way a document uses rules of
increasing strength:

| Line | Meaning | Reading |
| --- | --- | --- |
| `-----` (5 dashes) | New **Section** | The heaviest rule in the file |
| `---` (3 dashes) | New **screen** | Today's rule, unchanged |
| `+++` (3 pluses) | New **panel** | A lighter, different mark: panels accumulate (`+` = "another one") |
| `|||` (3 pipes) | New **column** | A vertical mark for a vertical division |
| `- item` | Panel (unchanged) | The quick path stays |

A separator *starts* the next unit; content runs until the next
separator of equal or greater weight. There are no closing fences
anywhere in this approach — a deck is a flat stream cut by rules,
exactly as today, just with more knives.

Details:

- **Section:** `-----` optionally followed by the title on the same
  line: `----- Foundations`. Parameters ride after a semicolon in
  the existing marker grammar: `----- Foundations; class: dark;
  reveal: step`. A bare `-----` starts an unnamed Section (rare;
  mostly for symmetry). The first screen of the Section follows
  immediately; no `---` is needed after a Section rule (it implies
  a screen break), though writing one is harmless (empty screens
  are dropped, §1.1).
- **Screen:** `---` unchanged. Optionally `--- Title` as sugar for
  `---` + `# Title`? No — rejected inside this approach: headings
  are titles (§2.3), one way to write a title. Attributes stay in
  the existing reveal marker comment.
- **Panel:** `+++` on its own line starts a new panel; everything
  until the next `+++`, `|||`, `---`, or `-----` is that panel's
  content — any blocks, no indentation. Attributes on the same
  line after a semicolon: `+++ class: highlight`. A screen may mix
  bullet panels and `+++` panels; document order is panel order.
  Content before the first `+++` on a screen is panel 1 if it is
  not already a bullet panel — i.e. `+++` is a *separator*, so the
  first panel needs no introducer, mirroring how the first screen
  needs no `---`.
- **Column:** `|||` starts a new column within the current screen.
  Panels before the first `|||` are column 1; `+++` inside a column
  subdivides it into rows. Column widths are declared once, on the
  screen's first column break or in the reveal marker:
  `<!-- reveal: step; columns: 2:1 -->` — `columns:` grows from an
  integer cap to also accept a ratio list. `columns: 2:1` with one
  `|||` is the left-wide layout; `columns: 1:2:1` with two `|||`
  breaks is three unequal columns. If ratios are absent, columns
  are equal. If the count of `|||` breaks disagrees with the ratio
  list, the breaks win and missing ratios default to `1` (fail
  soft, P6).
- **Reveal:** unchanged. Panels are still a flat ordered list per
  screen (column-major document order: all of column 1, then column
  2). A step reveals the next panel wherever it sits. There is no
  "reveal whole column" unit in this approach; `sequence:` can
  reorder if the author wants row-major reveal.
- **Responsive:** below the width where authored columns would
  breach the 260px minimum (or portrait ≤1024px), columns stack in
  document order; ratios are ignored; rows become ordinary panels.
  Font-fit computes characters-per-line per column width at wide
  sizes, and for the single stacked column at narrow sizes — one
  fitted size per screen, still fixed across steps (§7.2).

### 3.2 Grammar sketch

```
deck        := frontmatter? section*
section     := ("-----" title? params?)? screen+
screen      := "---"? screen-body
screen-body := title? marker* column ("|||" column)*
column      := panel ("+++" panel)*
panel       := bullet-panel | block+        // blocks until next separator
params      := ";" key ":" value (";" key ":" value)*
```

Separators are recognised only on their own line (optional trailing
spaces), outside fenced code, exactly as `---` is today. `+++` and
`|||` inside a panel's code fence are code, not structure.

### 3.3 Reference content in Approach A

**(a) Simple deck** — unchanged from today. This is the point.

```markdown
# Why Walkdown

- A deck is a Markdown file.
- It walks on any screen.
- It never clips.

---

# Responsive by construction

- Phones get a vertical stack.
- Desktops get a grid.
```

**(b) Multi-block panel**

````markdown
# One panel, many blocks

## The claim

Panels should hold real documents, not just bullets.

- Paragraphs
- Lists
- Code

```sh
walkdown deck.md
```

+++

And the next panel is just the next panel.
````

**(c) Unequal columns, right side in rows**

```markdown
<!-- reveal: step; columns: 2:1 -->

# The offer

## Everything in one file

Write Markdown. Walkdown lays it out for the rectangle you
actually have — phone, tablet, or projector.

|||

**Proof** — 27 screens, one file.

+++

**Price** — free and open source.

+++

**Plan** — write, walk, share.
```

**(d) Sectioned deck**

```markdown
----- Foundations

# Why Walkdown

- A deck is a Markdown file.

---

# Screens, not slides

- A screen is one unit of the walk.

----- Proof

# It walks on a phone

- One column, readable type, internal scroll.
```

### 3.4 Collision analysis

- `-----`: a CommonMark thematic break (3+ dashes). In other
  renderers it draws a heavier-looking rule — semantically "big
  break", which is exactly the meaning. It cannot be a Setext
  underline *and* a break in a way that harms: directly under a
  paragraph CommonMark reads `-----` as Setext H2; Walkdown would
  claim it as a Section. Same documented divergence class as `---`
  today (§1.1), one level up. Authors separate rules with blank
  lines by habit; the spec can require a blank line before `-----`
  when it follows a paragraph, or accept the divergence.
- `---`: unchanged, including the frontmatter pair and the Setext
  divergence already accepted.
- `+++`: no CommonMark meaning. `+` starts a list item only when
  followed by a space; `+++` alone is a paragraph containing `+++`
  in other renderers — visible, harmless, deletable. In Hugo,
  `+++` fences TOML frontmatter, but only as the very first line of
  the file; Walkdown frontmatter is `---`-fenced and deck-level, so
  a `+++` panel break can never be mistaken for it except by a
  Hugo author reading line 1. Acceptable.
- `|||` alone on a line: not a GFM table row (a table needs a
  header row and a `| --- |` separator row; `|||` is neither — as a
  separator row its cells are empty, not dashes, so GFM rejects the
  table). In other renderers it is a paragraph `|||`. Visually it
  is unmistakably "vertical division", and it cannot be confused
  with a table row because table rows carry cell text. The residual
  risk is an author *typing* `|` once (the rejected spelling) —
  that line is then just paragraph text in Walkdown too, visible in
  the panel, easy to spot and fix. Fail-soft.
- `columns: 2:1` inside the existing marker: `:` already separates
  key from value; a ratio value contains a second colon, which the
  current grammar tolerates (value = text up to `;`). No new
  punctuation.

### 3.5 Migration / backward compatibility

Perfect. Every existing deck parses identically: `---`, bullets,
markers, frontmatter untouched. `-----`, `+++`, `|||` are lines
that today render as literal paragraph text (`-----` today is not
even a screen break — only exact `---` splits); a deck containing
them as *content* would change meaning. That is the one
compatibility cost, and it is small: a literal `+++` or `|||` line
in prose is vanishingly rare, and inside a code fence both stay
literal forever. The demo deck needs no changes.

### 3.6 Pros and cons

**Pros.** Zero new concepts: authors who know `---` already know
the system; the ladder is memorable ("five for a chapter, three for
a screen, pluses for a panel, pipes for a column"). Nothing to
close, so nothing to leave unclosed — error tolerance is structural,
not patched on. Typing cost is 3–5 keystrokes per unit. Raw source
sketches the deck (P3): rules are visible at a glance, Sections
finally have a visible boundary. Multi-block panels need no
indentation. Degradation elsewhere is graceful: rules and `+++` /
`|||` paragraphs in a readable document.

**Cons.** Separators cannot nest: a column inside a column, or a
panel spanning two columns, is inexpressible — layout is exactly
two levels (columns of rows). Column widths live away from the
columns (in a marker comment), so the ratio is invisible where the
division happens. `-----` vs `---` is a counting distinction —
easy to mistype, and the failure (Section becomes screen or vice
versa) is silent. Panel attributes on the `+++` line are a second
attribute channel beside marker comments. And because the first
panel/column needs no introducer, "where does panel 1 start" is
implicit — fine for authors, one more rule for the spec.

---

## 4. Approach B — Named Containers (Fenced Divs)

*Philosophy: structure is a tree of named boxes. Every unit says
what it is, opens, and closes. If you can read HTML nesting, you
can read a deck.*

### 4.1 The idea

Adopt Pandoc's fenced-div syntax — `:::` fences with a name — as
Walkdown's one structural mechanism. Sections, screens, panels,
columns, and rows are all containers; they differ only in name and
nesting. Nesting depth is shown by fence length: an outer container
uses more colons than anything inside it, exactly as nested code
fences use more backticks.

| Container | Meaning |
| --- | --- |
| `::: section Foundations` | A Section |
| `::: screen` | A screen (title = first heading inside, as today) |
| `::: panel` | One panel, any blocks inside |
| `::: columns 2:1` | A row of columns with width ratios |
| `::: column` | One column inside `columns`; panels inside stack as rows |
| `:::` | Close the innermost open container |

Details:

- **Attributes** ride on the opening fence in Pandoc style:
  `::: panel {.highlight}`, `::: screen {reveal=step effect=slide-in}`,
  `::: section Foundations {.dark}`. One attribute channel for
  everything structural; the comment markers become legacy sugar.
- **Bullets still work** inside a screen or column: a top-level
  list item is still a panel. Containers are for when bullets are
  not enough — multi-block panels and authored layout. A screen
  with no containers at all is today's deck, except screens are
  `::: screen` blocks instead of `---`-separated stretches.
  (Whether `---` survives as sugar is this approach's big decision;
  in its pure form, no: one mechanism, no exceptions. `---` remains
  only as the frontmatter fence.)
- **Layout is a tree, so it composes.** `columns` inside a `column`
  subdivides again; a `panel` can sit beside a `columns` block; a
  full-width panel can sit above a `columns` row on the same
  screen. Ratios are on the `columns` fence, beside the division
  they describe. Rows need no notation: panels stacked in a column
  *are* rows, each optionally with its own height share via
  `::: panel {row=2}` if unequal rows are wanted.
- **Reveal:** panels in document order, as today. A container may
  carry `{reveal=step}` to reveal its panels one by one, or
  `{reveal=all}` to land as a unit — so "the whole right column
  appears at once" is expressible: put `reveal=all` on the column.
  Step counting generalises: a step reveals the next *reveal unit*,
  where a unit is a panel or an `all` container. `sequence:` is
  replaced by document order plus container grouping; the old
  index-list is dropped in this approach's pure form.
- **Responsive:** `columns` collapses to a stack when any column
  would breach the 260px minimum or the container is portrait
  ≤1024px; nesting collapses recursively, always in document
  order. Ratios apply only while side-by-side. Font-fit measures
  each leaf panel at its resolved column width.
- **Error tolerance:** an unclosed container closes at the next
  `::: screen` / `::: section` fence or end of file. A stray `:::`
  with nothing open is literal text. A misspelled container name
  (`::: pannel`) is an unknown container: render its contents as
  ordinary blocks in place (never swallow content, P6).

### 4.2 Grammar sketch

```
container := fence name args? attrs? NEWLINE block* fence
fence     := ":::" ":"*            // outer fences longer than inner
name      := "section" | "screen" | "panel" | "columns" | "column"
args      := title | ratio-list     // section title; columns ratios
attrs     := "{" ("."class | key "=" value)* "}"
```

Fences are recognised on their own line, outside code fences.
Indentation is not significant; authors may indent container
contents for readability, and the parser strips the common indent.

### 4.3 Reference content in Approach B

**(a) Simple deck**

```markdown
::: screen
# Why Walkdown

- A deck is a Markdown file.
- It walks on any screen.
- It never clips.
:::

::: screen
# Responsive by construction

- Phones get a vertical stack.
- Desktops get a grid.
:::
```

**(b) Multi-block panel**

````markdown
::: screen
# One panel, many blocks

:::: panel
## The claim

Panels should hold real documents, not just bullets.

- Paragraphs
- Lists
- Code

```sh
walkdown deck.md
```
::::

:::: panel
And the next panel is just the next panel.
::::
:::
````

**(c) Unequal columns, right side in rows**

```markdown
::: screen {reveal=step}
# The offer

::::: columns 2:1
:::: column
::: panel
## Everything in one file

Write Markdown. Walkdown lays it out for the rectangle you
actually have — phone, tablet, or projector.
:::
::::

:::: column
::: panel
**Proof** — 27 screens, one file.
:::
::: panel
**Price** — free and open source.
:::
::: panel
**Plan** — write, walk, share.
:::
::::
:::::
:::
```

**(d) Sectioned deck**

```markdown
:::: section Foundations
::: screen
# Why Walkdown

- A deck is a Markdown file.
:::

::: screen
# Screens, not slides

- A screen is one unit of the walk.
:::
::::

:::: section Proof
::: screen
# It walks on a phone

- One column, readable type, internal scroll.
:::
::::
```

### 4.4 Collision analysis

- `:::` has **no CommonMark or GFM meaning**. In other renderers a
  fence line is a paragraph (`::: panel` as literal text) — visible
  and ugly in GitHub preview, but never *wrong*: no heading, table,
  or link is fabricated, and all content remains readable in order.
  Pandoc, R Markdown, and several static-site tools already render
  fenced divs as `<div>`s, so in those ecosystems the deck degrades
  to structured HTML.
- Colon-count nesting mirrors backtick-count nesting in code
  fences, a rule Markdown authors already know. The failure mode —
  equal-length nested fences closing the wrong container — is the
  same one authors already manage with code blocks.
- Attribute braces `{.class key=value}` are Pandoc's syntax; in
  plain CommonMark they are literal text. They do not collide with
  deck variables (`{{…}}` is double-braced, §12.2) or link
  destinations.
- Ratios `2:1` on the fence line: plain text elsewhere, no
  collision. The colon inside a ratio vs the fence colons is a
  readability question, not a parse collision — the fence is the
  leading run of colons, the ratio follows the name.
- Frontmatter keeps `---`; nothing else in the file is a thematic
  break, so the Setext-H2 divergence of `---` under a paragraph
  disappears entirely in this approach's pure form.

### 4.5 Migration / backward compatibility

The pure form is a breaking change: `---` screen breaks and
comment markers become legacy. Mitigation is mechanical — a
converter can rewrite `---` stretches into `::: screen` blocks and
markers into fence attributes — and the parser can accept both
forms indefinitely (old decks keep working; new decks use
containers). But two spellings for screens forever is exactly the
kind of accretion this epic exists to prevent, so this approach
must either pay the migration cost or admit it is a hybrid. Bullet
panels, headings, tables, variables, and frontmatter are untouched
either way.

### 4.6 Pros and cons

**Pros.** The only approach with unbounded layout expressiveness:
arbitrary nesting, spanning, unequal columns *and* rows, reveal
units at any level. Every unit is named — the source is
self-documenting, and attributes have one home. Ratios sit beside
the division they control. It is an existing, documented syntax
(Pandoc), not an invention; tooling and author familiarity exist
outside Walkdown. The model maps cleanly: containers are the tree
the renderer already builds.

**Cons.** Verbose. The simple deck (a) gains two fence lines per
screen and loses the glanceable `---`; the layout deck (c) is
mostly fences — colon-counting (`:::::` vs `::::`) is fiddly to
type and to review, and a miscount restructures the deck silently.
Closing fences are the classic container tax: every open must be
matched, and editors do not auto-close `:::` the way they close
brackets. GitHub preview shows fence lines as literal paragraphs —
the deck reads as scaffolding with content inside it, the opposite
of P3 for the common case. And it spends the most learnability
budget (C12): five container names, attributes, nesting rules.

---

## 5. Approach C — The Heading Outline

*Philosophy: a deck is a document outline. Heading depth is
structure depth. No delimiters at all — the table of contents is
the deck.*

### 5.1 The idea

Markdown already has a hierarchy notation every author knows and
every tool renders: headings. Approach C assigns each level a
Walkdown meaning and deletes every other structural symbol:

| Heading | Meaning |
| --- | --- |
| `# Title` | A **Section** (and the deck title if it is the first line) |
| `## Title` | A **screen**; the heading is its title |
| `### Title` | A **panel**; the heading is its lead-in, content follows until the next heading of equal or higher level |
| `#### Title` | A **column** inside the current screen |
| `##### Title` | A **panel inside that column** (rows are successive `#####`) |

Details:

- **Panels are headed blocks.** Everything between a `###` and the
  next `###`/`##`/`#` is one panel — paragraphs, lists, code,
  tables, images, in any number. Multi-block panels are the natural
  case, not a special syntax. A panel with no heading is written
  `###` alone (empty heading) or, for the quick path, bullets under
  a screen still become panels exactly as today — an author mixes
  headed panels and bullet panels freely, document order rules.
- **Layout by outline.** A screen containing `####` headings is a
  columned screen: each `####` opens a column, `#####` panels stack
  inside it as rows. Column widths are written in the column
  heading as a trailing ratio: `#### The argument [2]` and
  `#### The evidence [1]` — bracketed share numbers, stripped from
  the displayed heading. No brackets = share 1. A screen with
  `###` panels and no `####` uses today's engine grid. A full-width
  panel above columns is a `###` before the first `####`; below
  them, a `###` after the last column — outline order is layout
  order.
- **Attributes** use the one existing channel that fits headings:
  the marker comments, placed under the heading they describe
  (`<!-- reveal: step; class: dark -->` under a `##`, `<!-- class:
  highlight -->` under a `###`). No new attribute syntax is
  invented; the comments keep their current grammar and cascade.
- **Reveal:** panels in document order. A column reveals panel by
  panel; `<!-- reveal: all -->` under a `####` makes the column one
  reveal unit. Steps are derived exactly as today (§1.3).
- **Responsive:** columns stack in outline order when narrow or
  portrait; shares ignored while stacked. The outline *is* the
  reading order, so collapse needs no reordering logic at all.
- **Accessibility is the headline:** the deck's heading outline is
  correct by construction — Section, screen, panel, column — for
  screen readers, for the no-JS linear document, for print, and
  for every Markdown tool's table-of-contents. No other approach
  can say this.
- **Error tolerance:** there is almost nothing to get wrong. A
  missing heading level (a `#####` with no `####` above it) is
  treated as a panel of the current screen. Content before the
  first heading is the first screen's first panel. An empty panel
  (heading, then heading) is dropped, like empty screens today.

### 5.2 Grammar sketch

```
deck     := frontmatter? section*
section  := "# " title block* screen*
screen   := "## " title block* (panel | column)*
panel    := "### " title? block+
column   := "#### " title ("[" share "]")? block* subpanel*
subpanel := "##### " title? block+
```

Headings are ATX only (`#`…`#####` + space), recognised outside
code fences. Setext headings are content, never structure — which
also retires the `===`/`---` underline ambiguity from the
structural grammar entirely.

### 5.3 Reference content in Approach C

**(a) Simple deck**

```markdown
## Why Walkdown

- A deck is a Markdown file.
- It walks on any screen.
- It never clips.

## Responsive by construction

- Phones get a vertical stack.
- Desktops get a grid.
```

**(b) Multi-block panel**

````markdown
## One panel, many blocks

### The claim

Panels should hold real documents, not just bullets.

- Paragraphs
- Lists
- Code

```sh
walkdown deck.md
```

###

And the next panel is just the next panel.
````

**(c) Unequal columns, right side in rows**

```markdown
## The offer

#### The argument [2]

##### Everything in one file

Write Markdown. Walkdown lays it out for the rectangle you
actually have — phone, tablet, or projector.

#### The evidence [1]

##### Proof

27 screens, one file.

##### Price

Free and open source.

##### Plan

Write, walk, share.
```

**(d) Sectioned deck**

```markdown
# Foundations

## Why Walkdown

- A deck is a Markdown file.

## Screens, not slides

- A screen is one unit of the walk.

# Proof

## It walks on a phone

- One column, readable type, internal scroll.
```

### 5.4 Collision analysis

- Headings are core CommonMark: zero collision, perfect degradation
  — GitHub renders the deck as a beautifully outlined document with
  a working table of contents. This is the best C11 score possible.
- The collisions are *semantic*, with Walkdown's own current rules:
  today the first `#`/`##` in a screen is its title and headings do
  not start screens (§2.2, §2.3, settled brief §15.2). Approach C
  reverses a settled decision. Every existing deck's screens are
  `---`-separated with `#` titles; under C, those `#` titles become
  Sections and the deck restructures completely. Migration is a
  rewrite (demote every heading one level, delete `---`), mechanical
  but total.
- Heading depth is finite: six levels, five spent. A column inside
  a column would need `######` panels — possible once, then the
  well is dry. Deep layout nesting is capped by the notation.
- Every panel wants a heading. Untitled panels (`###` alone) are
  legal but read as a typo; bullet panels remain the untitled path,
  which means two panel notations coexist by design.
- `[2]` share brackets in a heading: plain text elsewhere; a
  heading genuinely ending in `[2]` (a citation, say) would lose it
  to the share parser unless escaped. Small, real, documentable.
- Panel headings render as panel lead-ins, so heading *text* is
  content, not just structure — an author who wants structure
  without a visible heading must use the empty-heading form.

### 5.5 Migration / backward compatibility

The worst of the three. Existing decks do not parse identically;
they parse as different decks. A converter is straightforward
(`---` + `# Title` → `## Title`; `<!-- section: X -->` → `# X`;
bullets unchanged; headed panels unchanged in spirit), and the
parser could support a frontmatter opt-in (`outline: true`) during
a transition. But the demo deck, every fixture, and every user's
deck changes shape, and the settled "headings do not start screens"
decision is reversed. That cost must be bought with a decisive win,
not a marginal one.

### 5.6 Pros and cons

**Pros.** No new symbols at all — the learnability budget is spent
on one idea ("depth is structure") that authors already half-know
from outlining. Raw source reads as a document (P3 in its purest
form); GitHub preview, print, screen readers, and TOC tools all get
the structure for free. Multi-block panels are natural. Nothing to
close, nothing to count, nothing to mistype except heading depth,
which editors highlight. Sections finally look like chapters.

**Cons.** Reverses a settled decision and breaks every existing
deck's structure. Depth runs out: columns-in-columns barely fits,
deeper layout is impossible. Untitled panels are awkward. Column
headings (`#### The argument`) are forced visible text where the
author may want no label. The share bracket is a wart. And the
outline conflates *document* structure with *layout* structure: a
screen that is visually two columns but logically one argument must
still pretend to be two subsections, which screen-reader users will
hear as hierarchy that may not be real.

---

## 6. Approach D — Square Brackets

*Philosophy: a panel is a box, so draw the box. Square brackets on
their own lines open and close panels, the way `[` … `]` encloses
an item in a list of things. Proposed by Samir, 2026-12-14, and
vetted in discussion the same day; recorded here in full, with the
vetting, so the idea is judged on its merits and not re-litigated
from memory.*

### 6.1 The idea

A line containing only `[` opens a panel; a line containing only
`][` closes it and opens the next; a line containing only `]`
closes the last:

```
[
Content of first panel
][
Second panel
][
And a third one
]
```

Extended to the whole structure, in the same spirit:

- **Panels** are bracket boxes as above. Inside a box, content is
  ordinary Markdown blocks — paragraphs, lists, code, tables,
  images, headings as lead-ins — with no indentation. Multi-block
  panels are the natural case. Bullet panels remain the quick path
  outside boxes, exactly as today, and the two mix in document
  order.
- **Screens** keep `---`; **Sections** keep the marker comment (or
  adopt a heavier bracket spelling such as `[[` … `]]` around a
  Section's screens — see the nesting problem below). Brackets are
  a panel notation first; they do not need to swallow the deck.
- **Columns** would be boxes inside boxes: an outer box per column,
  panels stacked inside it as rows, ratios written on the opening
  bracket line (`[ 2` / `[ 1`). This is where the notation strains:
  nested boxes need a way to tell column brackets from panel
  brackets — counting (`[[` vs `[`), indentation, or position —
  and each answer spends the simplicity that made the idea
  attractive.
- **Attributes** use the existing marker comments, placed inside
  the box at the top or before the opening bracket. No new
  attribute syntax.
- **Reveal:** panels in document order, as today; a column box
  could reveal as one unit with `<!-- reveal: all -->`.
- **Responsive:** column boxes stack in document order when narrow
  or portrait; ratios ignored while stacked.
- **Error tolerance:** an unclosed `[` closes at the next `---`,
  Section boundary, or end of file, per P6. A stray `]` is literal
  text. Empty boxes are dropped.

### 6.2 Grammar sketch

```
panel    := "[" NEWLINE block+ ("][" NEWLINE block+)* "]"
column   := "[ " share? NEWLINE panel+ "]"     (inside a screen)
```

Bracket lines are recognised only when the line contains nothing
but the bracket(s) (and, for a column, an optional share number),
outside code fences. Inside code fences brackets are literal
forever, as with every approach.

### 6.3 Reference content in Approach D

**(a) Simple deck** — unchanged from today; bullets need no boxes.

```markdown
# Why Walkdown

- A deck is a Markdown file.
- It walks on any screen.
- It never clips.

---

# Responsive by construction

- Phones get a vertical stack.
- Desktops get a grid.
```

**(b) Multi-block panel**

````markdown
# One panel, many blocks

[
## The claim

Panels should hold real documents, not just bullets.

- Paragraphs
- Lists
- Code

```sh
walkdown deck.md
```
][
And the next panel is just the next panel.
]
````

**(c) Unequal columns, right side in rows**

```markdown
# The offer

[ 2
[
## Everything in one file

Write Markdown. Walkdown lays it out for the rectangle you
actually have — phone, tablet, or projector.
]
]
[ 1
[
**Proof** — 27 screens, one file.
][
**Price** — free and open source.
][
**Plan** — write, walk, share.
]
]
```

**(d) Sectioned deck** — brackets say nothing about Sections, so
the marker comment stays:

```markdown
<!-- section: Foundations -->

# Why Walkdown

- A deck is a Markdown file.

---

# Screens, not slides

- A screen is one unit of the walk.

---

<!-- section: Proof -->

# It walks on a phone

- One column, readable type, internal scroll.
```

### 6.4 Collision analysis

The vetting, stated fairly. **Where the idea is right:** line-
anchored `[`, `][`, and `]` do not formally collide with link
syntax. Links need `[text](url)` or `[text][ref]` on one line; a
bracket alone on a line is just a paragraph in CommonMark, and
inside code fences brackets stay literal. Walkdown's parser could
claim those exact lines safely. The visual metaphor is real —
brackets *look* like a container — there is no English keyword,
and the characters are easy to type on any keyboard.

**Where it fails:**

1. **Editor auto-close (the serious one).** Most Markdown editors
   auto-pair `[` with `]` the moment it is typed: the author types
   `[`, gets `[]` with the cursor inside, and every panel delimiter
   becomes a small wrestling match with their own editor. `:::`,
   `+++`, and `---` are never auto-paired anywhere. A delimiter
   that fights the author's tools on every use cannot be the
   standard, however elegant it looks on paper.
2. **Degradation.** In GitHub preview or any plain Markdown
   renderer, the deck shows literal `[` and `][` lines scattered
   through it — it reads like broken JSON. `+++` and `---` degrade
   to a rule or a plain line that looks intentional; brackets look
   like a mistake. This fails P1/C11.
3. **Family confusion.** In Markdown, `[` already means
   link/reference/footnote/task: `[text]`, `[^1]`, `- [ ]`. Even
   without a formal collision, authors will hesitate — "is this
   bracket a panel or a link thing?" One meaning per symbol family
   (P2) is exactly the principle that rejected a lone `|` for
   columns (§0); brackets fail the same test.
4. **Minor:** `][` is visually cramped, and screen readers announce
   "left bracket, right bracket" when reading raw source, taxing
   the accessibility the notation otherwise preserves.

### 6.5 Migration / backward compatibility

Excellent on paper: bracket lines are literal text today, so
existing decks parse identically, and boxes are purely additive.
The cost is not migration but adoption — every author who uses
boxes pays the auto-close tax in their editor, forever.

### 6.6 Pros and cons

**Pros.** The metaphor is the best of any approach: the source
literally draws the panel. No English, no new vocabulary, trivial
to explain ("put the panel in brackets"), multi-block content with
no indentation, backward compatible, formally collision-free.

**Cons.** Editor auto-pairing fights every delimiter. Degradation
elsewhere looks broken. The `[` family already means links.
Nesting for columns needs bracket-counting that spends the
simplicity. Verdict: **considered and rejected for panels, with
the metaphor credited** — it is the right instinct (structure
should be visible and symbol-only) attached to the one symbol
family Markdown authors' editors will not leave alone.

---

## 7. Fresh-eyes review and Approach E — the synthesized solution (superseded by F, §8)

### 7.1 The four approaches against the criteria

Scores: ● strong, ◐ adequate, ○ weak. Judged for Walkdown's actual
centre of gravity: most decks are headings + bullets; some screens
need rich panels; a few screens need authored layout.

| Criterion | A: Separator Ladder | B: Named Containers | C: Heading Outline | D: Square Brackets |
| --- | --- | --- | --- |
| C1 Collision safety | ◐ `+++`/`\|\|\|` clean; `-----` shares the `---` Setext divergence | ● `:::` means nothing in CommonMark/GFM | ● Headings are Markdown itself | ◐ Formally clean line-anchored; `[` family means links |
| C2 Raw readability | ● Rules sketch the deck at a glance | ○ Fence scaffolding dominates layout screens | ● Reads as a document outline | ● Source draws the panel |
| C3 Typability | ● 3–5 keystrokes, nothing to close | ○ Open + close + colon-counting | ● `#`s authors already type | ○ Editors auto-pair `[` with `]` — fights every delimiter |
| C4 Multi-block panels | ● `+++` separates, no indent | ● `::: panel` contains anything | ● Headed block, natural | ● Box contains anything, no indent |
| C5 Layout expressiveness | ◐ Columns of rows, two levels, no spanning | ● Arbitrary nesting and spanning | ◐ Two levels, depth-capped, forced labels | ◐ Boxes in boxes need bracket-counting |
| C6 Reveal semantics | ◐ Flat panel order; no reveal units | ● Reveal units at any level | ◐ Flat order; column unit via marker | ◐ Flat order; column unit via marker |
| C7 Responsive collapse | ● Stack in document order | ● Recursive stack in document order | ● Outline order is reading order | ● Stack in document order |
| C8 Attributes | ◐ Marker comments + `+++` line params | ● One channel, on the fence | ◐ Marker comments under headings | ◐ Marker comments in/before the box |
| C9 Error tolerance | ● Nothing to leave unclosed | ◐ Unclosed fences need recovery rules | ● Almost nothing to get wrong | ◐ Unclosed `[` needs recovery rules |
| C10 Backward compatibility | ● Existing decks identical | ○ Pure form breaks `---` decks | ○ Restructures every deck | ● Existing decks identical |
| C11 Degradation elsewhere | ◐ Rules + stray `+++`/`\|\|\|` paragraphs | ○ Fence lines as literal paragraphs | ● Perfect outlined document | ○ Literal `[`/`][` lines — broken JSON |
| C12 Learnability | ● One ladder, already half-known | ○ Five names + attrs + nesting | ● One idea, already known | ● One metaphor, instantly grasped |
| C13 Internationalization | ● Symbols only | ○ English container names (`columns`, `column`, …) | ● Symbols only | ● Symbols only |

Reading the table with fresh eyes, three facts stand out:

1. **No approach wins everywhere, and the losses are in different
   places.** A loses on nesting and attribute placement. B loses on
   the common case — it taxes every deck for the rarest layout,
   and its container names are English keywords, which P9 now
   forbids for structure. C loses on compatibility and depth, the
   two things a standard cannot spend casually. D loses in the
   author's editor, where auto-pairing fights every delimiter.
2. **The approaches are good at different *levels*.** A is the best
   notation for flat sequence (sections, screens, panels in a
   stream). B is the best notation for nested layout (columns
   containing rows containing panels). C is the best *degradation*
   story and the best accessibility story, but as a primary syntax
   it costs the installed base.
3. **D's instinct is right even though its symbol is wrong.**
   Structure should be visible and symbol-only; brackets are
   simply the one family editors will not leave alone. Approach E
   keeps the instinct and changes the symbol.
4. **Walkdown's decks are mostly flat.** The demo deck is 27
   screens of bullets and blocks; authored two-level layout would
   touch perhaps two of them. A standard optimised for the layout
   screen (B) at the expense of the bullet screen gets the centre
   of gravity wrong. A standard optimised only for the flat stream
   (A) cannot express Samir's left-column/right-rows screen with
   ratios beside the division or a reveal unit.

The synthesis therefore follows one rule: **separators for sequence,
containers for nesting, headings for titles — each mechanism used
only where it is the best one, and nowhere else.**

> **Superseded 2026-12-15.** Samir reviewed E and the asterisk
> notation (Approach F, §8) side by side visually and selected
> F. This section is kept as the record of how E was reached;
> §8 is the locked standard.

### 7.2 Approach E: "Rules and Boxes"

**The standard in one paragraph.** A deck is a flat stream cut by
rules, as today: `-----` starts a Section, `---` starts a screen,
`+++` starts a panel, bullets are panels. When — and only when — a
screen needs authored layout, the author opens a region with
`:::: 2:1`, separates columns with `:::` (only *between* columns;
the first column is implicit, exactly as the first panel is), and
closes with `::::`. Column contents are ordinary panels (bullets
or `+++`-separated) stacking as rows. No English keyword appears
anywhere in the structure (P9): five symbol forms — `-----`,
`---`, `+++`, `::::`, `:::` — plus numbers for ratios. Headings keep their current
job (screen title, panel lead-in) and gain no structural meaning.
Marker comments keep their current job (attributes) and gain no new
rivals. Nothing existing changes meaning.

#### Kept, rejected, and why

| Element | From | Verdict | Rationale |
| --- | --- | --- | --- |
| `---` screen rule | Today / A | **Keep** | Marp/Slidev convention, installed base, glanceable. The Setext divergence is already accepted and documented. |
| `-----` Section rule + title | A | **Keep** | Sections become visible (today's invisible comment is the audit's clearest defect, §1.5). Weight = importance is intuitive. The old `<!-- section: … -->` remains accepted as legacy sugar so existing decks parse identically; new decks write the rule. |
| `+++` panel separator | A | **Keep** | Solves the originating problem (multi-block panels without list indentation) in 3 keystrokes, no closing fence, no collision. |
| Bullet panels | Today | **Keep** | The quick path. P4: simple decks must not change. |
| `::::` region + `:::` column separator | B, respelled | **Keep, scoped, symbol-only** | Nesting is exactly what containers are for; scoping them to authored layout means most authors never meet a fence. B's English names (`columns`/`column`) are dropped per P9: fence length distinguishes region (`::::`) from separator (`:::`), the same counting skill as `#` heading levels. `:::` is a pure separator between columns, never before the first — one rule for all separators. Ratios sit beside the division (fixing A's weakest point). |
| Named containers for sequence | B | **Reject** | Containers for flat sequence tax the common case (B's C2/C3/C11 losses) to solve a problem separators already solve — and their names are English keywords (P9). |
| Square-bracket panels | D | **Reject, metaphor credited** | Editor auto-close fights every delimiter; degradation reads as broken JSON; `[` already means links. The visible, symbol-only instinct survives in E's separators. |
| `|||` column separator | A | **Reject** | Superseded by the `::::` region: it carries ratios, supports a full-width panel above/below the columns, and gives reveal units. Two column notations would violate P2. |
| Heading outline as structure | C | **Reject as syntax, keep as values** | Reversing "headings do not start screens" and restructuring every deck (C10) buys degradation/accessibility wins that the synthesis gets most of anyway: rules degrade to rules, panels keep real headings, document order stays reading order. |
| Marker comments for attributes | Today / C | **Keep, sole channel** | One attribute grammar (§4.1) for section/screen/panel/column. No `+++`-line params, no fence attributes — P2, one character one job. A marker at the top of a column describes that column. |
| Reveal units | B | **Keep, scoped** | `<!-- reveal: all -->` at the top of a column makes the column one step; default remains panel-by-panel. This is the one B idea worth its complexity, and it reuses existing vocabulary. |

#### The notation, completely

**Sections.** `----- Title` starts a Section; parameters after a
semicolon in marker grammar (`----- Proof; class: dark; reveal:
step`). It implies a screen break. Legacy `<!-- section: … -->`
still works and means the same. A Section's defaults and class
cascade exactly as today (§4.3).

**Screens.** `---` starts a screen, as today. First `#`/`##`
heading is the title. Reveal marker comment at the top carries
screen attributes, as today.

**Panels.** Three spellings, one meaning, document order:
a top-level bullet; a screen-level block (paragraph, image, quote,
code, table, video marker) as today; or a `+++`-separated run of
blocks for a multi-block panel. `+++` starts the next panel; the
first panel on a screen needs no introducer. Per-panel attributes
use the existing markers (`<!-- class: … -->`,
`<!-- reveal: effect: … -->`) placed before the panel or, for
bullets, inline as today.

**Layout.** `::::` opens an authored layout region on a screen and
`::::` closes it — the only paired construct in the standard,
necessary so the parser knows where authored layout ends and
full-width panels resume. Ratios ride on the opening fence:
`:::: 2:1` (shares, normalised; absent = equal; one share per
column, in authored order). Inside the region, `:::` is a pure
column separator: it appears only *between* columns, never before
the first — the first column is implicit, exactly as the first
panel on a screen is implicit and `+++` appears only between
panels. One rule for every separator in the system: **separators
go between things, never before the first thing.** Inside a
column, panels are written exactly as on a screen — bullets,
blocks, `+++` separators — and stack as rows. Panels before the
region are full-width above it; panels after it are full-width
below it. One level of columns per region; a screen may contain
more than one region. Columns inside columns are not part of the
standard (see D4) — if a layout needs that, it needs two screens,
and the standard should say so proudly rather than grow a grid
language.

**Direction (RTL).** Authored order is reading order. In a
right-to-left deck the first-authored column sits on the right and
reveals first, and each ratio share binds to its column in
authored order — the `2` in `:::: 2:1` belongs to the
first-authored column, not the leftmost one. This falls out of
logical flow (`dir=rtl`) and MUST NOT be defeated by pinning
explicit left-to-right placement in implementation. ASCII digits
in ratios stay, as in Markdown itself. (Decision D13.)

**Reveal.** Steps reveal panels in document order (full-width
panels and column panels interleaved as written; within columns,
column-major). `<!-- reveal: all -->` at the top of a column makes
that column a single reveal unit. `sequence:` continues to address
panels by flat index. The last step is always the full screen
(§1.3 invariant preserved).

**Responsive.** Authored columns hold while every column stays at
or above the 260px minimum readable width and the container is not
portrait ≤1024px; otherwise columns stack in document order,
ratios ignored, rows become ordinary panels, internal scroll as
today (§7.4). Font-fit is computed once per screen from total
content, with characters-per-line measured at each panel's
resolved width (its column's share at wide sizes, full width when
stacked — the fit uses the *current* arrangement and re-runs on
resize, never on step change, §7.2). The 14px floor and 80px
ceiling are untouched.

**Errors.** A stray `+++` (nothing before it) is ignored. An
unclosed `::::` region closes at the next `---`, `-----`, or end
of file. A `:::` outside a region is literal text. A ratio whose
share count differs from the column count is normalised over the
columns present (missing shares = 1). Empty panels, columns, and
screens are dropped. Nothing swallows content (P6).

#### Reference content in Approach E

**(a) Simple deck** — byte-identical to today.

```markdown
# Why Walkdown

- A deck is a Markdown file.
- It walks on any screen.
- It never clips.

---

# Responsive by construction

- Phones get a vertical stack.
- Desktops get a grid.
```

**(b) Multi-block panel**

````markdown
# One panel, many blocks

## The claim

Panels should hold real documents, not just bullets.

- Paragraphs
- Lists
- Code

```sh
walkdown deck.md
```

+++

And the next panel is just the next panel.
````

**(c) Unequal columns, right side in rows**

```markdown
<!-- reveal: step -->

# The offer

:::: 2:1
## Everything in one file

Write Markdown. Walkdown lays it out for the rectangle you
actually have — phone, tablet, or projector.

:::
**Proof** — 27 screens, one file.

+++

**Price** — free and open source.

+++

**Plan** — write, walk, share.
::::
```

**(d) Sectioned deck**

```markdown
----- Foundations

# Why Walkdown

- A deck is a Markdown file.

---

# Screens, not slides

- A screen is one unit of the walk.

----- Proof

# It walks on a phone

- One column, readable type, internal scroll.
```

#### Collision table for Approach E

| Symbol | CommonMark/GFM meaning | Walkdown meaning | Verdict |
| --- | --- | --- | --- |
| `---` | Thematic break; Setext H2 under a paragraph; frontmatter fence at file start | Screen break; frontmatter fence | Accepted today; Marp/Slidev convention |
| `----- Title` | Paragraph text (not a break — text follows the dashes) | Section start | Degrades to a visible title line elsewhere; no fabricated structure |
| `-----` alone | Thematic break (Setext H2 under a paragraph) | Unnamed Section | Same divergence class as `---` |
| `+++` | Paragraph text; Hugo TOML fence only at line 1 | Panel break | Clean; visible and harmless elsewhere |
| `:::: 2:1` | Paragraph text; Pandoc fenced div where supported | Layout region open/close | Clean in CommonMark/GFM; structured in Pandoc; no English keyword (P9) |
| `:::` | Paragraph text | Column separator (between columns only) | As above |
| `[`, `][`, `]` alone on a line | Paragraph text; `[` family = links/footnotes/tasks | — | **Not used** (Approach D, rejected: editor auto-close) |
| `- item` | List item | Panel | Unchanged |
| `#`/`##` | Headings | Screen title / lead-in | Unchanged |
| `<!-- key: value -->` | HTML comment | Attributes | Unchanged |
| `\|` table rows | GFM table | Table in panel | Unchanged; no lone-pipe notation exists to confuse |
| `===` | Setext H1 underline | — | **Not used** (rejected, §0) |
| `{{…}}` / `{{{…}}}` | Paragraph text | Deck variables | Unchanged |

#### Migration / backward compatibility

Existing decks parse identically. The only new meanings attach to
lines that are literal text today (`-----…`, `+++`, `::::`, `:::`), and
inside code fences they remain literal forever. The demo deck
changes only where Samir wants it to showcase the new notation
(implementation issue, #374's children). No converter is needed;
the legacy section comment remains supported so old decks and new
decks differ only in what authors choose to write.

---


## 8. Approach F — Asterisks (SELECTED, locked 2026-12-15)

Samir proposed F on 2026-12-15, after E was locked and its
first implementation issue (#377, `-----`/`+++`) had merged.
It was vetted in debate, corrected on one point (below), shown
side by side with E as sample decks, and selected by Samir
after visual review. His rationale, recorded verbatim in
substance: **simplicity, consistent hierarchy, not clashing
with the existing horizontal rule, and overall elegance** —
in E, "`+++` for panels breaks the rhythm."

### 8.1 The idea

One symbol family, hierarchy by count — more asterisks, bigger
division:

| Form | Meaning |
| --- | --- |
| `**** Title` | Section separator (optional `; params`) |
| `***` | Screen separator |
| `**` | Panel separator (multi-block panels) |
| `* item` | Bullet panel |
| `- item` / `+ item` | Plain bullet list — **not** panels |
| `:::: ratio` … `:::` … `::::` | Authored layout region (unchanged from E) |

`---` returns to being only a horizontal rule, as in Markdown.
`-----` and `+++` are removed, with **no aliases**: only
asterisk sections, screens, and panels. The legacy
`<!-- section: … -->` comment still works. Columns keep E's
colon notation — F has no layout symbol of its own, and the
ratio/RTL/reveal/cap/full-width/content-row rules of E
(D4–D6, D9–D11, D13) carry over unchanged.

The `-`/`*` split is a feature, not a migration cost: `- `
bullets render as a plain list directly on the screen
background, no card, so authors can put bullet points on the
screen itself; `* ` bullets are panels. Only `*` makes panels.

### 8.2 Grammar sketch

- `**** Title` at column 0 starts a Section, implies a screen
  break; parameters after a semicolon in marker grammar
  (`**** Proof; class: dark; reveal: step`); bare `****` opens
  an unnamed Section. Legacy section comment equivalent.
- `***` at column 0 starts a screen. Headings do not.
- `**` at column 0 separates multi-block panels: first panel
  implicit, separators between panels. Wrapper-style use is
  tolerated — empty runs before, after, or between consecutive
  `**` separators create **no blank panel**.
- Top-level `* ` items are panels, one per item. Top-level
  `- `/`+ ` items form one plain-list block: no card, revealed
  as one step, in document order among panels. A marker change
  mid-list starts a new block; nested sub-bullets keep their
  parent's kind regardless of marker.
- Screen-level blocks (paragraph, image, quote, code, table,
  video marker) remain panels in document order, as in E.
- Exact spellings only: column 0, optional trailing spaces.
  Spaced forms (`* * *`) are not structural — they stay
  horizontal rule / literal text as Markdown has them. Five
  or more asterisks are literal text. Structural symbols
  inside fenced code, blockquotes, table cells, and list
  items are literal; the loose-fence guard applies to every
  structural symbol, as it does to `+++` today.
- `---` is a horizontal rule inside a panel/screen, never a
  screen boundary. (Frontmatter fences at file start are
  unchanged — that is YAML, not structure.)
- Marker comments remain the sole attribute channel (D7).

### 8.3 Reference content in Approach F

**(a) Simple deck**

```markdown
# Why Walkdown

* A deck is a Markdown file.
* It walks on any screen.
* It never clips.

***

# Responsive by construction

* Phones get a vertical stack.
* Desktops get a grid.
```

**(b) Multi-block panel**

````markdown
# One panel, many blocks

## The claim

Panels should hold real documents, not just bullets.

- Paragraphs
- Lists
- Code

```sh
walkdown deck.md
```

**

And the next panel is just the next panel.
````

Note the `-` list inside the panel: plain bullets in the
panel's content, not sub-panels.

**(c) Unequal columns, right side in rows**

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

**(d) Sectioned deck**

```markdown
**** Foundations

# Why Walkdown

* A deck is a Markdown file.

***

# Screens, not slides

* A screen is one unit of the walk.

**** Proof

# It walks on a phone

* One column, readable type, internal scroll.
```

### 8.4 Collision analysis (honest vetting)

- **Line-alone `**` does not bold.** CommonMark flanking
  rules: an opening `**` cannot be followed by whitespace and
  a closing `**` cannot be preceded by it, so `**` on its own
  lines around content renders as literal asterisks elsewhere,
  never bold. (An earlier objection claiming otherwise was
  withdrawn on correction, 2026-12-15.)
- **`***` and `****` are both horizontal rules** in
  CommonMark/GFM (three or more of `-`, `_`, `*`). The
  section/screen distinction is Walkdown's; elsewhere both
  degrade gracefully to a rule. Counting three vs four is
  the spelling risk; exact-spelling rules (§8.2) contain it.
- **Family meaning.** `*` is emphasis and bullet in Markdown.
  Line-anchored `**`/`***`/`****` are formally safe, but
  authors context-switch: asterisks hugging text are emphasis,
  asterisks alone are structure. This trade-off was weighed
  and accepted for the consistent hierarchy.
- **`---` freed.** Unlike E, F never spends the thematic
  break: authors keep `---` as a horizontal rule inside
  content, exactly as Markdown has it.
- Scores against §2.2, for the record: C1 ◐ (formally clean,
  family-shared), C2 ●, C3 ●, C4 ●, C5 ◐ (layout still
  colons), C6 ◐, C7 ●, C8 ◐, C9 ● (nothing to close; empty
  runs dropped), C10 ○ (existing decks migrate — accepted,
  pre-1.0), C11 ◐ (rules + literal `**` lines), C12 ●,
  C13 ● (symbols only).

### 8.5 Migration

Hard switch, no aliases (Q3–Q4). All our decks, demos, and
fixtures migrate in implementation: `---` screens → `***`,
`-----` sections → `****`, `+++` panels → `**`, `-` bullet
panels → `*` mechanically, deck totals/steps unchanged.
`-` lists that are wanted as background content stay `-`.
E's merged parser work (#377) is replaced, not extended —
the loose-fence guard and separator machinery carry over to
the new spellings.

### 8.6 Why F over E

E's families each meant one thing, but its panel symbol was
the odd one out visually. F spends one family on the whole
hierarchy, returns `---` to Markdown, and turns the `-`/`*`
bullet distinction into a capability (background lists vs
panels) instead of a redundancy. The costs — migration,
family-sharing, counting asterisks — were named, weighed,
and accepted by Samir on visual review of both notations.

---

## 9. Decisions — locked

**E locked 2026-12-14** (D1–D13, #373), then **F selected
2026-12-15**: Samir answered Q1–Q8 and accepted Q9–Q12
defaults. D1–D3 are superseded by F; D4–D13 carry over.
Alternatives and reasoning are kept for the record.

**F decisions (locked 2026-12-15):**

- **Q1.** `**` is a separator (first panel implicit);
  wrapper-style use tolerated, empty runs create no blank
  panel.
- **Q2.** `- ` bullets only for plain lists, never panels;
  panels only with `* `, so bullets can sit on the screen
  background without a card.
- **Q3.** Migrate all our rules, decks, and demos to the
  asterisk notation.
- **Q4.** No aliases. Only asterisk sections, screens, and
  panels; `-----`/`+++` removed, `---` is horizontal rule
  only.
- **Q5.** `**** Title` section form, `; params` as before.
- **Q6.** Columns stay `::::`/`:::`.
- **Q7.** Exact spellings, column 0, no spaced forms, 5+
  asterisks literal, literal in fences/quotes/tables/lists,
  loose-fence guard on all structural symbols.
- **Q8.** A–E kept for documentation; F documented as
  selected for simplicity, consistent hierarchy, not
  clashing with the horizontal rule, and overall elegance.
- **Q9.** A `- `/`+ ` list is one plain block on the screen
  background, no card, one reveal step, document order.
- **Q10.** A list is all-plain or all-panel; marker change
  mid-list starts a new block; nested sub-bullets keep the
  parent's kind.
- **Q11.** `+ ` bullets are plain like `-`; only `*` makes
  panels.
- **Q12.** Demo/fixtures migrate `-` panels to `*`
  mechanically; totals/steps unchanged.

**D1. Section rule spelling.** `----- Title` (5 dashes) vs keeping
only the comment marker vs `=== Title` (rejected in §0 for Setext).
*Decided (locked 2026-12-14; superseded by F, §8): `----- Title`, comment marker kept as legacy
sugar.* It makes chapters visible, which is the audit's clearest
gap, at zero compatibility cost.

**D2. Panel separator spelling.** `+++` vs `***`/`___` (thematic
breaks — would fight `---` for meaning) vs a `<!-- panel -->`
comment (invisible, verbose).
*Decided (locked 2026-12-14; superseded by F, §8): `+++`.* Distinct from every rule, reads as "add
another", no collision.

**D3. Does the first `+++` panel need an introducer?** Separator
semantics (first panel implicit, `+++` only between panels) vs
introducer semantics (every multi-block panel starts with `+++`,
including the first).
*Decided (locked 2026-12-14; superseded by F, §8): separator semantics*, mirroring `---` (first
screen implicit). One rule for all rules.

**D4. Nesting depth for columns.** One level (one `::::` region
of columns, no columns-in-columns) vs arbitrary nesting with
longer colon fences.
*Decided (locked 2026-12-14): one level.* It covers the brief's layout and
every layout in the demo deck's class; deeper nesting is where
decks become documents that should be two screens. The fence
grammar can grow later without breaking one-level decks.

**D5. Ratio syntax.** Shares on the opening fence (`:::: 2:1`) vs
percentages (`70% 30%`) vs a share after each `:::` separator.
*Decided (locked 2026-12-14): fence shares `2:1`.* Relative, forgiving
(`2:1` = `4:2` = `66:33`), beside the division, no unit to argue
about. Percentages invite pixel-thinking (P5).

**D6. Reveal unit for columns.** Column reveals panel-by-panel by
default, `<!-- reveal: all -->` in the column makes it one step —
vs columns always landing whole.
*Decided (locked 2026-12-14): panel-by-panel default, opt-in unit.* Consistent
with screens today; the brief's right-hand rows are three ideas
and should be able to arrive as three steps.

**D7. Attribute channel.** Marker comments only (synthesis) vs
fence attributes (`::: column {.dark}`) vs `+++`-line parameters.
*Decided (locked 2026-12-14): marker comments only.* One grammar to learn, one
cascade to implement, zero new punctuation. The cost — attributes
are invisible in previews — is already paid today.

**D8. Legacy section comment.** Keep forever vs deprecate after
the rule ships.
*Decided (locked 2026-12-14): keep forever.* It costs one parser branch,
existing decks use it, and "unknown/legacy markers degrade" is
already the spec's posture (§3.3).

**D9. `columns:` cap vs authored columns.** When a screen has a
`::::` region, does the `columns: 1–4` cap (§4.2) still apply?
*Decided (locked 2026-12-14): authored columns win; the cap governs only the
engine grid.* The cap exists to stop the engine over-dividing;
an author who wrote three columns asked for three columns. The
260px minimum and portrait collapse still apply (P5).

**D10. Full-width panels around a layout region.** Allowed
(Approach E: panels before/after a `::::` region span the screen) vs
layout region must be the whole screen.
*Decided (locked 2026-12-14): allowed.* Title panel over two columns is the
most common authored layout in real decks; forbidding it would
push authors back to the engine grid.

**D11. Row height shares.** Panels in a column size to content
(today's row behaviour) vs optional `{row=2}`-style shares.
*Decided (locked 2026-12-14): content-sized only, for now.* Unequal *columns*
were the brief; unequal rows are a second feature that should earn
its notation from real decks, not symmetry.

**D12. Demo deck showcase.** Add screens demonstrating `+++`
panels, `-----` sections, and a `:::: 2:1` layout to
`examples/walkdown-itself.md` when implemented.
*Decided (locked 2026-12-14): yes* — the demo deck is the documentation authors
actually read, and each new symbol should appear there exactly
once, explained in its own panel.

**D13. Direction and ratios (RTL).** Authored order is reading
order; layout mirrors with deck direction (first-authored column
on the right in RTL, reveals first); ratio shares bind to authored
order, not to the leftmost column — vs pinning columns and shares
to physical left-to-right positions.
*Decided (locked 2026-12-14): mirror, shares bound to authored order.* It is
what logical flow (`dir=rtl`) gives for free, it matches how
reading order already works for steps and screen readers, and
retrofitting mirroring after ratios are implemented is the
expensive path. Locked now, while it is one line.

---

## 10. What this document does not decide

Implementation order, parser changes, model changes (a layout tree
vs flat panels with column metadata), font-fit measurement details,
and test fixtures belong to the implementation queue under epic
#371. This document's job was the notation: four honest approaches
(A–D), one synthesis (E, superseded), the selected asterisk
standard (F), and the decisions named so they can be answered by
number.
