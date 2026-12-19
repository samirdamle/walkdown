/**
 * Presenter view (issue #162, spec §6.7): the second window.
 *
 * One module owns everything the two windows share: the
 * BroadcastChannel sync protocol, the next-screen preview
 * rendering, and the timer formatting. The deck element
 * (element.ts) owns the channel lifecycle — opening the
 * window, joining the channel, broadcasting local navigation
 * — and the presenter page (demo/presenter.html) owns the
 * presenter layout. Neither re-implements the protocol.
 *
 * Protocol (all messages are plain objects):
 * - `hello` (presenter → deck): "send me the deck and state".
 * - `deck` (deck → presenter): the parsed Deck model, the
 *   deck's URL (stylesheet resolution), the current state, and
 *   the presentation start time.
 * - `state` (either → either): a navigation happened; the
 *   receiver applies it as a jump (no reveal animation, §6.2)
 *   and does NOT re-broadcast — that is what stops the two
 *   windows ping-ponging the same state forever.
 *
 * The channel is same-origin by construction (BroadcastChannel
 * only delivers to same-origin contexts), so no origin check
 * is needed. A window never receives its own post.
 */
import { renderInline } from '@walkdown/core/markdown';
import type { Deck, Screen, WalkState } from '@walkdown/core';
import { panelsHtml } from './render.js';

/** Messages on a presenter channel. */
export type PresenterMessage =
  | { type: 'hello' }
  | {
      type: 'deck';
      /** The parsed Deck model — the presenter page loads it straight into its own deck element, so the deck window's Markdown never has to travel. */
      deck: Deck;
      /** The deck's URL, for stylesheet resolution (§11.4); undefined when the deck was set without a URL. */
      deckUrl: string | undefined;
      /** The deck window's current state at reply time. */
      state: WalkState;
      /** When the presentation started (the deck window's load time), as a `Date.now()` epoch. */
      startedAt: number;
    }
  | { type: 'state'; state: WalkState };

/** The channel-name prefix; the session id follows it. */
export const PRESENTER_CHANNEL_PREFIX = 'walkdown-presenter:';

/** A fresh session id: one presenter window per id, so two decks presenting at once never share a channel. */
export function newPresenterChannelId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    // No crypto: fall through to the Math.random id.
  }
  return `${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffffff).toString(36)}`;
}

/**
 * The presenter page's URL for a session: `presenter.html`
 * beside the host page, with the channel id in the query.
 * `baseUrl` is the host page's URL (`document.baseURI` in the
 * element); the presenter page reads `?channel=` back out.
 */
export function presenterPageUrl(channelId: string, baseUrl: string): string {
  const url = new URL('presenter.html', baseUrl);
  url.searchParams.set('channel', channelId);
  return url.href;
}

/**
 * A BroadcastChannel wrapper for one presenter session.
 * Resolves `BroadcastChannel` from `globalThis` at
 * construction, so tests can stub it — and so the module loads
 * where BroadcastChannel does not exist at all (then
 * `supported` is false: the presenter window still opens, it
 * just cannot sync, and the deck is unaffected).
 */
export class PresenterChannel {
  readonly name: string;
  readonly supported: boolean;
  private _channel: BroadcastChannel | null = null;
  private _onMessage: ((msg: PresenterMessage) => void) | null = null;

  constructor(name: string) {
    this.name = name;
    const BC = (globalThis as { BroadcastChannel?: typeof BroadcastChannel }).BroadcastChannel;
    this.supported = typeof BC === 'function';
    if (this.supported && BC !== undefined) {
      this._channel = new BC(name);
      this._channel.onmessage = (e: MessageEvent) => {
        this._onMessage?.(e.data as PresenterMessage);
      };
    }
  }

  onMessage(fn: (msg: PresenterMessage) => void): void {
    this._onMessage = fn;
  }

  post(msg: PresenterMessage): void {
    this._channel?.postMessage(msg);
  }

  close(): void {
    this._channel?.close();
    this._channel = null;
  }
}

/**
 * The next screen as a preview (§6.7): the screen's title and
 * every panel, rendered from the model's already-rendered
 * block HTML — the preview is a content glance at what is
 * coming, not a second live deck (the current screen is the
 * live deck element; a pixel-faithful miniature would need a
 * second element mode). The presenter page styles it.
 */
export function presenterPreviewHtml(screen: Screen): string {
  const title =
    screen.title !== undefined
      ? `<h2 class="wd-presenter-preview-title">${renderInline(screen.title)}</h2>`
      : '';
  const panels = screen.panels
    .map(
      (panel, i) =>
        `<div class="wd-presenter-preview-panel" data-panel="${i}">${panel.blocks.map((b) => b.html).join('')}</div>`,
    )
    .join('');
  return `<div class="wd-presenter-preview-screen">${title}${panels}</div>`;
}

/**
 * A duration in milliseconds as `m:ss`, or `h:mm:ss` past an
 * hour — the presenter's elapsed and per-screen timers (§6.7).
 */
export function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`;
  return `${minutes}:${ss}`;
}
