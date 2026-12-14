/**
 * The section-jump navigation menu (spec §6.6).
 *
 * Owns the menu's DOM, its open state, and which deck it was
 * built for; the element only tells it the current deck and
 * Section and hands it open/close callbacks. Navigation is the
 * items themselves: each jump item is a real anchor to the
 * deck's deep link (`#/N/1`, the last item to the last screen's
 * last step), so the browser's native activation plus the
 * deck's hash router does the jump — no item carries any
 * handler of any kind (issue #287). The first item, "View
 * markdown (M)", is a real button that enters Markdown mode
 * (issue #329; moved to the top in issue #359), and the
 * second, "All screens (O)", is a real button that opens the
 * overview grid (issue #328) — the
 * element's one menu-level click listener routes both, so
 * they too carry no handler of their own.
 * Sections never change mid-walk, so the items are rebuilt
 * only for a new deck.
 */
import { stepsForScreen } from '@walkdown/core';
import type { Deck } from '@walkdown/core';
import type { DeckFacts } from './facts.js';

/** One jump item, in order: First screen, one per Section, Last screen. (The "View markdown (M)" and "All screens (O)" buttons are prepended at build time, in that order — they enter Markdown mode / open the overview grid, they do not jump.) */
export interface NavMenuTarget {
  label: string;
  kind: 'first' | 'section' | 'last';
  screenIndex: number;
  sectionIndex?: number;
  /** The item's keyboard shortcut, shown muted after the label (§6.6, issue #328): Home for First, End for Last. */
  shortcut?: 'Home' | 'End';
}

/**
 * The menu's targets, in order: First screen, one item per
 * Section (the Section's name, in deck order), Last screen.
 * A Section jumps to the first step of its first screen; a
 * Section with no title is labelled `Section N` (§6.6).
 */
export function navMenuTargets(deck: Deck, facts: DeckFacts): NavMenuTarget[] {
  const items: NavMenuTarget[] = [{ label: 'First screen', kind: 'first', screenIndex: 0, shortcut: 'Home' }];
  deck.sections.forEach((section, i) => {
    const first = section.screens[0];
    if (first === undefined) return;
    const screenIndex = facts.screens.indexOf(first);
    if (screenIndex < 0) return;
    items.push({ label: section.title ?? `Section ${i + 1}`, kind: 'section', screenIndex, sectionIndex: i });
  });
  items.push({ label: 'Last screen', kind: 'last', screenIndex: facts.screens.length - 1, shortcut: 'End' });
  return items;
}

export interface NavMenuCallbacks {
  /** The menu opened — the element re-arms its idle timer. */
  onOpen(): void;
  /** The menu closed — the element re-arms its idle timer, so the bar hides again after the interval (§6.5, issue #169). */
  onClose(): void;
}

export class NavMenu {
  private _open = false;
  /** The deck the menu items were built from. */
  private _menuDeck: Deck | null = null;
  /** Last sync's deck + current Section, so open/close can re-sync visibility. */
  private _syncDeck: Deck | null = null;
  private _syncSectionIndex = -1;

  /**
   * @param menuEl the `.wd-nav-menu` element.
   * @param triggerEl the screen-count indicator that opens the menu.
   * @param deckEl the `.wd-deck` element (carries the nav-open class).
   * @param host the custom element itself — a click outside it closes the menu.
   */
  constructor(
    private readonly _menuEl: HTMLDivElement,
    private readonly _triggerEl: HTMLButtonElement,
    private readonly _deckEl: HTMLDivElement,
    private readonly _host: HTMLElement,
    private readonly _callbacks: NavMenuCallbacks,
  ) {}

  get isOpen(): boolean {
    return this._open;
  }

  /**
   * Sync the menu's items, the trigger's expanded state, and the
   * current Section's marking (§6.6). Called on every render
   * and whenever the menu opens or closes.
   */
  sync(deck: Deck | null, facts: DeckFacts | null, currentSectionIndex: number): void {
    this._syncDeck = deck;
    this._syncSectionIndex = currentSectionIndex;
    this._build(deck, facts);
    for (const btn of Array.from(this._menuEl.querySelectorAll('.wd-nav-menu-item'))) {
      const sectionIndex = btn.getAttribute('data-section');
      const isCurrent = sectionIndex !== null && Number(sectionIndex) === currentSectionIndex;
      btn.classList.toggle('wd-nav-menu-item--current', isCurrent);
      if (isCurrent) btn.setAttribute('aria-current', 'true');
      else btn.removeAttribute('aria-current');
    }
    this._menuEl.hidden = !this._open;
    this._triggerEl.setAttribute('aria-expanded', String(this._open));
    this._deckEl.classList.toggle('wd-deck--nav-open', this._open);
  }

  /** Open the menu and move focus into it — the current Section's item, or the first item (§6.6). */
  open(): void {
    this._open = true;
    this.sync(this._syncDeck, null, this._syncSectionIndex);
    const current = this._menuEl.querySelector('.wd-nav-menu-item--current') as HTMLElement | null;
    const first = this._menuEl.querySelector('.wd-nav-menu-item') as HTMLElement | null;
    (current ?? first)?.focus();
    this._callbacks.onOpen();
  }

  /** Close the menu; focus returns to the indicator (§6.6). */
  close(focusTrigger = true): void {
    if (!this._open) return;
    this._open = false;
    this.sync(this._syncDeck, null, this._syncSectionIndex);
    if (focusTrigger) this._triggerEl.focus();
    // Closing is activity: the bar stays visible for the idle
    // interval, then hides again — it never sticks visible.
    this._callbacks.onClose();
  }

  toggle(): void {
    if (this._open) this.close();
    else this.open();
  }

  /**
   * Arrow-key navigation inside the menu (§6.6, `menu` guide): ArrowUp/
   * ArrowDown move between items (wrapping), Home/End jump to the first/
   * last item. The event is stopped so the host's walk keys never see it
   * — without this the host would scroll the screen (arrows) or jump the
   * deck (Home/End) while the menu has focus. All items are enabled, so
   * every item is a stop. Focus is already inside the menu when this
   * fires (open() moves it to the current item); if it is not on an item
   * (target is the menu element itself), ArrowDown/Home land on the first
   * item and ArrowUp/End on the last.
   *
   * Tab closes the menu without moving focus (issue #287): Tab's
   * default then moves focus on naturally from the item — this is
   * the menu's Tab-out close, replacing the old focusout close
   * (issue #268), which could not tell a tap's blur from a Tab.
   * No preventDefault and no stopPropagation: the default must
   * run, and the host's Tab handling (idle re-arm) is harmless.
   */
  handleKeyDown(e: KeyboardEvent): void {
    if (!this._open) return;
    if (e.key === 'Tab') {
      this.close(false);
      return;
    }
    const items = Array.from(this._menuEl.querySelectorAll('.wd-nav-menu-item')) as HTMLElement[];
    if (items.length === 0) return;
    const current = items.indexOf(e.target as HTMLElement);
    let next = -1;
    switch (e.key) {
      case 'ArrowDown':
        next = current < 0 ? 0 : (current + 1) % items.length;
        break;
      case 'ArrowUp':
        next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = items.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    items[next]?.focus();
  }

  /** A click/tap outside the deck closes the menu (§6.6). Clicks inside the Shadow DOM retarget to the host, so contains() is true for anything inside the deck. */
  handleOutsidePointerDown(e: PointerEvent): void {
    if (!this._open) return;
    if (!this._host.contains(e.target as Node)) this.close();
  }

  /** Build the menu items for a new deck (built with the DOM API, so Section titles need no escaping). The first item is the "View markdown (M)" button (issue #329, moved above "All screens" in issue #359): a real button, not an anchor, because it enters Markdown mode (§6.13) instead of jumping — the touch trigger for a mode that otherwise needs the M key. The second item is the "All screens (O)" button (issue #328), the same shape: it opens the overview grid (§6.10), the touch trigger for a grid that otherwise needs the O key. Each jump item is a real anchor to the deck's deep link (§1.4): `#/N/1` for the first step of a screen, and the last screen's last step for "Last screen" (the same as End, §6.2). Items with a shortcut show it muted after the label — "First screen (Home)", "Last screen (End)" — and carry aria-keyshortcuts. No handler of any kind is attached to an item (issue #287) — the browser's native activation plus the deck's hash router does the jump, and the element's one menu-level click listener routes the buttons. */
  private _build(deck: Deck | null, facts: DeckFacts | null): void {
    if (deck === null || facts === null || deck === this._menuDeck) return;
    this._menuDeck = deck;
    this._menuEl.replaceChildren();
    const view = document.createElement('button');
    view.type = 'button';
    view.setAttribute('role', 'menuitem');
    view.className = 'wd-nav-menu-item wd-nav-menu-item--view-markdown';
    view.setAttribute('aria-keyshortcuts', 'm');
    appendLabel(view, 'View markdown', 'M');
    this._menuEl.appendChild(view);
    const all = document.createElement('button');
    all.type = 'button';
    all.setAttribute('role', 'menuitem');
    all.className = 'wd-nav-menu-item wd-nav-menu-item--all-screens';
    all.setAttribute('aria-keyshortcuts', 'o');
    appendLabel(all, 'All screens', 'O');
    this._menuEl.appendChild(all);
    // Divider between the two actions and the screen links
    // (issue #368): decorative only — aria-hidden, never
    // focusable, and not a .wd-nav-menu-item, so keyboard
    // navigation steps over it by construction.
    const divider = document.createElement('div');
    divider.className = 'wd-nav-menu-divider';
    divider.setAttribute('aria-hidden', 'true');
    this._menuEl.appendChild(divider);
    for (const target of navMenuTargets(deck, facts)) {
      const screen = facts.screens[target.screenIndex];
      const step = target.kind === 'last' && screen !== undefined ? stepsForScreen(screen) : 1;
      const a = document.createElement('a');
      a.setAttribute('role', 'menuitem');
      a.className = 'wd-nav-menu-item';
      a.href = `#/${target.screenIndex + 1}/${step}`;
      if (target.sectionIndex !== undefined) a.dataset.section = String(target.sectionIndex);
      if (target.shortcut !== undefined) a.setAttribute('aria-keyshortcuts', target.shortcut);
      appendLabel(a, target.label, target.shortcut);
      this._menuEl.appendChild(a);
    }
  }
}

/**
 * An item's visible label, with its keyboard shortcut muted
 * after it when it has one — "All screens (O)", "First screen
 * (Home)" (§6.6, issue #328). The shortcut is part of the
 * visible text, so it is part of the accessible name too
 * (Label in Name).
 */
function appendLabel(item: HTMLElement, label: string, shortcut: string | undefined): void {
  if (shortcut === undefined) {
    item.textContent = label;
    return;
  }
  item.append(document.createTextNode(`${label} `));
  const span = document.createElement('span');
  span.className = 'wd-nav-menu-item-shortcut';
  span.textContent = `(${shortcut})`;
  item.append(span);
}
