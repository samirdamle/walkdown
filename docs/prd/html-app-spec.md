# Walkdown HTML app — specification of the rendering technique

**Status:** specification of the technique as shipped on `develop` (verified against the repo 2026-12-07). This document specifies *how a Markdown file becomes a Walkdown presentation in the browser*. It does not redefine the deck format — that is `docs/spec.md`. It is the reference the Electron app plan, the mobile app plan, and the React component all build on.

**The technique in one line:** a static HTML page loads two pre-built JavaScript bundles and one custom element, `<walkdown-deck>`, which fetches a Markdown file, parses it with `@walkdown/core`, and renders it live inside a Shadow Root. There is no server, no framework, and no build-time rendering of the live deck.

## 1. Architecture

Three parts, with strict responsibilities:

| Part | Role | Must never do |
|---|---|---|
| `packages/core` (`@walkdown/core`) | Pure parsing: Markdown text → `Deck` model | Touch the DOM, fetch, or render |
| `packages/renderer` (`@walkdown/renderer`) | Browser behaviour: the `<walkdown-deck>` element, rendering, navigation, styling | Parse Markdown (it calls `parseDeck`) |
| `demo/index.html` + GitHub Pages | Static host page + static file hosting | Any server logic |

The deck format (screens, panels, Sections, reveal markers, video markers, themes) is defined by `docs/spec.md` and implemented by `packages/core`. This document assumes it.

## 2. Build

- **HR1.** `npm run build` bundles each package to ESM with esbuild: `packages/core/dist/index.js`, `packages/renderer/dist/index.js`. The bundles are gitignored; they are built in CI, never committed.
- **HR2.** `npm run noscript` regenerates the static no-JavaScript render of the demo deck inside `demo/index.html` (between `wd-static-begin` / `wd-static-end` markers). `noscript:check` fails the build if the payload is stale.
- **HR3.** The Pages workflow (`npm ci`, `npm run build`, `npm run noscript:check`) stages `demo/`, `examples/`, and the two `dist` bundles into `_site/` and deploys them to GitHub Pages. Merging to `main` deploys; merging to `develop` does not.

## 3. The demo page contract

`demo/index.html` is a plain static page. It contains exactly:

- **HR4.** Google Fonts links (Inter, `display=swap`). The renderer itself never fetches fonts.
- **HR5.** An import map: `"@walkdown/core"` → `../packages/core/dist/index.js`, `"@walkdown/renderer"` → `../packages/renderer/dist/index.js`.
- **HR6.** One element: `<walkdown-deck src="../examples/walkdown-itself.md" document-title>`. The `src` is a path to a Markdown file, served over HTTP.
- **HR7.** A module script that imports `@walkdown/renderer` (registering the custom element) and applies the demo-only `?theme=` preview override by setting the element's `theme` attribute before the deck loads.
- **HR8.** A `<noscript>` block holding the build-time static render (see §7). With JavaScript on it is inert text; with JavaScript off it renders instead of the empty element.
- **HR9.** The page's own CSS is minimal and page-scoped: `walkdown-deck { display: block; height: 100dvh; }` and `walkdown-deck:not(:defined) { display: none; }` so an un-upgraded element is an empty box, never a flash of unstyled content.

## 4. The `<walkdown-deck>` element API

Verified against `packages/renderer/src/element.ts` (2,487 lines) and `src/index.ts`.

**Attributes** (all observed): `src`, `markdown`, `theme`, `document-title`.

**Properties:**

- `deck: Deck | null` — get/set; the setter calls `loadDeck`.
- `markdown: string` — get/set; the setter calls `loadDeck(parseDeck(text))`. Setting the `markdown` *attribute* does the same (via `attributeChangedCallback`).
- `src: string | null` — get/set; setting it fetches the deck.
- `theme: Theme` — get; the `theme` *attribute* overrides the deck's frontmatter theme, falling back to `light` on an unknown value.
- `documentTitle: boolean` — get/set; when on, the tab title follows the current screen.
- `state: WalkState` — get; `{ screenIndex, stepIndex, zoom }`.
- `screens`, `stepsTotal`, `blank`, `pendingJump` — read-only getters.

**Methods:** `loadDeck(deck, deckUrl?)`, `jumpTo(screenIndex, direction?)`, `goToStart()`, `goToEnd()`, `setContainerSize(...)`, plus presenter methods (`openPresenter`, `joinPresenterChannel`, `applyRemoteState`) — the presenter view is parked; its methods remain but are not part of this technique's contract.

**Events:** the element dispatches **no generic navigation event**. The only `CustomEvent`s are presenter-related (`presenter-deck`, `presenter-state`). Consumers learn the current position from the `state` getter and from the URL hash (§6).

**Registration:** `import '@walkdown/renderer'` registers the element as a side effect; `defineWalkdownDeck()` (exported from the package index) registers it explicitly. Either path must be safe to run once per page.

## 5. Render pipeline

- **HR10.** Loading: `src` → `fetch` the Markdown text → `parseDeck(text)` → `loadDeck(deck, deckUrl)`. Alternatively the host sets `.markdown` or `.deck` directly — no fetch involved. This is the hook the Electron app, the mobile app, and the React component all use for live preview.
- **HR11.** Parsing is entirely the core's job. The parser computes the reveal sequence for every screen in full; the renderer never interprets reveal markers. Each panel carries pre-rendered, sanitized HTML blocks.
- **HR12.** Rendering is entirely the renderer's job. The element attaches a Shadow Root, injects `DEFAULT_CSS`, and renders the current screen as one `.wd-panel` div per panel (`render.ts`: `panelHtml` / `panelsHtml`). Panels not yet revealed are `hidden` plus `aria-hidden="true"` and take no space.
- **HR13.** Font fit: body size is fitted once per screen from the total text of *all* its panels (binary search, 14px floor, 80px ceiling, line-height 1.55), so type size never changes mid-screen as panels reveal.
- **HR14.** Steps: a step is a `(screenIndex, stepIndex)` pair. Each step reveals the next panel(s) per the parser-computed sequence, with the effect and duration from the deck. Only the newly revealed panel animates, and only on a step — never on a jump.
- **HR15.** External stylesheets (frontmatter `stylesheets`) load through `loader.ts`: relative paths resolve against the deck's URL; remote URLs must be HTTPS; a stylesheet that cannot be fetched is skipped with a console warning — the deck still renders; loading never blocks first paint (the deck renders with the default theme first, fetched styles apply as they arrive).

## 6. Navigation model

- **HR16.** The URL hash `#/N/M` *is* the state: screen N, step M. Arrow keys, clicks, wheel, and taps update the hash; a `hashchange` listener re-renders. Deep links and the browser back button work because the state lives in the URL.
- **HR17.** Inputs: keyboard (arrows, `/`, `O`, `B`, `P`, `?`, Home/End, digits), click/tap (left/right zones, pill, menu, grid tiles), wheel, and hash changes. Overlays (nav menu, overview grid, help) own the keys while open; while blanked, keys only un-blank.
- **HR18.** The pill shows the screen count (`N / M screens`); the thin progress bar counts steps. The accessible description is "Screen N of M. Activate to jump to a screen."
- **HR19.** The nav menu and overview grid are real `<a href="#/N/1">` anchors — navigation is native anchor activation plus the hash router. There is no focusout-based close and no click handler on menu items or grid tiles. (This is the restart that fixed the iOS Safari bug; see the record in `~/workspace/walkdown-pill-menu-bug.md` — do not reintroduce custom close machinery.)

## 7. Styling

- **HR20.** All deck styling lives in the Shadow DOM (`DEFAULT_CSS` in `styles.ts`, a template literal — never put backticks in comments inside it). Deck styles cannot leak onto the host page; host-page styles cannot break the deck.
- **HR21.** Design tokens are the source of truth (`policies/design-tokens.json` → generated `packages/core/src/tokens.generated.ts` via `npm run tokens`; `tokens:check` fails on drift). Token JSON, the generated file, `docs/design-policies.md` §8, and `policies/README.md` stay in sync in the same PR.
- **HR22.** Themes (`light`, `dark`, `ocean`, `rose`, `terracotta`) are token sets. The element's `theme` attribute wins over frontmatter `theme:`; theme preview is demo-only via `?theme=` — there is no theme-switcher UI in v0.1.
- **HR23.** A hero screen's image background is not painted under a dark-scheme theme (cover fix); colour backgrounds still paint; image backgrounds on non-hero screens still paint.

## 8. Progressive enhancement and failure modes

- **HR24.** With JavaScript off, the `<noscript>` static render shows the whole deck as a linear document (all screens, all panels, in order). It is generated at build time from the same deck; a stale payload fails the build.
- **HR25.** The deck must be served over HTTP. `fetch()` cannot load it from `file://` — locally, serve the folder over HTTP (e.g. `npx serve .`).
- **HR26.** A missing or unreachable deck file, a malformed deck, or a failed stylesheet must degrade, never blank the page silently: the deck renders with defaults where possible, and failures surface as console warnings.
- **HR27.** The live deck requires JavaScript and a network fetch for the `.md` and the fonts. Only the static render works without either.

## 9. Conformance

- **HR28.** Test counts on `develop` at last verification: core 461, renderer 454, end-to-end 26. The CI gate (typecheck, build, `tokens:check`, `noscript:check`, unit tests, then the Playwright interaction suite in real Chromium) runs on every PR and every push to `develop`.
- **HR29.** jsdom tests pin wiring, not interaction: they cannot reproduce real pointer/touch sequences or focus races. Real interaction behaviour is pinned by the Playwright suite and by Samir's eye on the live demo — his iPhone check is the final acceptance for touch behaviour.
- **HR30.** The demo deck (`examples/walkdown-itself.md`, 26 screens / 6 Sections / 85 panels / 85 steps at last count) is the reference deck: any change to the technique must keep it rendering correctly.

## Assumptions

- **HA1.** The host is a modern browser with Custom Elements, Shadow DOM, ES modules, and `fetch`. No polyfills are shipped.
- **HA2.** The deck is a single Markdown file reachable over HTTP(S). Multi-file decks and decks fetched from elsewhere are out of scope for this technique.
- **HA3.** Fonts come from Google Fonts at runtime in the web demo. Offline use (bundled fonts) is the apps' concern, not this technique's.
- **HA4.** One deck per page, one `<walkdown-deck>` per page. Multiple simultaneous decks on one page are untested and unsupported.
- **HA5.** The technique describes the web demo as shipped. The Electron app, mobile app, and React component reuse it; they do not change it except through the normal spec → issue → PR flow on this repo.

## Recommendations

- **HR31.** Any new host (Electron, mobile, React) should drive the deck through the `.markdown` property, not by re-implementing parsing or rendering. That single hook is the whole integration surface.
- **HR32.** Any new host that needs to know the current position should observe the hash (`hashchange`) and read `el.state` — do not ask the element for a navigation event that does not exist.
- **HR33.** Keep the demo page as the reference implementation. If the demo page and this spec disagree, the spec is wrong until proven otherwise by a failing test.
- **HR34.** Do not add framework dependencies to the technique. The renderer stays Vanilla TypeScript + Web Components; frameworks live in the wrappers (React, Electron, Capacitor), not in the core.

## Decisions recorded

- **HD1.** Runtime parsing in the browser (not build-time rendering of the live deck) — so editing the `.md` and reloading is the whole edit loop, and so every host gets live preview for free.
- **HD2.** Shadow DOM isolation — the deck is a component, not a page theme; it must survive any host page.
- **HD3.** The URL hash as the single source of navigation state — deep links, back button, and anchor-based menus/grids all fall out of one mechanism.
- **HD4.** Static hosting, no server — the demo is files on GitHub Pages; anything needing a server belongs in an app, not in the technique.

## References

- `docs/spec.md` — the deck format (normative for Markdown).
- `docs/product-brief.md` — the product.
- `docs/design-policies.md` — design policies, including the token system (§8).
- `policies/design-tokens.json` — the tokens.
- `docs/prd/electron-app.md`, `docs/prd/mobile-app.md`, `docs/prd/react-component.md` — the three hosts built on this technique.
