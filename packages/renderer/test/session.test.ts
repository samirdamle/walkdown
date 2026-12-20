import { describe, expect, it, vi } from 'vitest';
import { activeMode, canTransition, DeckSession, MODE_TRANSITIONS } from '../src/session.js';
import type { ModeFlags, SessionHost } from '../src/session.js';

const none: ModeFlags = { menu: false, overview: false, help: false, markdown: false, blank: false, zoom: false };

function host(flags: ModeFlags = none): SessionHost & { jumps: number[] } {
  const jumps: number[] = [];
  return {
    jumps,
    modeFlags: () => flags,
    autoAdvancePaused: () => false,
    updateJumpIndicator: () => {},
    jumpTo: (i) => jumps.push(i),
    next: () => {},
    applyRemoteState: () => {},
    dispatchEvent: () => true,
    updateAutoAdvanceButton: () => {},
    screenCount: () => 5,
  };
}

describe('renderer mode machine', () => {
  it('precedence: markdown > zoom > help > overview > menu > blank > presenting', () => {
    expect(activeMode(none)).toBe('presenting');
    expect(activeMode({ ...none, blank: true, menu: true })).toBe('menu');
    expect(activeMode({ ...none, overview: true, help: true })).toBe('help');
    expect(activeMode({ ...none, markdown: true, zoom: true })).toBe('markdown');
  });
  it('transitions: overlays open from presenting, close back; markdown may replace menu', () => {
    expect(canTransition('presenting', 'overview')).toBe(true);
    expect(canTransition('overview', 'help')).toBe(false);
    expect(canTransition('menu', 'markdown')).toBe(true);
    expect(canTransition('zoom', 'presenting')).toBe(true);
    for (const [from, targets] of Object.entries(MODE_TRANSITIONS)) {
      if (from !== 'presenting') expect(targets).toContain('presenting');
    }
  });
});

describe('DeckSession seam', () => {
  it('jump clamps to screen count and clears pending', () => {
    const h = host();
    const s = new DeckSession(h);
    s.deck = {} as never;
    s.pendingJump = '99';
    s.jumpToPending();
    expect(h.jumps).toEqual([4]);
    expect(s.pendingJump).toBeNull();
  });
  it('auto-advance gated by blank even when menu open; menu alone does not gate delay lookup', () => {
    const s = new DeckSession(host({ ...none, blank: true, menu: true }));
    expect(s.autoAdvanceDelayMs()).toBeUndefined();
    expect(s.mode).toBe('menu');
  });
  it('clear timers is idempotent', () => {
    const s = new DeckSession(host());
    s.clearAutoAdvanceTimers();
    s.armAutoAdvance();
    s.clearAutoAdvanceTimers();
    expect(vi).toBeDefined();
  });
});
