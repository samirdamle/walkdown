/**
 * Deck chrome (issue #407 step 2): the controls bar and
 * progress pill, the section-jump menu, the overview grid,
 * the shortcut help, the blank overlay, the jump indicator,
 * and the overlay-internal handlers (menu/overview/help/blank
 * clicks, document/shadow focus and pointer suppression).
 * Extracted verbatim from `element.ts`; the element is the
 * composition root and this controller reaches deck state and
 * effects only through `ChromeHost`. See
 * `docs/element-decomposition.md`.
 */
import type { Deck, WalkState } from '@walkdown/core';
import type { DeckFacts } from './facts.js';
import { ShortcutHelp } from './help.js';
import { NavMenu } from './nav-menu.js';
import { OverviewGrid } from './overview.js';
import { prefersReducedMotion } from './scroll.js';

/** Pause / play icons for the auto-advance control (§6.8): inline SVGs like the chevrons (issue #145) — geometry exact, sized as a fraction of the button, never of the fitted body size. No aria-pressed: the label changes between Pause and Play, and the motion guide forbids both (a pressed "Play" would be announced). */
const AUTO_ADVANCE_PAUSE_SVG =
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M9 5v14M15 5v14"/></svg>';
const AUTO_ADVANCE_PLAY_SVG =
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l11 7-11 7"/></svg>';

/** Live state and effects the chrome controller needs from the element. */
export interface ChromeHost {
  armIdleTimer(): void;
  clearPendingJump(): void;
  clearAutoAdvanceTimers(): void;
  armAutoAdvance(): void;
  setMarkdownMode(open: boolean): void;
  autoAdvanceConfigured(): boolean;
  /** False for a joined presenter window, which never runs auto-advance (§6.8). */
  presenterMayRunAutoAdvance(): boolean;
  autoAdvanceAtEnd(): boolean;
}

export class ChromeController {
  private progressBarEl: HTMLDivElement;
  private progressTextEl: HTMLButtonElement;
  private progressCountEl: HTMLSpanElement;
  private progressCaretEl: HTMLElement;
  private progressDescEl: HTMLSpanElement;
  readonly prevBtn: HTMLButtonElement;
  readonly nextBtn: HTMLButtonElement;
  private autoAdvanceBtn: HTMLButtonElement;
  readonly navMenuEl: HTMLDivElement;
  /** The overview grid (`overview.ts`). */
  readonly overviewEl: HTMLDivElement;
  /** The shortcut help overlay (`help.ts`). */
  private helpEl: HTMLDivElement;
  readonly scrollCueEl: HTMLDivElement;
  readonly controlsEl: HTMLDivElement;
  /** The jump-by-number indicator (§6.11, issue #172). */
  private jumpEl: HTMLDivElement;
  private endNoteEl: HTMLDivElement;
  readonly restartBtn: HTMLButtonElement;
  private blankEl: HTMLDivElement;

  /** Section-jump menu (`nav-menu.ts`). */
  readonly navMenu: NavMenu;
  /** Overview grid (`overview.ts`). */
  readonly overview: OverviewGrid;
  /** Shortcut help overlay (`help.ts`). */
  readonly help: ShortcutHelp;

  /**
   * True while a tap inside an open overlay is in progress
   * (issue #278): Safari does not move focus to a `<button>`
   * on mousedown/tap, so the tap's `focusout` carries a null
   * destination — and the focusout close would hide the
   * overlay before the click fires, swallowing the
   * navigation. The suppression is armed by a pointerdown
   * inside an overlay and lasts until the tap's click lands
   * (or the next macrotask after pointerup, whichever comes
   * first): on iOS the tap's focusout arrives AFTER
   * pointerup — the compatibility mousedown is dispatched
   * after it — so clearing synchronously on pointerup (as
   * PR #280 did) leaves the focusout unsuppressed on iOS
   * while desktop Safari, whose blur lands at mousedown,
   * stays covered. A Tab-out has no preceding pointerdown,
   * so it still closes; a keydown clears the suppression
   * outright, so a Tab pressed while a disarm is pending
   * still closes. Reset on every pointerdown inside the
   * shadow tree (inside an overlay → true, elsewhere →
   * false), so a lost pointerup cannot stick the
   * suppression.
   */
  private _pointerDownInOverlay = false;
  /** Pending disarm of the #278 suppression, or null. */
  private _pointerDownInOverlayTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * The latched pause from the visible Pause control (§6.8):
   * it wins over the resume timer and over manual navigation,
   * until Play is pressed. The countdown timers themselves
   * stay on the element until DeckSession.
   */
  private _autoAdvancePaused = false;
  /**
   * Blank screen (§6.9, issue #170): 'black' | 'white' while the
   * deck is blanked, null otherwise. Blanking never changes the
   * walk state — it only covers the deck — so un-blanking
   * returns to the exact screen/step.
   */
  private _blank: 'black' | 'white' | null = null;

  constructor(
    shadow: ShadowRoot,
    deckEl: HTMLDivElement,
    screenEl: HTMLDivElement,
    hostEl: HTMLElement,
    private readonly host: ChromeHost,
  ) {
    this.progressBarEl = shadow.querySelector('.wd-progress-bar') as HTMLDivElement;
    this.progressTextEl = shadow.querySelector('.wd-progress-text') as HTMLButtonElement;
    this.progressCountEl = shadow.querySelector('.wd-progress-count') as HTMLSpanElement;
    this.progressCaretEl = shadow.querySelector('.wd-progress-caret') as unknown as HTMLElement;
    this.progressDescEl = shadow.querySelector('#wd-progress-desc') as HTMLSpanElement;
    this.prevBtn = shadow.querySelector('.wd-prev') as HTMLButtonElement;
    this.nextBtn = shadow.querySelector('.wd-next') as HTMLButtonElement;
    this.autoAdvanceBtn = shadow.querySelector('.wd-auto-advance') as HTMLButtonElement;
    this.navMenuEl = shadow.querySelector('.wd-nav-menu') as HTMLDivElement;
    this.scrollCueEl = shadow.querySelector('.wd-scroll-cue') as HTMLDivElement;
    this.controlsEl = shadow.querySelector('.wd-controls') as HTMLDivElement;
    this.jumpEl = shadow.querySelector('.wd-jump') as HTMLDivElement;
    this.endNoteEl = shadow.querySelector('.wd-end-note') as HTMLDivElement;
    this.restartBtn = shadow.querySelector('.wd-restart') as HTMLButtonElement;
    this.blankEl = shadow.querySelector('.wd-blank') as HTMLDivElement;
    this.overviewEl = shadow.querySelector('.wd-overview') as HTMLDivElement;
    this.helpEl = shadow.querySelector('.wd-help') as HTMLDivElement;
    this.navMenu = new NavMenu(this.navMenuEl, this.progressTextEl, deckEl, hostEl, {
      onOpen: () => {
        // Opening the menu clears a pending jump number
        // (§6.11): the menu owns the keys while open, and a
        // jump must not start under it.
        this.host.clearPendingJump();
        this.host.armIdleTimer();
      },
      onClose: () => this.host.armIdleTimer(),
    });
    this.overview = new OverviewGrid(
      this.overviewEl,
      this.overviewEl.querySelector('.wd-overview-grid') as HTMLDivElement,
      deckEl,
      screenEl,
      {
        onOpen: () => this.host.armIdleTimer(),
        onClose: () => this.host.armIdleTimer(),
      },
    );
    // The help list is built once here, from the shortcut
    // table — it is deck-independent, like the menu and the
    // overview, and survives a deck load (§6.12).
    this.help = new ShortcutHelp(
      this.helpEl,
      this.helpEl.querySelector('.wd-help-list') as HTMLDListElement,
      deckEl,
      screenEl,
      {
        onOpen: () => this.host.armIdleTimer(),
        onClose: () => this.host.armIdleTimer(),
      },
    );
  }

  get blank(): 'black' | 'white' | null {
    return this._blank;
  }

  get autoAdvancePaused(): boolean {
    return this._autoAdvancePaused;
  }

  /** A new deck is a new presentation: a latched pause does not carry over (§6.8). */
  resetAutoAdvancePaused(): void {
    this._autoAdvancePaused = false;
  }

  /** Register every chrome listener (connectedCallback). */
  attach(shadow: ShadowRoot): void {
    this.autoAdvanceBtn.addEventListener('click', this._onAutoAdvanceToggle);
    this.progressTextEl.addEventListener('click', this._onProgressClick);
    this.navMenuEl.addEventListener('click', this._onNavMenuClick);
    this.navMenuEl.addEventListener('keydown', this._onNavMenuKeyDown);
    this.overviewEl.addEventListener('click', this._onOverviewClick);
    this.overviewEl.addEventListener('keydown', this._onOverviewKeyDown);
    this.helpEl.addEventListener('click', this._onHelpClick);
    this.blankEl.addEventListener('click', this._onBlankClick);
    document.addEventListener('pointerdown', this._onDocumentPointerDown);
    document.addEventListener('focusin', this._onDocumentFocusIn);
    // The shadow root's own focusout is the overlays' real exit
    // path (issue #268): the document-level `focusin` never
    // fires for focus moves inside the shadow DOM, and no
    // `focusin` fires at all when focus falls to `<body>`.
    shadow.addEventListener('focusout', this._onShadowFocusOut);
    // The shadow root's own pointerdown/pointerup arm the #278
    // suppression: a press inside an overlay means the
    // focusout that follows is the tap's, not a Tab-out.
    shadow.addEventListener('pointerdown', this._onShadowPointerDown);
    shadow.addEventListener('pointerup', this._onShadowPointerUp);
    shadow.addEventListener('pointercancel', this._onShadowPointerUp);
    shadow.addEventListener('click', this._onShadowClick);
  }

  /** Remove every listener `attach` added; clear the #278 suppression. */
  detach(shadow: ShadowRoot): void {
    this.autoAdvanceBtn.removeEventListener('click', this._onAutoAdvanceToggle);
    this.progressTextEl.removeEventListener('click', this._onProgressClick);
    this.navMenuEl.removeEventListener('click', this._onNavMenuClick);
    this.navMenuEl.removeEventListener('keydown', this._onNavMenuKeyDown);
    this.overviewEl.removeEventListener('click', this._onOverviewClick);
    this.overviewEl.removeEventListener('keydown', this._onOverviewKeyDown);
    this.helpEl.removeEventListener('click', this._onHelpClick);
    this.blankEl.removeEventListener('click', this._onBlankClick);
    document.removeEventListener('pointerdown', this._onDocumentPointerDown);
    document.removeEventListener('focusin', this._onDocumentFocusIn);
    shadow.removeEventListener('focusout', this._onShadowFocusOut);
    shadow.removeEventListener('pointerdown', this._onShadowPointerDown);
    shadow.removeEventListener('pointerup', this._onShadowPointerUp);
    shadow.removeEventListener('pointercancel', this._onShadowPointerUp);
    shadow.removeEventListener('click', this._onShadowClick);
    this.clearPointerDownSuppression();
  }

  /** Chrome for an empty deck: no progress, no end note, overlays closed and unsynced. */
  syncEmpty(): void {
    this.prevBtn.disabled = true;
    this.nextBtn.disabled = true;
    this.progressBarEl.style.width = '0%';
    this.progressCountEl.textContent = '';
    this.progressCaretEl.hidden = true;
    this.progressDescEl.textContent = '';
    this.endNoteEl.hidden = true;
    this.navMenu.close(false);
    this.navMenu.sync(null, null, -1);
    this.overview.close(false);
    this.overview.sync(null, null, -1);
    this.scrollCueEl.classList.remove('wd-scroll-cue--visible');
  }

  /** Chrome for a rendered screen: progress, pill, prev/next, end note, pause control, menu/overview sync. */
  sync(deck: Deck, facts: DeckFacts, state: WalkState): void {
    // The progress bar counts steps, not screens (§1.3); the pill
    // shows the screen count instead (issue #282).
    const { current, total } = facts.progress(state);
    this.progressBarEl.style.width = total > 0 ? `${(current / total) * 100}%` : '0%';
    const screenNumber = state.screenIndex + 1;
    const screenTotal = facts.screens.length;
    // The button's accessible name IS its visible text ("23 / 26",
    // §6.6, issue #82): no aria-label, so a voice-control user
    // saying "click 23 / 26" matches it (WCAG 2.5.3 Label in Name).
    // The extra context is an accessible description instead —
    // aria-describedby points at the visually-hidden span, so it
    // is announced after the name and can be skipped, never
    // packed into the label. The span sits outside the button,
    // so its text changes do not trigger the button's aria-live.
    // The count goes in its own span so the decorative caret
    // after it (issue #332) survives every render; the caret
    // is aria-hidden and text-free, so the name stays the count.
    this.progressCountEl.textContent = `${screenNumber} / ${screenTotal}`;
    this.progressCaretEl.hidden = false;
    this.progressDescEl.textContent = `Screen ${screenNumber} of ${screenTotal}. Activate to jump to a screen.`;
    this.prevBtn.disabled = facts.isAtStart(state);
    this.nextBtn.disabled = facts.isAtEnd(state);
    this.endNoteEl.hidden = !facts.isAtEnd(state);
    // The pause control follows the same render (§6.8): it
    // appears only on auto-advance decks, and disables at the
    // last step, where there is nothing to advance to.
    this.updateAutoAdvanceButton();
    this.navMenu.sync(deck, facts, facts.sectionIndexOfScreen(state.screenIndex));
    this.overview.sync(deck, facts, state.screenIndex);
  }

  /** Any navigation dismisses the menu and the overview (§6.6, §6.10). */
  closeOnNavigate(): void {
    if (this.navMenu.isOpen) this.navMenu.close();
    // And the overview (§6.10): a navigation from anywhere
    // else (presenter, timer, deep link) moves the walk on,
    // and the grid's highlight would be stale.
    if (this.overview.isOpen) this.overview.close();
  }

  // --- Auto-advance control (§6.8, issue #167) -------------------------

  /** The visible Pause / Resume control (§6.8, motion guide WCAG 2.2.2): a latched pause. */
  toggleAutoAdvance = (): void => {
    this._autoAdvancePaused = !this._autoAdvancePaused;
    this.updateAutoAdvanceButton();
    if (this._autoAdvancePaused) {
      this.host.clearAutoAdvanceTimers();
    } else {
      this.host.armAutoAdvance();
    }
  };

  private _onAutoAdvanceToggle = (): void => {
    this.toggleAutoAdvance();
  };

  /**
   * Keep the pause control honest: hidden unless the deck
   * configures auto-advance and this element may run it
   * (not reduced motion, not a joined presenter window);
   * disabled at the last step, where there is nothing to
   * advance to; label and icon follow the latch. No
   * `aria-pressed`: the label changes between Pause and
   * Play, and the motion guide forbids both at once.
   */
  updateAutoAdvanceButton(): void {
    const show =
      this.host.autoAdvanceConfigured() &&
      this.host.presenterMayRunAutoAdvance() &&
      !prefersReducedMotion();
    this.autoAdvanceBtn.hidden = !show;
    if (!show) return;
    const atEnd = this.host.autoAdvanceAtEnd();
    this.autoAdvanceBtn.disabled = atEnd;
    this.autoAdvanceBtn.setAttribute(
      'aria-label',
      this._autoAdvancePaused ? 'Resume auto-advance' : 'Pause auto-advance',
    );
    this.autoAdvanceBtn.innerHTML = this._autoAdvancePaused ? AUTO_ADVANCE_PLAY_SVG : AUTO_ADVANCE_PAUSE_SVG;
  }

  // --- Blank screen (§6.9, issue #170) --------------------------------

  /**
   * Set the blank state. Blanking closes the menu (the overlay
   * covers everything, so an open menu underneath would be
   * invisible and unreachable), clears a pending jump number
   * (digits are swallowed while blanked, §6.11, so no jump
   * can start under the blank), and clears the auto-advance
   * countdown at once (the deck must not advance underneath a
   * blacked-out screen — the delay gate in
   * `_autoAdvanceDelayMs` also keeps the resume timer from
   * firing while blanked). Un-blanking re-arms auto-advance
   * with a fresh delay from the current screen. A no-op when
   * the state does not change.
   */
  setBlank(next: 'black' | 'white' | null): void {
    if (next === this._blank) return;
    this._blank = next;
    if (next !== null) {
      if (this.navMenu.isOpen) this.navMenu.close();
      // Blanking from an open overview (§6.10): the blank
      // covers everything, so an open grid underneath would
      // be invisible and unreachable — close it first, and
      // the blank owns the screen (the presenter wants the
      // deck hidden, not a grid hidden under a blank).
      if (this.overview.isOpen) this.overview.close(false);
      // Closing the help first (§6.12): a help list hidden
      // under the blank would be invisible and unreachable —
      // the same rule as the overview above. close(false):
      // the blank owns the screen now, and the help's focus
      // return is skipped the same way the overview's is.
      if (this.help.isOpen) this.help.close(false);
      this.host.clearPendingJump();
      this.host.clearAutoAdvanceTimers();
    }
    this._updateBlankOverlay();
    if (next === null) this.host.armAutoAdvance();
  }

  /** Show or hide the overlay for the current blank state. */
  private _updateBlankOverlay(): void {
    this.blankEl.hidden = this._blank === null;
    this.blankEl.classList.toggle('wd-blank--white', this._blank === 'white');
  }

  /**
   * A click on the overlay un-blanks — and does not navigate
   * (§6.9): the overlay covers the screen, so the
   * tap-to-navigate handler never sees it.
   */
  private _onBlankClick = (): void => {
    this.setBlank(null);
  };

  // --- Overview grid (§6.10, issue #171) --------------------------------

  /**
   * Open or close the overview grid. Opening closes the menu
   * first (the blanking precedent, §6.9 — one overlay at a
   * time), clears a pending jump number (digits are swallowed
   * while the grid is open, §6.11, so no jump can start under
   * it), and clears the auto-advance countdown at once (the
   * deck must not advance underneath a presenter picking a
   * screen — the gate in `_autoAdvanceDelayMs` also keeps the
   * resume timer from firing while open). Closing re-arms
   * auto-advance with a fresh delay from the current screen.
   * A no-op when the state does not change.
   */
  setOverview(open: boolean): void {
    if (open === this.overview.isOpen) return;
    if (open) {
      if (this.navMenu.isOpen) this.navMenu.close();
      // Opening the grid closes the help first (§6.12): one
      // overlay at a time — the same rule as the menu above.
      // close(false): the grid's open() moves focus to the
      // current tile, so the help's focus return is skipped.
      if (this.help.isOpen) this.help.close(false);
      this.host.clearPendingJump();
      this.host.clearAutoAdvanceTimers();
      this.overview.open();
    } else {
      this.overview.close();
      this.host.armAutoAdvance();
    }
  }

  /**
   * Any click inside the grid closes it (§6.10, issue #290).
   * The anchor's default action — the hash navigation — runs
   * regardless: hiding the grid cannot swallow a click that
   * was already generated (the old failure was the grid
   * hiding between the press and the click, so no click was
   * generated at all). A click on the backdrop, not on a
   * tile, just closes it. The dialog covers the deck, so
   * every click while it is open lands inside it — tile or
   * backdrop — and this one listener closes on either.
   */
  private _onOverviewClick = (): void => {
    this.overview.close();
  };

  /** Arrow/Home/End/PageUp/PageDown/Enter/Space inside the grid are the grid's own navigation (§6.10). */
  private _onOverviewKeyDown = (e: KeyboardEvent): void => {
    this.overview.handleKeyDown(e);
  };

  // --- Shortcut help (§6.12, issue #173) ------------------------------

  /**
   * Open or close the shortcut help overlay. Opening closes
   * the menu and the overview first (one overlay at a time —
   * the #171 precedent), clears a pending jump number
   * (digits are swallowed while the help is open, §6.11, so
   * no jump can start under it), and clears the auto-advance
   * countdown at once (the deck must not advance underneath
   * a presenter reading the list — the gate in
   * `_autoAdvanceDelayMs` also keeps the resume timer from
   * firing while open). Closing re-arms auto-advance with a
   * fresh delay from the current screen. A no-op when the
   * state does not change. The help survives a navigation:
   * its content is deck-independent (§6.12), so unlike the
   * overview (§6.10) there is no stale highlight to close
   * for.
   */
  setHelp(open: boolean): void {
    if (open === this.help.isOpen) return;
    if (open) {
      if (this.navMenu.isOpen) this.navMenu.close();
      if (this.overview.isOpen) this.overview.close(false);
      this.host.clearPendingJump();
      this.host.clearAutoAdvanceTimers();
      this.help.open();
    } else {
      this.help.close();
      this.host.armAutoAdvance();
    }
  }

  /**
   * A click anywhere on the help overlay closes it (§6.12):
   * the list is static text, so there is nothing to click
   * into — the overlay is its own backdrop.
   */
  private _onHelpClick = (): void => {
    this.setHelp(false);
  };

  // --- Jump indicator (§6.11, issue #172) ------------------------------

  /**
   * Update the jump indicator for the current pending number:
   * the typed digits, in a small pill of their own — visible
   * while a jump is pending, hidden otherwise. `role="status"`
   * is the polite live region (the accessibility guide's
   * standard urgency, §8): a screen reader announces the
   * digits as they are typed, at the next graceful break.
   */
  updateJumpIndicator(pendingJump: string | null): void {
    this.jumpEl.hidden = pendingJump === null;
    this.jumpEl.textContent = pendingJump ?? '';
  }

  // --- Navigation menu (§6.6) -------------------------------------------

  private _onProgressClick = (): void => {
    this.navMenu.toggle();
  };

  /**
   * Any click inside the menu closes it (§6.6, issue #287).
   * The anchor's default action — the hash navigation — runs
   * regardless: hiding the menu cannot swallow a click that
   * was already generated (the old failure was the menu
   * hiding between the press and the click, so no click was
   * generated at all). A click on the menu background, not on
   * an item, just closes it. The exceptions are the two
   * buttons: "All screens (O)" (issue #328) opens the
   * overview grid instead — closing the menu and moving
   * focus to the current tile, exactly as `O` does — and
   * "View markdown (M)" (issue #329) enters Markdown mode,
   * closing the menu and moving focus into the editor,
   * exactly as `M` does. Neither opens while the deck is
   * blanked, where the blank owns the screen (§6.10,
   * §6.13).
   */
  private _onNavMenuClick = (e: MouseEvent): void => {
    const target = e.target as Element | null;
    if (this._blank === null && target?.closest('.wd-nav-menu-item--all-screens') !== null) {
      this.setOverview(true);
      return;
    }
    if (this._blank === null && target?.closest('.wd-nav-menu-item--view-markdown') !== null) {
      this.host.setMarkdownMode(true);
      return;
    }
    this.navMenu.close();
  };

  /** Arrow/Home/End/Tab keys inside the menu are the menu's own navigation (§6.6, issue #72) — Tab closes it (issue #287). */
  private _onNavMenuKeyDown = (e: KeyboardEvent): void => {
    this.navMenu.handleKeyDown(e);
  };

  /** A click/tap outside the deck closes the menu (§6.6). */
  private _onDocumentPointerDown = (e: PointerEvent): void => {
    this.navMenu.handleOutsidePointerDown(e);
  };

  /** Focus landing outside the help overlay closes it (§6.12). The menu is not here (issue #287) and neither is the grid (issue #290): neither has a focus-based close at all — their Tab-out closes are keydowns, not focus events. This is the backstop for focus landing on an element outside the deck — the shadow-root focusout handler below is the real exit path (issue #268). */
  private _onDocumentFocusIn = (e: FocusEvent): void => {
    this.help.handleFocusIn(e);
  };

  /**
   * Focus leaving the help overlay closes it (§6.12, issue #268).
   * The menu is not here (issue #287) and neither is the grid
   * (issue #290): neither has a focus-based close at all, so
   * a tap's focusout — null destination or otherwise — can
   * never hide them before the click.
   * The document-level `focusin` close never fires for focus moves inside
   * the deck's shadow DOM — Chromium only delivers those to listeners
   * inside the tree — and no `focusin` fires at all when focus falls to
   * `<body>`. So the exit is caught here, on the shadow root's `focusout`,
   * where the real destination is `relatedTarget` (null when focus leaves
   * the tab order for `<body>`). A null destination with the window
   * blurred (alt-tab) is not a Tab-out: `document.hasFocus()` is false
   * then, and the overlay stays up for the presenter's return. The close
   * yanks focus back to the trigger / screen region, which cancels the
   * Tab's pending destination — the close runs during the focusout
   * dispatch, before the new element is focused (probed in Chromium 141).
   * (`ShadowRoot.addEventListener` only types `slotchange`, so the
   * handler takes `Event` and narrows it here.)
   */
  private _onShadowFocusOut = (e: Event): void => {
    const focusEvent = e as FocusEvent;
    if (focusEvent.relatedTarget === null && !this._documentHasFocus()) return;
    // A tap inside an overlay is in progress (issue #278):
    // this focusout is the tap's own — Safari fires it with
    // a null destination because the tap never moved focus to
    // the button — not a Tab-out. Suppress the close and let
    // the click land; the click either navigates (closing the
    // overlay itself) or misses, and the overlay stays up.
    // On iOS the focusout arrives after pointerup, so the
    // suppression lasts until the click, not just while the
    // pointer is down.
    if (this._pointerDownInOverlay) return;
    this.help.handleFocusOut(focusEvent);
  };

  /** Clear the #278 suppression and cancel any pending disarm. */
  clearPointerDownSuppression(): void {
    this._pointerDownInOverlay = false;
    if (this._pointerDownInOverlayTimer !== null) {
      clearTimeout(this._pointerDownInOverlayTimer);
      this._pointerDownInOverlayTimer = null;
    }
  }

  /**
   * Schedule the #278 suppression to end on the next
   * macrotask — the fallback disarm for a press that
   * produces no click (a scroll attempt, a press dragged
   * off). The tap's own focusout and click are dispatched
   * synchronously in the same task as the pointerup, so the
   * timer cannot fire before them; a later user action (a
   * Tab) runs in a later task, after the timer.
   */
  private _schedulePointerDownSuppressionDisarm(): void {
    if (this._pointerDownInOverlayTimer !== null) return;
    this._pointerDownInOverlayTimer = setTimeout(() => {
      this._pointerDownInOverlayTimer = null;
      this._pointerDownInOverlay = false;
    }, 0);
  }

  /**
   * A pointer press inside the shadow tree arms the #278
   * suppression for the help: a press inside the help means
   * the focusout that follows is the tap's, not a Tab-out.
   * (The menu is not armed here — issue #287 — and neither
   * is the grid — issue #290: neither has a focusout close,
   * so there is nothing to suppress.) A press anywhere else
   * in the deck disarms it — a tap on the screen while the
   * help is open must still close it (it only closes). The
   * listener sits on the shadow root (inside the tree), so
   * `e.target` is the real element, not the retargeted
   * host the document-level listener sees. A new press
   * cancels any pending disarm first, or the timer would
   * clear the flag while this press is still down.
   */
  private _onShadowPointerDown = (e: Event): void => {
    this.clearPointerDownSuppression();
    const target = (e as PointerEvent).target as Node | null;
    this._pointerDownInOverlay = target !== null && this.helpEl.contains(target);
  };

  /**
   * The press is over — but the #278 suppression does NOT end
   * here: on iOS the tap's focusout arrives after pointerup,
   * so the suppression lasts until the click lands (the
   * shadow click listener clears it) or the next macrotask
   * (the fallback timer), whichever comes first.
   */
  private _onShadowPointerUp = (): void => {
    this._schedulePointerDownSuppressionDisarm();
  };

  /**
   * The tap's click landed: the #278 suppression has served
   * its purpose — clear it (and cancel the fallback timer)
   * so a later Tab-out is never swallowed.
   */
  private _onShadowClick = (): void => {
    this.clearPointerDownSuppression();
  };

  /**
   * `document.hasFocus()`, guarded: a missing document (or a throw) reads
   * as focused, so a Tab-out still closes the overlay.
   */
  private _documentHasFocus(): boolean {
    try {
      return typeof document !== 'undefined' && document.hasFocus();
    } catch {
      return true;
    }
  }
}
