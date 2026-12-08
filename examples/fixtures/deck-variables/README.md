# Pending deck-variables fixtures

Status: **PENDING — do not treat as conformance fixtures yet.**

These decks encode `docs/spec.md` §12 for implementation issues
#304–#308. They were added by issue #303 (spec and fixtures only)
before the deck-variables compiler/renderer exists.

Rules until the compiler/renderer phases land:

- Do not add these files to the asserted fixture list in
  `packages/core/test/fixture-decks.test.ts`.
- Do not treat a literal rendering of `{{...}}` placeholders as
  a pass.
- When a phase makes a fixture pass, assert its resolved model,
  diagnostics, stylesheet behaviour, embedded structure, or
  state preservation as applicable, and remove its pending
  marker in the same change.

| Fixture | Encodes | Expected when implemented |
| --- | --- | --- |
| `personalised-text.md` | Declarations, nested paths, formatters, notes, link/image contexts | Resolved title/text/notes/link/image with no placeholder text left |
| `dynamic-theme-stylesheets.md` | Theme, stylesheet list/item, marker class/background, CSS selector/value/fragment | Resolved theme/stylesheets/classes/CSS; sanitised; cascade order preserved |
| `embedded-markdown.md` | Block and inline triple-brace Markdown | Fragment panels/screens inserted at block level; inline fragment stays inline |
| `invalid-missing-values.md` | Missing required, invalid theme/URL/class, unknown and rejected paths | Diagnostics, degradation, no blank deck; strict export may fail |
| `literal-placeholders.md` | Escaped placeholders and single braces | Literal `{{name}}` / `{{{name}}}` / `{name}` rendered as text |
| `code-literal.md` | Inline code and fenced code placeholders | Code remains literal; trailing CSS block is the only stylesheet exception |
