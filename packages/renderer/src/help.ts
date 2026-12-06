// Shortcut help overlay (§6.12, issue #173): the `?`
// overlay that lists every keyboard shortcut. Modelled on
// the overview grid (`overview.ts`) and the nav menu
// (`nav-menu.ts`) — same shape, same containment pattern —
// but simpler: the list is static text rendered once from
// the shortcut table (`shortcuts.ts`), so there is no
// roving selection and no keyboard handling of its own.
// The deck's `_onKeyDown` owns the keys while the help is
// open; this class owns the DOM, the focus, and the open
// state.
//
// No native `<dialog>` and no `inert`, deliberately (the
// same reasoning as the overview grid, spec §6.10): the
// overlay must stay inside the deck box for embedded decks,
// the top layer would escape it, and it must match the
// menu/blank/overview custom-div overlays. Containment is
// the focusout-close, as for the menu and the overview.

import { SHORTCUTS } from './shortcuts.js';

export interface ShortcutHelpCallbacks {
  /** Re-arm the idle timer when the help opens or closes (§6.5). */
  onOpen?: () => void;
  onClose?: () => void;
}

/** The `?` shortcut help overlay. */
export class ShortcutHelp {
  /** The overlay element (`.wd-help` in the deck template). */
  private readonly el: HTMLElement;
  /** The screen region, for returning focus on close. */
  private readonly screenEl: HTMLElement;
  private readonly deckEl: HTMLElement;
  private readonly callbacks: ShortcutHelpCallbacks;
  private _isOpen = false;

  constructor(
    el: HTMLElement,
    listEl: HTMLDListElement,
    deckEl: HTMLElement,
    screenEl: HTMLElement,
    callbacks: ShortcutHelpCallbacks = {},
  ) {
    this.el = el;
    this.deckEl = deckEl;
    this.screenEl = screenEl;
    this.callbacks = callbacks;
    // Build the list once, from the table — the rendering is
    // fully table-driven (§6.12): a definition list, the key
    // in a kbd, the action in plain text. The drift test in
    // `test/shortcuts.test.ts` pins that the rows here are
    // exactly the rows of the table.
    for (const row of SHORTCUTS) {
      const rowEl = document.createElement('div');
      rowEl.className = 'wd-help-row';
      const keyEl = document.createElement('dt');
      keyEl.className = 'wd-help-key';
      const kbd = document.createElement('kbd');
      kbd.textContent = row.label;
      keyEl.append(kbd);
      const actionEl = document.createElement('dd');
      actionEl.className = 'wd-help-action';
      actionEl.textContent = row.action;
      rowEl.append(keyEl, actionEl);
      listEl.append(rowEl);
    }
  }

  get isOpen(): boolean {
    return this._isOpen;
  }

  open(): void {
    if (this._isOpen) return;
    this._isOpen = true;
    this._sync();
    // Focus moves into the overlay on open (the container
    // itself, tabindex="-1" in the markup — the list is
    // static text, so there is no close element to focus).
    // The focusout that focus() dispatches leaves the screen
    // region for the container — inside the help — so the
    // shadow-root focusout handler does not close the help
    // it just opened.
    this.el.focus();
    this.callbacks.onOpen?.();
  }

  /**
   * Close the overlay. `returnFocus` defaults to true —
   * focus returns to the screen region, as for the overview
   * (§6.10). Pass false when another overlay opens right
   * after this one (the overview, the blank): that overlay's
   * open() moves focus itself, and returning focus here
   * first would move it twice.
   */
  close(returnFocus = true): void {
    if (!this._isOpen) return;
    this._isOpen = false;
    this._sync();
    if (returnFocus) {
      this.screenEl.focus();
    }
    this.callbacks.onClose?.();
  }

  /**
   * The focusin-close (§6.10's containment pattern): Tab
   * leaving the overlay closes it — focus has moved outside
   * the help, so it must not stay up behind the user's back.
   * The real target is the first entry of the composed path:
   * `e.target` is retargeted to the host for listeners
   * outside the shadow tree (§6.1, issue #73), so the deck
   * element never contains it — the same shape as the menu
   * and the overview. Containment is the overlay itself
   * (§6.10's pattern): focus on the help container is inside
   * it, so the focusin that open()'s focus() dispatches does
   * not close it — but any Tab out of it does.
   * This is the backstop for focus landing on an element
   * outside the deck (issue #268): the document-level
   * `focusin` never fires for focus moves inside the deck's
   * shadow DOM, so the real exit path is `handleFocusOut`.
   */
  handleFocusIn(e: FocusEvent): void {
    if (!this._isOpen) return;
    const path = e.composedPath();
    const target = (path.length > 0 ? path[0] : e.target) as Node | null;
    if (target === null || target === undefined) return;
    if (!this.el.contains(target)) {
      this.close();
    }
  }

  /**
   * Focus leaving the overlay closes it (§6.12, issue #268).
   * The document-level `focusin` close never fires for focus
   * moves inside the deck's shadow DOM — Chromium only
   * delivers those to listeners inside the tree — and no
   * `focusin` fires at all when focus falls to `<body>`. So
   * the exit is caught on the shadow root's `focusout`, where
   * the destination is `relatedTarget` (null when focus leaves
   * the tab order). Focus staying inside the overlay keeps it
   * open. Closing returns focus to the screen region, like
   * every other close path (§6.12); the close runs during
   * the focusout dispatch, so the yank cancels the Tab's
   * pending destination.
   */
  handleFocusOut(e: FocusEvent): void {
    if (!this._isOpen) return;
    const next = e.relatedTarget as Node | null;
    if (next !== null && this.el.contains(next)) return;
    this.close();
  }

  private _sync(): void {
    this.el.hidden = !this._isOpen;
    this.deckEl.classList.toggle('wd-deck--help-open', this._isOpen);
  }
}
