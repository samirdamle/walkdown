# API surface: tiers (#404)

Locked 2026-12-19 (architecture scan candidate 2): stable root /
advanced subpaths / internals unexported, API-report snapshot in CI,
demotions free pre-1.0 with no aliases, honest `sideEffects` + `engines`.

## Tiers

- **Stable (root entry):** the obvious way in. Semver-protected once
  1.0 ships; changes need a changeset.
  - `@walkdown/core`: `parseDeck`, `isEmptyDeck`, walk model
    transitions, `renderStatic`, `parseDeckTemplate`, `resolveDeck`,
    `compileDeck`, `THEMES`, `themeVars`, and the deck/variable types.
  - `@walkdown/renderer`: `WalkdownDeckElement`, `defineWalkdownDeck`,
    element event-detail types. Importing it registers
    `<walkdown-deck>` — a declared side effect.
  - `@walkdown/react`: `Walkdown` component and its prop/detail types.
- **Advanced (subpaths):** supported, but narrower audiences; still
  changeset-governed, may move faster than stable pre-1.0.
  - `@walkdown/core/layout` — layout engine + reserve helpers.
  - `@walkdown/core/variables` — variable paths, validation, limits.
  - `@walkdown/core/export` — snapshot export + secret redaction.
  - `@walkdown/core/markdown` — inline/block rendering, video embeds.
  - `@walkdown/core/theme` — theme tokens and class helpers.
  - `@walkdown/renderer/adapters`, `@walkdown/renderer/editor`
    (existing).
- **Internal (unexported):** everything else. Parser field helpers
  (`parseDuration`, `parseColumns`, `parseTheme`, `parseAutoAdvance`,
  `parseControls`, `parseBackground`) and renderer internals
  (`sanitizeCss`, `StylesheetManager`, loader, `DEFAULT_CSS`,
  presenter channel) are not package exports. Tests import them by
  source path; hosts must not.

## Rules

- No aliases for demoted symbols: pre-1.0 is when this is free.
- `sideEffects`: core/react `false`; renderer lists its registering
  entries (`dist/index.js`, `dist/editor.js`).
- `engines`: Node >= 20 (the CI matrix floor) on all packages.
- Breaking surface change pre-1.0 = **minor** changeset.

## API report snapshot

`scripts/check-api.mjs` reads each package's `exports` map, extracts
the exported names from the built `.d.ts` entries, and diffs them
against the checked-in `api-report.json`. CI runs `npm run api:check`
after build; an accidental new/removed export is a red build.
Intentional changes run `npm run api:update` and review the diff
like code.
