# Walkdown mobile app — plan

**Goal:** a cross-platform mobile app (iOS + Android) that renders and edits Walkdown presentations built using Markdown — view a deck, present it from the phone or tablet, and edit it on the go.

**Approach in one line:** the app is the Walkdown web app in a native shell. The renderer runs unchanged inside the system WebView, the editor runs beside it, and native plugins provide files, sharing, and present mode. Nothing about rendering is rebuilt.

**Verified foundation (checked 2026-12-07):** Capacitor 9 is generally available (2026-11-30; Node 24 minimum, Xcode 27, iOS 16+, Android API 26+). Capacitor wraps any web app in a real iOS/Android project and exposes device capabilities through a typed plugin bridge — MIT licensed. The Walkdown renderer is a vanilla web component that already runs in browsers, so it runs in a WebView unchanged. The `<walkdown-deck>` `markdown` property drives live preview with no renderer changes (verified for the Electron plan).

**The primary use is presenting, not editing.** A phone in a meeting room is a presenter first: open a deck, present it fullscreen, swipe to advance. Editing is secondary and tablet-first. The plan is shaped around that order.

## Architecture

```
apps/mobile (Capacitor 9)
├── ios/ + android/          — real native projects, checked in, editable (Capacitor convention)
├── www/ (built)             — the shared web UI (see below), copied in by `cap sync`
└── native plugins           — Filesystem, Share, StatusBar, ScreenOrientation, App
        │
        └─ packages/app-ui ───── the ONE web UI: CodeMirror 6 editor + <walkdown-deck> preview
                │                    (shared with the Electron app — built once, used by both shells)
                ├─ @walkdown/core ─── parses the Markdown
                └─ @walkdown/renderer — renders it (unchanged, in the WebView)
```

- **Three shells, one UI, one renderer.** Web demo, Electron app, mobile app all render with the same component and edit with the same UI. The mobile app does not get its own editor or its own renderer.
- **One source of truth:** the `.md` file. The app never stores a deck in any other format.
- **Offline-first:** the app works fully offline. Fonts are bundled locally (no Google Fonts at runtime — a presenter must not depend on conference wifi), all assets are local.
- **Presenting:** fullscreen, swipe/tap to advance (the renderer's existing gestures), AirPlay / system mirroring on iOS and Cast/mirroring on Android — system-level, no SDK in v1.

## Repo layout

- New package `apps/mobile` in the `samirdamle/walkdown` monorepo (same MIT licence, same `develop` → PR flow, same CI gate pattern).
- Shared web UI in `packages/app-ui` (built once — in the Electron app's Phase 1 if that lands first; otherwise the mobile Phase 0 builds it).
- Depends on `@walkdown/core` and `@walkdown/renderer` via workspace links. The app pins the workspace versions — it never vendors a copy.

## Phases

### Phase 0 — Spike (1 short build)
Prove the renderer in a real WebView on real devices: load the component in WKWebView (iPhone) and Android WebView, confirm render, tap/swipe navigation, themes, and bundled fonts offline; confirm CodeMirror loads. **Acceptance:** the demo deck renders and navigates on Samir's iPhone and on an Android device, with the network off.

### Phase 1 — MVP
Scaffold (Capacitor 9, TypeScript, `ios/` + `android/` projects, CI) · view + present (fullscreen, orientation lock while presenting) · basic editing (CodeMirror + mobile toolbar: insert screen/marker/video, undo/redo) · open/save `.md` via the system pickers (iOS Files, Android Storage Access Framework) · share sheet in both directions (open a `.md` from another app; share a deck out) · bundled fonts + offline mode · TestFlight + Play internal builds. **Acceptance:** open a deck from Files, present it fullscreen on the phone with the network off, fix a typo, save it back.

### Phase 2 — Editing power + reach
Screen/Section outline navigator (tap to jump) · insert helpers + lint/validation from the core parser's errors · export HTML (single file, reuse `renderStatic`) and PDF via the share sheet · recent-files list · iCloud Drive / Google Drive through the system pickers (no custom cloud) · Android + iOS internal tracks kept green. **Acceptance:** a tester can build a 10-screen deck from empty on a tablet using only the helpers and the outline, and share it out as HTML.

### Phase 3 — Polish
Template gallery (including the demo deck as "Open sample") · Chromecast support · presenter-remote idea (phone controls a desktop/web deck — an idea, not a commitment) · VoiceOver/TalkBack pass on the app chrome · public App Store + Google Play listings. **Acceptance:** first launch with no files is useful; the store listing shows the real demo deck.

## Assumptions

- **MA1.** Capacitor 9 (GA 2026-11-30; Node 24 minimum, Xcode 27, iOS 16+, Android API 26+) — pin at scaffold. Note: the repo's web build uses Node 20; the mobile package's CI/dev environment needs Node 24+.
- **MA2.** The renderer runs unchanged in the system WebView — no fork, no second renderer.
- **MA3.** One shared web UI (`packages/app-ui`: editor + preview + present) used by the Electron app and the mobile app. Built once, in whichever app's Phase 1 lands first.
- **MA4.** The `.md` file is the single source of truth; local files only in v1.
- **MA5.** Offline-first: fully usable with the network off; fonts bundled locally.
- **MA6.** Lead devices are Samir's iPhone + iPad; Android is verified on a test device/emulator. iOS is the gate, same as the web.
- **MA7.** MIT licence, same repo, new `apps/mobile` package; same spec → issue → branch → PR flow.
- **MA8.** TestFlight + Play internal testing in v1; public store listings in Phase 3.
- **MA9.** Presenting is the primary use; editing is secondary and tablet-first.
- **MA10.** Deck features are exactly the web renderer's features. The app adds no deck features of its own in v1.
- **MA11.** Apple Developer account ($99/year) + Google Play account ($25 one-time) needed for store distribution (one Apple account covers the Electron app too).
- **MA12.** The demo deck (`walkdown-itself.md`) ships as the built-in sample deck.
- **MA13.** Re-rendering on edit must preserve the presenter's place (current screen/step) — same requirement as the Electron app.
- **MA14.** Rough sizing is in builds, not dates: Phase 0 = 1 build, Phase 1 ≈ 6 builds, Phase 2 ≈ 5 builds, Phase 3 ≈ 4 builds. Sizing is rough until Phase 0 lands.

## Recommendations

- **MR1.** Capacitor 9 — not React Native, not Flutter. The product *is* a web component: React Native would still need a WebView for the renderer (two WebViews + native chrome = more parts, no benefit), and Flutter would need the renderer reimplemented in Dart (rejected outright). Capacitor reuses everything.
- **MR2.** One shared web UI package (`packages/app-ui`) for desktop + mobile. Do not build a second editor or a second preview for mobile.
- **MR3.** CodeMirror 6 in the WebView (same editor as desktop) **plus a mobile toolbar** (insert screen/marker/video, undo/redo). Phone keyboards make Markdown punctuation painful; the toolbar is essential, not a nicety.
- **MR4.** Offline-first, enforced: bundle Inter + the monospace stack locally; no Google Fonts at runtime; every asset local. A presenter must not depend on venue wifi.
- **MR5.** Files via the system pickers (iOS Files, Android Storage Access Framework) + the share sheet in both directions; app-sandbox storage for the working copy; iCloud Drive / Google Drive through the pickers. No custom cloud in v1.
- **MR6.** Present via system mirroring (AirPlay on iOS, Cast/mirroring on Android) — free, no SDK in v1. Chromecast SDK waits for Phase 3.
- **MR7.** Lock orientation to landscape while presenting, with the portrait single-column layout as the fallback (the renderer already handles portrait).
- **MR8.** Export through the share sheet: HTML (single file, reuse `renderStatic`) and PDF, generated on-device.
- **MR9.** Touch-first UI throughout: targets ≥44 pt, safe-area insets handled in the shared UI (Capacitor 9 no longer injects the `--safe-area-inset-*` CSS variables by default — the UI must handle safe areas itself), no hover-dependent controls.
- **MR10.** Testing: vitest for logic, Maestro for mobile end-to-end (simpler than Appium for this shape), Samir's iPhone as the real-device gate. CI builds iOS on a macOS runner and Android on Linux.
- **MR11.** Versioning: changesets for the app package (repo convention) + TestFlight/Play tracks; the version is visible in the app's About panel.
- **MR12.** App state (recent files, last deck) in app storage (Capacitor Preferences). No telemetry in v1.
- **MR13.** Accessibility: a VoiceOver/TalkBack pass on the app chrome in Phase 3 (the web renderer's a11y work carries over; the chrome needs its own pass).
- **MR14.** App icon, splash screen, and store screenshots taken from the real demo deck — never mockups.

## Decisions needed from Samir

- **MD1.** iOS-first or both stores from day one? *Recommendation: both in Phase 1 — Capacitor makes the second platform cheap once iOS works — with iOS as the gate.*
- **MD2.** Phone editing: full editor on phones, or view/present-only on phones with editing on tablets? *Recommendation: full editor everywhere; the toolbar and outline make phones usable, and presenting stays first on phones.*
- **MD3.** Presenter remote (phone controls a desktop/web deck) — Phase 3 or never? *Recommendation: a Phase 3 idea, not a commitment.*
- **MD4.** Public store listing in Phase 2 or Phase 3? *Recommendation: internal tracks in Phase 1, public listing in Phase 3.*
- **MD5.** Apple Developer + Google Play accounts (same as the Electron plan's D3 — one Apple account covers both apps). *Recommendation: yes before the first public release; TestFlight/internal tracks first.*
- **MD6.** Should the mobile app include the demo deck as a sample? *Recommendation: yes, same as desktop.*

## Risks

- **WebView differences** (WKWebView vs Android WebView). Mitigation: the Phase 0 spike on real devices, plus the renderer's existing cross-browser tests.
- **App Store review.** Apple rejects apps that are "just a website". Mitigation: this is a real editor with native file handling, offline use, and present mode — a tool, not a website wrapper. The store screenshots and description must show the tool, not the demo page.
- **Safe areas, notches, foldables.** Capacitor 9 changed the safe-area default (MR9). Mitigation: handle insets in the shared UI and test on a notched iPhone and a foldable-class Android device in Phase 1.
- **Phone keyboards + Markdown editing.** Mitigation: the toolbar (MR3) — without it, editing on a phone is unusable.
- **Node 24 floor vs the repo's Node 20** (MA1). Mitigation: the mobile package's CI and dev setup use Node 24+ from the start; do not try to run Capacitor 9 on Node 20.
- **The app drifting from the web renderer** as both evolve. Mitigation: workspace deps (MA2), shared CI gate, and the app's e2e suite running the same deck the demo uses.

## Tester checklist (per phase)

- **Phase 0:** the demo deck renders and navigates on a real iPhone and a real Android device, with the network off.
- **Phase 1:** open from Files, present fullscreen offline, fix a typo, save it back; the share sheet opens a `.md` from another app.
- **Phase 2:** build a 10-screen deck from empty on a tablet using only helpers and the outline; share it out as HTML; a broken theme name is flagged.
- **Phase 3:** first launch with no files is useful; VoiceOver/TalkBack can open, present, and edit.

## Deliberately out of scope (v1)

WYSIWYG/block editing, cloud sync, collaboration, accounts, presenter remote, Chromecast, an in-app deck store, telemetry, non-English UI.
