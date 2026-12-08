# Walkdown Electron app — plan

**Goal:** a desktop app that renders and edits Walkdown presentations built using Markdown — open a `.md` deck, edit it, see it live, present it, export it.

**Approach in one line:** the app is a thin Electron shell around the code that already exists. `packages/core` parses the Markdown, `packages/renderer` renders it — the app adds an editor, file handling, present mode, and export. Nothing about rendering is rebuilt.

**Verified foundation (checked against `develop`, 2026-12-07):** `<walkdown-deck>` accepts a `markdown` property — `document.querySelector('#d').markdown = text` re-parses and re-renders the deck (`element.ts`: `markdown` setter → `loadDeck(parseDeck(text))`; `observedAttributes` includes `markdown`). The live-preview loop needs **no renderer changes**. The demo already proves the component renders a deck from a file. Phase 4 already built the two export primitives the app needs: a no-JS static render (`renderStatic`) and a print stylesheet.

## Architecture

```
apps/desktop (Electron)
├── main process (Node)      — windows, menus, dialogs, file I/O, export (printToPDF)
├── preload (contextBridge)  — the ONLY bridge: openFile, saveFile, exportHTML, exportPDF
└── renderer window (web)    — CodeMirror 6 editor  +  <walkdown-deck> live preview
        │                              │
        └─ @walkdown/core ─────────────┘
        └─ @walkdown/renderer ─────────┘   (workspace deps, same versions as the demo)
```

- **One source of truth:** the `.md` file. The app never stores a deck in any other format.
- **Editor ↔ preview:** editing the Markdown updates `deck.markdown` (debounced ~300 ms). The preview is the real component, not a screenshot — what you see is what presents.
- **Present mode:** the same component fullscreen, same keyboard nav as the web demo. No second renderer.
- **Security:** `contextIsolation` on, `sandbox` on, preload + `contextBridge` only, no `nodeIntegration`, strict CSP. The renderer window loads no remote content except a deck's own `https` assets (images, stylesheets), same rule as the web demo.

## Repo layout

- New package `apps/desktop` in the `samirdamle/walkdown` monorepo (same MIT licence, same `develop` → PR flow, same CI gate pattern).
- Depends on `@walkdown/core` and `@walkdown/renderer` via workspace links. The app pins the workspace versions — it never vendors a copy.
- `apps/desktop/` holds `src/main`, `src/preload`, `src/renderer` (editor + app chrome), `tests/`, and `electron-builder` config.

## Phases

### Phase 0 — Spike (1 short build)
Verify the component runs inside Electron at all: load the renderer bundle in a `BrowserWindow`, set `.markdown`, confirm render, keyboard nav, and themes all behave. De-risks the whole plan before the scaffold. **Acceptance:** the demo deck renders in the app window and a typed edit appears in the preview.

### Phase 1 — MVP
Scaffold (Electron + electron-vite, TypeScript, vitest, CI) · open / save / save-as `.md` via native dialogs · CodeMirror 6 editor with a Walkdown mode (frontmatter, reveal markers, video markers) · split-pane live preview · present mode (fullscreen, existing keyboard nav) · export single-file HTML (reuse `renderStatic`) and PDF (`printToPDF` + the Phase 4 print stylesheet) · native menus and shortcuts (open, save, present, export) · dirty indicator + confirm-on-close · macOS packaging (dmg + zip, arm64 + x64). **Acceptance:** open the demo deck, edit a line, see it live, present it, export HTML and PDF, close without losing work.

### Phase 2 — Editing power + reach
Screen/Section outline navigator (click to jump) · insert helpers (screen, reveal marker, video, image) · deck validation/lint from the core parser's errors (bad frontmatter, unknown theme, broken video URL) · recent-files menu · auto-save setting (off by default) · presenter window on a second display · Windows + Linux builds · auto-update via `electron-updater` + GitHub Releases. **Acceptance:** a tester can build a 10-screen deck from empty using only the helpers and the outline, and the app updates itself from a Release.

### Phase 3 — Polish
Template gallery (including the demo deck as "Open sample") · theme/title form for frontmatter · export options (PDF page size, HTML standalone vs linked) · Mac App Store decision · opt-in telemetry only if wanted. **Acceptance:** first launch is useful with zero files of the user's own.

## Assumptions

- **A1.** The app reuses `@walkdown/core` and `@walkdown/renderer` unchanged — no fork, no second renderer.
- **A2.** The `.md` file is the single source of truth; the app stores no deck in any other format.
- **A3.** Editing is Markdown-source-first; the preview is the WYSIWYG. No block-based/WYSIWYG editor in v1.
- **A4.** The renderer's `markdown` property drives live preview with no renderer changes (verified — see above).
- **A5.** First target is macOS (Apple Silicon + Intel) — Samir's machine. Windows/Linux follow in Phase 2.
- **A6.** Local files only in v1 — no accounts, no cloud sync, no collaboration.
- **A7.** MIT licence, same repo, new `apps/desktop` package; same spec → issue → branch → PR flow.
- **A8.** Distribution via GitHub Releases in v1, not the Mac App Store.
- **A9.** English-only UI in v1.
- **A10.** Deck features are exactly the web renderer's features (same parser, themes, limits). The app adds no deck features of its own in v1.
- **A11.** Samir has (or will get) an Apple Developer account for signing/notarization — or accepts unsigned distribution with the Gatekeeper warning in v1 (see D3).
- **A12.** The demo deck (`walkdown-itself.md`) ships as the built-in sample/template deck.
- **A13.** Re-rendering on edit must preserve the presenter's place (current screen/step) — a requirement on the app, to be verified against `loadDeck` behaviour in Phase 0.
- **A14.** Rough sizing is in builds, not dates: Phase 0 = 1 build, Phase 1 ≈ 6 builds, Phase 2 ≈ 5 builds, Phase 3 ≈ 4 builds. Sizing is rough until Phase 0 lands.

## Recommendations

- **R1.** Electron + `electron-vite` (Vite for main/preload/renderer, with HMR). It is the standard Electron toolchain. Alternative: the repo's esbuild — viable, but electron-vite is the maintained path for exactly this shape; do not hand-roll the three-process build.
- **R2.** CodeMirror 6 as the editor. Lightweight, MIT, embeddable, real Markdown support — it fits Walkdown's small-footprint ethos. (Monaco is the alternative: best-in-class, but far heavier; it would dwarf the renderer it edits.)
- **R3.** Split-pane editor + live preview using the real `<walkdown-deck>` component, debounced ~300 ms. Never render a screenshot or a second implementation for preview.
- **R4.** Present mode is the same component fullscreen in v1. A second-display presenter window waits for Phase 2.
- **R5.** All file I/O in the main process behind the preload bridge: open/save/save-as, recent files, dirty indicator, confirm-on-close, and a file watcher that prompts on external changes.
- **R6.** Export in v1 is HTML (single file, reuse `renderStatic`) and PDF (`printToPDF` + the Phase 4 print stylesheet). Both primitives already exist — the app is mostly wiring.
- **R7.** Phase 2 editing aids, in this order: outline navigator, insert helpers, validation/lint, recent files. Each is its own issue and PR.
- **R8.** Security as stated in Architecture (contextIsolation, sandbox, bridge-only, CSP). No exceptions for convenience.
- **R9.** Packaging with `electron-builder`: macOS dmg + zip (arm64 + x64) first; Windows nsis and Linux AppImage in Phase 2; auto-update in Phase 2.
- **R10.** Testing: vitest for app logic, Playwright Electron fixtures for end-to-end (the repo already runs Playwright), same CI gate shape as the web repo.
- **R11.** Versioning: changesets for the app package (repo convention) + GitHub Releases for binaries; the version is visible in the app's About panel.
- **R12.** App state (window size/position, recent files, last deck) in `userData` via `electron-store`. No telemetry in v1.
- **R13.** Native-feeling chrome: real menus, `Cmd/Ctrl+S` save, `Cmd/Ctrl+O` open, `Cmd/Ctrl+P` present, `Cmd/Ctrl+E` export. macOS conventions first.
- **R14.** Ship the demo deck as "Open sample" so first launch is useful with zero files of the user's own.
- **R15.** Why Electron, not Tauri (asked for Electron, but the trade-off matters): Electron guarantees the exact Chromium the renderer is tested against; Tauri uses the system webview, whose version varies per machine. Electron's cost is binary size (~150–200 MB per platform) — the shell's cost, not the deck's; the deck code stays tiny.

## Decisions needed from Samir

- **D1.** App name: "Walkdown" (one name everywhere) or "Walkdown Studio / Walkdown Desktop"? *Recommendation: Walkdown — one name; the app is Walkdown on the desktop.*
- **D2.** OS scope for v1: macOS only, or all three from day one? *Recommendation: macOS first, Windows/Linux in Phase 2 — one platform done right.*
- **D3.** Apple Developer account for signing/notarization ($99/year)? *Recommendation: yes before the first public release; unsigned dev builds are fine for testers (right-click → Open).*
- **D4.** Presenter window (second display) in v1 or Phase 2? *Recommendation: Phase 2 — fullscreen present in v1.*
- **D5.** Auto-update in v1 or Phase 2? *Recommendation: Phase 2 — manual download from Releases in v1.*
- **D6.** Auto-save on or off by default? *Recommendation: off in v1 — explicit save + dirty indicator; a setting in Phase 2.*
- **D7.** Frontmatter editing: raw text in v1, or a small form (theme picker, title) as well? *Recommendation: raw in v1; the form in Phase 2.*

## Risks

- **Electron binary size vs Walkdown's tiny ethos.** Mitigation: it is the shell's cost (R15); the deck code stays tiny, and the app never bundles a second renderer.
- **Code signing / notarization friction** on macOS (D3). Mitigation: sign from the first packaged build, not as an afterthought.
- **Live re-render losing the presenter's place** (A13). Mitigation: Phase 0 proves state preservation; if `loadDeck` resets, the app restores screen/step after each re-render.
- **The app drifting from the web renderer** as both evolve. Mitigation: workspace deps (A1), shared CI gate, and the app's e2e suite running the same deck the demo uses.

## Tester checklist (per phase)

- **Phase 0:** the demo deck renders in the app; typing in the editor updates the preview.
- **Phase 1:** open/save/present/export all work; an edit never loses the current screen; closing with unsaved changes asks first.
- **Phase 2:** the outline jumps to any screen; the helpers insert valid Markdown; a broken theme name is flagged, not silently ignored; the app updates itself.
- **Phase 3:** first launch with no files is useful; templates open and present.

## Deliberately out of scope (v1)

WYSIWYG/block editing, cloud sync, collaboration, accounts, an in-app deck store, Mac App Store listing, telemetry, non-English UI.
