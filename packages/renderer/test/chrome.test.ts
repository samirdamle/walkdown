/**
 * ChromeController seam (issue #407 step 2): the controller owns
 * chrome state/handlers and routes effects through its host
 * interface; attach/detach own the listener lifecycle. Behaviour
 * itself is pinned by element.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { ChromeController } from '../src/chrome.js';
import type { ChromeHost } from '../src/chrome.js';

function fixture(): { chrome: ChromeController; shadow: ShadowRoot; calls: string[] } {
  const calls: string[] = [];
  const hostEl = document.createElement('div');
  const shadow = hostEl.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <div class="wd-deck">
      <div class="wd-progress-bar"></div>
      <div class="wd-screen"></div>
      <div class="wd-end-note" hidden><button class="wd-restart" type="button">Start over</button></div>
      <div class="wd-nav-menu" hidden></div>
      <div class="wd-controls">
        <button class="wd-prev" type="button"></button>
        <button class="wd-progress-text" type="button"><span class="wd-progress-count"></span><svg class="wd-progress-caret"></svg></button>
        <div class="wd-scroll-cue"></div>
        <span id="wd-progress-desc"></span>
        <button class="wd-next" type="button"></button>
        <button class="wd-auto-advance" type="button" hidden></button>
      </div>
      <div class="wd-jump" hidden></div>
      <div class="wd-blank" hidden></div>
      <div class="wd-overview" hidden><div class="wd-overview-grid"></div></div>
      <div class="wd-help" hidden><dl class="wd-help-list"></dl></div>
    </div>`;
  const host: ChromeHost = {
    armIdleTimer: () => calls.push('idle'),
    clearPendingJump: () => calls.push('clearJump'),
    clearAutoAdvanceTimers: () => calls.push('clearTimers'),
    armAutoAdvance: () => calls.push('arm'),
    setMarkdownMode: (open) => calls.push(`markdown:${open}`),
    autoAdvanceConfigured: () => true,
    presenterMayRunAutoAdvance: () => true,
    autoAdvanceAtEnd: () => false,
  };
  const chrome = new ChromeController(
    shadow,
    shadow.querySelector('.wd-deck') as HTMLDivElement,
    shadow.querySelector('.wd-screen') as HTMLDivElement,
    hostEl,
    host,
  );
  return { chrome, shadow, calls };
}

describe('ChromeController', () => {
  it('blank state moves with its overlay and routes effects through the host', () => {
    const { chrome, shadow, calls } = fixture();
    chrome.setBlank('black');
    expect(chrome.blank).toBe('black');
    expect((shadow.querySelector('.wd-blank') as HTMLElement).hidden).toBe(false);
    expect(calls).toContain('clearJump');
    expect(calls).toContain('clearTimers');
    chrome.setBlank('black'); // no-op: no second clear
    expect(calls.filter((c) => c === 'clearTimers')).toHaveLength(1);
    chrome.setBlank(null);
    expect(chrome.blank).toBeNull();
    expect(calls).toContain('arm');
  });

  it('attach registers and detach removes the progress-pill menu toggle', () => {
    const { chrome, shadow } = fixture();
    const pill = shadow.querySelector('.wd-progress-text') as HTMLButtonElement;
    chrome.attach(shadow);
    pill.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(chrome.navMenu.isOpen).toBe(true);
    chrome.detach(shadow);
    pill.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(chrome.navMenu.isOpen).toBe(true);
  });

  it('auto-advance latch toggles through the host timers', () => {
    const { chrome, calls } = fixture();
    chrome.toggleAutoAdvance();
    expect(chrome.autoAdvancePaused).toBe(true);
    expect(calls).toContain('clearTimers');
    chrome.toggleAutoAdvance();
    expect(chrome.autoAdvancePaused).toBe(false);
    expect(calls).toContain('arm');
    chrome.toggleAutoAdvance();
    chrome.resetAutoAdvancePaused();
    expect(chrome.autoAdvancePaused).toBe(false);
  });

  it('jump indicator follows the pending digits', () => {
    const { chrome, shadow } = fixture();
    const jump = shadow.querySelector('.wd-jump') as HTMLElement;
    chrome.updateJumpIndicator('12');
    expect(jump.hidden).toBe(false);
    expect(jump.textContent).toBe('12');
    chrome.updateJumpIndicator(null);
    expect(jump.hidden).toBe(true);
    expect(jump.textContent).toBe('');
  });
});
