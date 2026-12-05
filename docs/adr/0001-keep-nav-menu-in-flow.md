# ADR-0001: Keep the nav menu a plain in-flow element — do not adopt the Popover API

- Status: Accepted
- Date: 2026-11-28
- Context: Modern Web Guidance review, finding F21 (issue #92)

## Context

The navigation menu (spec §6.6) is a plain absolutely-positioned
`<div>` inside `.wd-deck` (`position: relative; overflow: hidden`),
closed by hand-rolled handlers: a document `pointerdown` listener
(outside the deck), a document `focusin` listener (focus leaving the
menu), Escape, and the screen-tap path. It works in every browser the
demo targets.

Finding F21 proposed moving the menu to the Popover API
(`popover="auto"`) for true top-layer promotion (the menu could escape
the deck's `overflow: hidden` in embedded decks) and native
light-dismiss (deleting the document `pointerdown` handler). The
`menu` and `viewport-aware-dropdowns` guides recommend the Popover API
for overlays, and Popover is Baseline since 2025-01-27 (Chrome 116,
Firefox 125, Safari 17, Safari iOS 18.3).

## Decision

Do NOT adopt the Popover API for the nav menu. Keep the menu a plain
absolutely-positioned element inside `.wd-deck`, with the hand-rolled
open/close handlers. The reasons, each verified against the code and
the retrieved guides:

1. **The spec'd position cannot survive the top layer.** §6.6 requires
   the menu "just above the bottom nav — its bottom edge aligned to
   the top edge of the controls bar", implemented as
   `position: absolute; bottom: calc(var(--wd-reserve-bottom) + ...)`
   against `.wd-deck`. In the top layer, `position: absolute`
   resolves against the viewport, not the deck. The
   `viewport-aware-dropdowns` guide says so itself: "Without CSS
   Anchor Positioning, tethered elements such as `[popover]` overlays
   fall back to their default user-agent placement (centered in the
   viewport for popovers)" — a viewport-centred menu violates §6.6
   outright. The only ways to keep the menu bottom-anchored in the
   top layer are CSS anchor positioning (Limited availability:
   Chrome 157, Safari 27, Firefox unsupported — the issue itself
   excludes it), JS-measured `fixed` coordinates with resize/scroll
   sync (new hand-maintained code), or polyfills (external runtime
   dependencies for a zero-dependency library). The regression would
   be invisible on the demo — a full-viewport deck anchors
   identically either way — and appear only in embedded decks, the
   case the change is meant to help.

2. **The guide's menu pattern is not adoptable as a unit.** The
   retrieved `menu` guide prescribes `commandfor` /
   `command="toggle-popover"` and explicitly forbids the issue's
   suggested `popovertarget` path ("Do not use `popovertarget` or
   `popovertargetaction`"). Its keyboard mechanism is `focusgroup`
   (Chrome 150+ only; no Safari/Firefox — the issue itself excludes
   it), and its positioning is anchor positioning (excluded, see 1).
   Each leg's fallback is the current implementation: the
   `focusgroup` fallback is "install Up, Down, Home, and End [and]
   set `role="menu"` / `role="menuitem"`" — F1's manual handling plus
   the explicit roles the menu already has — and the Popover
   fallback is "a polyfill, or a manual fallback". Adoption would
   keep the current code as the fallback for every layer and add the
   popover path on top of it. The issue's premise — "deleting the
   document `pointerdown` handler" — does not survive: the handler
   stays as the fallback path.

3. **Native light-dismiss breaks a spec'd interaction.**
   `_onPointerUp` (element.ts): a tap on the screen while the menu
   is open only dismisses the menu — "it must not also navigate"
   (§6.6). That relies on `_navMenu.isOpen` still being true at
   pointerup. Native light-dismiss hides the popover on pointerdown.
   If a `toggle` listener syncs the state at pointerdown, the
   pointerup then navigates — violating §6.6. If it does not sync,
   `_open` desyncs (`aria-expanded` stuck true, `wd-deck--nav-open`
   stuck, controls never idle-hide). Native Escape likewise bypasses
   `close()`'s focus return unless synced. Adoption needs new
   synchronization state (a dismissed-this-gesture flag or deferred
   sync) — more hand-maintained code, not less.

4. **The core benefit is untestable in this repo.** jsdom 26.1.0 has
   no Popover API at all (probed: `showPopover`, `hidePopover`,
   `togglePopover` are all `undefined`; `popover` is not even
   reflected as a property). There is no top layer, no
   light-dismiss, no `toggle` event. The issue's acceptance
   criterion — "tests pin all of it" — cannot be met for top-layer
   promotion or native light-dismiss, and the repo has no
   browser-based test harness. A popover adoption would ship its
   defining behaviours unverifiable in CI, checkable only by a
   live-browser run.

5. **The problem it solves is narrow and already mitigated.**
   Clipping happens only when an embedded deck is shorter than the
   menu's rendered height. The menu is already capped at
   `min(50vh, 1125px)` with internal scroll (§6.6,
   `--wd-nav-menu-max-height`), so every item stays reachable by
   keyboard and wheel even when the top is visually cut. The demo
   (full-viewport) never clips.

6. **No documented browser floor, and the F22 precedent.** The repo
   states no browser-support floor; the features in use set it
   (`color-mix` needs Safari 16.2+). F22, in the same review,
   concluded the universal-support choice wins for the scroll cue
   ("No action; revisit when Safari 26 is the floor"). The same
   reasoning applies here.

## Consequences

- The menu stays a plain element inside `.wd-deck`; the
  outside-dismiss and focus-leave code stays hand-maintained.
- No new runtime dependency; no browser-floor change.
- Two tests pin the decision (`navigation menu (§6.6)` in
  `packages/renderer/test/element.test.ts`): the menu carries no
  `popover` attribute (and no `popovertarget`/`commandfor` on the
  trigger), and its CSS anchors it to the deck (`position: absolute`
  in `.wd-nav-menu`, `position: relative` on `.wd-deck`). A future
  adoption attempt must update these tests and this ADR together.
- Spec §6.6 records the decision normatively.

## Revisit when

- CSS anchor positioning is Baseline widely available (the
  positioning objection falls away), **and** the repo has a
  browser-based test harness that can observe top-layer promotion
  and light-dismiss (the testability objection falls away); or
- a real embedded-deck clipping report arrives, with evidence that
  the cap-and-scroll mitigation is not enough.
