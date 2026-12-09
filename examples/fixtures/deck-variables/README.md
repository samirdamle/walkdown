# Deck-variables fixtures

Status: **core compiler asserted (#305); renderer live updates asserted (#306); stylesheet manager asserted (#307); fragment identity asserted (#308); adapters asserted (#309); React asserted (#310); editor surface asserted (#311); export asserted (#312).**

These decks encode `docs/spec.md` §12. They were added by issue
#303 (spec and fixtures only) before the deck-variables
compiler/renderer existed; every phase has now landed and the
pending markers are removed.

The core compiler assertions live in
`packages/core/test/compile.test.ts`: resolved model,
diagnostics, stylesheet list/order at core level, embedded
structure, and literal/code behaviour. Renderer live-update and
state-preservation assertions live in
`packages/renderer/test/variables.test.ts` and the deck-variables
Playwright tests in `e2e/tests/interactions.spec.ts`. Dynamic
stylesheet manager, uniform sanitisation, and cascade-order
assertions live in `packages/renderer/test/stylesheets.test.ts`
(plus the #307 Playwright swap test). Fragment identity,
last-good retention, and structural place-preservation
assertions live in `packages/core/test/fragments-identity.test.ts`,
`packages/renderer/test/variables.test.ts`, and the #308
Playwright structural test. URL-query and JSON/polling adapter
assertions live in `packages/renderer/test/adapters.test.ts`.
React variables assertions live in
`packages/react/test/walkdown.test.tsx`; editor panel, preview
sets, autocomplete, connectors, and offline-snapshot assertions
live in `packages/renderer/test/editor.test.ts`. Resolved
snapshot export, strict failure (including on
`invalid-missing-values.md`), manifest redaction/hashing, and
the dynamic example deck (`examples/dynamic-deck.md`)
assertions live in `packages/core/test/export.test.ts`.
Author docs are `docs/deck-variables.md`.

Rules for new fixtures:

- Do not add these files to the asserted fixture list in
  `packages/core/test/fixture-decks.test.ts` — they are
  templates, asserted through the compiler/export paths above.
- Do not treat a literal rendering of `{{...}}` placeholders as
  a pass, except where the fixture encodes literal/code
  behaviour.
- A fixture for unimplemented behaviour carries a pending
  marker until the change that makes it pass end to end, and
  that change removes the marker.

| Fixture | Encodes | Expected |
| --- | --- | --- |
| `personalised-text.md` | Declarations, nested paths, formatters, notes, link/image contexts | Resolved title/text/notes/link/image with no placeholder text left |
| `dynamic-theme-stylesheets.md` | Theme, stylesheet list/item, marker class/background, CSS selector/value/fragment | Resolved theme/stylesheets/classes/CSS; sanitised; cascade order preserved |
| `embedded-markdown.md` | Block and inline triple-brace Markdown | Fragment panels/screens inserted at block level; inline fragment stays inline |
| `invalid-missing-values.md` | Missing required, invalid theme/URL/class, unknown and rejected paths | Diagnostics, degradation, no blank deck; strict export fails |
| `literal-placeholders.md` | Escaped placeholders and single braces | Literal `{{name}}` / `{{{name}}}` / `{name}` rendered as text |
| `code-literal.md` | Inline code and fenced code placeholders | Code remains literal; trailing CSS block is the only stylesheet exception |
