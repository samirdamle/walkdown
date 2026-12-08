# Deck-variables fixtures

Status: **core compiler asserted (#305); renderer phases pending.**

These decks encode `docs/spec.md` §12 for implementation issues
#304–#308. They were added by issue #303 (spec and fixtures only)
before the deck-variables compiler/renderer existed.

The core compiler assertions live in
`packages/core/test/compile.test.ts`: resolved model,
diagnostics, stylesheet list/order at core level, embedded
structure, and literal/code behaviour. The pending markers in
the fixture decks stay until the renderer phases land, because
these behaviours are not yet proven end to end:

- live renderer updates and state preservation (#306);
- dynamic stylesheet manager, uniform sanitisation of external
  sheets, and cascade order under live changes (#307);
- structural identity and presenter-place preservation for
  embedded fragments (#308);
- strict export failure on invalid/missing values (later phase).

Rules until those phases land:

- Do not add these files to the asserted fixture list in
  `packages/core/test/fixture-decks.test.ts`.
- Do not treat a literal rendering of `{{...}}` placeholders as
  a pass.
- When a phase makes a fixture pass end to end, assert its
  resolved model, diagnostics, stylesheet behaviour, embedded
  structure, or state preservation as applicable, and remove its
  pending marker in the same change.

| Fixture | Encodes | Expected when implemented |
| --- | --- | --- |
| `personalised-text.md` | Declarations, nested paths, formatters, notes, link/image contexts | Resolved title/text/notes/link/image with no placeholder text left |
| `dynamic-theme-stylesheets.md` | Theme, stylesheet list/item, marker class/background, CSS selector/value/fragment | Resolved theme/stylesheets/classes/CSS; sanitised; cascade order preserved |
| `embedded-markdown.md` | Block and inline triple-brace Markdown | Fragment panels/screens inserted at block level; inline fragment stays inline |
| `invalid-missing-values.md` | Missing required, invalid theme/URL/class, unknown and rejected paths | Diagnostics, degradation, no blank deck; strict export may fail |
| `literal-placeholders.md` | Escaped placeholders and single braces | Literal `{{name}}` / `{{{name}}}` / `{name}` rendered as text |
| `code-literal.md` | Inline code and fenced code placeholders | Code remains literal; trailing CSS block is the only stylesheet exception |
