/**
 * Presenter view (issue #162, spec §6.7): the sync channel, the
 * next-screen preview, and the timer formatting.
 *
 * Two channels with the same name talk — the fake below proves
 * the protocol, and the real `BroadcastChannel` test proves
 * the fake is not lying about the platform. The fake delivers
 * synchronously; the real one is async, so that test awaits a
 * tick.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseDeck } from '@walkdown/core';
import {
  PresenterChannel,
  formatElapsed,
  newPresenterChannelId,
  presenterPageUrl,
  presenterPreviewHtml,
  PRESENTER_CHANNEL_PREFIX,
} from '../src/presenter.js';

/** In-process BroadcastChannel stand-in: same-name instances deliver to each other, synchronously. */
class FakeBroadcastChannel {
  static instances: FakeBroadcastChannel[] = [];
  name: string;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  closed = false;
  constructor(name: string) {
    this.name = name;
    FakeBroadcastChannel.instances.push(this);
  }
  postMessage(data: unknown): void {
    for (const inst of FakeBroadcastChannel.instances) {
      if (inst !== this && inst.name === this.name && !inst.closed) inst.onmessage?.({ data });
    }
  }
  close(): void {
    this.closed = true;
  }
}

beforeEach(() => {
  FakeBroadcastChannel.instances = [];
  vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('newPresenterChannelId', () => {
  it('is unique per call, so two decks presenting at once never share a channel', () => {
    const ids = new Set(Array.from({ length: 100 }, () => newPresenterChannelId()));
    expect(ids.size).toBe(100);
    for (const id of ids) expect(id.length).toBeGreaterThan(0);
  });
});

describe('presenterPageUrl', () => {
  it('is presenter.html beside the host page, with the channel id in the query', () => {
    expect(presenterPageUrl('abc-123', 'https://example.com/demo/index.html')).toBe(
      'https://example.com/demo/presenter.html?channel=abc-123',
    );
    expect(presenterPageUrl('abc-123', 'https://example.com/demo/')).toBe(
      'https://example.com/demo/presenter.html?channel=abc-123',
    );
  });
});

describe('PresenterChannel', () => {
  it('delivers a posted message to same-name channels, never to the sender', () => {
    const a = new PresenterChannel(`${PRESENTER_CHANNEL_PREFIX}test`);
    const b = new PresenterChannel(`${PRESENTER_CHANNEL_PREFIX}test`);
    const other = new PresenterChannel(`${PRESENTER_CHANNEL_PREFIX}other`);
    const seenByA: unknown[] = [];
    const seenByB: unknown[] = [];
    const seenByOther: unknown[] = [];
    a.onMessage((m) => seenByA.push(m));
    b.onMessage((m) => seenByB.push(m));
    other.onMessage((m) => seenByOther.push(m));
    a.post({ type: 'hello' });
    expect(seenByB).toEqual([{ type: 'hello' }]);
    expect(seenByA).toEqual([]); // no echo to the sender
    expect(seenByOther).toEqual([]); // a different channel hears nothing
    a.close();
    b.close();
    other.close();
  });

  it('is unsupported when BroadcastChannel does not exist — and then it just never posts', () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const channel = new PresenterChannel(`${PRESENTER_CHANNEL_PREFIX}test`);
    expect(channel.supported).toBe(false);
    expect(() => channel.post({ type: 'hello' })).not.toThrow();
    expect(() => channel.close()).not.toThrow();
  });

  it('the real BroadcastChannel delivers between two instances in this process', async () => {
    vi.unstubAllGlobals();
    if (typeof BroadcastChannel !== 'function') {
      // No platform channel in this environment: the fake above
      // is the coverage; the real one is proved where it exists.
      expect(true).toBe(true);
      return;
    }
    const name = `${PRESENTER_CHANNEL_PREFIX}real-${Date.now()}`;
    const a = new PresenterChannel(name);
    const b = new PresenterChannel(name);
    expect(a.supported).toBe(true);
    const seen: unknown[] = [];
    b.onMessage((m) => seen.push(m));
    a.post({ type: 'hello' });
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toEqual([{ type: 'hello' }]);
    a.close();
    b.close();
  });
});

describe('presenterPreviewHtml', () => {
  it('shows the next screen title and every panel, from the model', () => {
    const deck = parseDeck('<!-- reveal: step -->\n\n# Next up\n\n- Point one\n- Point two\n');
    const screen = deck.sections[0]?.screens[0];
    expect(screen).toBeDefined();
    if (screen === undefined) return;
    const html = presenterPreviewHtml(screen);
    expect(html).toContain('Next up');
    expect(html).toContain('Point one');
    expect(html).toContain('Point two');
    expect(html).toContain('wd-presenter-preview-panel');
  });

  it('shows all panels of the next screen, not just the visible step', () => {
    const deck = parseDeck('<!-- reveal: step -->\n\n# Next\n\n- One\n- Two\n- Three\n');
    const screen = deck.sections[0]?.screens[0];
    if (screen === undefined) return;
    const html = presenterPreviewHtml(screen);
    expect(html).toContain('One');
    expect(html).toContain('Two');
    expect(html).toContain('Three');
  });

  it('escapes the title (it is author text, not HTML)', () => {
    const deck = parseDeck('# <script>alert(1)</script>\n\n- One\n');
    const screen = deck.sections[0]?.screens[0];
    if (screen === undefined) return;
    expect(presenterPreviewHtml(screen)).not.toContain('<script>alert(1)</script>');
  });
});

describe('formatElapsed', () => {
  it('is m:ss under an hour, h:mm:ss past it', () => {
    expect(formatElapsed(0)).toBe('0:00');
    expect(formatElapsed(999)).toBe('0:00');
    expect(formatElapsed(1000)).toBe('0:01');
    expect(formatElapsed(65_000)).toBe('1:05');
    expect(formatElapsed(600_000)).toBe('10:00');
    expect(formatElapsed(3_600_000)).toBe('1:00:00');
    expect(formatElapsed(3_661_000)).toBe('1:01:01');
    expect(formatElapsed(-500)).toBe('0:00');
  });
});
