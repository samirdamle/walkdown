/**
 * The renderer default theme (spec §11.2, layer 1 — always
 * present). It consumes the CSS custom properties the layout
 * engine emits on `.wd-deck` (spec §7.2) plus the settled theme
 * tokens (`--wd-color-*`, `--wd-font-family-*` from
 * `policies/design-tokens.json` via `themeVars()`).
 *
 * Theme vars are NOT inline style (issue #75). The theme
 * defaults live in their own stylesheet layer — see
 * `themeVarsCss()` below: one private alias per theme var, each
 * reading the public var with the theme value as fallback,
 * defined on `.wd-deck` and every element inside it. The chrome
 * in this file reads the aliases, never the public vars, so a
 * deck stylesheet (or a page, on an ancestor of the host) can
 * set a theme var and win without `!important` — and the alias
 * re-resolves per element, so a rule on a screen or a panel
 * re-themes just that element. Layout vars (`--wd-font-body`,
 * `--wd-reserve-bottom`, …) are measured per pass and still go
 * inline on `.wd-deck`, where they belong.
 *
 * The style cascade is: theme layer → this stylesheet → external
 * stylesheet(s) → inline CSS block. Those later layers are
 * injected as separate `<style>` elements after this one, in
 * the deck's Shadow DOM, so they win on equal specificity
 * without this file needing `!important` anywhere.
 *
 * The host element fills its container; a deck can be embedded
 * in a page, a card, or an iframe and still adapt (§7.2).
 *
 * Three values in this stylesheet are generated from
 * `policies/design-tokens.json` (via `@walkdown/core`) rather
 * than hard-coded: the nav-menu cap (`--wd-nav-menu-max-height`,
 * a Proposal token), the space-unit floor used in the
 * bottom-reserve fallback (`--wd-space` min), and the shadow
 * blur (`--wd-shadow-blur`, §4.1, a Proposal token) — plus the stack
 * pile values (`--wd-stack-*`, all Proposal tokens, spec §4.2)
 * and the dismiss distance/rotation the pile CSS shares with
 * the WAAPI choreography in stack.ts. A third group is the
 * dark-screen rules below: the label and cue (dark muted + dark
 * background, settled tokens) and the dark-panel alias
 * redefinition (issue #111), which redefines the five colour
 * aliases the panel subtree reads, with the dark tokens as
 * fallbacks. Everything else here is hand-written chrome.
 */
import {
  COLORS,
  NAV_MENU_MAX_HEIGHT_CSS,
  SHADOW_BLUR_MAX_PX,
  SHADOW_BLUR_MIN_PX,
  SHADOW_BLUR_PX,
  SHADOW_BLUR_VW,
  SPACE_MIN_PX,
  STACK_OFFSET_PX,
  STACK_SCALE_STEP,
  STACK_SHADE_STEP,
  STACK_VISIBLE_BEHIND,
  THEMES,
  THEME_SCHEMES,
  themeClassName,
  themeVars,
} from '@walkdown/core/theme';
import type { Theme } from '@walkdown/core';
import { STACK_DISMISS_DISTANCE, STACK_DISMISS_ROTATE_DEG } from './stack.js';

/**
 * Theme defaults as a stylesheet layer (spec §11.2, layer 1),
 * generated from `themeVars()` — the theme's font stacks,
 * colours, and panel border width (issue #226: the font
 * stacks are per-theme — monospace in terracotta — and the
 * border width is 2px in rose). One private alias per theme
 * var, each reading the public var with the theme value as
 * fallback:
 *
 *   .wd-deck, .wd-deck * {
 *     --_wd-color-accent: var(--wd-color-accent, #2E7D6B);
 *     …
 *   }
 *
 * The alias is defined on `.wd-deck` and every element inside
 * it, so it re-resolves at each element from that element's own
 * public var: a deck stylesheet can set `--wd-color-accent` on
 * `.wd-deck`, on a screen, or on a panel, and the override wins
 * without `!important`; a page can set it on an ancestor of the
 * host and it inherits in. The public var is never seeded on
 * `:host` (guide `styling-web-components`: "leave the public
 * property unset on `:host` and rely on the fallback in each
 * `var()`; do not seed the public property on `:host`"). The
 * renderer replaces this layer's text when the theme changes
 * (element `_applyThemeVars`); it is never re-set on layout
 * passes. No alias fallback here is hand-written: every one
 * comes from `themeVars()`, so the token-generation drift test
 * still guards them. The layer's one other declaration,
 * `color-scheme` on `.wd-deck` (spec §11.2, issue #85), takes
 * the theme's scheme from THEME_SCHEMES — `light` or `dark`,
 * never the theme name itself (a theme name is not a CSS
 * value) — so the browser themes the UA surfaces inside the
 * deck (scrollbars, form controls, canvas) to match the theme
 * the deck chose. The layer is replaced on a theme change, so
 * the value tracks the theme; this is NOT automatic
 * `prefers-color-scheme` switching, which stays a deliberate
 * v0.1 non-goal.
 */
export function themeVarsCss(theme: Theme): string {
  const aliases = Object.entries(themeVars(theme))
    .map(([name, value]) => `  --_${name.slice(2)}: var(${name}, ${value});`)
    .join('\n');
  return `/* Theme defaults for "${theme}" — generated from themeVars(); the renderer replaces this layer on a theme change. */\n.wd-deck, .wd-deck * {\n${aliases}\n}\n.wd-deck {\n  color-scheme: ${THEME_SCHEMES[theme]};\n}`;
}

/**
 * Built-in per-screen theme classes (spec §11.3, issue #316):
 * one generated rule per theme, in THEMES order, setting the
 * full public theme-variable set on the screen element plus
 * direct background, color, font-family, and color-scheme.
 * The values come from themeVars() — the same map the central
 * theme layer is generated from — so a pinned screen cannot
 * drift from the theme it names. The public vars set on the
 * screen are inherited by its subtree, where the theme-layer
 * aliases re-resolve from them, so panels, title, label, and
 * links follow the pinned theme under every central theme;
 * chrome outside the screen keeps the central theme (the one
 * exception is the scroll cue, which sits on the deck
 * background synced to the screen, issue #159, so it takes
 * the pinned muted for legibility, like the .dark cue rule).
 * Deck CSS is injected after this stylesheet, so an author
 * rule of equal specificity (for example the same selector)
 * overrides a pinned screen deliberately. When a screen
 * carries several theme classes, the rule latest in THEMES
 * order wins — screenThemeFromClasses mirrors that order for
 * the font-fit.
 */
export function screenThemeCss(): string {
  return THEMES.map((theme) => {
    const vars = Object.entries(themeVars(theme))
      .map(([name, value]) => `  ${name}: ${value};`)
      .join('\n');
    const cls = themeClassName(theme);
    return [
      `.wd-screen.${cls} {`,
      '  background-color: var(--_wd-color-bg);',
      '  background-image: var(--_wd-bg-image);',
      '  color: var(--_wd-color-ink);',
      '  font-family: var(--_wd-font-family-body);',
      `  color-scheme: ${THEME_SCHEMES[theme]};`,
      vars,
      '}',
      `.wd-screen.${cls} .wd-section-label { color: var(--_wd-color-muted); }`,
      `.wd-screen.${cls} ~ .wd-controls .wd-scroll-cue { color: ${COLORS[theme].muted}; }`,
    ].join('\n');
  }).join('\n');
}

export const DEFAULT_CSS = `
:host {
  display: block;
  width: 100%;
  height: 100%;
  /* Collapse guard that never exceeds the container: a short
     landscape window or a small embedded card must not be
     forced taller than the space it was given. */
  min-height: min(240px, 100%);
  box-sizing: border-box;
}

/* The hidden attribute must still hide the host: :host sets
   display: block above, which would otherwise override it and
   leave a hidden deck visible, focusable and in the accessibility
   tree (issue #87, guide custom-elements). */
:host([hidden]) {
  display: none;
}

.wd-deck {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background-color: var(--_wd-color-bg);
  background-image: var(--_wd-bg-image);
  color: var(--_wd-color-ink);
  font-family: var(--_wd-font-family-body);
  font-size: var(--wd-font-body);
  line-height: var(--wd-line-height-body);
  box-sizing: border-box;
  /* Control-button size (§6.5): one source of truth, used by the
     buttons themselves and by the bottom reserve below.
     44px is the minimum touch target on phones, ~51px on a
     1440px desktop, capped at 56px. */
  --wd-control-size: clamp(44px, 3vw + 8px, 56px);
  /* Nav menu cap (§6.6, token --wd-nav-menu-max-height):
     half the viewport, at most 1125px (the image cap is
     1000px). Generated from the token (a Proposal — see
     NAV_MENU_MAX_HEIGHT_CSS); do not hard-code a new value
     here, change the token and re-run npm run tokens. */
  --wd-nav-menu-max-height: ${NAV_MENU_MAX_HEIGHT_CSS};
  /* Bottom reserve (§7.2): the ONE pre-paint fallback
     definition of --wd-reserve-bottom — the controls'
     height plus half-space clearance (C12), derived from the
     tokens instead of hardcoding a number: control size +
     top/bottom padding (2× space) + half-space clearance =
     control size + 2.5× space. At minimum (44px buttons,
     8px space) it is 64px; at 1440px it is 91.2px. The
     spacer, the nav menu and the end note read this var with
     no fallback of their own — this line is the fallback.
     computeLayout's measured value is set inline on
     .wd-deck on every layout pass and overrides it; before
     the first layout pass this default is what clears the
     controls. The TS side of the same formula is
     bottomReservePx (core reserve.ts), with the width-aware
     fallback controlsHeightFallbackPx. The space floor
     below is the generated --wd-space min. */
  --wd-reserve-bottom: calc(var(--wd-control-size) + var(--wd-space, ${SPACE_MIN_PX}px) * 2.5);
  /* Stack pile (§4.2, tokens --wd-stack-*): the peek offset, the
     per-level scale-down and shade, and how many cards peek
     behind the front one. Generated from the tokens (all
     Proposal — see the stack constants); do not hard-code new
     values here, change the tokens and re-run npm run tokens.
     The pile CSS below reads these vars; the WAAPI
     choreography (stack.ts) reads the same constants, and the
     dismiss distance/rotation below are the shared
     STACK_DISMISS_* constants, not a second copy. */
  --wd-stack-offset: ${STACK_OFFSET_PX}px;
  --wd-stack-scale-step: ${STACK_SCALE_STEP};
  --wd-stack-shade-step: ${STACK_SHADE_STEP};
  --wd-stack-visible-behind: ${STACK_VISIBLE_BEHIND};
}

.wd-deck *,
.wd-deck *::before,
.wd-deck *::after {
  box-sizing: border-box;
}

/* --- Screen: the scroll container (§7.4). The deck never page-scrolls. --- */
.wd-screen {
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  /* Vertical gestures scroll natively; horizontal ones reach JS (§6.4). */
  touch-action: pan-y;
  /* Overscroll (issue #88, F17): a horizontal edge swipe belongs to
     the deck, not the browser's back/forward gesture, so the x axis
     is none; a vertical scroll at the top or bottom must not chain
     to the page behind an embedded deck, so the y axis is contain
     (contain, not none, so the native overscroll visual inside the
     screen is kept). Partial on iOS Safari per the guide: edge
     swipes can still reach the browser there. */
  overscroll-behavior-x: none;
  overscroll-behavior-y: contain;
  /* No bottom padding: the bottom clearance lives in the
     ::after spacer below, not in padding. */
  padding: var(--wd-space-screen-y) var(--wd-space-screen-x) 0;
  /* Every screen paints the theme background itself (issue
     #397): the deck gradient alone read as flat on later
     screens, so the screen element carries the same flat base
     plus gradient image. Pinned theme classes and author
     screen classes override by specificity or layer order;
     an authored screen background paints inline over both. */
  background-color: var(--_wd-color-bg);
  background-image: var(--_wd-bg-image);
  display: flex;
  flex-direction: column;
  scrollbar-width: thin;
  /* Scrollbar thumb (issue #80, F9): its own token, not the
     border colour. The border was 1.21:1 on light / 1.31:1 on
     dark against the transparent track over the screen
     background — a nearly invisible thumb on desktop. The thumb
     token (#7A7A7A, both themes — a Proposal) is the maximin
     mid-grey: 4.10:1 on the light background, 4.12:1 on the
     dark background, so it clears 3:1 on every backdrop the
     thumb can sit on, including a dark screen in a light deck
     (whose background is the dark background). A color-mix off
     ink was rejected: ink 40% over transparent is 2.48:1 on light and
     1.01:1 on a dark screen — a regression from the border's
     14.0:1 there. The track stays transparent: with overlay
     scrollbars the track may remain transparent while the thumb
     shows, so the thumb must contrast against the screen
     background itself, not the track. */
  scrollbar-color: var(--_wd-color-thumb) transparent;
}
/* Focus ring for the screen region (issue #270): the same
   2px accent ring the controls get, so a keyboard user
   always sees where focus is — the region is the deck's
   delegating tab stop (§6.1) and focus lands here on every
   screen change (issue #79). The offset is -2px, inset: the
   screen fills the deck, so an outward ring would clip at
   the deck edge — the same reason the menu items and the
   help overlay use -2px. Accent is theme-aware, so the ring
   reads on every theme's background, including dark screens
   where the old 1px UA-default outline was near-invisible. */
.wd-screen:focus-visible {
  outline: 2px solid var(--_wd-color-accent);
  outline-offset: -2px;
}

/* Bottom clearance (§7.2, issue #38): a trailing in-flow
   spacer, NOT bottom padding on the screen. The controls
   overlay the bottom of the screen, so the last panel must be
   able to scroll up clear of them — and padding on a flex
   scroll container is not scrollable in Safari/WebKit (WebKit
   bug 318111: padding-end on a flexbox container does not add
   to its scrollable overflow), so the old padding-bottom let
   the last panel scroll only as far as the container's bottom
   edge — underneath the controls. A trailing flex item IS
   part of the scrollable overflow in every browser, so the
   last panel can always scroll clear. Same height as the old
   padding: the screen's vertical padding plus the reserve —
   the controls' height + clearance, measured by the renderer
   (--wd-reserve-bottom); before the first layout pass the
   fallback defined once on .wd-deck applies (control size +
   2.5× space, derived from the tokens — see the .wd-deck
   rule). At minimum (44px buttons, 8px space) it is 64px,
   as before; --wd-space falls back to 8px before layout runs. */
.wd-screen::after {
  content: '';
  display: block;
  flex: 0 0 auto;
  height: calc(var(--wd-space-screen-y) + var(--wd-reserve-bottom));
}

.wd-title {
  font-family: var(--_wd-font-family-title);
  font-size: var(--wd-font-title);
  line-height: var(--wd-line-height-title);
  font-weight: 700;
  /* Top-left: the title block starts at the left edge, never
     centred — a centred title is what used to make the whole
     screen jump when a panel was revealed. The hero keeps its
     centred title (see .wd-screen--hero below). */
  margin: 0 0 var(--wd-gap-title);
  width: 100%;
  text-wrap: balance;
}

.wd-section-label {
  font-size: var(--wd-font-small);
  line-height: 1.4;
  color: var(--_wd-color-muted);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  margin: 0 0 var(--wd-space);
  width: 100%;
}

/* --- Panels: the grid (§7.2). CSS does the distribution; JS only sets --wd-cols. --- */
/* Top-left, always: the grid starts at the top of the screen
   and the first column starts at the left edge. It used to be
   margin auto with align-content center, which centred the
   grid — so every newly revealed panel re-centred the ones
   already on screen, and the whole screen visibly jumped while
   reading. With align-content start a reveal only adds a
   panel; nothing already visible moves. */
.wd-panels {
  display: grid;
  grid-template-columns: repeat(var(--wd-cols, 1), minmax(0, 1fr));
  gap: var(--wd-gap-panel);
  width: 100%;
  margin: 0;
  align-content: start;
  flex: 0 0 auto;
}

/* --- Authored layout regions (§2.9, issue #379). The panels
   container becomes a vertical flow: full-width panels and
   region boxes in document order, panel gap between every
   block. A region is a grid whose tracks are the authored
   shares (inline --wd-region-cols, authored order); grid
   auto-placement follows direction, so in RTL the
   first-authored column is rightmost and its share travels
   with it (D13) — no pinned left/right placement anywhere.
   Each column is a flex stack of content-sized rows (D11).
   Stacked (layout pass verdict: a column under the 260px
   minimum, or portrait at most 1024px) the tracks collapse
   to one and columns read in document order. --- */
.wd-panels--authored {
  display: flex;
  flex-direction: column;
}
.wd-layout-region {
  display: grid;
  grid-template-columns: var(--wd-region-cols, minmax(0, 1fr));
  gap: var(--wd-gap-panel);
  width: 100%;
  align-items: start;
}
.wd-layout-region--stacked {
  grid-template-columns: minmax(0, 1fr);
}
.wd-layout-column {
  display: flex;
  flex-direction: column;
  gap: var(--wd-gap-panel);
  min-width: 0;
}

/* --- Stack pile (§4.2): panels as a card deck instead of a grid. --- */
/* The pile container is a flex column, not a grid: it grows
   (flex: 1 1 auto) to fill the screen's available height above
   the bottom nav bar — the deck occupies the whole space, not
   just its front card's content height — and the front card
   stretches to fill it. The cards behind are absolute over it,
   lifted by the peek offset so their top edges show. The top
   padding absorbs the peek — the pile never overflows the
   screen's scroll container, so the screen needs no overflow
   change (its overflow-x: hidden already clips a dismissing
   card at the screen edge). Dismiss direction is a data
   attribute on the container; the dismissed card's rest
   transform reads it. The pile never shrinks below its
   content (min-height: auto, the flex default): a pile taller
   than the screen keeps its content height and the screen
   scrolls, as before. Width is the base .wd-panels width:
   100% of the content width (issue #133) — already full. */
.wd-panels--stack {
  display: flex;
  flex-direction: column;
  position: relative;
  flex: 1 1 auto;
  padding-top: calc(var(--wd-stack-visible-behind) * var(--wd-stack-offset));
}
.wd-panel--stack {
  transform: translateY(calc(var(--wd-stack-level, 0) * var(--wd-stack-offset) * -1))
    scale(calc(1 - var(--wd-stack-level, 0) * var(--wd-stack-scale-step)));
  filter: brightness(calc(1 - var(--wd-stack-level, 0) * var(--wd-stack-shade-step)));
  transform-origin: top center;
  /* A stretched card is taller than its content: centre the
     content vertically, like the hero panel (§7.4) — otherwise
     the text sits at the top of a tall card and the bottom
     reads as empty space. Every level centres, so a promoted
     card's content does not jump when it reaches the front. */
  display: flex;
  flex-direction: column;
  justify-content: center;
}
/* The front card is in flow and stretches to fill the pile
   (flex: 1 1 auto); every other card is absolute over it,
   aligned with the front card's top edge — the transform lifts
   it by its level's peek — and stretched to the pile's bottom
   edge too, so every card in the pile is the front card's
   height and a promotion never changes the pile's height. */
.wd-panel--stack[data-stack-level="0"] {
  position: relative;
  flex: 1 1 auto;
}
.wd-panel--stack:not([data-stack-level="0"]) {
  position: absolute;
  top: calc(var(--wd-stack-visible-behind) * var(--wd-stack-offset));
  left: 0;
  right: 0;
  bottom: 0;
}
/* A dismissed card has flown away in the container's direction
   and faded out; it stays in the DOM (visibility hidden, never
   display none) so a step back can fly it back in. The doubled
   class beats the base pile transform on equal footing. */
.wd-panel--stack.wd-panel--stack-dismissed {
  transform: translate(var(--wd-stack-dismiss-x), var(--wd-stack-dismiss-y))
    rotate(var(--wd-stack-dismiss-rotate));
  opacity: 0;
}
.wd-panels--stack[data-stack-direction="left"] {
  --wd-stack-dismiss-x: -${STACK_DISMISS_DISTANCE};
  --wd-stack-dismiss-y: 0;
  --wd-stack-dismiss-rotate: -${STACK_DISMISS_ROTATE_DEG}deg;
}
.wd-panels--stack[data-stack-direction="right"] {
  --wd-stack-dismiss-x: ${STACK_DISMISS_DISTANCE};
  --wd-stack-dismiss-y: 0;
  --wd-stack-dismiss-rotate: ${STACK_DISMISS_ROTATE_DEG}deg;
}
.wd-panels--stack[data-stack-direction="up"] {
  --wd-stack-dismiss-x: 0;
  --wd-stack-dismiss-y: -${STACK_DISMISS_DISTANCE};
  --wd-stack-dismiss-rotate: -${STACK_DISMISS_ROTATE_DEG}deg;
}
.wd-panels--stack[data-stack-direction="down"] {
  --wd-stack-dismiss-x: 0;
  --wd-stack-dismiss-y: ${STACK_DISMISS_DISTANCE};
  --wd-stack-dismiss-rotate: ${STACK_DISMISS_ROTATE_DEG}deg;
}

.wd-panel {
  background: var(--_wd-color-panel);
  /* The border width is a per-theme token (--wd-panel-border-width, issue #226):
     1px everywhere, 2px in rose. The theme layer emits the alias, so a panel
     border is the theme's width — the other 1px hairlines (controls, progress
     pill, nav menu, overview items) are NOT this token and stay 1px. */
  border: var(--_wd-panel-border-width) solid var(--_wd-color-border);
  border-radius: var(--wd-radius-panel);
  padding: var(--wd-pad-panel);
  font-size: var(--wd-font-body);
  line-height: var(--wd-line-height-body);
  /* Shadow blur is a token (--wd-shadow-blur, §4.1 Proposal),
     so it scales with the screen like every other panel
     dimension; change the token, not this line. */
  box-shadow: 0 0 clamp(${SHADOW_BLUR_MIN_PX}px, ${SHADOW_BLUR_VW}vw + ${SHADOW_BLUR_PX}px, ${SHADOW_BLUR_MAX_PX}px) rgb(0 0 0 / 0.06);
  min-width: 0;
  overflow-wrap: break-word;
}

.wd-panel > :first-child { margin-top: 0; }
.wd-panel > :last-child { margin-bottom: 0; }
.wd-panel p { margin: 0 0 0.6em; }
.wd-panel ul, .wd-panel ol { margin: 0; padding-left: 1.25em; }
.wd-panel li { margin: 0.25em 0; }
.wd-panel li > ul, .wd-panel li > ol { margin-top: 0.25em; }
.wd-panel blockquote {
  margin: 0;
  padding-left: 0.75em;
  border-left: 3px solid var(--_wd-color-accent);
  color: var(--_wd-color-muted);
}
.wd-panel code {
  font-family: var(--_wd-font-family-code);
  font-size: var(--wd-font-code);
  background: color-mix(in srgb, var(--_wd-color-ink) 7%, transparent);
  border-radius: 0.25em;
  padding: 0.1em 0.3em;
}
.wd-panel pre {
  margin: 0;
  overflow: auto;
  font-size: var(--wd-font-code);
}
.wd-panel pre code {
  background: none;
  padding: 0;
  display: block;
  white-space: pre;
}
.wd-panel img {
  display: block;
  /* Panel images zoom (issue #360): the cursor says so, and
     manipulation keeps the browser double-tap zoom from
     claiming the double-tap that opens the lightbox. */
  cursor: zoom-in;
  touch-action: manipulation;
  max-width: 100%;
  max-height: var(--wd-image-max-height);
  width: auto;
  height: auto;
  object-fit: cover;
  border-radius: calc(var(--wd-radius-panel) / 2);
  margin: 0 auto;
}
/* A plain list (Approach F, design-policies 4.7): the author
   chose background text over a card by using a dash, plus, or
   ordered marker. No card chrome, no panel padding, body type
   at the fitted size, standard list indentation, full content
   width in document order. A horizontal rule between screen
   blocks is the same no-card treatment: a quiet divider. */
.wd-panel--plain, .wd-panel--hr {
  background: none;
  border: none;
  border-radius: 0;
  padding: 0;
  box-shadow: none;
  grid-column: 1 / -1;
}
.wd-panel hr {
  border: none;
  border-top: 1px solid var(--_wd-color-border);
  margin: 0;
}
/* A screen-level image renders directly on the screen (issue
   #361): no card chrome, the whole image visible and uncropped,
   spanning the full content width in document order. The author
   chose a card by putting an image in a bullet; at screen level
   the image is the statement. The height cap is taller than a
   panel image cap because the direct image is the content, not
   an illustration inside a card. */
.wd-panel--direct {
  background: none;
  border: none;
  border-radius: 0;
  padding: 0;
  box-shadow: none;
  grid-column: 1 / -1;
}
.wd-direct-image { margin: 0; }
.wd-panel--direct img {
  width: 100%;
  max-height: min(75vh, 1000px);
  object-fit: contain;
  border-radius: 0;
}
.wd-direct-image figcaption {
  margin-top: 0.5em;
  font-size: 0.875em;
  line-height: 1.4;
  color: var(--_wd-color-muted);
  text-align: center;
}
/* Tables (issues #338, #355): a table renders in a
   horizontally scrolling wrapper inside its panel. The table
   is the panel width: columns share the available width and
   cells wrap, so a table that can fit never clips a column
   (the old natural max-content width outgrew the hero-capped
   panel on desktop and cut the last column off). Horizontal
   scroll is only the fallback when the table's minimum
   content genuinely cannot fit the panel — then the wrapper
   scrolls and the panel's own scrollWidth stays its client
   width. The measurement pass shrinks type for an overflowing
   table only when shrinking makes it fit above the floor; a
   table that would still scroll at the floor keeps the
   fitted size. No vertical scroll inside the panel: a
   tall table scrolls the screen (§7.4). Horizontal drags
   scroll the table (element.ts moves scrollLeft by hand —
   the screen's pan-y touch-action leaves no native
   horizontal pan); vertical drags scroll the screen
   natively. */
.wd-table {
  overflow-x: auto;
  overflow-y: hidden;
  touch-action: pan-x pan-y;
  overscroll-behavior-x: contain;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
  scrollbar-color: var(--_wd-color-thumb) transparent;
  margin: 0 0 0.6em;
}
.wd-table table {
  border-collapse: collapse;
  width: 100%;
  font-size: 1em;
}
.wd-table caption {
  text-align: left;
  font-size: 0.875em;
  color: var(--_wd-color-muted);
  padding-bottom: 0.35em;
}
.wd-table th,
.wd-table td {
  border: 1px solid var(--_wd-color-border);
  padding: 0.35em 0.6em;
  text-align: left;
  overflow-wrap: break-word;
}
.wd-table thead th {
  font-weight: 700;
  border-bottom-width: 2px;
}
/* Video player (issue #163): 16:9 at full panel width, capped
   at the image max-height — the same cap the fit reserves, so
   the player never overflows the screen it was fitted for.
   When the cap binds, the box is wider than 16:9; the player
   letterboxes inside it (the iframe does it itself, the video
   via object-fit), so the picture is never stretched. The
   black background is the letterbox colour, and the box is
   rounded like an image. */
.wd-panel--video .wd-video {
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: var(--wd-image-max-height);
  margin: 0 auto;
  background: #000;
  border-radius: calc(var(--wd-radius-panel) / 2);
  overflow: hidden;
}
.wd-panel--video .wd-video iframe,
.wd-panel--video .wd-video video {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}
.wd-panel--video .wd-video video {
  object-fit: contain;
}
.wd-panel a { color: var(--_wd-color-accent); }
/* Focus ring for panel links (issue #270): the same 2px
   accent ring the controls get. Before this a focused link
   showed the UA-default 1px outline — near-invisible on a
   dark screen — even though :focus-visible matched. The
   offset is +2px, outward like the controls: a link sits
   inside a panel with room around it. Only the revealed
   panel's link is tabbable; this only changes which outline
   that tabbable link gets. */
.wd-panel a:focus-visible {
  outline: 2px solid var(--_wd-color-accent);
  outline-offset: 2px;
}
/* Panel headings have EXPLICIT sizes (issue #178) — never
   the browser's default. Before this, the rule set no
   font-size, so an h2 fell back to the UA default 1.5em and
   the fit (which only knew body-sized text) let its word
   clip: the hero's "Walkdown" rendered at 1.5 x 1.15 x body
   and overflowed its panel on a phone. The sizes below are
   the fit's HEADING_FONT_FACTORS in em, so the fit can
   reason about heading words instead of guessing them — a
   change to either side without the other fails the pin
   test in styles.test.ts. Headings also get text-wrap:
   balance (Modern Web Guidance, typography): a heading
   that wraps to two lines balances instead of stranding a
   single word on the last line. */
.wd-panel h1, .wd-panel h2, .wd-panel h3, .wd-panel h4, .wd-panel h5, .wd-panel h6 {
  font-family: var(--_wd-font-family-title);
  line-height: var(--wd-line-height-title);
  margin: 0 0 0.5em;
  text-wrap: balance;
}
.wd-panel h1 { font-size: 1.5em; }
.wd-panel h2 { font-size: 1.25em; }
.wd-panel h3 { font-size: 1.125em; }
.wd-panel h4 { font-size: 1em; }
.wd-panel h5 { font-size: 0.875em; }
.wd-panel h6 { font-size: 0.75em; }

/* Hidden panels take no space and are not focusable (§5). */
.wd-panel[hidden] { display: none; }

/* Measuring pass (§7.2): while the renderer measures the full
   screen's overflow, hidden panels take layout space but stay
   invisible. The class is added and removed synchronously, so
   nothing paints. */
.wd-screen--measuring .wd-panel[hidden] { display: block; visibility: hidden; }
/* Dismissed stack cards are translated far off the pile — an
   up/down dismissal would otherwise inflate the screen's
   scrollable overflow and shrink the measured font. During the
   measurement they take no space at all: the pile height is the
   front card's, which is what the pass measures. */
.wd-screen--measuring .wd-panel--stack-dismissed { display: none; }

/* --- Single-panel screens become a hero (§7.4). --- */
/* The hero is the one deliberate exception to top-left: its
   single panel is centred, and its title and section label
   are centred too. A hero has reveal all, so nothing is
   ever revealed into it — nothing can shift — and a centred
   title slide is the point of a hero. */
.wd-screen--hero .wd-title,
.wd-screen--hero .wd-section-label {
  text-align: center;
}
.wd-screen--hero .wd-panel {
  max-width: var(--wd-hero-max-width);
  min-height: var(--wd-hero-min-height);
  margin: auto;
  display: flex;
  flex-direction: column;
  justify-content: center;
  font-size: calc(var(--wd-font-body) * 1.15);
}
/* A hero panel holding a table spans the whole content width
   (issue #355): the 720px hero cap is a line-length ideal for
   prose, but a table's columns need the width the screen
   actually has — capped, the demo shortcuts table sat at
   roughly 40% of a desktop screen with its last column
   clipped. Width 100% also stops the auto margins sizing the
   panel to the table's fit-content, which overflowed the
   content width on a phone. The hero's centred title, larger
   type, and min-height stay. */
.wd-screen--hero .wd-panel:has(.wd-table) {
  max-width: none;
  width: 100%;
}
/* A lone plain list or rule is not a hero card: full width,
   body size, no hero min-height or padding. */
.wd-screen--hero .wd-panel--plain, .wd-screen--hero .wd-panel--hr {
  max-width: none;
  width: 100%;
  min-height: 0;
  padding: 0;
  font-size: var(--wd-font-body);
  text-align: start;
  display: block;
  margin: 0;
}
/* A hero direct image fills the content area under the title
   (issue #361): no 720px cap, no hero min-height pushing the
   caption away from the image. */
.wd-screen--hero .wd-panel--direct {
  max-width: none;
  width: 100%;
  min-height: 0;
}

/* --- Enter animations (§8): transform + opacity only.
   Travel is in em of the fitted body size, so a slide covers
   the same proportion of the screen on a phone and a desktop
   instead of feeling large on one and negligible on the other.
   Panels travel 2em, screens 1.5em (issue #168): at the 14px
   floor that is 28px / 21px, at the 80px ceiling 160px / 120px
   (184px on a hero panel, whose type is 1.15x body) — doubled
   from 1em / 0.75em, which read as a drift rather than a slide
   on dense screens. --- */
@keyframes wd-fade-in {
  from { opacity: 0; transform: translateY(0.5em); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes wd-slide-in-forward {
  from { opacity: 0; transform: translateX(2em); }
  to { opacity: 1; transform: translateX(0); }
}
@keyframes wd-slide-in-backward {
  from { opacity: 0; transform: translateX(-2em); }
  to { opacity: 1; transform: translateX(0); }
}
@keyframes wd-zoom-in {
  from { opacity: 0; transform: scale(0.92); }
  to { opacity: 1; transform: scale(1); }
}
@keyframes wd-screen-in-forward {
  from { opacity: 0; transform: translateX(1.5em); }
  to { opacity: 1; transform: translateX(0); }
}
@keyframes wd-screen-in-backward {
  from { opacity: 0; transform: translateX(-1.5em); }
  to { opacity: 1; transform: translateX(0); }
}

/* Enter animations (§7.5 rung 4, §8): opt in to motion. The animations
   only exist under no-preference, so under reduced motion there is no
   animation at all and steps still advance. The keyframes above are
   inert without an animation property. */
@media (prefers-reduced-motion: no-preference) {
  .wd-panel.wd-enter--fade-in { animation: wd-fade-in var(--wd-anim-duration, 300ms) ease-out; }
  .wd-panel.wd-enter--slide-in-forward { animation: wd-slide-in-forward var(--wd-anim-duration, 300ms) ease-out; }
  .wd-panel.wd-enter--slide-in-backward { animation: wd-slide-in-backward var(--wd-anim-duration, 300ms) ease-out; }
  .wd-panel.wd-enter--zoom-in { animation: wd-zoom-in var(--wd-anim-duration, 300ms) ease-out; }
  .wd-screen.wd-screen-enter--forward { animation: wd-screen-in-forward 200ms ease-out; }
  .wd-screen.wd-screen-enter--backward { animation: wd-screen-in-backward 200ms ease-out; }
}

/* Measuring at rest (issue #203): the measurement pass reads scrollWidth/scrollHeight while an enter animation may be at its from transform — a transformed panel extends the screen's scrollable overflow, so the pass would shrink the type for a transform, not for content. While wd-screen--measuring is on, enter animations are off and the pass measures the rest state. The class is added and removed synchronously, before any paint, so a pass in the same task as the render never shows the suppressed state; a pass in a later task (resize, webfont load) can replay an in-flight enter animation from its start — rare, and the animation still ends in its natural state, since no fill mode holds opacity 0. Mirrors the opt-in rule above: the enter animations only exist under no-preference, and this suppresses them during measurement regardless of preference. */
.wd-screen--measuring .wd-panel[class*="wd-enter"],
.wd-screen--measuring[class*="wd-screen-enter"] {
  animation: none;
}

/* --- Progress (§6.5): a thin bar, counted in steps not screens (§1.3). --- */
.wd-progress {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 3px;
  background: transparent;
  z-index: 3;
}
.wd-progress-bar {
  height: 100%;
  width: 0%;
  background: var(--_wd-color-accent);
  /* No transition by default: under reduced motion the bar jumps to
     its new width (§7.5 rung 4, §8). The transition opts in below. */
}
@media (prefers-reduced-motion: no-preference) {
  .wd-progress-bar { transition: width 200ms ease-out; }
}

/* --- Scroll cue (§7.4, issue #208): a reader must never wonder
   whether there is more. The cue sits in the controls band,
   immediately right of the screen-count pill: the text "Scroll"
   with a down chevron, at the pill's height. It used to be a
   full-width strip above the controls band (issue #64), where
   the centred pill covered the centred cue text at bottom: 0 —
   the strip, its fade gradient and the end-note lift are gone
   with it: there is no content below the cue once it lives in
   the controls band, and the Start over note sits above the
   band, so nothing overlaps. --- */
.wd-controls-center {
  /* The middle slot of the controls row (Prev / pill / Next):
     the pill is its only in-flow child, so the pill stays
     exactly centred; the cue hangs off the pill's right edge
     (absolute, below), out of the flex flow, so it cannot push
     the pill left. */
  position: relative;
  display: flex;
  align-items: center;
}
.wd-scroll-cue {
  position: absolute;
  left: calc(100% + var(--wd-space) * 0.5);
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  gap: calc(var(--wd-space) * 0.25);
  /* The same vertical box as the screen-count pill, so the cue's
     rendered height matches the pill's at every width and zoom:
     same font size and line-height, same vertical padding, same
     1px border — transparent, because the cue is bare text, not
     a second chip. The pill is the control; the cue is guidance. */
  font-size: var(--wd-font-small);
  line-height: 1;
  padding: calc(var(--wd-space) * 0.25) 0;
  border: 1px solid transparent;
  color: var(--_wd-color-muted);
  pointer-events: none;
  opacity: 0;
  transition: opacity 200ms ease-out;
}
.wd-scroll-cue--visible { opacity: 1; }
/* The arrow is an inline SVG, not a text glyph (issue #145):
   its geometry is exact — no font metrics to sit low — and it
   is sized to the text (1em), not to the fitted body size. The
   SVG is decorative (aria-hidden); the cue itself is
   aria-hidden guidance, as the strip was. */
.wd-scroll-cue svg {
  width: 1em;
  height: 1em;
  flex: none;
}

/* Dark screens re-theme the chrome (issue #74, F3): the section label sits
   on the screen background, and the scroll cue sits in the controls band
   on the deck background — which the #159 sync paints to match the screen
   — so both key off the .dark class the renderer already puts on the
   screen element (spec §11.3, PR #70). The cue reaches through the
   controls container, the screen's following sibling, rather
   than as the screen's own sibling (issue #208). The cue no longer
   fades — there is no strip, so there is no gradient to re-theme —
   but its text still needs the dark muted: bare light muted on the
   dark deck background is 2.63:1. No JS state, no _applyThemeVars
   change; navigation, jumps and deep links get it for free. The values are the settled dark theme tokens
   (COLORS.dark), not literals: the dark muted is 7.5:1 on the dark
   background (AAA) and 6.9:1 on the dark panel, where the light muted
   was 2.63:1 on dark. The light muted stays for the chrome that sits
   on light surfaces (the progress pill, the empty state) — and for
   panel blockquotes on light screens; on dark screens the blockquotes
   take the dark muted via the panel alias redefinition below (issue #111).
   A light screen in a dark-theme deck is not handled — no
   such deck exists; that case is still open (issue #75 did not take it on). */
.wd-screen.dark .wd-section-label,
.wd-screen.dark ~ .wd-controls .wd-scroll-cue {
  color: ${COLORS.dark.muted};
}

/* Dark screens re-theme the panels (issue #111): on a screen
   carrying the .dark class, the panels — and everything inside
   them — use the dark theme. The deck's theme is a light
   scheme, so the theme-layer aliases resolve light and the
   panel background stayed light while the text inherited the
   screen's dark ink (the deck's own .dark rule): near-white
   on white, unreadable — step 44 / 54, screen 12 "Make it
   move". F3 re-themed the label and cue with literals; the
   panels were missed.
   The fix redefines the private aliases under
   .wd-screen.dark .wd-panel, so the whole panel subtree goes
   dark in one move: the panel background and border, the
   blockquote muted, the code background (an ink mix) and the
   link accent all read the aliases, so they all follow. The
   redefinition keeps the var() form with the dark token as
   fallback, exactly like the theme layer: a deck stylesheet
   that sets a public theme var still wins inside dark panels,
   without !important. The panel's own text is the redefined
   ink alias, so the fix does not rely on the deck's .dark rule
   happening to set a color — on the sample deck the computed
   value is identical to the inherited one. The trade-off: a
   deck's screen-level text color no longer flows into panels
   on dark screens; a deck can still override per panel via the
   public --wd-color-ink var, or a matching-specificity rule in
   a later layer. The bottom controls are untouched (already
   readable: dark chevrons on light circles), and the screen
   background stays the deck's own .dark rule. */
.wd-screen.dark .wd-panel,
.wd-screen.dark .wd-panel * {
  --_wd-color-panel: var(--wd-color-panel, ${COLORS.dark.panel});
  --_wd-color-ink: var(--wd-color-ink, ${COLORS.dark.ink});
  --_wd-color-muted: var(--wd-color-muted, ${COLORS.dark.muted});
  --_wd-color-border: var(--wd-color-border, ${COLORS.dark.border});
  --_wd-color-accent: var(--wd-color-accent, ${COLORS.dark.accent});
}
/* The text color lives on the panel alone, not on the
   descendants: a color on the * selector would outrank the
   link and blockquote rules below (they read the accent and
   muted aliases) and flatten them to ink. Descendants inherit
   the panel's color unless they have their own rule. */
.wd-screen.dark .wd-panel {
  color: var(--_wd-color-ink);
}

/* --- Controls (§6.5): minimal — Previous / Next chevrons and a step count. --- */
.wd-controls {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--wd-space) var(--wd-space-screen-x);
  z-index: 3;
  pointer-events: none;
}
.wd-controls button {
  pointer-events: auto;
  /* visibility flips with no delay on the way back, so the
     buttons reappear the moment the idle class lifts and the
     opacity fades in; the idle rule below delays it on the way
     out, so the fade-out still plays before the buttons leave
     the tab order (§6.5, issue #77). */
  transition: opacity 300ms ease-out, visibility 0s;
  /* Double-tap must not zoom the page (issue #144): manipulation
     disables double-tap-to-zoom on the buttons while keeping
     pinch zoom and panning, so the viewport meta stays untouched
     (no user-scalable=no). */
  touch-action: manipulation;
  /* Flex-centred (issue #145): the button's content — the
     chevron SVG below — is centred by layout, not by the
     font's metrics, so it cannot sit low in the circle. */
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--_wd-font-family-body);
  width: var(--wd-control-size);
  height: var(--wd-control-size);
  border-radius: 50%;
  border: 1px solid var(--_wd-color-border);
  background: var(--_wd-color-panel);
  color: var(--_wd-color-ink);
  cursor: pointer;
}
/* The chevron is an inline SVG, not a text glyph (issue #145):
   its geometry is exact — no font metrics to sit low — and its
   size is a fraction of the button, not of the fitted body size
   (the old 1.25em glyph was 100px in a 44px button on the hero
   screen, and 17.5px at the 14px floor: 0.4x the button keeps
   the floor case's size and makes it constant). The SVG is
   decorative (aria-hidden); the button's aria-label names it. */
.wd-prev svg,
.wd-next svg {
  width: calc(var(--wd-control-size) * 0.4);
  height: calc(var(--wd-control-size) * 0.4);
  flex: none;
}
/* The auto-advance pause control (§6.8, issue #167): a round
   button like the chevrons, parked left of Next — absolutely
   positioned, so the three-slot controls row (Prev / progress
   / Next) keeps its space-between layout and the pill stays
   centred. Its icon is the same 0.4x fraction, and it inherits
   the base button's touch-action and flex centring. It exists
   only on decks that configure auto-advance — hidden
   otherwise, so the shipped demo never shows it. */
.wd-controls button.wd-auto-advance {
  position: absolute;
  right: calc(var(--wd-space-screen-x) + var(--wd-control-size) + var(--wd-space));
  top: 50%;
  transform: translateY(-50%);
}
.wd-auto-advance svg {
  width: calc(var(--wd-control-size) * 0.4);
  height: calc(var(--wd-control-size) * 0.4);
  flex: none;
}
/* The hidden attribute loses to the flex display above — the UA
   hidden rule is display:none, but the author display:flex
   on .wd-controls button outranks it — so hide it
   explicitly. Without this the pause button would show on
   every deck. */
.wd-controls button[hidden] { display: none; }
.wd-controls button:hover { border-color: var(--_wd-color-accent); }
.wd-controls button:disabled { opacity: 0.35; cursor: default; }
.wd-controls button:focus-visible {
  outline: 2px solid var(--_wd-color-accent);
  outline-offset: 2px;
}
.wd-progress-text {
  font-size: var(--wd-font-small);
  color: var(--_wd-color-muted);
  background: var(--_wd-color-panel);
  border: 1px solid var(--_wd-color-border);
  border-radius: 999px;
  padding: calc(var(--wd-space) * 0.25) var(--wd-space);
  pointer-events: auto;
}
/* The step count is a button (§6.6), not a chevron: undo the
   round-button sizing above — a pill that fits its text, at the
   small size (the chevron rule is more specific, so the size
   must be reset here too, not just in .wd-progress-text). */
.wd-controls button.wd-progress-text {
  width: auto;
  height: auto;
  border-radius: 999px;
  font-size: var(--wd-font-small);
  /* The pill keeps its own text metrics (issue #145): the
     base button rule no longer sets a line-height — the
     chevron is an SVG now — so the pill carries its own. */
  line-height: 1;
  cursor: pointer;
  /* Count and caret side by side (issue #332): the base button
     rule is already flex with align-items: center, so the
     caret centres on the count; this is the small gap. */
  gap: calc(var(--wd-space) * 0.25);
}
.wd-progress-text[aria-expanded="true"] { border-color: var(--_wd-color-accent); }
/* The up caret after the count (issue #332): an inline SVG
   chevron, sized to the pill text like the scroll cue arrow,
   in the pill colour. Decorative (aria-hidden in the markup);
   it says the pill opens a menu above it. Hidden on an empty
   deck, where there is no count to sit beside. */
.wd-progress-caret {
  width: 1em;
  height: 1em;
  flex: none;
}
.wd-progress-caret[hidden] { display: none; }

/* Visually-hidden utility (accessibility guide, §3; issue #82):
   hides content visually but keeps it in the accessibility tree
   — the step-count button's extra context lives here and is
   referenced by aria-describedby, so the button's accessible
   name stays exactly its visible text ("26 / 51", WCAG 2.5.3
   Label in Name). The :focus-within / :active exception is the
   guide's: it lets focusable content wrapped in this class
   become visible (a skip link, say). Never display: none or
   visibility: hidden here — either would drop the text from
   the accessibility tree and the description with it. */
.wd-visually-hidden:where(:not(:focus-within, :active)) {
  position: absolute !important;
  clip-path: inset(50%) !important;
  overflow: hidden !important;
  width: 1px !important;
  height: 1px !important;
  margin: -1px !important;
  padding: 0 !important;
  border: 0 !important;
  white-space: nowrap !important;
}

/* Controls auto-hide on idle (§6.5, issue #169): the chevrons
   and the pause control hide by default, shown on pointer
   activity, hidden again after the idle interval — on desktop
   and on touch. The screen-count pill does NOT hide (issue
   #201): it stays visible while idle — small, centred,
   showing position — and it is the reveal path: tapping it
   opens the section menu, which brings the full bar back.
   The hide is retargeted from the .wd-controls container
   onto the buttons because a child cannot override a parent's
   opacity: 0 (opacity multiplies down the tree): a
   visibility: visible on the pill would still have left it
   invisible. The container itself stays visible — a
   transparent strip with pointer-events: none, so that is
   harmless — and its height never changes, so the bottom
   reserve (§7.2) is unchanged.
   visibility: hidden — not opacity alone — so the hidden
   buttons leave the tab order while idle: a keyboard user can
   never land on an invisible control (issue #77). The
   visibility flips only after the 300ms fade, so the fade
   still plays. */
.wd-deck--idle .wd-controls button.wd-prev,
.wd-deck--idle .wd-controls button.wd-next,
.wd-deck--idle .wd-controls button.wd-auto-advance {
  opacity: 0;
  visibility: hidden;
  transition: opacity 300ms ease-out, visibility 0s 300ms;
}
/* controls: always keeps today's behaviour: on touch the bar
   never auto-hides — there is no hover to bring it back — so
   the coarse-pointer exemption survives, scoped to that mode
   by the deck class. Under auto there is no such rule: the
   idle timer runs on all pointers. */
@media (pointer: coarse) {
  .wd-deck--controls-always.wd-deck--idle .wd-controls button.wd-prev,
  .wd-deck--controls-always.wd-deck--idle .wd-controls button.wd-next,
  .wd-deck--controls-always.wd-deck--idle .wd-controls button.wd-auto-advance { opacity: 1; visibility: visible; }
}
/* While idle the mouse cursor hides too (§6.5): the same idle
   state, the same goal — a clean screen while presenting. Not
   while the menu is open: the menu is not idle (the timer
   never idles under it), and the guard below keeps the cursor
   over the menu even if the class combination ever occurs.
   The same holds for the overview grid (§6.10): the user is
   picking a screen, and the cursor must stay visible over
   the tiles — and for the shortcut help (§6.12): the user
   is reading the list, and the cursor must stay visible
   over it. A no-op on touch, which has no cursor. */
.wd-deck--idle:not(.wd-deck--nav-open):not(.wd-deck--overview-open):not(.wd-deck--help-open):not(.wd-deck--markdown-open) { cursor: none; }
/* While the menu is open the controls stay visible (§6.6): the
   menu is anchored to them, and hiding them would strand it —
   including focus returning to the indicator on close. */
.wd-deck--nav-open .wd-controls button.wd-prev,
.wd-deck--nav-open .wd-controls button.wd-next,
.wd-deck--nav-open .wd-controls button.wd-auto-advance { opacity: 1; visibility: visible; }

/* --- Navigation menu (§6.6): View markdown (M), All screens
   (O), First screen (Home), Sections, Last screen (End).
   Bottom-anchored above the controls band: the bottom edge sits
   one space unit above the top edge of the controls bar. The
   reserve is the controls' height plus half-space clearance
   (--wd-reserve-bottom, defined once on .wd-deck), so
   reserve + half-space = controls height + one full space.
   The height is capped (token above) and the menu scrolls
   within itself, so many Sections never push it past the
   screen. The width is in em of the fitted body size, so it
   scales with the type like the rest of the chrome. --- */
.wd-nav-menu {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  bottom: calc(var(--wd-reserve-bottom) + var(--wd-space, 8px) / 2);
  width: min(84vw, 24em);
  max-height: var(--wd-nav-menu-max-height, ${NAV_MENU_MAX_HEIGHT_CSS});
  overflow-y: auto;
  background: var(--_wd-color-panel);
  border: 1px solid var(--_wd-color-border);
  border-radius: var(--wd-radius-panel);
  box-shadow: 0 0 clamp(${SHADOW_BLUR_MIN_PX}px, ${SHADOW_BLUR_VW}vw + ${SHADOW_BLUR_PX}px, ${SHADOW_BLUR_MAX_PX}px) rgb(0 0 0 / 0.06);
  padding: calc(var(--wd-space) * 0.5);
  z-index: 4;
}
.wd-nav-menu[hidden] { display: none; }
/* Menu items are finger targets, not captions (§6.6): type at
   clamp(1rem, 1.2vw + 0.625rem, 1.25rem) — clearly above the
   14px small size — and at least 48px tall, a touch above the
   settled 44px touch floor (C8), with the same 56px cap as
   the controls. The type clamp is font-relative (rem) plus
   viewport-relative (vw), so it follows the user's root font
   size (§7.3); the min-height is a dimension, not type, so it
   stays px/vw. Padding comes from --wd-space.
   One shared style centres every item (issue #368): the first
   two items are buttons and the rest anchors, and as plain
   blocks they disagreed — a button centres its label in the
   min-height box while an anchor top-aligns it after the
   padding, so the visible gap after All screens shrank.
   Flex with align-items: center makes height, vertical
   padding and the gap between labels identical for both
   kinds; margin/appearance resets remove the remaining
   button defaults. The column gap keeps the muted shortcut
   spaced from the label now that they are flex items. */
.wd-nav-menu-item {
  display: flex;
  align-items: center;
  column-gap: 0.3em;
  width: 100%;
  min-height: clamp(48px, 3vw + 12px, 56px);
  margin: 0;
  appearance: none;
  text-align: left;
  font-family: var(--_wd-font-family-body);
  font-size: clamp(1rem, 1.2vw + 0.625rem, 1.25rem);
  line-height: 1.4;
  color: var(--_wd-color-ink);
  /* Items are anchors now (issue #287): no underline, no
     visited colour — they read as menu items, not links. */
  text-decoration: none;
  background: transparent;
  border: none;
  padding: calc(var(--wd-space) * 0.5) var(--wd-space);
  cursor: pointer;
  touch-action: manipulation;
}
/* Divider between the two actions (View markdown, All
   screens) and the screen links (issue #368): a 1px line in
   the border colour, inset to the label edge, with a quarter
   space unit above and below. Decorative — aria-hidden in
   the DOM, never focusable. */
.wd-nav-menu-divider {
  height: 1px;
  margin: calc(var(--wd-space) * 0.25) var(--wd-space);
  background: var(--_wd-color-border);
}
.wd-nav-menu-item:hover { background: color-mix(in srgb, var(--_wd-color-ink) 5%, transparent); }
.wd-nav-menu-item:focus-visible {
  outline: 2px solid var(--_wd-color-accent);
  outline-offset: -2px;
}
/* The muted shortcut suffix on All screens / First / Last /
   View markdown (issues #328, #329): part of the visible
   label, quieter than it. */
.wd-nav-menu-item-shortcut { opacity: 0.55; }
.wd-nav-menu-item--current {
  /* Background highlight only — no left border, no rounded
     corners. The tint mixes the theme accent with the panel
     colour, so it follows the theme: light #D5E5E1 (ink
     13.3:1 AAA), dark #334242 (ink 9.6:1 AAA).
     Font-weight stays bold. */
  background: color-mix(in srgb, var(--_wd-color-accent) 20%, var(--_wd-color-panel));
  font-weight: 700;
}

/* --- Blank screen (§6.9, issue #170): a plain full-screen layer
   over the whole deck — screen, panels, nav bar, menu, end
   note. z-index 5 sits above the menu (4) and the controls (3);
   the deck is position: relative with overflow hidden, so
   inset: 0 is exactly the deck box. No animation: blanking is
   instant, like PowerPoint and Keynote. The layer is
   aria-hidden (decorative) and carries no focus of its own. --- */
.wd-blank {
  position: absolute;
  inset: 0;
  z-index: 5;
  background: #000;
}
.wd-blank--white {
  background: #fff;
}
.wd-blank[hidden] { display: none; }

/* --- Overview grid (§6.10, issue #171): a bird's-eye grid of
   the deck's screens, one tile per screen, for jumping to a
   screen you can picture. A full-deck overlay — screen,
   panels, nav bar, menu, end note all sit under it. z-index 6
   sits above the blank (5), the menu (4) and the controls (3);
   the deck is position: relative with overflow hidden, so
   inset: 0 is exactly the deck box. The grid scrolls within
   itself (overscroll-behavior: contain keeps a scroll at the
   grid's edge from walking the page under it), so many screens
   never push it past the deck. Tiles are title tiles: screen
   number, title, Section — no live mini-renders (see
   overview.ts), so opening the grid is one DOM build. --- */
.wd-overview {
  position: absolute;
  inset: 0;
  z-index: 6;
  overflow-y: auto;
  overscroll-behavior: contain;
  background-color: var(--_wd-color-bg);
  background-image: var(--_wd-bg-image);
  padding: var(--wd-space-screen-y) var(--wd-space-screen-x);
}
.wd-overview[hidden] { display: none; }
.wd-overview-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: var(--wd-space);
}
/* Tiles are real links and finger targets, not captions:
   the title reads at clamp(1rem, 1.2vw + 0.625rem, 1.25rem)
   — the menu's item size — and a tile is at least 6rem tall,
   so a title reads at a glance. The number and Section are
   the small size, muted. The title is bold on the current
   screen's tile only. */
.wd-overview-tile {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: calc(var(--wd-space) * 0.25);
  min-height: 6rem;
  text-align: left;
  font-family: var(--_wd-font-family-body);
  color: var(--_wd-color-ink);
  /* Tiles are anchors now (issue #290): no underline, no
     visited colour — they read as tiles, not links. */
  text-decoration: none;
  background: var(--_wd-color-panel);
  border: 1px solid var(--_wd-color-border);
  border-radius: var(--wd-radius-panel);
  padding: var(--wd-space);
  cursor: pointer;
  touch-action: manipulation;
}
.wd-overview-tile:hover { border-color: var(--_wd-color-accent); }
.wd-overview-tile:focus-visible {
  outline: 2px solid var(--_wd-color-accent);
  outline-offset: 2px;
}
.wd-overview-tile-number {
  font-size: var(--wd-font-small);
  color: var(--_wd-color-muted);
}
.wd-overview-tile-title {
  font-size: clamp(1rem, 1.2vw + 0.625rem, 1.25rem);
  line-height: 1.4;
}
.wd-overview-tile-section {
  font-size: var(--wd-font-small);
  color: var(--_wd-color-muted);
}
.wd-overview-tile--current {
  /* Background highlight only — no left border. The tint
     mixes the theme accent with the panel colour, so it
     follows the theme: the menu's current-item treatment
     (§6.6). Font-weight stays bold, on the title only. */
  background: color-mix(in srgb, var(--_wd-color-accent) 20%, var(--_wd-color-panel));
}
.wd-overview-tile--current .wd-overview-tile-title { font-weight: 700; }

/* --- Shortcut help (§6.12, issue #173): a static list of
   every keyboard shortcut, in a centred column over the
   whole deck — the overview's full-deck overlay shape
   (position absolute, inset 0, overscroll-behavior
   contain), one z-index above it (7 over 6): the two never
   coexist (opening one closes the other), so the order is
   a belt under the precedence rule, not a visible stack.
   The list is a definition list: the key in a kbd, the
   action in plain text. Rows read at the menu's item size;
   the title reads one step larger, centred. The container
   is the focus target (tabindex -1 in the markup), so it
   carries the accent focus ring, like a tile. --- */
.wd-help {
  position: absolute;
  inset: 0;
  z-index: 7;
  overflow-y: auto;
  overscroll-behavior: contain;
  background-color: var(--_wd-color-bg);
  background-image: var(--_wd-bg-image);
  padding: var(--wd-space-screen-y) var(--wd-space-screen-x);
}
.wd-help[hidden] { display: none; }
.wd-help-title {
  font-family: var(--_wd-font-family-title);
  font-size: clamp(1.25rem, 2vw + 0.5rem, 1.75rem);
  line-height: 1.2;
  text-align: center;
  margin: 0 0 var(--wd-space);
}
.wd-help-list {
  max-width: 32em;
  margin: 0 auto;
}
.wd-help-row {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: var(--wd-space);
  align-items: baseline;
  padding: calc(var(--wd-space) * 0.5) 0;
  border-bottom: 1px solid var(--_wd-color-border);
}
.wd-help-row:last-child { border-bottom: none; }
.wd-help-key {
  font-family: var(--_wd-font-family-code);
  font-size: clamp(1rem, 1.2vw + 0.625rem, 1.25rem);
  line-height: 1.4;
}
.wd-help-key kbd {
  font: inherit;
  background: var(--_wd-color-panel);
  border: 1px solid var(--_wd-color-border);
  border-radius: calc(var(--wd-radius-panel) * 0.5);
  padding: 0 calc(var(--wd-space) * 0.5);
  white-space: nowrap;
}
.wd-help-action {
  margin: 0;
  font-size: clamp(1rem, 1.2vw + 0.625rem, 1.25rem);
  line-height: 1.4;
}
.wd-help:focus-visible {
  outline: 2px solid var(--_wd-color-accent);
  outline-offset: -2px;
}

/* --- Markdown mode (§6.13, issues #329, #344): the raw
   source as a reader-first editor, replacing the
   presentation. A full-deck surface like the overview and
   help, one z-index above the help (8 over 7): the surfaces
   never coexist (entry closes the menu; the other overlays
   cannot open over the editor), so the order is a belt
   under the precedence rule. The top bar carries View /
   Edit, Walkdown Code, Dark / Light, and the always-visible
   Walkdown exit button; below it, the read-only view or the
   editor fills the rest and scrolls within itself. While
   the mode is open the presentation chrome is
   visibility-hidden — not merely covered — so Tab never
   lands on a control behind the editor and no invisible
   focus ring can appear there.
   The mode is decoupled from the deck theme: its own
   neutral palette below (the light/dark theme tokens, so
   the values can never drift from the settled AAA pairs),
   the Walkdown body font for the editor and view lines,
   the title font for heading lines, monospace for fenced
   code lines. Padding is fluid (16px on a phone, 24px on a
   desktop) and the content column is capped at 900px and
   centred. --- */
.wd-markdown {
  --_wd-md-bg: ${COLORS.light.bg};
  --_wd-md-panel: ${COLORS.light.panel};
  --_wd-md-ink: ${COLORS.light.ink};
  --_wd-md-muted: ${COLORS.light.muted};
  --_wd-md-border: ${COLORS.light.border};
  --_wd-md-accent: ${COLORS.light.accent};
  position: absolute;
  inset: 0;
  z-index: 8;
  display: flex;
  flex-direction: column;
  align-items: center;
  background: var(--_wd-md-bg);
  color: var(--_wd-md-ink);
  color-scheme: light;
  padding: clamp(16px, 3vw, 24px);
  box-sizing: border-box;
}
.wd-markdown--dark {
  --_wd-md-bg: ${COLORS.dark.bg};
  --_wd-md-panel: ${COLORS.dark.panel};
  --_wd-md-ink: ${COLORS.dark.ink};
  --_wd-md-muted: ${COLORS.dark.muted};
  --_wd-md-border: ${COLORS.dark.border};
  --_wd-md-accent: ${COLORS.dark.accent};
  color-scheme: dark;
}
.wd-markdown[hidden] { display: none; }
.wd-markdown-inner {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  width: 100%;
  max-width: 900px;
}
.wd-markdown-bar {
  display: flex;
  flex-wrap: wrap;
  gap: calc(var(--wd-space) * 0.5);
  align-items: center;
  margin-bottom: var(--wd-space);
}
.wd-markdown-mode,
.wd-markdown-code,
.wd-markdown-scheme,
.wd-markdown-exit {
  font-family: var(--_wd-font-family-body);
  font-size: clamp(1rem, 1.2vw + 0.625rem, 1.25rem);
  line-height: 1.4;
  min-height: clamp(48px, 3vw + 12px, 56px);
  color: var(--_wd-md-ink);
  background: var(--_wd-md-panel);
  border: 1px solid var(--_wd-md-border);
  border-radius: 999px;
  padding: calc(var(--wd-space) * 0.5) var(--wd-space);
  cursor: pointer;
  touch-action: manipulation;
  white-space: nowrap;
}
.wd-markdown-mode:hover,
.wd-markdown-code:hover,
.wd-markdown-scheme:hover,
.wd-markdown-exit:hover { border-color: var(--_wd-md-accent); }
.wd-markdown-mode:focus-visible,
.wd-markdown-code:focus-visible,
.wd-markdown-scheme:focus-visible,
.wd-markdown-exit:focus-visible {
  outline: 2px solid var(--_wd-md-accent);
  outline-offset: 2px;
}
.wd-markdown-exit { margin-left: auto; }
/* Compact bar on narrow screens (§6.13, issue #347):
   the four buttons fit one row at 390px inside the
   16px side padding, and the bar never overflows down
   to 320px — wrap above is the backstop. The Code
   button's short label is swapped in by the mode's
   matchMedia listener in markdown.ts, so the button's
   text is always exactly one label. */
@media (max-width: 480px) {
  .wd-markdown-bar { gap: 6px; }
  .wd-markdown-mode,
  .wd-markdown-code,
  .wd-markdown-scheme,
  .wd-markdown-exit {
    font-size: 0.8125rem;
    /* 2.5rem is 40px at the default root — written as rem
       so the C7/C8 guard against fixed control heights
       never trips on this rule. */
    min-height: 2.5rem;
    padding: 10px 8px;
    border-radius: 20px;
  }
}
.wd-markdown-view,
.wd-markdown-editor {
  flex: 1;
  min-height: 0;
  width: 100%;
  box-sizing: border-box;
  font-family: var(--_wd-font-family-body);
  font-size: clamp(1rem, 1.2vw + 0.625rem, 1.25rem);
  line-height: 1.55;
  color: var(--_wd-md-ink);
  background: var(--_wd-md-panel);
  border: 1px solid var(--_wd-md-border);
  border-radius: var(--wd-radius-panel);
  padding: var(--wd-space);
  overscroll-behavior: contain;
}
.wd-markdown-view { overflow-y: auto; }
.wd-markdown-view[hidden],
.wd-markdown-editor[hidden] { display: none; }
.wd-markdown-editor { resize: none; }
.wd-markdown-view:focus-visible,
.wd-markdown-editor:focus-visible {
  outline: 2px solid var(--_wd-md-accent);
  outline-offset: -2px;
}
/* The preview is the core's static render (§7.5) in document
   flow: the section/screen/panel wrappers flatten away
   (display: contents), so there are no cards, no screen
   breaks, no reveal — just the deck's blocks in one column.
   Block styles mirror the panel rules, but on the mode's
   neutral aliases (--_wd-md-*), never the deck theme's
   --_wd-color-* tokens: the table/video rules below are
   unscoped or panel-scoped in the presentation, so the
   preview re-pins the ones that would otherwise read the
   deck palette. */
.wd-markdown-view .wd-static-deck,
.wd-markdown-view .wd-static-section,
.wd-markdown-view .wd-static-screen,
.wd-markdown-view .wd-static-layout-region,
.wd-markdown-view .wd-static-layout-column,
.wd-markdown-view .wd-static-panel { display: contents; }
.wd-markdown-view .wd-static-deck-title,
.wd-markdown-view h1,
.wd-markdown-view h2,
.wd-markdown-view h3,
.wd-markdown-view h4,
.wd-markdown-view h5,
.wd-markdown-view h6 {
  font-family: var(--_wd-font-family-title);
  line-height: var(--wd-line-height-title);
  margin: 0 0 0.5em;
  text-wrap: balance;
}
.wd-markdown-view .wd-static-deck-title,
.wd-markdown-view h1 { font-size: 1.5em; }
.wd-markdown-view .wd-static-screen-title,
.wd-markdown-view h2 { font-size: 1.25em; }
.wd-markdown-view h3 { font-size: 1.125em; }
.wd-markdown-view h4 { font-size: 1em; }
.wd-markdown-view h5 { font-size: 0.875em; }
.wd-markdown-view h6 { font-size: 0.75em; }
.wd-markdown-view .wd-static-section-title {
  font-size: 0.875em;
  font-weight: 700;
  color: var(--_wd-md-muted);
  margin: 0 0 0.5em;
}
/* Style-scope chips (#416 Q9): preview-only, subtle gutter
   label naming the active scope and where it opened. */
.wd-markdown-view .wd-scope-chip {
  font-family: var(--_wd-font-family-code);
  font-size: 0.75em;
  color: var(--_wd-md-muted);
  border-left: 3px solid var(--_wd-md-accent);
  padding-left: 0.6em;
  margin: 0.8em 0 0.4em;
}
.wd-markdown-view p { margin: 0 0 0.6em; }
.wd-markdown-view hr {
  border: none;
  border-top: 1px solid var(--_wd-md-border);
  margin: 0.6em 0;
}
.wd-markdown-view ul, .wd-markdown-view ol { margin: 0; padding-left: 1.25em; }
.wd-markdown-view li { margin: 0.25em 0; }
.wd-markdown-view li > ul, .wd-markdown-view li > ol { margin-top: 0.25em; }
.wd-markdown-view blockquote {
  margin: 0;
  padding-left: 0.75em;
  border-left: 3px solid var(--_wd-md-accent);
  color: var(--_wd-md-muted);
}
.wd-markdown-view code {
  font-family: var(--_wd-font-family-code);
  font-size: var(--wd-font-code);
  background: color-mix(in srgb, var(--_wd-md-ink) 7%, transparent);
  border-radius: 0.25em;
  padding: 0.1em 0.3em;
}
.wd-markdown-view pre {
  margin: 0;
  overflow: auto;
  font-size: var(--wd-font-code);
}
.wd-markdown-view pre code {
  background: none;
  padding: 0;
  display: block;
  white-space: pre;
}
.wd-markdown-view img {
  display: block;
  max-width: 100%;
  max-height: var(--wd-image-max-height);
  width: auto;
  height: auto;
  object-fit: cover;
  border-radius: calc(var(--wd-radius-panel) / 2);
  margin: 0 auto;
}
.wd-markdown-view a { color: var(--_wd-md-accent); }
.wd-markdown-view a:focus-visible {
  outline: 2px solid var(--_wd-md-accent);
  outline-offset: 2px;
}
.wd-markdown-view .wd-table caption { color: var(--_wd-md-muted); }
.wd-markdown-view .wd-table th,
.wd-markdown-view .wd-table td { border-color: var(--_wd-md-border); }
.wd-markdown-view .wd-table { scrollbar-color: var(--_wd-md-border) transparent; }
/* Table grid editor (§6.13, issue #417): a modal overlay
   over Markdown mode on the mode neutral palette. The grid
   scrolls horizontally inside its region; cells keep a
   minimum width so a wide table never shrinks below
   legibility, and the header row stays visible while the
   grid scrolls vertically. */
.wd-table-editor {
  position: absolute;
  inset: 0;
  z-index: 9;
  display: flex;
  flex-direction: column;
  gap: calc(var(--wd-space) * 0.75);
  padding: clamp(16px, 3vw, 24px);
  box-sizing: border-box;
  background: var(--_wd-md-bg);
  color: var(--_wd-md-ink);
  font-family: var(--_wd-font-family-body);
}
.wd-table-editor[hidden] { display: none; }
.wd-table-editor-title {
  font-family: var(--_wd-font-family-title);
  font-size: 1.25rem;
  font-weight: 700;
}
.wd-table-editor-toolbar,
.wd-table-editor-footer {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.wd-table-editor-footer { justify-content: flex-end; }
.wd-table-editor-btn {
  font-family: var(--_wd-font-family-body);
  font-size: 0.9375rem;
  line-height: 1.4;
  min-height: 2.75rem;
  color: var(--_wd-md-ink);
  background: var(--_wd-md-panel);
  border: 1px solid var(--_wd-md-border);
  border-radius: 999px;
  padding: 8px 14px;
  cursor: pointer;
  touch-action: manipulation;
  white-space: nowrap;
}
.wd-table-editor-btn:hover:not(:disabled) { border-color: var(--_wd-md-accent); }
.wd-table-editor-btn:disabled { opacity: 0.45; cursor: default; }
.wd-table-editor-btn:focus-visible {
  outline: 2px solid var(--_wd-md-accent);
  outline-offset: 2px;
}
.wd-table-editor-save {
  background: var(--_wd-md-accent);
  border-color: var(--_wd-md-accent);
  color: var(--_wd-md-bg);
  font-weight: 700;
}
.wd-table-editor-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--_wd-md-border);
  border-radius: var(--wd-radius-panel);
  background: var(--_wd-md-panel);
  scrollbar-color: var(--_wd-md-border) transparent;
}
.wd-table-editor-scroll:focus-visible {
  outline: 2px solid var(--_wd-md-accent);
  outline-offset: -2px;
}
.wd-table-editor-grid {
  border-collapse: separate;
  border-spacing: 0;
  min-width: 100%;
  width: max-content;
}
.wd-table-editor-grid th,
.wd-table-editor-grid td {
  border-bottom: 1px solid var(--_wd-md-border);
  border-right: 1px solid var(--_wd-md-border);
  padding: 0;
}
.wd-table-editor-grid thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--_wd-md-panel);
}
.wd-table-editor-grid input {
  box-sizing: border-box;
  width: 100%;
  min-width: 8rem;
  min-height: 2.75rem;
  padding: 8px 10px;
  border: 0;
  background: transparent;
  color: var(--_wd-md-ink);
  font-family: var(--_wd-font-family-body);
  font-size: 1rem;
}
.wd-table-editor-grid thead input { font-weight: 700; }
.wd-table-editor-grid input:focus-visible {
  outline: 2px solid var(--_wd-md-accent);
  outline-offset: -2px;
}
.wd-markdown-view .wd-static-panel--video .wd-video {
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: var(--wd-image-max-height);
  margin: 0 auto;
  background: #000;
  border-radius: calc(var(--wd-radius-panel) / 2);
  overflow: hidden;
}
.wd-markdown-view .wd-video iframe,
.wd-markdown-view .wd-video video {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}
.wd-markdown-view .wd-video video { object-fit: contain; }
.wd-deck--markdown-open .wd-screen,
.wd-deck--markdown-open .wd-controls,
.wd-deck--markdown-open .wd-progress,
.wd-deck--markdown-open .wd-nav-menu,
.wd-deck--markdown-open .wd-end-note,
.wd-deck--markdown-open .wd-jump,
.wd-deck--markdown-open .wd-scroll-cue {
  visibility: hidden;
}

/* --- End state (§6.2): a subtle indication, not a dead end.
   The note sits above the controls band, at the bottom
   reserve (--wd-reserve-bottom): controls height is the button
   size plus the controls' top and bottom padding (both
   --wd-space), and the clearance above them is half the space
   unit (C12). The fallback is the single definition on
   .wd-deck, so the note clears the band at every width even
   before the first layout pass. At 360px: 44 + 2.5×8 = 64px
   above controls 60px tall; at 1440px: 51.2 + 2.5×16 = 91.2px
   above controls 83.2px tall. --- */
.wd-end-note {
  position: absolute;
  left: 50%;
  bottom: var(--wd-reserve-bottom);
  transform: translateX(-50%);
  font-size: var(--wd-font-small);
  color: var(--_wd-color-muted);
  z-index: 3;
  pointer-events: none;
}
/* The Start over button reuses the controls' button styling, as a
   text pill rather than a round chevron — it carries the single
   pill border itself. The note is unstyled positioning only: it
   used to be a pill too (border + background + padding), which
   put a second border around the button. The note itself ignores
   pointer events, so the button re-enables them. */
.wd-end-note button {
  pointer-events: auto;
  font-family: var(--_wd-font-family-body);
  font-size: var(--wd-font-small);
  line-height: 1;
  color: var(--_wd-color-ink);
  background: var(--_wd-color-panel);
  border: 1px solid var(--_wd-color-border);
  border-radius: 999px;
  padding: calc(var(--wd-space) * 0.25) var(--wd-space);
  cursor: pointer;
  touch-action: manipulation;
}
.wd-end-note button:hover { border-color: var(--_wd-color-accent); }
.wd-end-note button:focus-visible {
  outline: 2px solid var(--_wd-color-accent);
  outline-offset: 2px;
}
.wd-end-note[hidden] { display: none; }

/* --- Jump by number (§6.11, issue #172): the pending number
   as a small pill of its own, bottom-centred above the
   controls band — the end note's anchoring (left 50%,
   bottom at the reserve, translateX(-50%)). It lives OUTSIDE
   .wd-controls on purpose: the bar hides by default (§6.5),
   so a pending number in the pill would be invisible exactly
   while the presenter is typing it — and revealing the bar on
   a digit would re-hide after the 2.5s idle interval while
   the number is still pending. The indicator stays until
   Enter, Escape, or a cancelling key. z-index 4 sits above
   the controls (3), below the blank (5) and the overview (6);
   it never coexists with the menu (opening it clears the
   pending number) or the blank (blanking clears it). The
   accent border marks it as live input, not a readout — the
   pill's text is muted, this one is ink. pointer-events:
   none, so a tap on it still navigates (the tap-to-navigate
   handler never sees it); it is not a control, so it is never
   a tab stop. role="status" in the markup is the polite live
   region for the typed digits. --- */
.wd-jump {
  position: absolute;
  left: 50%;
  bottom: var(--wd-reserve-bottom);
  transform: translateX(-50%);
  z-index: 4;
  pointer-events: none;
  white-space: nowrap;
  font-family: var(--_wd-font-family-body);
  font-size: var(--wd-font-small);
  line-height: 1;
  color: var(--_wd-color-ink);
  background: var(--_wd-color-panel);
  border: 1px solid var(--_wd-color-accent);
  border-radius: 999px;
  padding: calc(var(--wd-space) * 0.5) var(--wd-space);
}
.wd-jump[hidden] { display: none; }

/* --- Image zoom lightbox (issue #360): one overlay image
   under a native transform; the module owns the geometry.
   touch-action none hands every touch gesture to the module
   (pinch, pan, double-tap) instead of the browser. --- */
.wd-zoom {
  position: absolute;
  inset: 0;
  z-index: 9;
  overflow: hidden;
  background: rgb(0 0 0 / 0.92);
  touch-action: none;
  overscroll-behavior: contain;
  cursor: zoom-in;
}
.wd-zoom[hidden] { display: none; }
.wd-zoom:focus-visible { outline: none; }
.wd-zoom--zoomed { cursor: grab; }
.wd-zoom--grabbing { cursor: grabbing; }
.wd-zoom-img {
  position: absolute;
  left: 0;
  top: 0;
  transform-origin: 0 0;
  user-select: none;
  -webkit-user-drag: none;
  touch-action: none;
}
@media (prefers-reduced-motion: no-preference) {
  .wd-zoom-img--animate { transition: transform 250ms ease-out; }
}
.wd-zoom-controls {
  position: absolute;
  top: var(--wd-space-screen-y);
  right: var(--wd-space-screen-x);
  display: flex;
  gap: calc(var(--wd-space) * 0.5);
  z-index: 1;
}
.wd-zoom-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 1px solid rgb(255 255 255 / 0.35);
  background: rgb(0 0 0 / 0.55);
  color: #fff;
  cursor: pointer;
  touch-action: manipulation;
}
.wd-zoom-btn svg {
  width: 20px;
  height: 20px;
  flex: none;
}
.wd-zoom-btn:hover { border-color: #fff; }
.wd-zoom-btn:disabled { opacity: 0.35; cursor: default; }
.wd-zoom-btn:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 2px;
}
.wd-panel img.wd-zoomable:focus-visible {
  outline: 2px solid var(--_wd-color-accent);
  outline-offset: 2px;
}

/* --- Empty deck (§3.3): surfaced as a state, not a blank page. --- */
.wd-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  color: var(--_wd-color-muted);
  padding: var(--wd-space-screen-y) var(--wd-space-screen-x);
}
.wd-empty[hidden] { display: none; }

/* Empty deck: no progress bar, no controls — just the state. */
.wd-deck--empty .wd-progress,
.wd-deck--empty .wd-controls,
.wd-deck--empty .wd-nav-menu,
.wd-deck--empty .wd-overview,
.wd-deck--empty .wd-help,
.wd-deck--empty .wd-scroll-cue,
.wd-deck--empty .wd-end-note,
.wd-deck--empty .wd-jump,
.wd-deck--empty .wd-zoom {
  display: none;
}

/* Built-in per-screen theme classes (issue #316): generated
   by screenThemeCss() from themeVars(), in THEMES order. */
${screenThemeCss()}
`;
