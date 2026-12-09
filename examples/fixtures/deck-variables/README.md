# Deck-variables fixtures

Status: **core compiler asserted (#305); renderer live updates asserted (#306); stylesheet manager asserted (#307); fragment identity asserted (#308); adapters asserted (#309); React asserted (#310); editor surface asserted (#311).**

These decks encode `docs/spec.md` §12 for implementation issues
#304–#308. They were added by issue #303 (spec and fixtures only)
before the deck-variables compiler/renderer existed.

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
live in `packages/renderer/test/editor.test.ts`.
The pending
markers in the fixture decks stay until the remaining phases
land, because these behaviours are not yet proven end to end:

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
