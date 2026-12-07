/**
 * The overview grid (spec §6.10, issue #171).
 *
 * A bird's-eye grid of the deck's screens — one tile per
 * screen — opened with `O`, for jumping to a screen you can
 * picture. The tiles are title tiles (screen number, title,
 * Section), not live mini-renders: rendering 26 screens at
 * small scale on every open would mean 26 render passes
 * against the fit (and static snapshots of video panels,
 * timers, and stack piles to keep inert), while the titles
 * are what a presenter navigates by — every demo screen has
 * one, and the fallback chain below covers the ones that do
 * not. Opening the grid is one DOM build (or none, when the
 * deck has not changed) and never touches the fit or the
 * walk state.
 *
 * The element owns the overlay state machine (open/close,
 * the `O` key, precedence against the menu and the blank,
 * the auto-advance gate); this module owns the grid's DOM,
 * its roving selection, and its keyboard model. The pattern
 * follows the navigation menu (`nav-menu.ts`): the element
 * tells it the current deck and hands it navigation
 * callbacks.
 */
import type { Deck, Screen } from '@walkdown/core';
import type { DeckFacts } from './facts.js';

/** Fallback column count when the grid's layout is unmeasurable (jsdom: no layout). */
const FALLBACK_COLUMNS = 4;
/** Fallback visible rows when the grid's layout is unmeasurable — a page is columns × rows. */
const FALLBACK_ROWS = 2;
/** Longest tile title taken from a panel's plain text (characters, including the ellipsis). */
const TILE_TITLE_MAX = 80;

export interface OverviewCallbacks {
  /** A tile was chosen — jump to the first step of that screen. */
  onJump(screenIndex: number): void;
  /** The grid opened — the element re-arms its idle timer. */
  onOpen(): void;
  /** The grid closed — the element re-arms its idle timer, so the bar hides again after the interval (§6.5, issue #169). */
  onClose(): void;
}

/**
 * A tile's title: the screen title; else the first non-empty
 * panel's plain text, truncated; else `Screen N`. A video-only
 * screen has no text at all, so the chain must reach the
 * number — an empty title is never a tile.
 */
export function overviewTileTitle(screen: Screen, screenIndex: number): string {
  if (screen.title !== undefined && screen.title !== '') return screen.title;
  for (const panel of screen.panels) {
    const text = panel.text.trim().replace(/\s+/g, ' ');
    if (text !== '') {
      return text.length > TILE_TITLE_MAX ? `${text.slice(0, TILE_TITLE_MAX - 1)}…` : text;
    }
  }
  return `Screen ${screenIndex + 1}`;
}

export class OverviewGrid {
  private _open = false;
  /** The deck the tiles were built for. */
  private _overviewDeck: Deck | null = null;
  /** Last sync's deck + facts, so open/close can re-sync visibility. */
  private _syncDeck: Deck | null = null;
  private _syncFacts: DeckFacts | null = null;
  /** The deck's current screen (the highlighted tile). */
  private _current = -1;
  /** The selected tile (where keyboard focus is) — the roving tabindex. */
  private _selected = 0;
  /**
   * True while `_build` is replacing the tiles (issue #268):
   * removing the focused tile fires a `focusout` with a null
   * destination — indistinguishable from a Tab-out at dispatch
   * time (the tile is still parented in the grid, so neither
   * `isConnected` nor `contains` separates the two cases) —
   * but the grid survives a deck load (§6.10), so that
   * focusout must not close it. `sync()` re-selects a tile
   * right after the rebuild.
   */
  private _rebuilding = false;

  /**
   * @param overviewEl the `.wd-overview` element (the dialog).
   * @param gridEl the `.wd-overview-grid` element (the tiles' container).
   * @param deckEl the `.wd-deck` element (carries the overview-open class).
   * @param screenEl the `.wd-screen` element — focus returns here on close.
   */
  constructor(
    private readonly _overviewEl: HTMLDivElement,
    private readonly _gridEl: HTMLDivElement,
    private readonly _deckEl: HTMLDivElement,
    private readonly _screenEl: HTMLDivElement,
    private readonly _callbacks: OverviewCallbacks,
  ) {}

  get isOpen(): boolean {
    return this._open;
  }

  /**
   * Sync the grid's tiles, the current screen's marking, and
   * the overview-open class (§6.10). Called on every render
   * and whenever the grid opens or closes. A rebuild (new
   * deck) while the grid is open re-selects the current
   * screen's tile: the old tiles are gone, so the roving
   * tabindex must land somewhere valid.
   */
  sync(deck: Deck | null, facts: DeckFacts | null, currentScreenIndex: number): void {
    this._syncDeck = deck;
    this._syncFacts = facts;
    this._current = currentScreenIndex;
    this._rebuilding = true;
    let rebuilt: boolean;
    try {
      rebuilt = this._build(deck, facts);
    } finally {
      this._rebuilding = false;
    }
    this._updateCurrent();
    this._overviewEl.hidden = !this._open;
    this._deckEl.classList.toggle('wd-deck--overview-open', this._open);
    if (rebuilt && this._open) this._select(this._current < 0 ? 0 : this._current, { focus: true });
  }

  /** Open the grid and move focus into it — the current screen's tile (§6.10). */
  open(): void {
    this._open = true;
    this.sync(this._syncDeck, this._syncFacts, this._current);
    this._select(this._current < 0 ? 0 : this._current, { focus: true });
    this._callbacks.onOpen();
  }

  /** Close the grid; focus returns to the screen region (§6.10). */
  close(returnFocus = true): void {
    if (!this._open) return;
    this._open = false;
    this.sync(this._syncDeck, this._syncFacts, this._current);
    if (returnFocus) this._screenEl.focus();
    this._callbacks.onClose();
  }

  /**
   * Arrow-key navigation inside the grid (§6.10, `spatial-navigation`
   * guide): the grid is a 2D spatial widget, so the keys move by
   * visual position — Left/Right stay inside the visual row,
   * Up/Down move one visual row (the live column count, from
   * the grid's own geometry at keypress time, never a cached
   * assumption), PageUp/PageDown move one visible page, Home/End
   * jump to the first/last tile, and Enter/Space jump to the
   * selected tile. There is no wrapping: at a grid edge there is
   * no candidate in that direction, so the handler returns false
   * and the browser scrolls the grid natively instead of the
   * handler preventing it (spatial guide rule 2). Modifier keys
   * are never intercepted. Returns true when a move or a jump
   * happened — the caller stops the event; false when the key
   * is not a grid key, or there is no candidate.
   */
  handleKeyDown(e: KeyboardEvent): boolean {
    if (!this._open) return false;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
    const tiles = this._tiles();
    if (tiles.length === 0) return false;
    const count = tiles.length;
    const columns = this._columns();
    const i = this._selected;
    let next = -1;
    let jump = false;
    switch (e.key) {
      case 'ArrowRight':
        // The next tile in the row — not across a row boundary:
        // the next row's first tile is not "right" of this row's
        // last tile, so at the row's end there is no candidate.
        next = i % columns === columns - 1 || i + 1 >= count ? -1 : i + 1;
        break;
      case 'ArrowLeft':
        next = i % columns === 0 ? -1 : i - 1;
        break;
      case 'ArrowDown':
        next = i + columns >= count ? -1 : i + columns;
        break;
      case 'ArrowUp':
        next = i - columns < 0 ? -1 : i - columns;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = count - 1;
        break;
      case 'PageDown': {
        const page = this._pageSize();
        next = Math.min(count - 1, i + page);
        if (next === i) next = -1;
        break;
      }
      case 'PageUp': {
        const page = this._pageSize();
        next = Math.max(0, i - page);
        if (next === i) next = -1;
        break;
      }
      case 'Enter':
      case ' ':
        // Space is Enter here (§6.10): it jumps to the selected
        // tile, handled explicitly (not left to the button's
        // native keyup activation) so the jump is identical in
        // every environment — and so the keydown's scroll never
        // fires first.
        jump = true;
        break;
      default:
        return false;
    }
    if (jump) {
      e.preventDefault();
      e.stopPropagation();
      const screenIndex = Number(tiles[i]?.getAttribute('data-screen') ?? 0);
      // Close first so a no-op jump (already on this screen)
      // still dismisses the grid (the menu's rule, §6.6).
      this.close();
      this._callbacks.onJump(screenIndex);
      return true;
    }
    if (next < 0) return false;
    e.preventDefault();
    e.stopPropagation();
    this._select(next, { focus: true });
    return true;
  }

  /** A tile click jumps to that screen and closes the grid (§6.10); a click anywhere that is not a tile dismisses it. */
  handleTileClick(e: MouseEvent): void {
    if (!this._open) return;
    const tile = (e.target as Element | null)?.closest?.('.wd-overview-tile') as HTMLElement | null;
    if (tile !== null) {
      const screenIndex = Number(tile.getAttribute('data-screen') ?? 0);
      // Close first so a no-op jump (already on this screen)
      // still dismisses the grid (the menu's rule, §6.6).
      this.close();
      this._callbacks.onJump(screenIndex);
      return;
    }
    this.close();
  }

  /**
   * Focus landing outside the grid closes it (§6.10). `focusin`
   * is composed, so the real target is the first entry of the
   * composed path — `e.target` retargets to the host for focus
   * inside the Shadow DOM, which would read as "outside" for
   * every tile. Closing returns focus to the screen region,
   * like every other close path (§6.10) — the Tab's natural
   * destination is overridden in favour of that uniform
   * behaviour (the menu's rule, §6.6).
   * This is the backstop for focus landing on an element
   * outside the deck (issue #268): the document-level
   * `focusin` never fires for focus moves inside the deck's
   * shadow DOM, so the real exit path is `handleFocusOut`.
   */
  handleFocusIn(e: FocusEvent): void {
    if (!this._open) return;
    const path = e.composedPath();
    const target = (path.length > 0 ? path[0] : e.target) as Node | null;
    if (target === null || target === undefined) return;
    if (!this._overviewEl.contains(target)) this.close();
  }

  /**
   * Focus leaving the grid closes it (§6.10, issue #268). The
   * document-level `focusin` close never fires for focus moves
   * inside the deck's shadow DOM — Chromium only delivers
   * those to listeners inside the tree — and no `focusin`
   * fires at all when focus falls to `<body>`, so the grid
   * had no keyboard recovery from a Tab-out at all (Escape
   * never reaches the deck with focus on `<body>`). The exit
   * is caught on the shadow root's `focusout`, where the
   * destination is `relatedTarget` (null when focus leaves
   * the tab order). Focus staying inside the grid keeps it
   * open. Closing returns focus to the screen region, like
   * every other close path (§6.10); the close runs during
   * the focusout dispatch, so the yank cancels the Tab's
   * pending destination.
   */
  handleFocusOut(e: FocusEvent): void {
    if (!this._open || this._rebuilding) return;
    const next = e.relatedTarget as Node | null;
    if (next !== null && this._overviewEl.contains(next)) return;
    this.close();
  }

  /** The grid's tiles, in screen order. */
  private _tiles(): HTMLButtonElement[] {
    return Array.from(this._gridEl.querySelectorAll('.wd-overview-tile')) as HTMLButtonElement[];
  }

  /**
   * The live column count, from the grid's own geometry at
   * keypress time (spatial guide: "Determine focus candidate
   * positions from live bounding geometries while handling
   * each keypress"). For a uniform grid the count is exact:
   * grid width = columns × tile + (columns − 1) × gap, so
   * (width + gap) / (tile + gap) is the column count. The
   * fallback (4) covers layouts that cannot be measured
   * (jsdom: no layout), where the tests pin it.
   */
  private _columns(): number {
    const tile = this._gridEl.querySelector('.wd-overview-tile') as HTMLElement | null;
    const gw = this._gridEl.clientWidth;
    const tw = tile?.offsetWidth ?? 0;
    if (tile !== null && gw > 0 && tw > 0) {
      const gap = Number.parseFloat(getComputedStyle(this._gridEl).columnGap) || 0;
      return Math.max(1, Math.round((gw + gap) / (tw + gap)));
    }
    return FALLBACK_COLUMNS;
  }

  /**
   * Tiles per visible page: columns × visible rows, from the
   * scroller's (the overview element's) live height and a
   * tile's height. The fallback (columns × 2) covers
   * unmeasurable layouts (jsdom).
   */
  private _pageSize(): number {
    const columns = this._columns();
    const tile = this._gridEl.querySelector('.wd-overview-tile') as HTMLElement | null;
    const gh = this._overviewEl.clientHeight;
    const th = tile?.offsetHeight ?? 0;
    let rows = FALLBACK_ROWS;
    if (tile !== null && gh > 0 && th > 0) {
      const gap = Number.parseFloat(getComputedStyle(this._gridEl).rowGap) || 0;
      rows = Math.max(1, Math.round((gh + gap) / (th + gap)));
    }
    return columns * rows;
  }

  /**
   * Move the roving selection (spatial guide: the active item
   * has `tabindex="0"`, the rest `-1`) and focus it, scrolling
   * it into view so it stays fully visible. The tiles are
   * native buttons, so their names are their visible text —
   * no composite-widget roles are asserted for them (the
   * grid's rows are whatever the responsive auto-fill makes
   * them, so no honest `row` structure exists to expose).
   */
  private _select(index: number, opts: { focus: boolean }): void {
    const tiles = this._tiles();
    if (tiles.length === 0) return;
    const clamped = Math.max(0, Math.min(index, tiles.length - 1));
    for (const tile of tiles) tile.tabIndex = -1;
    const tile = tiles[clamped];
    if (tile === undefined) return;
    tile.tabIndex = 0;
    this._selected = clamped;
    if (opts.focus) {
      tile.focus();
      // jsdom has no scrollIntoView: the call is optional, so
      // a real browser scrolls the focused tile into view and
      // the tests (which cannot observe scrolling) skip it.
      tile.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }

  /** Mark the deck's current screen's tile (background highlight + `aria-current`, the menu's treatment, §6.6). */
  private _updateCurrent(): void {
    for (const [i, tile] of this._tiles().entries()) {
      const isCurrent = i === this._current;
      tile.classList.toggle('wd-overview-tile--current', isCurrent);
      if (isCurrent) tile.setAttribute('aria-current', 'true');
      else tile.removeAttribute('aria-current');
    }
  }

  /** Build the tiles for a new deck (built with the DOM API, so screen titles need no escaping). Returns true when it rebuilt. */
  private _build(deck: Deck | null, facts: DeckFacts | null): boolean {
    if (deck === null || facts === null) {
      this._gridEl.replaceChildren();
      this._overviewDeck = null;
      return true;
    }
    if (deck === this._overviewDeck) return false;
    this._overviewDeck = deck;
    this._gridEl.replaceChildren();
    for (let i = 0; i < facts.screens.length; i++) {
      const screen = facts.screens[i];
      if (screen === undefined) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wd-overview-tile';
      btn.dataset.screen = String(i);
      const num = document.createElement('span');
      num.className = 'wd-overview-tile-number';
      num.textContent = String(i + 1);
      const title = document.createElement('span');
      title.className = 'wd-overview-tile-title';
      title.textContent = overviewTileTitle(screen, i);
      btn.append(num, title);
      const section = facts.sectionOfScreen(i);
      if (section?.title !== undefined && section.title !== '') {
        const sec = document.createElement('span');
        sec.className = 'wd-overview-tile-section';
        sec.textContent = section.title;
        btn.append(sec);
      }
      btn.tabIndex = -1;
      this._gridEl.appendChild(btn);
    }
    return true;
  }
}
