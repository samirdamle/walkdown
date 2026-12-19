/**
 * MarkdownModeController seam (issue #407 step 3): the controller
 * owns entry/exit precedence and the debounced edit flush, and
 * routes effects through its host interface; attach/detach own
 * the listener lifecycle. Behaviour itself is pinned by
 * element.test.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarkdownModeController } from '../src/markdown-mode.js';
import type { MarkdownModeHost } from '../src/markdown-mode.js';

function fixture(): {
  controller: MarkdownModeController;
  shadow: ShadowRoot;
  calls: string[];
  applied: string[];
  setSource: (text: string) => void;
} {
  const calls: string[] = [];
  const applied: string[] = [];
  let source = '# Deck\n';
  const hostEl = document.createElement('div');
  const shadow = hostEl.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <div class="wd-deck">
      <div class="wd-screen" tabindex="0"></div>
      <div class="wd-markdown" hidden><div class="wd-markdown-inner">
        <div class="wd-markdown-bar">
          <button class="wd-markdown-mode" type="button">View</button>
          <button class="wd-markdown-code" type="button">Walkdown Code Off</button>
          <button class="wd-markdown-scheme" type="button">Light</button>
          <button class="wd-markdown-exit" type="button">Walkdown</button>
        </div>
        <div class="wd-markdown-view" tabindex="0" hidden></div>
        <textarea class="wd-markdown-editor" hidden></textarea>
      </div></div>
    </div>`;
  const host: MarkdownModeHost = {
    armIdleTimer: () => calls.push('idle'),
    markdownText: () => source,
    themeScheme: () => 'light',
    getPreviewHtml: () => '<p>preview</p>',
    closeNavMenuIfOpen: () => calls.push('closeMenu'),
    clearPendingJump: () => calls.push('clearJump'),
    clearAutoAdvanceTimers: () => calls.push('clearTimers'),
    armAutoAdvance: () => calls.push('arm'),
    applyMarkdownEdit: (text) => {
      applied.push(text);
      source = text;
    },
  };
  const controller = new MarkdownModeController(
    shadow,
    shadow.querySelector('.wd-deck') as HTMLDivElement,
    shadow.querySelector('.wd-screen') as HTMLDivElement,
    host,
  );
  return { controller, shadow, calls, applied, setSource: (text) => (source = text) };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('MarkdownModeController', () => {
  it('entry routes precedence through the host; re-entry is a no-op; exit re-arms', () => {
    const { controller, calls } = fixture();
    controller.setOpen(true);
    expect(controller.isOpen).toBe(true);
    expect(calls).toEqual(['closeMenu', 'clearJump', 'clearTimers', 'idle']);
    controller.setOpen(true); // no-op: no second precedence pass
    expect(calls).toHaveLength(4);
    controller.setOpen(false);
    expect(controller.isOpen).toBe(false);
    expect(calls.slice(4)).toEqual(['idle', 'arm']);
  });

  it('editor input debounces into one host apply; unchanged text never applies', () => {
    vi.useFakeTimers();
    const { controller, shadow, applied } = fixture();
    controller.attach();
    controller.setOpen(true);
    controller.surface.setMode('edit');
    const editor = shadow.querySelector('.wd-markdown-editor') as HTMLTextAreaElement;
    editor.value = '# Edited\n';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    vi.advanceTimersByTime(299);
    expect(applied).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(applied).toEqual(['# Edited\n']);
    // A flush with no pending edit, and one whose text matches
    // the source, both stay silent.
    controller.flushPendingEdit();
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    controller.flushPendingEdit();
    expect(applied).toEqual(['# Edited\n']);
  });

  it('discard drops a pending edit; closeForLoad closes without flushing', () => {
    vi.useFakeTimers();
    const { controller, shadow, applied } = fixture();
    controller.attach();
    controller.setOpen(true);
    controller.surface.setMode('edit');
    const editor = shadow.querySelector('.wd-markdown-editor') as HTMLTextAreaElement;
    editor.value = '# Discarded\n';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    controller.discardPendingEdit();
    controller.closeForLoad();
    expect(controller.isOpen).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(applied).toEqual([]);
  });

  it('attach registers and detach removes the Walkdown exit button', () => {
    const { controller, shadow } = fixture();
    const exit = shadow.querySelector('.wd-markdown-exit') as HTMLButtonElement;
    controller.attach();
    controller.setOpen(true);
    exit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(controller.isOpen).toBe(false);
    controller.setOpen(true);
    controller.detach();
    exit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(controller.isOpen).toBe(true);
  });
});
