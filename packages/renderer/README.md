# @walkdown/renderer

Walkdown renderer: a Web Components deck element (Shadow DOM)
that renders a parsed deck with stepwise reveal, navigation,
themes, and fluid layout. Vanilla TypeScript; the only runtime
dependency is `@walkdown/core` — the parser, model, and layout
engine. The renderer never re-parses Markdown or re-resolves
defaults.

```html
<walkdown-deck src="deck.md"></walkdown-deck>
<script type="module">
  import '@walkdown/renderer';
</script>
```

Or, in code:

```ts
import '@walkdown/renderer';
import { parseDeck } from '@walkdown/core';

const el = document.querySelector('walkdown-deck');
el.markdown = await (await fetch('deck.md')).text();
// or: el.deck = parseDeck(text);
// or: el.src = 'deck.md';
```

## What it implements

- `src/element.ts` — `<walkdown-deck>`: Shadow DOM rendering of
  screens/panels, stepwise reveal (per-panel `effect` /
  `duration` / `sequence` from the model), navigation (§6.1:
  wheel / ArrowUp/Down scroll, ArrowRight or right-half click =
  Next, ArrowLeft or left-half click = Previous, Space/PageDown
  = Next, Home/End, `+`/`-` zoom), swipe with the core's
  `swipeThreshold()` helper, deep links `#/<screen>/<step>`,
  progress in steps, scroll cue, end state, empty-deck state.
  Layout comes from the core's `computeLayout()` on every
  resize (ResizeObserver) and zoom change; the 14px type floor
  is enforced by the layout engine.
- `src/loader.ts` — external stylesheet fetching (§11.4):
  relative URLs resolve against the deck URL, remote URLs must
  be `https`, failures degrade to the default theme with a
  console warning, and loading never blocks first paint.
- `src/sanitize.ts` — inline CSS block sanitising (§2.8, §11.2):
  `@import` and external `url()` are dropped; a declaration
  that would hide a screen or panel is dropped where the
  selector could match one.
- `src/styles.ts` — the default theme (§11.2, layer 1):
  consumes the `--wd-*` custom properties on `.wd-deck`,
  settled palette from `policies/design-tokens.json`.
- `src/adapters.ts` — deck-variable adapters (§12.11, issue
  #309), imported from `@walkdown/renderer/adapters`:
  `urlQueryAdapter` and `jsonPollingAdapter` coerce values using
  declarations and push them through the element's adapter seam
  (precedence: defaults < adapters < host < explicit updates).
  Hosts supply URLs/headers/auth; failures keep last-good values
  with diagnostics, and diagnostics/events never carry raw
  values or auth headers.
- `src/editor.ts` — shared editor surface (§12.11–§12.12, issue
  #311), imported from `@walkdown/renderer/editor`: the opt-in
  `<walkdown-variables-panel>` generated from declarations
  (bind via the `deck` property or `for="<deck-id>"`; edits
  preserve presenter place, invalid input diagnoses inline),
  named preview/sample data sets layered below live values,
  pure `placeholderCompletions()` for editors,
  `wireVariableConnectors()` for URL/JSON/local-file/form
  sources, and an offline last-good snapshot
  (`saveOfflineVariablesSnapshot` /
  `restoreOfflineVariablesSnapshot`, injectable storage,
  secrets excluded, stale state explicit). This is the shared
  web layer desktop/mobile shells consume — no app shell, and
  presenting never carries it unless the host adds the panel.
- Resolved snapshot export lives in core
  (`exportDeckSnapshot` in `@walkdown/core`, spec §12.12):
  static HTML plus a secret-free manifest, strict failure
  opt-in. The renderer presents resolved decks; it does not
  export them.

## Themes

The deck's frontmatter `theme:` (`light` | `dark` | `ocean` |
`rose` | `terracotta`, default `light`) drives the palette; a
`theme` attribute on the element overrides it. All five themes
are settled — ocean and terracotta are dark schemes, rose is a
light scheme. Terracotta renders body and title in the
monospace stack, and rose's panel borders are 2px. A screen
can pin a built-in theme with `class: wd-theme--ocean` (and
the other `wd-theme--*` classes) whatever the central theme
is; see `docs/custom-themes.md`. The theme layer
declares `color-scheme` from the theme's scheme, not its name
— `light` for the light-scheme themes, `dark` for dark.
There is no automatic `prefers-color-scheme` switching in v0.1
— the deck author chooses, explicitly.
`prefers-reduced-motion` is honoured: no enter/exit animation
at all, steps still advance (§8). A `class:` on a screen still
wins over the theme for that screen — `class: dark` always
means the dark palette, whatever the deck theme is.

## Tests

```sh
npm test
```

vitest + jsdom. `test/element.test.ts` renders the sample deck
(`examples/walkdown-itself.md`) end to end; `test/sanitize.test.ts`
and `test/loader.test.ts` cover the stylesheet rules.

## Provisional items (spec §10), implemented as written

- Section marker form `<!-- section: Title -->`.
- Space / PageDown = Next; ArrowUp / ArrowDown scroll.
- Default effect fade-in at 300ms, clamped 0–2000ms.
- Swipe threshold: ~48 CSS px or 1/8 screen width, whichever
  is smaller (`swipeThreshold()` in `@walkdown/core`).
- Progress indicator form: a thin bar + step count (§6.5 —
  the spec leaves dots vs. bar to the renderer; the bar was
  chosen, dots can replace it without touching the model).
  The pill shows the screen count (`23 / 26`); the progress
  bar counts steps by width.
