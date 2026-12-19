/**
 * InputController seam (issue #407 step 1): the controller routes
 * deck input through its host interface and attach/detach own the
 * listener lifecycle. Behaviour itself is pinned by element.test.ts.
 */
import { describe, expect, it, vi } from 'vitest';
import { InputController } from '../src/input.js';
import type { InputHost } from '../src/input.js';

function fakeHost(): InputHost & { calls: string[] } {
  const calls: string[] = [];
  const closed = { isOpen: false, handleKeyDown: () => {}, open: () => {}, close: () => {} };
  const host = {
    calls,
    deckEl: document.createElement('div'),
    screenEl: document.createElement('div'),
    controlsAlways: false,
    deck: null,
    blank: null,
    state: { screenIndex: 0, stepIndex: 0, zoom: 1 },
    markdownText: '',
    pendingJump: null,
    navMenu: closed,
    overview: closed,
    help: closed,
    markdownMode: closed,
    imageZoom: closed,
    presenterChannel: null,
    presenterOwnsDeck: false,
    containerWidth: () => 800,
    next: () => calls.push('next'),
    prev: () => calls.push('prev'),
    goToStart: () => calls.push('start'),
    goToEnd: () => calls.push('end'),
    zoomInStep: () => {},
    zoomOutStep: () => {},
    setBlank: () => {},
    setOverview: () => {},
    setHelp: () => {},
    setMarkdownMode: () => {},
    clearPointerDownSuppression: () => calls.push('clearSuppression'),
    pauseAutoAdvance: () => calls.push('pause'),
    armAutoAdvance: () => {},
    clearAutoAdvanceTimers: () => {},
    autoAdvanceConfigured: () => false,
    toggleAutoAdvance: () => {},
    updateJumpIndicator: () => {},
    clearPendingJump: () => {},
    jumpToPending: () => {},
    updateScrollCue: () => {},
    currentHash: () => '',
    applyState: () => {},
  };
  return host as unknown as InputHost & { calls: string[] };
}

describe('InputController', () => {
  it('routes ArrowRight/ArrowLeft/Home/End through the host', () => {
    const host = fakeHost();
    const input = new InputController(host);
    for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
      input._onKeyDown(new KeyboardEvent('keydown', { key }));
    }
    expect(host.calls).toContain('next');
    expect(host.calls).toContain('prev');
    expect(host.calls).toContain('start');
    expect(host.calls).toContain('end');
  });

  it('attach registers and detach removes the keydown listener', () => {
    const host = fakeHost();
    const input = new InputController(host);
    const el = document.createElement('div');
    const btn = document.createElement('button');
    input.attach(el, btn, btn, btn);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(host.calls.filter((c) => c === 'next')).toHaveLength(1);
    input.detach(el, btn, btn, btn);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(host.calls.filter((c) => c === 'next')).toHaveLength(1);
  });

  it('idle timer hides controls unless an overlay is open', () => {
    vi.useFakeTimers();
    try {
      const host = fakeHost();
      const input = new InputController(host);
      input.armIdleTimer();
      expect(host.deckEl.classList.contains('wd-deck--idle')).toBe(false);
      vi.advanceTimersByTime(2500);
      expect(host.deckEl.classList.contains('wd-deck--idle')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
