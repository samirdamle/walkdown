# Walkdown

Open source responsive presenter for markdown. Markdown in, a
presentation that walks: screens, panels, stepwise reveal, fluid
re-layout on any screen size.

**Live demo:** <https://samirdamle.github.io/walkdown/demo/> —
the deck that explains Walkdown itself, walking. (Or run it
locally: the demo deck is `examples/walkdown-itself.md`.)

See [docs/product-brief.md](docs/product-brief.md) and
[docs/spec.md](docs/spec.md) for the full design and format.

## Write a deck in 60 seconds

**Clone and install (once):**

```sh
git clone https://github.com/samirdamle/walkdown.git
cd walkdown
npm install
npm run build
```

**Save this as `my-deck.md` in the repo root** — the whole of
Walkdown in twenty-two lines, copied from the demo deck's
"The smallest deck" screen:

```markdown
---
title: My first walkdown
defaults:
  reveal: step
  effect: fade-in
---

<!-- section: Start -->

# Hello

* One asterisk bullet is one panel.
* The walk reveals them one step at a time.

***

# One more screen

<!-- reveal: effect: slide-in; duration: 1s -->

* Three asterisks start a new screen.
* Headings do not.
- Hyphen bullets are a plain list on the screen, no card.
```

**Save this as `walk.html`, next to it:**

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>My first walkdown</title>
  <style>
    html, body { height: 100%; margin: 0; }
    walkdown-deck { display: block; height: 100dvh; }
  </style>
  <script type="importmap">
    {
      "imports": {
        "@walkdown/core": "./packages/core/dist/index.js",
        "@walkdown/renderer": "./packages/renderer/dist/index.js"
      }
    }
  </script>
</head>
<body>
  <walkdown-deck src="my-deck.md"></walkdown-deck>
  <script type="module">import '@walkdown/renderer';</script>
</body>
</html>
```

**Serve the repo over HTTP and open your deck:**

```sh
npx serve .
```

Open <http://localhost:3000/walk.html> — "Hello" walks, one
panel at a time; `→` or a tap on the right half advances,
`←` goes back. Change one thing in `my-deck.md`, reload,
walk it again.

The whole structural notation is one asterisk hierarchy
plus colon layout forms — no English keywords: `**** Title`
starts a Section, `***` a screen, `**` separates multi-block
panels, `*` is a bullet panel, `-`/`+` a plain list on the
screen background, and `:::: 2:1` … `:::` … `::::` an
authored layout region with unequal columns. `---` stays a
horizontal rule, as in Markdown. See
[docs/spec.md](docs/spec.md) §2 and the locked standard in
[docs/prd/delimiter-standard.md](docs/prd/delimiter-standard.md).
(Notation locked 2026-12-15; implementation is queued under
epic #371 — the demo deck migrates with it.)

(HTTP, not `file://`: `fetch()` cannot load the deck from a
file URL. The demo page, `demo/index.html`, is the same
pattern pointed at `examples/walkdown-itself.md`.)

## Dynamic decks (deck variables)

A deck can be a data-bound template: `{{customer.name}}` for
escaped values, `{{{intro}}}` for embedded Markdown, with
optional frontmatter declarations, defaults, and validation.
Theme, classes, CSS values, and the stylesheet list can all be
variable-driven, and live updates preserve the presenter's
place. See [docs/deck-variables.md](docs/deck-variables.md)
and the working example
[examples/dynamic-deck.md](examples/dynamic-deck.md), which
renders from its declaration defaults. Resolved snapshot
export (`exportDeckSnapshot` in `@walkdown/core`) produces
static HTML plus a secret-free manifest, with opt-in strict
failure on required/missing/invalid variables.

## Layout

- `packages/core` — `@walkdown/core`: the parser, the model
  (Deck → Sections → screens → panels, walk state machine), and
  the layout engine. Vanilla TypeScript, zero runtime
  dependencies. Unit-tested with vitest.
- `packages/renderer` — `@walkdown/renderer`: the
  `<walkdown-deck>` Web Component (Shadow DOM), stepwise
  reveal, navigation, themes, stylesheet loading. Depends only
  on `@walkdown/core`. Unit-tested with vitest + jsdom.
- `packages/react` — `@walkdown/react`: a thin controlled
  React viewer wrapping `<walkdown-deck>`, with deck variables
  as a prop. Client-only; SSR renders a placeholder.
  Unit-tested with vitest + jsdom.
- `demo/` — `demo/index.html`: the demo page, rendering
  `examples/walkdown-itself.md`. Build first (`npm run build`),
  then serve the repo over HTTP (`npx serve .`, open `/demo/`).
- `docs/` — product brief, spec, design policies.
- `policies/` — structured design tokens (`design-tokens.json`),
  the machine-readable form of `docs/design-policies.md` §8.
- `examples/` — the demo deck `examples/walkdown-itself.md`
  (a deck explaining Walkdown itself), its stylesheet
  `walkdown-theme.css`, and `examples/dynamic-deck.md` (the
  deck-variables example); `examples/fixtures/` holds the
  spec §9 fixture decks, each parsed to an asserted model by
  `packages/core/test/fixture-decks.test.ts`, plus the
  deck-variables fixtures.

## Development

```sh
npm install
npm test        # core + renderer + react tests (watch mode off in CI)
npm run test:e2e # Playwright interaction suite, real Chromium
npm run typecheck
npm run build   # emit declarations into packages/*/dist
```

PRs target `develop` for review; nothing merges unreviewed.
Issues first, branch second, code third.

## Tests

Two suites. The unit tests (`npm test`, `npm run test:ci`)
pin wiring in jsdom across core, renderer, and react. The
interaction suite (`npm run test:e2e`, `e2e/`) runs in real
Chromium against the locally built demo and pins the behaviour
jsdom cannot see: pill-menu clicks and taps, overview-grid
tile clicks, help open/close, and the focusout races. Both
suites run in CI on every PR (`.github/workflows/ci.yml`); a
red step fails the PR.
