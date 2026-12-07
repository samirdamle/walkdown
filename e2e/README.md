# End-to-end tests (Playwright)

The interaction suite: the paths jsdom cannot see. The unit
tests pin wiring with synthetic `.click()` calls; they cannot
produce the real sequence pointerdown → mousedown → focus-move
→ focusout → click, so a focusout-vs-click race is untestable
in them. This suite runs in real Chromium against the locally
built demo and pins the real behaviour: pill-menu clicks and
taps, overview-grid tile clicks, help open/close, and the
focusout races (Tab-out, click-outside). It exists because the
pill-menu bug (issue #278) slipped through 907 passing unit
tests.

## Running

```sh
npm install
npm run test:e2e
```

The config builds the packages first, then starts a static
server for the repo root (`e2e/serve.mjs`) and runs the suite
against `http://127.0.0.1:4173/demo/`. No browser download is
needed if the matching Chromium is already in Playwright's
cache; otherwise run `npx playwright install chromium` once.

A single file or test:

```sh
npx playwright test --config e2e/playwright.config.ts e2e/tests/interactions.spec.ts
npx playwright test --config e2e/playwright.config.ts -g "Tab out of an open menu"
```

## Projects

- `desktop` — `e2e/tests/interactions.spec.ts` at 1440×900:
  pill-menu mouse navigation (including opening from the
  keyboard), overview-grid tile click, help open/close, Tab-out
  and click-outside focusout races.
- `mobile` — `e2e/tests/mobile.spec.ts` in iPhone 14 emulation
  (390px, touch, mobile): pill-menu taps.

## What this suite cannot test

The iOS WebKit behaviour behind issue #278 — a tap firing
`focusout` with a null `relatedTarget` — cannot be produced in
Chromium at all: Chromium delivers the tapped button as the
destination, which is why the tap tests pass here while the bug
reproduces on a real iPhone. The mobile tests pin the tap
behaviour; the null-relatedTarget regression test belongs to the
#278 fix PR, with the fix.

## CI

`.github/workflows/ci.yml` runs the unit gate first, then this
suite (`e2e` job). A failure uploads the Playwright HTML report
as an artifact for 7 days.
