# Walkdown React component — plan

**Goal:** publish a React component, `<Walkdown>`, that renders a Walkdown presentation from a Markdown string passed as a `markdown` prop — and lets the user live-edit that presentation, with the preview updating as they type.

**Approach in one line:** a thin React wrapper around the `<walkdown-deck>` web component. React owns the Markdown string; the wrapper hands it to the element through its `.markdown` property; the element does all the parsing and rendering. No rendering logic is reimplemented in React.

**Verified foundation (checked against `develop`, 2026-12-07):** the packages are `@walkdown/core` and `@walkdown/renderer` (both 0.1.0, MIT). The element exposes a `markdown` property (`el.markdown = text` re-parses and re-renders), a `state` getter (`{ screenIndex, stepIndex, zoom }`), and an explicit registration function, `defineWalkdownDeck()`. It dispatches **no generic navigation event** — position is read from `el.state` and from the URL hash. The renderer is ESM; the repo builds with esbuild and tests with vitest.

## The API

```tsx
import { Walkdown, WalkdownEditor } from '@walkdown/react';

// Render a deck from a Markdown string.
<Walkdown markdown={text} theme="ocean" onNavigate={({ screenIndex, stepIndex }) => {}} />

// Render + live-edit: the editor calls onChange as you type,
// the parent updates the markdown prop, the preview follows.
<WalkdownEditor markdown={text} onChange={setText} theme="ocean" />
```

- **`<Walkdown>` (viewer):** controlled component. Props: `markdown: string` (required — the deck), `theme?: Theme`, `className?: string`, `onNavigate?: (pos: { screenIndex: number; stepIndex: number }) => void`, `onLoad?: () => void`. It renders nothing itself except the `<walkdown-deck>` element; navigation inside the deck (keys, clicks, hash) is the element's own behaviour.
- **`<WalkdownEditor>` (editor + preview):** split pane. Left: a CodeMirror 6 editor bound to the same `markdown` string (controlled, `value` + `onChange`). Right: `<Walkdown markdown={markdown}>`. Typing updates the parent's state, the prop changes, the preview re-renders — debounced ~300 ms, preserving the current screen/step.
- **Controlled by design:** the parent always owns the string. There is no internal deck state in the components, no second copy of the Markdown, and no save logic — saving is the host app's job.

## How the wrapper works

- **Mounting:** a `ref` to the `<walkdown-deck>` element. On mount, call `defineWalkdownDeck()` once (explicit registration, not a side-effect import — so the registration is visible and testable). A `useEffect` sets `el.markdown = markdown` whenever the prop changes. The property is set imperatively through the ref — never via JSX attributes — because React 18 does not set custom-element properties, and the ref path works identically on React 18 and 19.
- **Position reporting:** no navigation event exists, so the wrapper listens to `hashchange` on `window` and reads `el.state` (`{ screenIndex, stepIndex }`) to call `onNavigate`. The hash `#/N/M` is the source of truth, same as in the web demo.
- **Sizing:** the element fills its container (`height: 100dvh` in the demo); the component accepts `className` and an optional fixed height. `setContainerSize` exists on the element for embedded/measured layouts — Phase 3 if a host needs it.
- **SSR:** the component is client-only. It renders a placeholder until mounted (guard with a mounted flag / `useEffect`), and must be dynamically imported in SSR frameworks (Next.js App Router: `'use client'` + `next/dynamic` with `ssr: false`). Server rendering the element itself is meaningless — it is an empty box until the browser upgrades it.

## Package

- New package `packages/react` in the `samirdamle/walkdown` monorepo (same MIT licence, same `develop` → PR flow, same CI gate pattern).
- npm name **`@walkdown/react`** — consistent with `@walkdown/core` and `@walkdown/renderer`.
- ESM-only, TypeScript types included. Peer dependencies: `react ^18 || ^19` and `react-dom ^18 || ^19` (ref-based property setting keeps both working). Runtime dependencies: `@walkdown/core`, `@walkdown/renderer` (workspace links, pinned), and the CodeMirror 6 packages for the editor.
- **Side effects:** the package entry must not be tree-shaken away from its registration call — mark the entry as having side effects (or keep registration explicit inside the components, which is the recommended shape: `defineWalkdownDeck()` called from the component's mount effect).
- Versioning: changesets (repo convention). Publishing: manual from Samir's Mac (repo convention — CI publish is declined).
- The demo: a small example app in the package (`packages/react/example`) showing both components with the demo deck, so the README's examples are runnable, not just code blocks.

## Phases

### Phase 0 — Spike (1 short build)
Prove the wrapper in a real React app: mount `<Walkdown markdown={...}>`, confirm the deck renders, change the prop and confirm the preview follows, confirm `onNavigate` fires on arrow-key navigation, confirm StrictMode double-mount does not break registration. **Acceptance:** the demo deck renders in React and a prop change updates the preview.

### Phase 1 — Viewer, published
`<Walkdown>` + `onNavigate` + `theme` + `className` + types + README + example app + tests. Publish `@walkdown/react` 0.1.0. **Acceptance:** a fresh React app can `npm install @walkdown/react`, render a deck from a string prop, and navigate it.

### Phase 2 — Editor
`<WalkdownEditor>` with CodeMirror 6 (Walkdown language mode: frontmatter, reveal markers, video markers), debounced preview, screen/step preservation across edits, mobile toolbar parity with the mobile plan where it applies. Publish 0.2.0. **Acceptance:** typing in the editor updates the preview live without losing the current screen.

### Phase 3 — API depth
Controlled navigation (`screen` / `step` props + `onNavigate`, driving the element via `jumpTo`), `onLoad`, `setContainerSize` support for embedded layouts, docs + examples on the demo site. **Acceptance:** a host can drive the deck from React state (e.g. a "jump to slide 5" button) as well as read its position.

## Assumptions

- **RA1.** The component wraps `<walkdown-deck>` unchanged — no fork, no second renderer, no React reimplementation of parsing or rendering.
- **RA2.** The parent owns the Markdown string. The components are controlled; they hold no deck state and do no saving.
- **RA3.** The `markdown` prop drives the preview through the element's `.markdown` property, set imperatively via ref (verified — see above).
- **RA4.** Position is reported via `hashchange` + `el.state`, because the element dispatches no navigation event (verified — the only `CustomEvent`s are presenter-related).
- **RA5.** React 18 and 19 are both supported; ref-based property setting is what makes that possible.
- **RA6.** The component is client-only; SSR renders a placeholder.
- **RA7.** MIT licence, same repo, new `packages/react` package; same spec → issue → branch → PR flow.
- **RA8.** Deck features are exactly the web renderer's features. The package adds no deck features of its own in v1.
- **RA9.** Rough sizing is in builds, not dates: Phase 0 = 1 build, Phase 1 ≈ 4 builds, Phase 2 ≈ 4 builds, Phase 3 ≈ 3 builds. Sizing is rough until Phase 0 lands.

## Recommendations

- **RR1.** Wrap, don't reimplement. The entire integration surface is one property (`.markdown`), one getter (`.state`), and one function (`defineWalkdownDeck()`).
- **RR2.** Set the property through a ref in `useEffect`, on both React 18 and 19. Do not rely on JSX attributes or on React 19's custom-element support — the ref path is deterministic on both.
- **RR3.** Call `defineWalkdownDeck()` explicitly from the component (guarded so a double call is safe — verify idempotency in Phase 0; if it is not idempotent, guard with a module-level flag). Never rely on a side-effect import for registration.
- **RR4.** Controlled components only: `markdown` in, `onChange`/`onNavigate` out. No internal state, no uncontrolled mode in v1 — one way for the string to flow keeps live editing predictable.
- **RR5.** CodeMirror 6 for the editor (same editor as the Electron and mobile plans — one editor everywhere). A plain `<textarea>` is the fallback only if CodeMirror proves too heavy for the package, and that trade-off must be named, not silently taken.
- **RR6.** Publish the viewer first (Phase 1), the editor second (Phase 2). The viewer alone is independently useful — embed a deck in any React site — and it de-risks the package before the editor lands.
- **RR7.** Ship the example app in the package and keep the README's examples runnable against it. A component nobody can run in five minutes is a component nobody adopts.
- **RR8.** Testing: vitest + jsdom for the wrapper logic (prop syncing, mount/unmount, `onNavigate` wiring), the repo's Playwright suite for live interaction (reuse the existing interaction suite shape — a real browser, not jsdom, for taps and keys).
- **RR9.** Pin the workspace `@walkdown/*` dependencies. A version skew between the React package and the renderer is the most likely silent breakage — the CI gate must catch it.
- **RR10.** The same shared-web-UI idea as the Electron and mobile plans applies here: the apps' preview *is* this wrapper pattern. Keep the three hosts' preview code converging on this component, not drifting into three wrappers.

## Decisions needed from Samir

- **RD1.** Package name: `@walkdown/react` (consistent with `@walkdown/core` / `@walkdown/renderer`)? *Recommendation: yes — one scope for the family.*
- **RD2.** React support: 18 and 19, or 19-only? *Recommendation: 18 and 19 — the ref-based wrapper costs nothing extra and doubles the audience.*
- **RD3.** Publish the viewer first (Phase 1) or wait until the editor is ready (Phase 2)? *Recommendation: viewer first — independently useful, de-risks the package.*
- **RD4.** Should the package also ship a `useWalkdown` hook (position + navigation helpers) in v1, or keep the surface to the two components? *Recommendation: components only in v1; the hook is a Phase 3 addition once hosts ask for it.*
- **RD5.** Editor in the same package or a separate `@walkdown/react-editor`? *Recommendation: same package — one install for render + edit, matching the "renders and lets live edit" ask.*

## Risks

- **React 18 vs 19 custom-element handling.** Mitigation: the ref path (RR2) works on both; the Phase 0 spike proves it on both majors.
- **StrictMode double-mount.** React 18/19 StrictMode mounts effects twice in development. Mitigation: registration must be safe to call twice (RR3) and the `markdown` effect must be idempotent — Phase 0 proves both.
- **The missing navigation event.** Mitigation: `hashchange` + `el.state` (RA4) — but note the honest limit: if two decks ever shared one page, their hashes would collide. One deck per page (same assumption as the HTML technique, HA4) — do not build multi-deck support on this mechanism.
- **Live re-render losing the presenter's place.** Mitigation: the editor preserves screen/step across edits (same requirement as the Electron app, A13); if `loadDeck` resets, the wrapper restores the position after each re-render.
- **Version skew with the renderer.** Mitigation: pinned workspace deps + CI (RR9).
- **SSR foot-guns.** Mitigation: client-only with a placeholder (RA6); the README must show the dynamic-import pattern for Next.js, not just a bare import.

## Tester checklist (per phase)

- **Phase 0:** the demo deck renders in a React app; changing the prop updates the preview; arrow keys report the new position.
- **Phase 1:** a fresh React app installs the package, renders a deck from a string, and navigates it — on React 18 and on React 19.
- **Phase 2:** typing in the editor updates the preview live without losing the current screen; the editor works in StrictMode.
- **Phase 3:** a "jump to slide 5" button driven from React state works; the example app runs clean.

## Deliberately out of scope (v1)

WYSIWYG/block editing, deck storage or saving, multi-deck pages, server-side rendering of the deck itself, a `useWalkdown` hook, Vue/Svelte/Angular wrappers.
