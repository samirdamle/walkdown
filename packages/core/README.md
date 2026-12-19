# @walkdown/core

Walkdown core: the Markdown parser, the deck model, the walk
state machine, the layout engine, the deck-variables compiler,
and resolved snapshot export. Vanilla TypeScript, zero runtime
dependencies. The renderer consumes this package; it never
re-parses or re-resolves defaults.

```ts
import { parseDeck, totalSteps, nextState } from '@walkdown/core';
import { computeLayout } from '@walkdown/core/layout';

const deck = parseDeck(markdownText);
totalSteps(deck); // steps, not screens — the progress indicator counts these
```

## Parser choice (spec §3.2 / §10.1)

The parser is **hand-rolled over a small Markdown subset** —
headings, lists (including nested), emphasis, inline code, fenced
code blocks, links, images, blockquotes, and thematic breaks.
That is exactly the subset the spec needs, and it keeps the core
zero-dependency (the brief's Phase 2 exit criterion). The parser
is a pure function of the Markdown text: no DOM, no viewport, no
network. Stylesheet *fetching* is the renderer's job — the parser
only records the `stylesheets` list from frontmatter.

If the subset proves too small, revisit: `marked` or
`markdown-it` are the spec's named alternatives.

## What it implements

- `src/parser.ts` — `parseDeck(text): Deck` (spec §2–§4):
  frontmatter defaults, `****`/`***`/`**` delimiters, `section:`
  markers, reveal markers (`;` separates properties, `,` only
  inside a `sequence` value), the behaviour cascade (§4.3,
  resolved at parse time), trailing ` ```css ` inline stylesheet.
- `src/model.ts` — steps derived (§1.3), navigation (§6.2),
  deep links `#/<screen>/<step>` (§1.4), zoom (§7.3).
- `src/layout.ts` — `computeLayout(...)`: pure function of
  (panel count, content lengths, container size) → CSS variables
  + column count, per spec §7.2 and `policies/design-tokens.json`.
- `src/tokens.ts` — the settled token values (fonts, colours,
  floors, maxima) the layout engine consumes.
- `src/variables.ts` + `src/compile.ts` — deck variables
  (spec §12): template scanning, declarations, context-aware
  compilation to a resolved `Deck`, diagnostics, structural
  identity. See `docs/deck-variables.md` and
  `examples/dynamic-deck.md`.
- `src/export.ts` — resolved snapshot export (spec §12.12):
  `exportDeckSnapshot(markdown, values, options)` returns
  static HTML plus a secret-free manifest (template/values
  SHA-256 hashes, timestamp, diagnostics, Walkdown version);
  `strict: true` throws `DeckExportError` on any error or
  missing-variable diagnostic. `manifestValues: 'hash' | 'redacted' | 'none'`
  and `secretPaths` control value recording; credential-looking
  paths are always removed before hashing or embedding.

## Provisional items (spec §10), implemented as written

- Section marker form `<!-- section: Title -->` (provisional
  until Samir confirms it).
- Space / PageDown = Next; ArrowUp / ArrowDown scroll (§6.1).
- Default effect fade-in at 300ms, clamped 0–2000ms.
- Swipe threshold: ~48 CSS px or 1/8 of the screen width,
  whichever is smaller — `swipeThreshold(containerWidth)`.
- Per-panel classes are implemented (§11.3): `panel-class:`
  applies to every panel on a screen, and an own-line or inline
  `<!-- class: x -->` comment classes one panel.

## Tests

```sh
npm test
```

`test/sample-deck.test.ts` parses `examples/walkdown-itself.md`
and asserts the expected model: 26 screens, 6 Sections,
85 panels, 85 steps. `test/export.test.ts` pins resolved
snapshot export, strict failure, manifest redaction, and the
dynamic example deck.
