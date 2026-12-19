# Element decomposition (issue #407)

`packages/renderer/src/element.ts` grew to 3,523 lines: the custom
element is the composition root, but it also owns every subsystem's
state and handlers. The architecture scan (2026-12-19, candidate
1+7) decomposes it one controller per PR, behaviour-identical and
e2e-gated, in this order:

1. **Input** — keyboard, pointer/touch, wheel, focus, idle timer,
   hash routing (this PR).
2. **Chrome** — controls bar, progress, menu/overview/help wiring.
3. **MarkdownMode** — mode state and edit flush (surface already in
   `markdown.ts`).
4. **Variables** — template/host/adapter layers and flush.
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
