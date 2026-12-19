/**
 * Deck input (issue #407 step 1): keyboard, pointer/touch,
 * wheel, focus, the controls idle timer, and hash routing.
 * Extracted verbatim from `element.ts`; the element is the
 * composition root and this controller reaches deck state and
 * effects only through `InputHost`. See
 * `docs/element-decomposition.md`.
 */
import { stateFromHash } from '@walkdown/core';
import type { Deck, WalkState } from '@walkdown/core';
import { PointerTracker, isInteractiveTarget } from './gestures.js';
import type { ShortcutHelp } from './help.js';
import type { ImageZoom } from './image-zoom.js';
import type { MarkdownMode } from './markdown.js';
import type { NavMenu } from './nav-menu.js';
import type { OverviewGrid } from './overview.js';
import { prefersReducedMotion } from './scroll.js';

export const IDLE_HIDE_MS = 2500;
const SCROLL_STEP_FRACTION = 0.4;

/** Live state and effects the input controller needs from the element. */
export interface InputHost {
  readonly deckEl: HTMLDivElement;
  readonly screenEl: HTMLDivElement;
  readonly controlsAlways: boolean;
  readonly deck: Deck | null;
  readonly blank: 'black' | 'white' | null;
  readonly state: WalkState;
  readonly markdownText: string;
  pendingJump: string | null;
  readonly navMenu: NavMenu;
  readonly overview: OverviewGrid;
  readonly help: ShortcutHelp;
  readonly markdownMode: MarkdownMode;
  readonly imageZoom: ImageZoom;
  readonly presenterChannel: unknown;
  readonly presenterOwnsDeck: boolean;
  containerWidth(): number;
  next(): void;
  prev(): void;
  goToStart(): void;
  goToEnd(): void;
  zoomInStep(): void;
  zoomOutStep(): void;
  setBlank(next: 'black' | 'white' | null): void;
  setOverview(open: boolean): void;
  setHelp(open: boolean): void;
  setMarkdownMode(open: boolean): void;
  clearPointerDownSuppression(): void;
  pauseAutoAdvance(): void;
  armAutoAdvance(): void;
  clearAutoAdvanceTimers(): void;
  autoAdvanceConfigured(): boolean;
  toggleAutoAdvance(): void;
  updateJumpIndicator(): void;
  clearPendingJump(): void;
  jumpToPending(): void;
  updateScrollCue(): void;
  currentHash(): string;
  applyState(next: WalkState, opts: { animate: boolean; jump?: boolean; remote?: boolean }): void;
}

export class InputController {
  /** Swipe/tap state machine (`gestures.ts`). */
  private _tracker = new PointerTracker();
  /**
   * Horizontal drag inside a table (issue #338): the wrapper and
   * the pointer's start, so a drag scrolls the table instead of
   * advancing the deck. The screen's `pan-y` touch-action leaves
   * no native horizontal pan, so the move handler moves
   * `scrollLeft` by hand. Cleared on pointerup / pointercancel.
   */
  private _tableDrag: { el: HTMLElement; startX: number; startScrollLeft: number } | null = null;
  private _idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly host: InputHost) {}

  /** Register every deck-input listener (connectedCallback). */
  attach(
    hostEl: HTMLElement,
    prevBtn: HTMLButtonElement,
    nextBtn: HTMLButtonElement,
    restartBtn: HTMLButtonElement,
  ): void {
    hostEl.addEventListener('keydown', this._onKeyDown);
    hostEl.addEventListener('focusin', this._onFocusIn);
    this.host.screenEl.addEventListener('scroll', this._onScroll);
    this.host.screenEl.addEventListener('pointerdown', this._onPointerDown);
    this.host.screenEl.addEventListener('pointermove', this._onPointerMove);
    this.host.screenEl.addEventListener('pointerup', this._onPointerUp);
    this.host.screenEl.addEventListener('pointercancel', this._onPointerUp);
    hostEl.addEventListener('pointermove', this._onHostPointerMove);
    prevBtn.addEventListener('click', this._onPrevClick);
    nextBtn.addEventListener('click', this._onNextClick);
    restartBtn.addEventListener('click', this._onRestartClick);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    this.host.screenEl.addEventListener('wheel', this._onWheel, { passive: true });
    window.addEventListener('hashchange', this._onHashChange);
  }

  /** Remove every listener `attach` added; kill the idle timer. */
  detach(
    hostEl: HTMLElement,
    prevBtn: HTMLButtonElement,
    nextBtn: HTMLButtonElement,
    restartBtn: HTMLButtonElement,
  ): void {
    hostEl.removeEventListener('keydown', this._onKeyDown);
    hostEl.removeEventListener('focusin', this._onFocusIn);
    this.host.screenEl.removeEventListener('scroll', this._onScroll);
    this.host.screenEl.removeEventListener('pointerdown', this._onPointerDown);
    this.host.screenEl.removeEventListener('pointermove', this._onPointerMove);
    this.host.screenEl.removeEventListener('pointerup', this._onPointerUp);
    this.host.screenEl.removeEventListener('pointercancel', this._onPointerUp);
    hostEl.removeEventListener('pointermove', this._onHostPointerMove);
    prevBtn.removeEventListener('click', this._onPrevClick);
    nextBtn.removeEventListener('click', this._onNextClick);
    restartBtn.removeEventListener('click', this._onRestartClick);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    this.host.screenEl.removeEventListener('wheel', this._onWheel);
    window.removeEventListener('hashchange', this._onHashChange);
    if (this._idleTimer !== null) clearTimeout(this._idleTimer);
    this._idleTimer = null;
  }

  /**
   * Whether the real target of a key event is a native interactive
   * element. `e.target` is retargeted to the host inside shadow DOM, so
   * the real target is resolved from `e.composedPath()[0]` (§6.1,
   * issue #73). Space must activate a focused control, not walk the deck.
   * This delegates to the shared selector in gestures.ts — the tap
   * guard and the key guard must agree (issue #181): a `<video>` is
   * interactive for both, so Space on a focused video toggles play.
   */
  _isInteractiveTarget(target: EventTarget | null): boolean {
    return isInteractiveTarget(target);
  }

  /**
   * Whether the real target of a key event is a text-input
   * element: `input`, `textarea`, `select`, or a
   * contenteditable element. Only these need the keystroke
   * itself. `/` has no native behaviour on a button or a
   * link, so the menu opens from those — the `/` guard is
   * narrowed to this helper instead of the shared
   * interactive selector, which the tap guard still depends
   * on (gestures.ts must not change).
   */
  _isTextInputTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return target.closest('input, textarea, select, [contenteditable]') !== null;
  }

  _onKeyDown = (e: KeyboardEvent): void => {
    // A keypress ends any tap's suppression window (issue
    // #278): the keydown runs before the focusout it causes,
    // so clearing here makes a Tab-out deterministic — a Tab
    // pressed while a disarm is pending still closes the
    // overlay, instead of depending on timer ordering.
    this.host.clearPointerDownSuppression();
    // Only Tab re-arms the idle timer (§6.5, issue #169): a
    // keyboard user tabbing through an idle deck brings the
    // controls back (issue #77). Navigation keys (arrows,
    // Space, PageUp/Down, Home/End, +/-) walk the deck without
    // showing the bar — the deck stays clean while presenting —
    // and keys the switch ignores do not re-arm either. The
    // re-arm stays first so the controls are back before any
    // focus the key causes lands.
    if (e.key === 'Tab') this.armIdleTimer();
    // A key is user activity (§6.8): it pauses the countdown —
    // the navigation it performs (if any) re-arms it from the
    // new state, so this pause only matters for keys that do
    // not navigate (Tab, a scroll key, a dead key).
    this.host.pauseAutoAdvance();
    // While blanked (§6.9, issue #170) the deck is covered: the
    // only keys that do anything are the blank keys themselves,
    // Escape, the navigation keys and Tab — and none of them
    // navigates. A navigation key dismisses the blank and does
    // NOT move: the first press un-blanks only, a second press
    // walks. Tab un-blanks and moves focus normally.
    // Everything else (zoom, presenter, menu) is swallowed
    // while blanked: opening a menu under the overlay would be
    // invisible, and zooming an invisible deck is meaningless.
    // While the image zoom lightbox is open (issue #360), it
    // owns the keys: Escape closes, +/- zoom, arrows pan (or
    // close at fit), Tab cycles its controls, everything else
    // is swallowed — no deck shortcut fires underneath.
    if (this.host.imageZoom.isOpen) {
      this.host.imageZoom.handleKeyDown(e);
      return;
    }
    if (this.host.blank !== null) {
      if (e.key === 'b' || e.key === 'B' || e.key === 'w' || e.key === 'W') {
        // Same key dismisses, the other key switches colour —
        // B toggles black, W toggles white. Scoped to
        // non-interactive targets (issue #73): B/W must type in
        // an input, not blank or un-blank.
        if (!this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          const colour = e.key.toLowerCase() === 'b' ? 'black' : 'white';
          this.host.setBlank(this.host.blank === colour ? null : colour);
        }
        return;
      }
      if (
        e.key === 'Escape' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === ' ' ||
        e.key === 'PageDown' ||
        e.key === 'PageUp' ||
        e.key === 'Home' ||
        e.key === 'End'
      ) {
        // A resume keypress must not also navigate (§6.9):
        // preventDefault (Space would otherwise activate a
        // focused control on keyup) and un-blank only.
        e.preventDefault();
        this.host.setBlank(null);
        return;
      }
      if (e.key === 'Tab') {
        // Un-blank and let Tab move focus normally: the Tab
        // re-arm above already ran, and the switch below has
        // no Tab case, so returning here still lets the
        // default Tab action proceed.
        this.host.setBlank(null);
        return;
      }
      return;
    }
    // While the overview grid is open (§6.10, issue #171),
    // the deck's navigation keys belong to the grid (the
    // menu's pattern, §6.6): Escape and O close it; B/W close
    // it and blank; arrows, Home/End, PageUp/PageDown, Enter
    // and Space are the grid's own navigation — the grid's
    // keydown listener on the overview element handles them
    // when focus is on a tile and stops the event, but a key
    // pressed with focus outside the grid (e.g. on the screen
    // region) would otherwise reach this handler and walk
    // the deck. Route those keys to the grid here instead.
    // Tab inside the grid closes it on the keydown (issue
    // #290); Tab with focus outside the grid leaves it open
    // — the same trade-off as the menu (§6.6, issue #287):
    // no focus-based close exists to catch it. The resume
    // keys' default action is prevented here only when they
    // cannot navigate the grid (no candidate) — the grid's
    // handler prevents its own keys, so a prevented key never
    // walks twice.
    if (this.host.overview.isOpen) {
      if (e.key === 'Escape' || e.key === 'o' || e.key === 'O') {
        e.preventDefault();
        this.host.setOverview(false);
        return;
      }
      if (e.key === 'b' || e.key === 'B' || e.key === 'w' || e.key === 'W') {
        // Close the grid AND blank (§6.10): the presenter
        // wants the deck hidden, not a grid hidden under a
        // blank. Scoped to non-interactive targets (issue
        // #73), like B/W themselves. _setBlank closes the
        // grid first; the colour is the key's.
        if (!this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          this.host.setBlank(e.key.toLowerCase() === 'b' ? 'black' : 'white');
        }
        return;
      }
      if (
        e.key === 'ArrowRight' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'Home' ||
        e.key === 'End' ||
        e.key === 'PageUp' ||
        e.key === 'PageDown' ||
        e.key === ' ' ||
        e.key === 'Enter'
      ) {
        // The grid's handler decides: a move or a jump
        // consumes the key; no candidate leaves it alone
        // (the grid scrolls natively instead). The grid's
        // own listener already handled keys with focus on a
        // tile — this is the focus-outside path.
        this.host.overview.handleKeyDown(e);
        return;
      }
      if (e.key === 'Tab') {
        // Let Tab move focus normally. Tab pressed inside the
        // grid already closed it on the keydown (issue #290);
        // Tab with focus outside the grid leaves it open.
        return;
      }
      // Everything else is swallowed: zoom, presenter, menu,
      // `/` — opening a menu under the grid would be
      // invisible, and the grid owns the deck's keys while
      // it is open. `/` is prevented here so Firefox's
      // quick-find never opens under the grid.
      e.preventDefault();
      return;
    }
    // While the shortcut help is open (§6.12, issue #173),
    // the help owns the keys (the overview's pattern, §6.10):
    // Escape and `?` close it; B/W close it AND blank (the
    // #171 rule); Tab leaves and the focusout handler closes
    // it; everything else is swallowed, so no arrow walks
    // the deck while the presenter reads the list — and the
    // list itself is static text, so there is nothing else
    // to do in it. B/W are scoped to non-interactive
    // targets (issue #73), like B/W themselves.
    if (this.host.help.isOpen) {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault();
        this.host.setHelp(false);
        return;
      }
      if (e.key === 'b' || e.key === 'B' || e.key === 'w' || e.key === 'W') {
        // Close the help AND blank (§6.12): the presenter
        // wants the deck hidden, not a list hidden under a
        // blank — the same rule as the overview above.
        if (!this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          this.host.setBlank(e.key.toLowerCase() === 'b' ? 'black' : 'white');
        }
        return;
      }
      if (e.key === 'Tab') {
        // Let Tab move focus normally; the focusout handler
        // closes the help as focus leaves it.
        return;
      }
      e.preventDefault();
      return;
    }
    // While Markdown mode is open (§6.13, issue #329), the
    // editor owns the keys: typing never triggers a deck
    // shortcut — arrows move the caret, `/` and digits and
    // `M` type, Home/End are the line's. Only Escape (exit,
    // flushing the pending edit) and `M` outside the editor
    // (on the Walkdown button, say) leave the mode; Tab
    // moves focus natively. Everything else returns here
    // untouched — no preventDefault, so the textarea's
    // native behaviour runs exactly as typed.
    if (this.host.markdownMode.isOpen) {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.host.setMarkdownMode(false);
        return;
      }
      if (
        (e.key === 'm' || e.key === 'M') &&
        !this._isTextInputTarget(e.composedPath()[0] ?? null)
      ) {
        e.preventDefault();
        this.host.setMarkdownMode(false);
        return;
      }
      return;
    }
    // While the navigation menu is open, ArrowUp/ArrowDown/Home/End belong
    // to the menu (§6.6, issue #72): the menu's own keydown handler moves
    // between items and stops the event, but a key pressed with focus
    // outside the menu element — e.g. on the indicator — would otherwise
    // reach this handler and scroll the screen or jump the deck. Route
    // the key to the menu instead: its handler already lands on the
    // first item (ArrowDown/Home) or the last (ArrowUp/End) when focus
    // is not on an item, so the keys work from any focus spot while
    // the menu is open instead of dying as dead keys.
    if (
      this.host.navMenu.isOpen &&
      (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Home' || e.key === 'End')
    ) {
      this.host.navMenu.handleKeyDown(e);
      return;
    }
    // Digits are swallowed while the menu is open (§6.11):
    // the menu owns the keys while open, and a jump must not
    // start under it. Opening the menu clears a pending
    // number (onOpen), so none can be live here either.
    if (this.host.navMenu.isOpen && /^[0-9]$/.test(e.key)) {
      return;
    }
    // Jump by number (§6.11, issue #172): digits accumulate a
    // screen number (1-based, like the pill); Enter jumps to
    // that screen's first step; Escape or any other key
    // cancels. A cancelling key behaves normally — an arrow
    // navigates, B blanks, O opens the overview — unlike the
    // blank screen (§6.9), where a resume key dismisses
    // WITHOUT navigating: the pending number is a prefix, not
    // a mode, so the key that cancels it is the key the
    // presenter meant. The blank and overview branches above
    // already swallowed digits while blanked or grid-open, so
    // a digit reaching here starts (or extends) a jump.
    if (this.host.pendingJump !== null) {
      if (e.key === 'Enter') {
        // Enter confirms on keydown (the accessibility
        // guide's rule for keyboard handlers, §5) — and the
        // deck's own pattern: every walk key is handled on
        // keydown. Scoped to non-interactive targets (issue
        // #73, like Space): on a control, Enter activates the
        // control instead — the pending number stays, and
        // Escape cancels it.
        if (!this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          e.preventDefault();
          this.host.jumpToPending();
        }
        return;
      }
      if (e.key === 'Escape') {
        // Cancel without jumping. The menu cannot be open
        // while a number is pending (opening it clears the
        // pending number), so the switch's Escape case loses
        // nothing by being skipped here.
        this.host.clearPendingJump();
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        // More digits extend the number — scoped to
        // non-interactive targets (issue #73): digits typed
        // on a control are the control's keystrokes, not a
        // jump, and leave the pending number alone. A digit
        // with a modifier (Ctrl+1 switches browser tabs) is
        // the browser's key, not the deck's: it neither
        // extends nor cancels the pending number.
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (!this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          this.host.pendingJump += e.key;
          this.host.updateJumpIndicator();
        }
        return;
      }
      this.host.clearPendingJump();
      // Fall through to the switch: the key behaves normally.
    } else if (/^[0-9]$/.test(e.key)) {
      // A digit with no pending number starts one — scoped to
      // non-interactive targets (issue #73, like Space):
      // digits typed in an input must not start a jump. A
      // digit with a modifier is the browser's key (Ctrl+1
      // switches tabs) and starts nothing. With no deck
      // there is nothing to jump to.
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (this.host.deck !== null && !this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
        this.host.pendingJump = e.key;
        this.host.updateJumpIndicator();
      }
      return;
    }
    switch (e.key) {
      case 'ArrowRight':
        e.preventDefault();
        this.host.next();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        this.host.prev();
        break;
      case 'ArrowDown':
        e.preventDefault();
        this.host.screenEl.scrollBy({ top: this.host.screenEl.clientHeight * SCROLL_STEP_FRACTION });
        break;
      case 'ArrowUp':
        e.preventDefault();
        this.host.screenEl.scrollBy({ top: -this.host.screenEl.clientHeight * SCROLL_STEP_FRACTION });
        break;
      case ' ':
        // Space activates a focused control (§6.1, issue #73): it only
        // walks the deck when the target is the screen region or the
        // host itself. `preventDefault()` on Space keydown would suppress
        // the control's native keyup activation, so an interactive target
        // is left alone — no preventDefault, no next().
        if (!this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          e.preventDefault();
          this.host.next();
        }
        break;
      case 'PageDown':
        e.preventDefault();
        this.host.next();
        break;
      case 'PageUp':
        e.preventDefault();
        this.host.prev();
        break;
      case 'Home':
        e.preventDefault();
        this.host.goToStart();
        break;
      case 'End':
        e.preventDefault();
        this.host.goToEnd();
        break;
      case 'Escape':
        // Escape closes the navigation menu (§6.6) and returns
        // focus to the indicator; otherwise it is not a walk key.
        if (this.host.navMenu.isOpen) {
          e.preventDefault();
          this.host.navMenu.close();
        }
        break;
      case '+':
      case '=':
      case 'Add':
        e.preventDefault();
        this.host.zoomInStep();
        break;
      case '-':
      case '_':
      case 'Subtract':
        e.preventDefault();
        this.host.zoomOutStep();
        break;
      case 'p':
      case 'P':
        // P pauses/resumes auto-advance (§6.8, issue #190):
        // the same latched pause the Pause/Resume button
        // toggles — the button's label and icon stay in sync
        // through `_onAutoAdvanceToggle`. Scoped to
        // non-interactive targets (issue #73), like Space and
        // `p` before it: `p` must type in an input, not pause.
        // A no-op when the deck does not configure
        // auto-advance, under reduced motion (auto-advance is
        // already off there), or on a joined presenter window
        // (it never runs auto-advance and its control is
        // hidden). While blanked, or with the overview or
        // help open, P never reaches here — those branches
        // swallow it — so the bar stays hidden and the blank
        // keeps owning the pause (§6.9).
        if (!this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          if (
            this.host.autoAdvanceConfigured() &&
            !prefersReducedMotion() &&
            (this.host.presenterChannel === null || this.host.presenterOwnsDeck)
          ) {
            this.host.toggleAutoAdvance();
          }
        }
        break;
      case '/':
        // `/` opens the section menu (§6.6, issue #169): only
        // a text-input target keeps the keystroke — `/` must
        // type in an input, not open the menu. On a button, a
        // link, or any other control `/` has no native
        // behaviour, so the menu opens from any focus spot
        // (issue #278 follow-up). preventDefault also stops
        // Firefox's quick-find, which `/` opens otherwise.
        // Opening from a hidden bar shows it (the menu-open
        // rule, §6.5); closing returns it to idle (onClose
        // re-arms).
        if (!this._isTextInputTarget(e.composedPath()[0] ?? null)) {
          e.preventDefault();
          this.host.navMenu.open();
        }
        break;
      case 'o':
      case 'O':
        // Overview grid (§6.10, issue #171): like Space and
        // `p`, only when the target is not interactive — `o`
        // must type in an input, not open the grid. With no
        // deck there is nothing to overview.
        if (this.host.deck !== null && !this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          this.host.setOverview(true);
        }
        break;
      case 'm':
      case 'M':
        // Markdown mode (§6.13, issue #329): like Space and
        // `o`, only when the target is not interactive — `m`
        // must type in an input, not enter the mode. With no
        // deck and no Markdown source there is nothing to
        // edit; a deck edited down to empty keeps its source,
        // so `M` still re-enters to repair it. `M` while
        // blanked, grid-open, or help-open is swallowed by
        // those branches above, and `M` inside the mode is
        // the markdown branch's exit — reaching here means
        // the deck itself has the keys.
        if (
          (this.host.deck !== null || this.host.markdownText !== '') &&
          !this._isInteractiveTarget(e.composedPath()[0] ?? null)
        ) {
          this.host.setMarkdownMode(true);
        }
        break;
      case '?':
        // Shortcut help (§6.12, issue #173): like Space and
        // `p`, only when the target is not interactive — `?`
        // must type in an input, not open the help. `e.key`
        // is `?` for Shift+/ on US layouts; `/` without
        // Shift opens the menu (the case above). With no
        // deck there is nothing to help with. Opening closes
        // the menu and the overview first (one overlay at a
        // time, §6.12); `?` while blanked or grid-open is
        // swallowed by those branches above, so reaching
        // here means no overlay owns the keys.
        if (this.host.deck !== null && !this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          this.host.setHelp(true);
        }
        break;
      case 'b':
      case 'B':
        // Blank to black (§6.9, issue #170): like Space and
        // `p`, only when the target is not interactive — `b`
        // must type in an input, not blank the screen. With
        // no deck there is nothing to blank.
        if (this.host.deck !== null && !this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          this.host.setBlank('black');
        }
        break;
      case 'w':
      case 'W':
        // Blank to white (§6.9): same rule as B.
        if (this.host.deck !== null && !this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          this.host.setBlank('white');
        }
        break;
      default:
        return;
    }
  };

  /** Focus entering the deck re-arms the idle timer (§6.5,
      issue #77): Tab, a click, or assistive tech moving focus
      into the deck brings the controls back. `focusin` bubbles
      and is composed, so focus landing on any shadow-DOM
      descendant — a control, a panel link, the screen region —
      reaches the host. */
  _onFocusIn = (): void => {
    this.armIdleTimer();
    // Focus entering the deck is user activity (§6.8): pause
    // the countdown, resume after the idle interval.
    this.host.pauseAutoAdvance();
  };

  _onScroll = (): void => {
    this.host.updateScrollCue();
  };

  /**
   * A wheel turn is user activity (§6.8) — a scroll inside the
   * screen pauses the countdown, resuming after the idle
   * interval. The listener is passive: the scroll itself must
   * never be blocked. Programmatic scrolls (a reveal, a jump)
   * do not fire this — only a real wheel turn pauses.
   */
  _onWheel = (): void => {
    this.host.pauseAutoAdvance();
  };

  /**
   * A hidden tab pauses the countdown (§6.8): throttled
   * timers would fire late anyway, and a kiosk display that
   * is not visible must not walk on its own. Becoming visible
   * again re-arms with a fresh delay from the current screen.
   */
  _onVisibilityChange = (): void => {
    try {
      if (document.hidden) {
        this.host.clearAutoAdvanceTimers();
        return;
      }
    } catch {
      // No document: proceed.
    }
    this.host.armAutoAdvance();
  };

  _onPrevClick = (): void => {
    this.host.prev();
  };

  _onNextClick = (): void => {
    this.host.next();
  };

  /** Start over: back to the first step of the first screen, same as Start (§6.2). */
  _onRestartClick = (): void => {
    this.host.goToStart();
  };

  _onHostPointerMove = (): void => {
    this.armIdleTimer();
    // Pointer movement is user activity (§6.8): pause the
    // countdown, resume after the idle interval. Moving the
    // mouse constantly keeps sliding the resume window — the
    // kiosk only advances once the reader has stopped.
    this.host.pauseAutoAdvance();
  };

  /**
   * The deck's starting idle state (§6.5, issue #169), from
   * the frontmatter mode: under `auto` (the default) the deck
   * starts idle — the bar is hidden from the first paint, on
   * desktop and touch. Under `controls: always` it starts
   * visible, today's behaviour. Called on connect and on every
   * deck load (a new deck is a new presentation). The deck
   * class carries the mode so the coarse-pointer exemption in
   * the stylesheet is mode-scoped, not global.
   */
  applyInitialIdleState(): void {
    this.host.deckEl.classList.toggle('wd-deck--controls-always', this.host.controlsAlways);
    if (this.host.controlsAlways) {
      this.armIdleTimer();
    } else {
      if (this._idleTimer !== null) {
        clearTimeout(this._idleTimer);
        this._idleTimer = null;
      }
      this.host.deckEl.classList.add('wd-deck--idle');
    }
  }

  /** Whether the primary pointer is coarse (touch) — guarded for environments without matchMedia. */
  private isCoarsePointer(): boolean {
    try {
      return window.matchMedia('(pointer: coarse)').matches;
    } catch {
      return false;
    }
  }

  /** Controls auto-hide on idle (§6.5); under `auto` the timer runs on all pointers, touch included. */
  armIdleTimer(): void {
    if (this._idleTimer !== null) clearTimeout(this._idleTimer);
    // Showing or hiding the controls re-runs NO layout (issue
    // #203): auto-hide only changes opacity and visibility,
    // never height, so the bottom reserve (§7.2) — and with it
    // the fit — is identical either way. The old code re-checked
    // the fit on both transitions, and any input that differed
    // between passes moved the fitted size and the panels
    // jumped. The fit is re-checked where layout can actually
    // change: resize, webfont load, screen change, zoom change.
    // If the reserve ever becomes visibility-dependent, the
    // re-check comes back with it.
    this.host.deckEl.classList.remove('wd-deck--idle');
    // `controls: always` keeps today's behaviour: on touch the
    // bar never auto-hides — there is no hover to bring it
    // back. Under `auto` (the default) there is no touch
    // exemption either: the pill is the reveal path on touch
    // (issue #201), so the timer runs on all pointers.
    if (this.host.controlsAlways && this.isCoarsePointer()) return;
    this._idleTimer = setTimeout(() => {
      this._idleTimer = null;
      // The menu open is not idle (§6.6): the user is reading
      // the menu, and the cursor must stay visible over it — so
      // the deck never idles while the menu is open. Closing
      // the menu re-arms (onClose), so idle still arrives after
      // the interval.
      if (this.host.navMenu.isOpen) return;
      // The overview open is not idle either (§6.10): the user
      // is picking a screen, and the cursor must stay visible
      // over the grid. Closing the grid re-arms (onClose).
      if (this.host.overview.isOpen) return;
      // Markdown mode is not idle (§6.13): the user is
      // editing, and the cursor must stay visible over the
      // editor. Closing the mode re-arms (onClose).
      if (this.host.markdownMode.isOpen) return;
      // Image zoom open is not idle either (issue #360): the
      // cursor must stay visible over the lightbox.
      if (this.host.imageZoom.isOpen) return;
      // No layout re-check on hide either (issue #203): see above.
      this.host.deckEl.classList.add('wd-deck--idle');
    }, IDLE_HIDE_MS);
  }

  _onPointerDown = (e: PointerEvent): void => {
    // A press does NOT show the bar (§6.5, issue #201): a tap
    // navigates, and the bar stays hidden while presenting —
    // the pill is the reveal path (tap it to open the menu and
    // bring the bar back). The tap still navigates (read in
    // `_onPointerUp`).
    // A press is user activity (§6.8): pause the countdown.
    // A tap that navigates re-arms it from the new state via
    // `_applyState`; a press that only drags or selects
    // resumes after the idle interval.
    this.host.pauseAutoAdvance();
    this._tracker.down(e.clientX, e.clientY, e.target);
    // A press inside a table starts a table drag (issue #338):
    // the wrapper scrolls under the pointer instead of the deck
    // advancing. A vertical drag still scrolls the screen
    // natively — the browser takes it over and fires
    // pointercancel, which clears this through _onPointerUp.
    const table =
      e.target instanceof Element ? (e.target.closest('.wd-table') as HTMLElement | null) : null;
    this._tableDrag =
      table === null ? null : { el: table, startX: e.clientX, startScrollLeft: table.scrollLeft };
  };

  _onPointerMove = (e: PointerEvent): void => {
    if (this._tableDrag !== null) {
      this._tableDrag.el.scrollLeft = this._tableDrag.startScrollLeft - (e.clientX - this._tableDrag.startX);
      return;
    }
    const outcome = this._tracker.move(e.clientX, e.clientY, this.host.containerWidth());
    if (outcome === 'next') this.host.next();
    else if (outcome === 'prev') this.host.prev();
  };

  _onPointerUp = (e: PointerEvent): void => {
    this._tableDrag = null;
    const tap = this._tracker.up(e.clientX, e.clientY);
    if (!tap.hadStart) return;
    // A tap on the screen while the menu is open only dismisses
    // the menu (§6.6) — it must not also navigate.
    if (this.host.navMenu.isOpen) {
      this.host.navMenu.close();
      return;
    }
    if (tap.tapX === null) return;
    // A click that selects text does nothing (§6.3).
    try {
      if (window.getSelection()?.toString() !== '') return;
    } catch {
      // No selection API: proceed.
    }
    const rect = this.host.screenEl.getBoundingClientRect();
    const midX = rect.left + rect.width / 2;
    if (tap.tapX >= midX) this.host.next();
    else this.host.prev();
  };

  _onHashChange = (): void => {
    if (this.host.deck === null) return;
    const next = stateFromHash(this.host.deck, this.host.currentHash(), this.host.state.zoom);
    if (next.screenIndex !== this.host.state.screenIndex || next.stepIndex !== this.host.state.stepIndex) {
      this.host.applyState(next, { animate: false, jump: true });
    }
  };
}
