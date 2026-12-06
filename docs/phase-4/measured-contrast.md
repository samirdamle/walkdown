# Measured-pixel contrast pass (Phase 4, issue G — #252)

All contrast numbers to date were computed from token values. This pass
measures real rendered contrast on the live demo: every theme (ocean,
rose, terracotta) × ink / muted / accent on bg and panel, scrollbar
thumb, scroll cue, focus outline, and the cover under each theme —
sampled from actual rendered pixels, compared against the token-value
ratios the palette PRs claimed.

**Result: 30 of 30 pairs pass their bar. Every measured ratio matches
its claimed token-value ratio exactly, except the cover under the two
light themes, where the measured value is within 0.02 of claimed (the
cover background is a gradient, not a flat colour — see the cover
note). No pair is below its bar, so no defect issue was filed.**

Date measured: 2026-12-06. Live demo at main `dddb061` (settled
palettes + the #238 cover fix). Browser: Playwright Chromium, headless,
1440×900, device scale 1, unless a row says otherwise.

## Measured vs claimed

Bar: 4.5:1 for text, 3:1 for non-text (progress bar, thumb, focus
outline). "Claimed" is the token-value ratio from
`policies/design-tokens.json`, recomputed with the same WCAG 2.x
relative-luminance helper the token tests use
(`packages/core/test/tokens.test.ts`).

### Ocean

| Element | Measured fg | Measured bg | Measured | Claimed | Bar | |
|---|---|---|---|---|---|---|
| Cover title (on the pale SVG) | `#003B52` | `#EDF5F2` | **10.84** | 10.86 | 4.5 | ✓ |
| Title on bg | `#003B52` | `#A9DCD8` | **7.96** | 7.96 | 4.5 | ✓ |
| Section label on bg | `#2F565E` | `#A9DCD8` | **5.32** | 5.32 | 4.5 | ✓ |
| Panel ink on panel | `#003B52` | `#FBF8F0` | **11.32** | 11.32 | 4.5 | ✓ |
| Panel link on panel | `#005A7A` | `#FBF8F0` | **7.21** | 7.21 | 4.5 | ✓ |
| Panel muted on panel (blockquote)¹ | `#2F565E` | `#FBF8F0` | **7.57** | 7.57 | 4.5 | ✓ |
| Progress bar fill on bg | `#005A7A` | `#A9DCD8` | **5.07** | 5.07 | 3 | ✓ |
| Scrollbar thumb on bg² | `#5A5A5A` | `#A9DCD8` | **4.57** | 4.57 | 3 | ✓ |
| Scroll cue on bg² | `#2F565E` | `#A9DCD8` | **5.32** | 5.32 | 4.5 | ✓ |
| Focus outline on bg³ | `#005A7A` | `#A9DCD8` | **5.07** | 5.07 | 3 | ✓ |

### Rose

| Element | Measured fg | Measured bg | Measured | Claimed | Bar | |
|---|---|---|---|---|---|---|
| Cover title (on the pale SVG) | `#6E2440` | `#EDF5F2` | **9.52** | 9.54 | 4.5 | ✓ |
| Title on bg | `#6E2440` | `#FCEEF1` | **9.37** | 9.37 | 4.5 | ✓ |
| Section label on bg | `#8A5A6B` | `#FCEEF1` | **4.96** | 4.96 | 4.5 | ✓ |
| Panel ink on panel | `#6E2440` | `#FFFFFF` | **10.56** | 10.56 | 4.5 | ✓ |
| Panel link on panel | `#A62B4F` | `#FFFFFF` | **6.82** | 6.82 | 4.5 | ✓ |
| Panel muted on panel (blockquote)¹ | `#8A5A6B` | `#FFFFFF` | **5.59** | 5.59 | 4.5 | ✓ |
| Progress bar fill on bg | `#A62B4F` | `#FCEEF1` | **6.05** | 6.05 | 3 | ✓ |
| Scrollbar thumb on bg² | `#7A7A7A` | `#FCEEF1` | **3.81** | 3.81 | 3 | ✓ |
| Scroll cue on bg² | `#8A5A6B` | `#FCEEF1` | **4.96** | 4.96 | 4.5 | ✓ |
| Focus outline on bg³ | `#A62B4F` | `#FCEEF1` | **6.05** | 6.05 | 3 | ✓ |

### Terracotta

| Element | Measured fg | Measured bg | Measured | Claimed | Bar | |
|---|---|---|---|---|---|---|
| Cover title (image not painted under dark scheme) | `#FFF3E0` | `#3A2413` | **13.28** | 13.28 | 4.5 | ✓ |
| Title on bg | `#FFF3E0` | `#3A2413` | **13.28** | 13.28 | 4.5 | ✓ |
| Section label on bg | `#D8BFA6` | `#3A2413` | **8.27** | 8.27 | 4.5 | ✓ |
| Panel ink on panel | `#FFF3E0` | `#4A2C16` | **11.51** | 11.51 | 4.5 | ✓ |
| Panel link on panel | `#E8A06B` | `#4A2C16` | **5.82** | 5.82 | 4.5 | ✓ |
| Panel muted on panel (blockquote)¹ | `#D8BFA6` | `#4A2C16` | **7.17** | 7.17 | 4.5 | ✓ |
| Progress bar fill on bg | `#E8A06B` | `#3A2413` | **6.71** | 6.71 | 3 | ✓ |
| Scrollbar thumb on bg² | `#7A7A7A` | `#3A2413` | **3.39** | 3.39 | 3 | ✓ |
| Scroll cue on bg² | `#D8BFA6` | `#3A2413` | **8.27** | 8.27 | 4.5 | ✓ |
| Focus outline on bg³ | `#E8A06B` | `#3A2413` | **6.71** | 6.71 | 3 | ✓ |

¹ **Blockquote (muted on panel):** no blockquote renders anywhere in
the demo deck, so there is no live instance to sample. Measured on a
local render through the D screenshot harness
(`demo/harness.html` — same live renderer build) with a one-screen
blockquote deck per theme (frontmatter `theme:`), same method:
computed blockquote colour + panel-corner pixels. Labelled here as a
local render, not a live-demo sample.

² **Thumb and scroll cue:** measured at 1440×400, screen 2 ("What it
is") — the first non-cover screen that genuinely overflows there
(scrollHeight 416–418 vs clientHeight 400). At 1440×900 and at
768×800 every screen fits, so no scrollbar exists and the cue never
shows (see the method note). The cue's usual state is over the deck
bg; on the cover screen it sits over the hero panel instead, where it
measures 7.57 / 5.59 / 7.17 (the same muted-on-panel pair).

³ **Focus outline:** Tab pressed until `.wd-next` matched
`:focus-visible` (6 tabs ocean, 6 rose, 4 terracotta), then the
+2..+4px ring band around the button sampled for accent pixels
(67 accent px ocean). Ratio is outline colour vs the pixels just
outside the ring.

## Method

- **Foreground** is the `getComputedStyle()` colour of the actual
  element, resolved through the cascade (theme vars, deck
  stylesheet, shadow DOM). **Background** is the mode colour of
  screenshot pixels sampled at that element's location, excluding
  fg-coloured pixels. The progress bar, thumb and focus outline are
  measured from their own screenshot pixels (median colour) against
  pixels immediately beside them. Ratios use the WCAG 2.x
  relative-luminance formula, the same helper the token tests use.
- **Settling:** the deck stylesheet arrives after first paint (spec
  §11.4), so each screen is probed only after the title colour is
  stable across two reads 500 ms apart.
- **Live demo, served locally.** This sandbox's egress proxy blocks
  Chromium from reaching `samirdamle.github.io` directly
  (`ERR_TUNNEL_CONNECTION_FAILED`; `curl` works). So the live demo
  was fetched with `curl` — `demo/index.html`, the deck,
  `examples/walkdown-theme.css`, every `packages/*/dist/*.js`
  module, `demo/images/title-bg.svg`,
  `demo/images/cover(dark).svg`, `demo/videos/walkdown-sample.mp4`
  — and served over HTTP on 127.0.0.1. Verified byte-identical to
  the live site: the fetched deck and `index.html` diff clean
  against `main`, and the dist files are the exact bytes Pages
  serves (built from main `dddb061` by the deploy workflow).
  Google Fonts, picsum and YouTube are unreachable from this
  sandbox and fall back exactly as on any offline load; colours are
  theme tokens and do not depend on fonts.
- **Overflow hunting must settle on scrollHeight, not title
  colour.** A first scan flagged screen 18 ("A video, right here")
  as scrollable at 1440×900 from a mid-fit reading; settled, it is
  900 == 900. The overflow pass therefore polls `scrollHeight`
  until stable across two reads before judging a screen.
- **Playwright hides scrollbars** in headless Chromium by default
  (`--hide-scrollbars`); the overflow runs launch with that default
  arg removed, otherwise the thin scrollbar never paints and the
  thumb cannot be sampled.
- **Cover background, two catches.** The deck's
  `./images/title-bg.svg` is resolved relative to the *page*
  (`demo/`), not the deck file — the live file is at
  `demo/images/title-bg.svg`. A first mirror put the GitHub Pages
  404 page there (`curl -o` does not fail on 404), so the first
  cover run sampled the theme bg instead of the SVG; the real SVG
  (579 bytes, gradient `#EAF4F0` → `#F2F7F5` → `#CFE6DD`) was
  fetched and the cover re-measured. The numbers above are from
  the corrected run.

## Cover note

Under the two light themes the cover title sits on the pale SVG
gradient, not on a flat colour, so the sampled background depends on
where on the title it is taken: left strip `#ECF5F1`, right strip
`#DDEAE6`, whole-rect mode `#EDF5F2`. The claimed ratios (ocean
10.86, rose 9.54) used the single mid-tone `#EEF5F2`; the measured
ratios (10.84, 9.52) use the sampled mode `#EDF5F2`. The 0.02
difference is sampling position on a gradient, not a real gap. Under
terracotta the image is not painted at all (the #238 fix: a hero
screen's image background is not painted under a dark-scheme theme),
so the title sits on the theme bg and the measured ratio equals the
claimed one exactly.

## What this does not cover

- No pair fell below its bar, so no defect issue was filed and
  nothing in this PR changes any colour. The closest calls are the
  ones already known from the token values: rose section label 4.96
  (bar 4.5) and the terracotta thumb 3.39 (bar 3.0).
- The thumb is measured against the deck bg (its track is
  transparent). The token tests only claim thumb-on-bg ≥ 3; thumb
  on a panel would be 2.94 for terracotta — but the thumb never
  sits on a panel, it sits on the screen scrollbar over the bg.
