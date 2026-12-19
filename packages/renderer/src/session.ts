/**
 * Deck session (issue #407 step 5, final): the live
 * presentation's state — deck, facts, walk state, pending
 * jump, auto-advance countdown, presenter channel — plus the
 * explicit renderer mode machine (candidate 7). Extracted
 * from `element.ts`; the element is the thin composition
 * root (shadow DOM, rendering, controller wiring) and this
 * session reaches rendering/effects only through
 * `SessionHost`. See `docs/element-decomposition.md`.
 */
import { startState } from '@walkdown/core';
import type { Deck, WalkState } from '@walkdown/core';
import { DeckFacts } from './facts.js';
import { IDLE_HIDE_MS } from './input.js';
import { PresenterChannel, newPresenterChannelId, presenterPageUrl } from './presenter.js';
import type { PresenterMessage } from './presenter.js';
import { prefersReducedMotion } from './scroll.js';

/**
 * Renderer modes (candidate 7): exactly one is active, by the
 * precedence in `activeMode`. `presenting` is the rest state;
 * every other mode is an overlay/surface that owns keys and
 * pauses auto-advance. The presenter is not a mode — it is a
 * second window mirroring `presenting`.
 */
export type RendererMode = 'presenting' | 'menu' | 'overview' | 'help' | 'markdown' | 'blank' | 'zoom';

/** Which surfaces are open right now, as the controllers report them. */
export interface ModeFlags {
  menu: boolean;
  overview: boolean;
  help: boolean;
  markdown: boolean;
  blank: boolean;
  zoom: boolean;
}

/**
 * Mode precedence, highest first: the surface that owns keys
 * when several are open. Markdown mode closes the menu on
 * entry and zoom can only open from presenting, so overlaps
 * are transient; the table makes the resolution explicit
 * instead of implicit in each handler.
 */
export const MODE_PRECEDENCE: readonly RendererMode[] = [
  'markdown',
  'zoom',
  'help',
  'overview',
  'menu',
  'blank',
  'presenting',
];

/** The active mode for a set of open-surface flags. */
export function activeMode(flags: ModeFlags): RendererMode {
  if (flags.markdown) return 'markdown';
  if (flags.zoom) return 'zoom';
  if (flags.help) return 'help';
  if (flags.overview) return 'overview';
  if (flags.menu) return 'menu';
  if (flags.blank) return 'blank';
  return 'presenting';
}

/**
 * Typed transition table: which modes each mode may enter
 * directly. Closing any overlay returns to `presenting`
 * (or to the next open surface by precedence); opening is
 * only from `presenting`, except markdown which may replace
 * the menu (it closes it on entry) and blank which may cover
 * presenting only. Guards in the controllers enforce this;
 * the table is the contract they share.
 */
export const MODE_TRANSITIONS: Readonly<Record<RendererMode, readonly RendererMode[]>> = {
  presenting: ['menu', 'overview', 'help', 'markdown', 'blank', 'zoom'],
  menu: ['presenting', 'markdown'],
  overview: ['presenting'],
  help: ['presenting'],
  markdown: ['presenting'],
  blank: ['presenting'],
  zoom: ['presenting'],
};

/** Whether a direct mode transition is allowed by the table. */
export function canTransition(from: RendererMode, to: RendererMode): boolean {
  return from === to || MODE_TRANSITIONS[from].includes(to);
}

/** Live effects the session needs from the element. */
export interface SessionHost {
  modeFlags(): ModeFlags;
  autoAdvancePaused(): boolean;
  updateJumpIndicator(pending: string | null): void;
  jumpTo(screenIndex: number): void;
  next(): void;
  applyRemoteState(state: WalkState): void;
  dispatchEvent(event: Event): boolean;
  updateAutoAdvanceButton(): void;
  screenCount(): number;
}

export class DeckSession {
  deck: Deck | null = null;
  facts: DeckFacts | null = null;
  state: WalkState = startState();
  deckUrl: string | undefined;
  controlsAlways = false;
  stylesLoaded = false;
  srcLoading: string | null = null;
  markdownText = '';
  presentationStartedAt: number | null = null;

  private autoAdvanceTimer: ReturnType<typeof setTimeout> | null = null;
  private autoAdvanceResumeTimer: ReturnType<typeof setTimeout> | null = null;
  /** Pending jump digits (§6.11), null when none. */
  pendingJump: string | null = null;

  presenterWindow: Window | null = null;
  presenterChannel: PresenterChannel | null = null;
  presenterChannelName: string | null = null;
  presenterOwnsDeck = false;

  constructor(private host: SessionHost) {}

  /** The active renderer mode, by precedence over open surfaces. */
  get mode(): RendererMode {
    return activeMode(this.host.modeFlags());
  }

  // --- Auto-advance (§6.8, issue #167) ---------------------------------

  /** Whether any screen configures auto-advance — the pause control exists only then. */
  autoAdvanceConfigured(): boolean {
    if (this.deck === null) return false;
    return this.deck.sections.some((s) => s.screens.some((screen) => (screen.autoAdvanceMs ?? 0) > 0));
  }

  /**
   * Delay to the next step, or undefined when auto-advance
   * must not run: no deck/screen value, last step, reduced
   * motion, hidden tab, joined presenter, or any non-
   * presenting mode (blank/overview/help/markdown/zoom —
   * the deck must not advance under an open surface; the
   * menu alone does not gate, matching prior behaviour).
   * The latched pause is `_armAutoAdvance`'s job, not this.
   */
  autoAdvanceDelayMs(): number | undefined {
    if (this.deck === null || this.facts === null) return undefined;
    if (this.presenterChannel !== null && !this.presenterOwnsDeck) return undefined;
    const flags = this.host.modeFlags();
    if (flags.blank || flags.overview || flags.help || flags.markdown || flags.zoom) return undefined;
    if (prefersReducedMotion()) return undefined;
    try {
      if (document.hidden) return undefined;
    } catch {
      // No document: proceed — the walk still works.
    }
    if (this.facts.isAtEnd(this.state)) return undefined;
    const ms = this.facts.screen(this.state.screenIndex)?.autoAdvanceMs;
    if (ms === undefined || ms <= 0) return undefined;
    return ms;
  }

  clearAutoAdvanceTimers(): void {
    if (this.autoAdvanceTimer !== null) {
      clearTimeout(this.autoAdvanceTimer);
      this.autoAdvanceTimer = null;
    }
    if (this.autoAdvanceResumeTimer !== null) {
      clearTimeout(this.autoAdvanceResumeTimer);
      this.autoAdvanceResumeTimer = null;
    }
  }

  /** (Re-)arm the countdown: a fresh delay from now (§6.8). */
  armAutoAdvance(): void {
    this.clearAutoAdvanceTimers();
    if (this.host.autoAdvancePaused()) return;
    const delay = this.autoAdvanceDelayMs();
    if (delay === undefined) return;
    this.autoAdvanceTimer = setTimeout(() => {
      this.autoAdvanceTimer = null;
      this.host.next();
    }, delay);
  }

  /** User activity pauses; resume after the idle interval (§6.8). */
  pauseAutoAdvance(): void {
    if (this.autoAdvanceTimer !== null) {
      clearTimeout(this.autoAdvanceTimer);
      this.autoAdvanceTimer = null;
    }
    if (this.host.autoAdvancePaused()) return;
    if (this.autoAdvanceResumeTimer !== null) {
      clearTimeout(this.autoAdvanceResumeTimer);
      this.autoAdvanceResumeTimer = null;
    }
    if (this.autoAdvanceDelayMs() === undefined) return;
    this.autoAdvanceResumeTimer = setTimeout(() => {
      this.autoAdvanceResumeTimer = null;
      this.armAutoAdvance();
    }, IDLE_HIDE_MS);
  }

  // --- Jump by number (§6.11, issue #172) ------------------------------

  clearPendingJump(): void {
    if (this.pendingJump === null) return;
    this.pendingJump = null;
    this.host.updateJumpIndicator(this.pendingJump);
  }

  jumpToPending(): void {
    const digits = this.pendingJump;
    this.clearPendingJump();
    if (digits === null || this.deck === null) return;
    const count = this.host.screenCount();
    if (count === 0) return;
    const target = Math.min(Math.max(parseInt(digits, 10), 1), count) - 1;
    this.host.jumpTo(target);
  }

  // --- Presenter view (§6.7, issue #162) --------------------------------

  openPresenter(pageUrl?: string): Window | null {
    if (this.presenterWindow !== null && !this.presenterWindow.closed) {
      this.presenterWindow.focus();
      return this.presenterWindow;
    }
    const channelId = newPresenterChannelId();
    let url: string;
    try {
      const base = pageUrl ?? new URL('presenter.html', document.baseURI).href;
      url = presenterPageUrl(channelId, base);
    } catch {
      return null;
    }
    let win: Window | null = null;
    try {
      win = window.open(url, 'walkdown-presenter');
    } catch {
      win = null;
    }
    if (win === null) return null;
    this.presenterWindow = win;
    this.joinPresenterChannel(channelId, true);
    return win;
  }

  closePresenter(): void {
    this.leavePresenterChannel();
    if (this.presenterWindow !== null && !this.presenterWindow.closed) {
      this.presenterWindow.close();
    }
    this.presenterWindow = null;
  }

  joinPresenterChannelPublic(channelId: string): void {
    this.joinPresenterChannel(channelId, false);
    this.presenterChannel?.post({ type: 'hello' });
  }

  private joinPresenterChannel(channelId: string, ownsDeck: boolean): void {
    this.leavePresenterChannel();
    const name = `walkdown-presenter:${channelId}`;
    const channel = new PresenterChannel(name);
    this.presenterOwnsDeck = ownsDeck;
    channel.onMessage((msg: PresenterMessage) => {
      if (msg.type === 'hello') {
        if (this.presenterOwnsDeck && this.deck !== null) {
          channel.post({
            type: 'deck',
            deck: this.deck,
            deckUrl: this.deckUrl,
            state: this.state,
            startedAt: this.presentationStartedAt ?? Date.now(),
          });
        }
      } else if (msg.type === 'state') {
        this.host.applyRemoteState(msg.state);
      } else if (msg.type === 'deck') {
        this.host.dispatchEvent(
          new CustomEvent('presenter-deck', {
            detail: { deck: msg.deck, deckUrl: msg.deckUrl, state: msg.state, startedAt: msg.startedAt },
          }),
        );
      }
    });
    this.presenterChannel = channel;
    this.presenterChannelName = name;
    if (!ownsDeck) {
      this.clearAutoAdvanceTimers();
      this.host.updateAutoAdvanceButton();
    }
  }

  leavePresenterChannel(): void {
    this.presenterChannel?.close();
    this.presenterChannel = null;
    this.presenterChannelName = null;
    this.presenterOwnsDeck = false;
  }

  broadcastState(): void {
    this.presenterChannel?.post({ type: 'state', state: this.state });
  }
}
