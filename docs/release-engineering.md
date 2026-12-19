# Release engineering (#403)

Locked 2026-12-19 (architecture scan candidate 3): changesets with manual
publish, gzip + perf budgets in CI, Node matrix, publint/attw.

## Versioning: changesets, manual publish

- `.changeset/config.json`: base branch `develop`, public access. A PR that
  changes a published package adds a changeset file (`npx changeset`)
  naming the packages and bump. Tooling/docs-only PRs need none.
- Versioning: `npx changeset version` on develop (Samir's Mac or a version
  PR) consumes changesets, bumps versions, writes CHANGELOGs.
- Publish stays manual from Samir's Mac: `npx changeset publish` after
  versioning. No CI publish, no npm token in CI. Provenance when npm day
  comes is a publish-time decision, not wired here.
- Packages are ESM-only by design (`"type": "module"`); attw runs with
  `--profile esm-only`, so CJS/node10 resolution findings are expected and
  ignored, node16-ESM + bundler must stay green.

## Size budgets (gzip, per entry)

`scripts/check-budgets.mjs` walks each entry's relative-import graph in
`dist/`, concatenates, gzips (level 9), and fails over budget. Bare
imports (e.g. renderer -> `@walkdown/core`) are budgeted under their own
package, not double-counted.

Measured 2026-12-19 on develop `1a4663b`, budget = measured + ~10%:

| Entry | Measured | Budget |
| --- | ---: | ---: |
| `@walkdown/core` | 88,266 B | 97,000 B |
| `@walkdown/renderer` | 111,358 B | 122,000 B |
| `@walkdown/renderer/adapters` | 5,989 B | 6,600 B |
| `@walkdown/renderer/editor` | 18,225 B | 20,000 B |
| `@walkdown/react` | 2,121 B | 2,400 B |

Raising a budget is a deliberate, reviewed edit to the table in the script
plus this doc — never silent.

## Perf budget (parse)

Same script times `parseDeck` (median of runs, warm) on the demo deck and
a 10x synthetic repeat. Measured locally: demo 5.6 ms, 10x 43.7 ms.
Budgets are generous for shared CI runners: demo < 25 ms, 10x < 200 ms.
They catch order-of-magnitude regressions, not noise.

## CI

- Unit gate runs on Node 20 and 22 (matrix).
- After build: `npm run budgets` (size + perf) and `npm run pack:check`
  (publint + attw esm-only per package).
- E2E stays Node 20, unchanged. Pages deploy untouched.
