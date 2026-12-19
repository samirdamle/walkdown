# Element decomposition (issue #407)

`packages/renderer/src/element.ts` grew to 3,523 lines: the custom
element is the composition root, but it also owns every subsystem's
state and handlers. The architecture scan (2026-12-19, candidate
1+7) decomposes it one controller per PR, behaviour-identical and
e2e-gated, in this order:

1. **Input** — keyboard, pointer/touch, wheel, focus, idle timer,
   hash routing.
2. **Chrome** — controls bar, progress, menu/overview/help wiring.
3. **MarkdownMode** — mode state and edit flush (surface already in
   `markdown.ts`).
4. **Variables** — template/host/adapter layers and flush (this PR).
5. **DeckSession** — deck/state/apply/render orchestration, with an
   explicit renderer mode machine (candidate 7).

## Rules for every step

- Behaviour-identical: no public API, attribute, event, class, or
  timing change. Existing tests pass unmodified except import paths.
- The element stays the composition root: it builds the shadow DOM,
  constructs controllers, and wires them through a narrow host
  interface (getters for live state, callbacks for effects). A
  controller never imports `element.ts`.
- State moves with its handlers. State that another subsystem also
  owns stays put until that subsystem's step, reached through the
  host interface.
- Budgets (#403) and the API snapshot (#404) must pass unchanged:
  controllers are internal modules, never new exports.
- Each step reports `element.ts` line count before/after.

## Step 1: Input seam

`input.ts` exports `InputController` and its `InputHost` interface.
The controller owns: the pointer tracker and table-drag state, the
idle timer and initial idle state, and every input listener
registration (`attach`/`detach`): host keydown/focusin/pointermove,
screen scroll/pointer/wheel, prev/next/restart clicks, document
visibility, window hashchange.

It reads live deck/blank/overlay state and performs effects only
through `InputHost`. Pending-jump digits stay on the element until
DeckSession (the jump indicator and jump execution live there);
the controller reads/writes them through the host.

Overlay-internal handlers (menu/overview/help/markdown/blank
clicks, document/shadow focus and pointer suppression) stay on the
element for the Chrome step: they are overlay lifecycle, not deck
input.

## Step 2: Chrome seam

`chrome.ts` exports `ChromeController` and its `ChromeHost`
interface. The controller owns: the controls bar (prev/next,
progress pill, scroll cue, auto-advance pause latch and button),
the end note and restart button, the jump indicator, the blank
overlay and blank state, the `NavMenu` / `OverviewGrid` /
`ShortcutHelp` instances and their open/close precedence, the
#278 pointer-down suppression state, and every chrome listener
registration (`attach`/`detach`): auto-advance/progress/menu/
overview/help/blank clicks and keys, document pointer/focus,
shadow focusout/pointer/click.

It reads live deck facts/state only as `sync` arguments and
performs effects only through `ChromeHost`. The auto-advance
countdown timers, pending-jump digits, and Markdown mode stay on
the element until their steps, reached through the host.

## Step 3: MarkdownMode seam

`markdown-mode.ts` exports `MarkdownModeController` and its
`MarkdownModeHost` interface. The controller owns: the
`MarkdownMode` surface instance (`markdown.ts` — View/Edit, Code
On/Off, Dark/Light, the folding editor, the preview), the pending
debounced edit and its timer, entry/exit precedence (close the
menu, clear the pending jump and the auto-advance countdown on
entry; flush, close, re-arm on exit), the editor `input` and
Walkdown-button listeners (`attach`/`detach`, with `destroy` and
pending-edit discard on detach), and the load-time close
(discard + close without focus return).

It reads the current source, theme scheme, and preview HTML and
performs effects only through `MarkdownModeHost`. Applying an
edit — recompiling the template against host/adapter/update
values and dispatching `markdown-change` — stays on the element
until Variables/DeckSession, reached through the host. The
surface is constructed in the element constructor and the
controller's `input` listener attaches in `connectedCallback`,
preserving the registration order the folded-buffer reconcile
depends on.

## Step 4: Variables seam

`variables-controller.ts` exports `VariablesController` and its
`VariablesHost` interface. The controller owns: the scanned
template and last resolution (dependencies, identity, last-good
fragments), the host/update/adapter value layers and adapter
callbacks, input/resolve/stylesheet diagnostics and their
reporting, the coalesced microtask flush (dependency-aware
re-resolve, changed-paths-only `variables-change`, secret
redaction unchanged), template compile for Markdown loads and
Markdown-mode edits, the `variables` attribute JSON form, and
the dynamic stylesheet manager with its applied-styles
signature (`applyDeckStyles`).

It reads whether a deck is loaded and performs effects only
through `VariablesHost`: applying a resolved deck over the live
presentation (DeckSession, step 5), dispatching the element's
events, marking styles loaded, and re-running layout after a
stylesheet swap. The element's public variables API delegates
verbatim; the detail/options types are re-exported from the
element so the public surface is unchanged.

## Step 5: DeckSession seam (final)

`session.ts` exports `DeckSession`, its `SessionHost`
interface, and the explicit renderer mode machine
(candidate 7): `RendererMode`, `MODE_PRECEDENCE`,
`activeMode`, `MODE_TRANSITIONS`, `canTransition`. The
session owns: deck, facts, walk state, deck URL, controls
mode, markdown text, presentation start, pending jump,
the auto-advance countdown/resume timers and delay gates,
and the presenter window/channel/ownership. Rendering
(panel markup, backgrounds, stack choreography, focus
save/restore) stays on the element, which is now the thin
composition root: shadow DOM, controller construction and
wiring, public API delegation, and render.

Mode precedence is markdown > zoom > help > overview >
menu > blank > presenting; overlays open only from
presenting (markdown may replace the menu, closing it on
entry) and close back to presenting. Auto-advance gates on
the open-surface flags directly (blank/overview/help/
markdown/zoom), so a blank under an open menu still gates,
exactly as before; the menu alone never gated.

Programme total: `element.ts` 3,523 → final count in the
step-5 PR. All five controllers are internal modules; the
public API snapshot is unchanged.
