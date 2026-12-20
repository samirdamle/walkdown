# Custom themes — classes, variables, and styling Walkdown decks

This guide is for deck authors who want their Walkdown presentations to look like *theirs*: a brand palette, a different voice, a highlighted panel, a dark section inside a light deck. It covers the built-in themes, the CSS variables you override to make a theme, every class the renderer assigns, how to add your own classes, the rules your CSS lives under, and the practices that keep a theme readable and robust.

Everything here is verified against the shipped renderer. The normative sources are `docs/spec.md` (§2.1 frontmatter, §2.8 inline CSS, §5 steps and reveal, §11 styling), `docs/design-policies.md`, and `policies/design-tokens.json`. The demo deck (`examples/walkdown-itself.md`) is a working example of nearly everything in this guide — read its trailing CSS block alongside it.

## 1. The model in one page

A deck's look comes from three layers, applied in order, most deck-specific last (spec §11.2):

1. **Renderer defaults** — the built-in theme you picked (`theme:` in frontmatter). Always present.
2. **External stylesheet(s)** — CSS files or URLs listed in frontmatter `stylesheets:`, in listed order.
3. **Inline CSS block** — the trailing fenced ` ```css ` block in the deck file itself. It wins over the external stylesheet on equal specificity.

Two ideas make the system work:

- **Variables first.** A theme is a set of CSS variables (`--wd-color-*`, `--wd-font-family-*`, `--wd-panel-border-width`). Set them on `.wd-deck` and the whole deck follows — no `!important`, no specificity fights. This is the stable surface; a custom theme is mostly twelve variable values.
- **Classes second.** The renderer assigns namespaced classes (`wd-panel`, `wd-screen`, …) to everything it draws. Your CSS can target them for anything variables don't cover. You can also put your own classes on the deck, sections, screens, panels, and columns — position determines scope (#416).

All deck CSS lives inside the deck's Shadow DOM. It cannot leak onto the host page, and host-page CSS cannot leak into the deck — except theme variables, which a page may deliberately set on an ancestor of the `<walkdown-deck>` element. Deck CSS is presentation only: it must not hide panels or change the step count, and the renderer guards that (see §7).

## 2. Getting started

### 2.1 Pick a built-in theme

Set `theme:` in the deck's frontmatter:

```markdown
---
title: My deck
theme: ocean
---
```

Five built-in themes ship: `light` (default), `dark`, `ocean`, `rose`, `terracotta` — values in §3. An unknown name is ignored and `light` applies; it is never an error. There is no theme-switcher UI: the theme is frontmatter-only (a host page may override it with the element's `theme` attribute). On the live demo you can preview a theme by adding `?theme=rose` to the URL.

### 2.2 Your first custom theme

Add a fenced ` ```css ` block as the **last block in the file**. That block is the deck's inline stylesheet: it is extracted, removed from the content, and applied inside the deck. Only one such block is recognised, and only in last position — a ` ```css ` block anywhere else renders as an ordinary code block.

Override the theme variables on `.wd-deck`:

````markdown
# My deck

- First point
- Second point

```css
.wd-deck {
  --wd-color-bg: #0B2545;
  --wd-color-panel: #13315C;
  --wd-color-ink: #F5F5F0;
  --wd-color-muted: #C9D6E8;
  --wd-color-border: #3D5A80;
  --wd-color-accent: #20B2AA;
  --wd-font-family-body: Georgia, 'Times New Roman', serif;
  --wd-font-family-title: Georgia, 'Times New Roman', serif;
}
```
````

That is a complete custom theme. Everything else — layout, type fitting, navigation, the chrome — follows the variables.

### 2.3 Share a theme across decks

Put the CSS in a file and list it in frontmatter `stylesheets:`. Relative paths resolve against the deck's URL; remote URLs must be `https`. Stylesheets load in listed order; the inline block still wins over them.

```markdown
---
title: My deck
stylesheets:
  - ./my-theme.css
  - https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;700&display=swap
---
```

A stylesheet that cannot be fetched (404, offline, blocked) is skipped with a console warning — the deck renders with the default theme plus whatever did load. Loading never blocks first paint. This is also how you load webfonts: list the font stylesheet, then name the family in `--wd-font-family-body` / `--wd-font-family-title`. If the font cannot load, your stack falls back and the deck still renders — always end a font stack with a system stack.

### 2.4 Style one screen, or one panel

Position determines scope: above the first delimiter = whole deck; above `****` = that section; above `***` = exactly that screen; inside a container = that container only; above a panel = it and following panels; inline = that panel only.

```
<!-- class: brand -->          above first delimiter → whole deck
**** Opening
# First screen
<!-- class: showcase -->       above **** → that section only
**** Results
<!-- class: hero -->           inside → this screen only
# Quarterly results
<!-- class: dimmed -->         above a panel → it + following panels
* Revenue up
* The number that matters <!-- class: highlight -->   inline → this panel only
```

Above = from here; inside = only here. Scope ends at the next container of the same or a higher level, so a section scope never leaks into the next section. You do not have to hold this in your head while editing: the Markdown preview (M) shows a scope chip on each screen and panel naming the active classes and where each scope opened — `scope — document: brand · section: showcase · screen: hero`. A class comment whose scope covers no container at all (above a delimiter at the end of the deck, say) is diagnosed on `Deck.diagnostics` (`style-scope-empty`) and applies nowhere.

```markdown
<!-- class: showcase -->
**** Results

# Quarterly results

<!-- class: dimmed -->

* Revenue up
* The number that matters <!-- class: highlight -->
```

```css
.wd-screen.showcase { background: #0B2545; color: #F5F5F0; }
.wd-panel.dimmed { opacity: 0.45; }
.wd-panel.highlight { opacity: 1; border-color: var(--wd-color-accent); }
```

Classes stack outer to inner. `panel-class:` was removed (#416) and is diagnosed; put `<!-- class: ... -->` above the first panel instead.

## 3. Theme variables

These twelve variables are the theming surface. Set them on `.wd-deck` for the whole deck, or on a screen or a panel for a local theme (the variables re-resolve per element, so a screen subtree follows its screen's values — the demo deck's showcase screen works this way).

| Variable | Controls |
| --- | --- |
| `--wd-color-bg` | Deck background (flat base colour) |
| `--wd-bg-image` | Deck background image, painted over the base colour — a radial gradient (very light centre, darker border) in ocean/rose/terracotta, `none` in light/dark. Set `none` for a flat background; overriding `--wd-color-bg` alone does not recolour the gradient |
| `--wd-color-panel` | Panel background |
| `--wd-color-ink` | Primary text |
| `--wd-color-muted` | Secondary text |
| `--wd-color-border` | Panel and chrome borders |
| `--wd-color-accent` | Links, highlights, the progress bar — the one accent |
| `--wd-color-thumb` | Scrollbar thumb |
| `--wd-font-family-body` | Body font stack |
| `--wd-font-family-title` | Title font stack |
| `--wd-font-family-code` | Code font stack |
| `--wd-panel-border-width` | Panel border thickness (`1px`, `2px` in rose) |

The built-in values (from `policies/design-tokens.json`, the single source of truth):

| Theme | Scheme | bg | panel | ink | muted | border | accent | thumb | Border |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| light | light | `#FAFAF7` | `#FFFFFF` | `#1B1B18` | `#5C5C57` | `#E5E5DF` | `#2E7D6B` | `#7A7A7A` | 1px |
| dark | dark | `#18181C` | `#202024` | `#F5F5F0` | `#A9A9A0` | `#2E2E33` | `#7FC8B8` | `#7A7A7A` | 1px |
| ocean | light | `#A9DCD8` | `#FBF8F0` | `#003B52` | `#2C5057` | `#8CCBC5` | `#005270` | `#5A5A5A` | 1px |
| rose | light | `#FCEEF1` | `#FFFFFF` | `#6E2440` | `#714A58` | `#A8576F` | `#9E294B` | `#7A7A7A` | 2px |
| terracotta | dark | `#4B200C` | `#5B2B15` | `#FFF3E0` | `#D8BFA6` | `#864527` | `#ECB185` | `#7A7A7A` | 1px |

Fonts: headings are Merriweather (`'Merriweather', Georgia, serif`) and body text Inter (`'Inter', system-ui, sans-serif`) in every theme. The library never fetches fonts — load them in your page/deck (the demo loads Merriweather 700/900 + Inter 400/500/700 from Google Fonts) or the Georgia/system-ui fallbacks apply. Code uses the monospace stack in every theme.

**The contrast contract.** Every built-in palette passes WCAG AA on the pairs that matter, and your theme must too: ink, muted, and accent at least **4.5:1** against both the background and the panel; the scrollbar thumb at least **3:1** (non-text). For reference, ink-on-background in the built-ins runs 8.0:1 (ocean) to 16.5:1 (light), accent 4.7:1 to 9.2:1. Check your palette before you ship it — a projector washes out contrast further.

**Colour scheme.** The renderer sets `color-scheme` on `.wd-deck` from the theme's scheme (`light`/`ocean`/`rose` → `light`; `dark`/`terracotta` → `dark`), so scrollbars and form controls inside the deck match. It follows the deck's explicit theme, never the system preference. If your custom theme is dark but built on a light built-in, the scheme still follows the built-in — start from the built-in whose scheme matches yours.

## 4. Class reference

Every class the renderer assigns, grouped. All are `wd-` prefixed; that prefix is reserved — name your own classes anything else. Two kinds matter: **hooks** carry no default styling and exist for your CSS; **state** classes are renderer-managed — you may style them, but the renderer adds and removes them, so never depend on them being present.

### Deck

| Class | On | Meaning |
| --- | --- | --- |
| `.wd-deck` | The deck container | Set theme variables here |
| `.wd-deck--controls-always` | Deck | `controls: always` in frontmatter |
| `.wd-deck--idle` | Deck (state) | Pointer idle; controls auto-hidden |
| `.wd-deck--nav-open` | Deck (state) | Nav menu open |
| `.wd-deck--overview-open` | Deck (state) | Overview grid open |
| `.wd-deck--help-open` | Deck (state) | Shortcut help open |
| `.wd-deck--empty` | Deck (state) | The deck has no screens |
| `.wd-empty` | Message | Shown for an empty deck |
| `.wd-end-note` | Note | End-of-deck note |
| `.wd-restart` | Button | "Start over" at the last step |

### Screen

| Class | On | Meaning |
| --- | --- | --- |
| `.wd-screen` | The current screen | Your `class:` and your Section's classes land here too |
| `.wd-screen--hero` | Screen (state) | Single-panel screen (a hero); title/panel box centred |
| `.wd-theme--light` / `--dark` / `--ocean` / `--rose` / `--terracotta` | Screen (author-applied) | Pin that built-in theme to the screen, whatever the central theme is (§5) |
| `.wd-screen-enter--forward` / `--backward` | Screen (state) | Screen enter animation, by direction |
| `.wd-section-label` | Label | The Section name on the screen |
| `.wd-title` | Heading | The screen title |
| `.wd-panels` | Container | The panels of the current screen |
| `.wd-panels--stack` | Container | Stack layout (panels pile) |

### Panels

| Class | On | Meaning |
| --- | --- | --- |
| `.wd-panel` | Each panel | Panel-run and inline `class:` land here too |
| `.wd-panel--text` / `--image` / `--code` / `--quote` / `--video` / `--table` | Panel | Panel kind. Hooks — mostly unstyled by default |
| `.wd-panel--current` | Panel (state) | The most recently revealed panel; exactly one at a time. **Hook — no default styling** |
| `.wd-panel--stack` | Panel | Panel in a stack layout |
| `.wd-panel--stack-dismissed` | Panel (state) | A stack card already dismissed |
| `.wd-enter--fade-in` / `--slide-in-forward` / `--slide-in-backward` / `--zoom-in` | Panel (state) | Enter effect on the newly revealed panel |
| `.wd-video` | Video | The video element wrapper |
| `.wd-table` | Table | The table wrapper: horizontal scroll container; the `table` inside keeps its natural width |

`.wd-panel--current` follows the step: on a step forward it is the newly revealed panel; on a jump, the last panel in the reveal sequence up to the target step; going backward, the last still-visible panel; on a new screen, the first panel; in a stack, the front card. Highlight it if you like:

```css
.wd-panel--current { outline: 2px solid var(--wd-color-accent); }
```

### Chrome (controls and progress)

| Class | On | Meaning |
| --- | --- | --- |
| `.wd-controls` | Bar | The bottom control bar |
| `.wd-controls-center` | Group | Centre group of the bar |
| `.wd-prev` / `.wd-next` | Buttons | Previous / next step |
| `.wd-auto-advance` | Button | Pause auto-advance (when running) |
| `.wd-progress` | Container | Progress area |
| `.wd-progress-bar` | Bar | Thin step-progress bar |
| `.wd-progress-text` | Button (the pill) | "N / M" plus up caret — opens the nav menu |
| `.wd-progress-count` | Part | The "N / M" count inside the pill |
| `.wd-progress-caret` | Part | The decorative up-caret SVG after the count |
| `.wd-scroll-cue` / `.wd-scroll-cue--visible` | Hint (state) | "Scroll" cue on an overflowing screen |
| `.wd-blank` / `.wd-blank--white` | Overlay (state) | Blank screen (B = black, W = white) |
| `.wd-jump` | Indicator | Jump-by-number entry |
| `.wd-visually-hidden` | Utility | Screen-reader-only text |

### Overlays

| Class | On | Meaning |
| --- | --- | --- |
| `.wd-nav-menu` | Menu | Section/screen jump menu (from the pill) |
| `.wd-nav-menu-item` | Item | One menu entry (a real anchor; All screens and View markdown are buttons) |
| `.wd-nav-menu-item--all-screens` | Item | The All screens (O) entry, opens the overview |
| `.wd-nav-menu-item--view-markdown` | Item | The View markdown (M) entry, enters Markdown mode |
| `.wd-nav-menu-item-shortcut` | Part | The muted shortcut suffix, e.g. (O), (Home), (End), (M) |
| `.wd-nav-menu-item--current` | Item (state) | The current screen's entry |
| `.wd-overview` / `.wd-overview-grid` | Overlay / grid | Overview of all screens (O) |
| `.wd-overview-tile` | Tile | One screen's tile (a real anchor) |
| `.wd-overview-tile--current` | Tile (state) | The current screen's tile |
| `.wd-overview-tile-number` / `-section` / `-title` | Parts | Tile number, Section, title |
| `.wd-help` | Overlay | Shortcut help (?) |
| `.wd-help-title` / `-list` / `-row` / `-key` / `-action` | Parts | Help heading, list, row, key, action |
| `.wd-markdown` | Region | Markdown mode surface (M) |
| `.wd-markdown-bar` / `.wd-markdown-exit` | Bar / button | Top bar and its Walkdown (M) exit button |
| `.wd-markdown-editor` | Textarea | The editable raw Markdown source |
| `.wd-deck--markdown-open` | Deck (state) | Markdown mode is open; presentation chrome hidden |

### Static (no-JS) render

With JavaScript off, the deck renders as a linear document with `wd-static-` classes: `.wd-static-deck`, `.wd-static-deck-title`, `.wd-static-section`, `.wd-static-section-title`, `.wd-static-screen`, `.wd-static-screen-title`, `.wd-static-panel`, `.wd-static-panel--<kind>`. These live outside the Shadow DOM, in the host page. There is no "current" panel in the static render and `.wd-panel--current` is never emitted there. Style them from the host page if you embed a deck and care about the no-JS view.

## 5. Your own classes, backgrounds, heroes

- **`class:`** position determines scope (#416): document/section/screen/panel-run/inline, stacking outer to inner.
- **Backgrounds:** a screen marker's `background:` paints a colour or an image behind the panels (`background: #0B2545`, `background: ./images/cover.svg`). Under a dark-scheme theme, a hero screen's *image* background is not painted (it would fight the light ink); colour backgrounds always paint, and image backgrounds on non-hero screens always paint.
- **Hero screens** are single-panel screens: they carry `.wd-screen--hero` automatically and centre the title/panel box. You do not opt in with a class — a one-panel screen *is* a hero. (The demo deck's `.hero` is an author class for its cover alignment, unrelated to the renderer's hero state.)
- **Per-screen themes, built-in:** put a theme class on the screen — `<!-- reveal: step; class: wd-theme--ocean -->` — and that screen keeps the ocean theme (colours, fonts, panel border width, `color-scheme`) whatever the deck's central theme is. All five exist: `wd-theme--light`, `wd-theme--dark`, `wd-theme--ocean`, `wd-theme--rose`, `wd-theme--terracotta`. Chrome outside the screen stays on the central theme. Your own CSS can still override a pinned screen with an equal-specificity rule (`.wd-screen.wd-theme--ocean { --wd-color-panel: …; }`) — deck CSS loads after the renderer defaults. If a screen carries several theme classes, the one latest in theme order (light, dark, ocean, rose, terracotta) wins. Font fitting follows the pinned theme too. The demo deck's Ocean/Rose/Terracotta screens are pinned this way.
- **Per-screen themes, custom:** set theme variables on your own screen class (`.wd-screen.showcase { --wd-color-panel: …; }`) and the screen subtree follows. The deck background lives on `.wd-deck`, not the screen, so a screen that wants its own background needs a direct `background:` rule as well — see the demo deck's showcase screen.
- **Dynamic styling (deck variables):** theme, stylesheet list, marker classes/backgrounds, and CSS values/selectors/fragments can all come from variables — `theme: "{{brand.theme}}"`, `class: {{brand.class}}`, `--wd-color-accent: {{brand.accent}}` in the trailing CSS block. Values are validated per context and the resulting CSS is sanitised exactly like authored CSS (§7); a variable-supplied stylesheet is sanitised too and cannot hide screens or panels. See [`docs/deck-variables.md`](deck-variables.md) and `examples/dynamic-deck.md`.

## 6. Beyond the theme: design tokens

The twelve theme variables sit inside a 44-token design system (`policies/design-tokens.json`). The other tokens govern type sizes, spacing, radii, layout limits, and stack behaviour. Some are CSS variables; others are values the layout engine computes with. Each token is **settled** (a decision; the structured form must match it) or **proposal** (a number that may change).

What this means for you:

- **Overridable:** the theme variables (§3) and the spacing/radius CSS variables (e.g. `--wd-space`, `--wd-gap-panel`, `--wd-pad-panel`, `--wd-radius-panel`) — set them in your stylesheet like any variable. Changing settled tokens changes the design; do it deliberately.
- **Measured, do not set:** layout variables the renderer computes every layout pass and writes inline on `.wd-deck` — the fitted body size (`--wd-font-body`), `--wd-reserve-bottom`, `--wd-cols`, `--wd-control-size`, animation duration, stack offsets. Your value would be overwritten on the next pass. Body type is fitted once per screen from the total text of all its panels (14px floor, 80px ceiling), so panels never change size mid-screen; zoom steps by ×1.1.
- **The type floor is a floor.** 14px is the smallest text the deck will render, by design. If your theme needs smaller text, the deck has too much text — cut words, not pixels.

## 7. The rules your CSS lives under

Deck CSS is presentation only, and the renderer enforces it statically before injecting your CSS (spec §11.2–§11.3). Dropped rules are logged with `console.warn`, so you can see what was removed. Sanitising never throws; unparseable CSS is ignored and the deck still renders.

**Dropped:**
- `@import` rules (use frontmatter `stylesheets:` to load outside CSS).
- Any declaration referencing an external `url(...)`. `data:` URLs are fine — they are self-contained.
- Hiding declarations on screen/panel selectors (including your own screen/panel classes): `display: none`, `visibility: hidden|collapse`, `opacity: 0`, zero width/height, `font-size: 0`. Your CSS may hide its own decorative elements; it may not hide a panel or a screen.
- `animation` / `animation-name` on screen/panel selectors (a keyframe end-state could hide the panel). `@keyframes` blocks themselves pass through, and you may animate anything that is not a screen or a panel.

**Everything else passes through untouched.**

Cascade notes:
- Inline block beats external stylesheet beats renderer defaults, on equal specificity. Theme variables set anywhere in your layers win over the theme without `!important` (the renderer's theme layer reads your value with the theme value as fallback).
- Scoping by the host's theme works: `:host(:not([theme="terracotta"])) .wd-deck { … }` applies except under terracotta.
- Your selectors only see inside the deck. `.wd-panel h2` works; `body`, `header`, or anything outside the deck does not exist for your CSS.

## 8. Best practices

- **Variables first, classes second.** A theme that is twelve variable values survives renderer updates; a theme built on overriding internal structure does not. Reach for classes only for what variables cannot express.
- **Keep the contrast contract** (§3): ink/muted/accent ≥ 4.5:1 on background *and* panel, thumb ≥ 3:1. Start from the built-in whose scheme matches yours.
- **One accent.** The system has a single accent colour by design. A second accent fights the progress bar, links, and highlights.
- **Reserve the `wd-` prefix.** It is the renderer's namespace. Your classes are yours; never name one `wd-*`.
- **Don't fight the layout engine.** Font fitting, columns, and the type floor are the product. Theme the surfaces; let the engine size the type.
- **Test at real sizes.** 360px (phone), 768px (tablet), 1440px (desktop/projector) — and on a real phone if you present from one. Fluid type means your theme is a range, not a screenshot.
- **Respect reduced motion.** The renderer honours `prefers-reduced-motion`; if your CSS animates anything, gate it the same way.
- **Keep themes self-contained.** External assets are a failure mode in a conference room. Prefer system font stacks or one font stylesheet with a system fallback; inline small images as `data:` URLs or ship them beside the deck.
- **Version the theme with the deck.** A theme in the deck file (inline block) travels with it; a shared external stylesheet should be versioned like code.
- **Check the console.** If a rule vanished, the sanitiser logged why (§7).

## 9. Recipes

**Highlight the current panel** (the class exists for exactly this):

```css
.wd-panel--current {
  outline: 2px solid var(--wd-color-accent);
  outline-offset: 2px;
}
```

**A dark section inside a light deck** — variables on the Section's class, plus a direct background:

```markdown
<!-- section: Demo; class: dark-section -->
```

```css
.wd-screen.dark-section {
  background: #14161A;
  color: #F5F5F0;
  --wd-color-panel: #1E2126;
  --wd-color-ink: #F5F5F0;
  --wd-color-muted: #A9B4C0;
  --wd-color-border: #2E333B;
  --wd-color-accent: #7FC8B8;
}
```

**A brand theme from a palette** — the whole theme is the variable block (§2.2); keep the contrast contract and you are done.

**A serif voice** (the demo deck's showcase does this per-screen; deck-wide is the same rule on `.wd-deck`):

```css
.wd-deck {
  --wd-font-family-body: Georgia, 'Times New Roman', serif;
  --wd-font-family-title: Georgia, 'Times New Roman', serif;
}
```

**Borderless panels:**

```css
.wd-deck { --wd-panel-border-width: 0px; }
```

## 10. Troubleshooting

- **My CSS did nothing.** The block must be the *last* block in the file and fenced with ` ```css `. Anywhere else it renders as a code block. Also check the console — the sanitiser may have dropped the rule (§7).
- **My theme name was ignored.** Unknown names fall back to `light` silently. The five names are `light`, `dark`, `ocean`, `rose`, `terracotta`.
- **My external stylesheet didn't load.** Remote URLs must be `https` (`http` is ignored); relative paths resolve against the deck's URL. Failure degrades with a console warning, never an error screen.
- **My font didn't change.** Name the family in `--wd-font-family-body`/`--wd-font-family-title` *and* load it via `stylesheets:`. The defaults are Merriweather headings / Inter body in every theme.
- **My variable didn't win.** Set it on `.wd-deck` (or the screen/panel for a local theme). You do not need `!important` against the theme layer. If you set a *layout* variable (`--wd-font-body`, …), the renderer overwrites it every layout pass (§6) — that is by design.
- **My panel disappeared.** It didn't — hiding declarations on panel selectors are dropped (§7). If a panel looks wrong, check the console for the dropped rule.

## 11. Internal names — don't rely on these

These exist in the shipped code but are not author surface and may change without notice: the style-layer ids (`#wd-theme`, `#wd-default`, `#wd-external`, `#wd-inline`), the private variable aliases (`--_wd-*` — use the public `--wd-*` names), keyframe names (`wd-fade-in`, `wd-zoom-in`, `wd-slide-in-*`, `wd-screen-in-*`), measured layout variables (§6), and `.wd-screen--measuring` (a layout-pass state).

## References

- `docs/spec.md` — §2.1 frontmatter, §2.8 inline CSS block, §5 steps and reveal (including `.wd-panel--current`), §11 styling.
- `docs/design-policies.md` — the design system behind the tokens.
- `policies/design-tokens.json` — the 43 tokens and the five palettes, the single source of truth.
- `examples/walkdown-itself.md` — the demo deck: frontmatter themes, external stylesheets, per-screen and per-panel classes, and a trailing CSS block, all working.
- `docs/deck-variables.md` — dynamic decks: variable-driven theme, classes, CSS, and stylesheets, plus resolved snapshot export.
- `examples/dynamic-deck.md` — the deck-variables example: dynamic theme/stylesheet/accent/class from declaration defaults.
