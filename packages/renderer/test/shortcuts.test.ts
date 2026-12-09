import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { ShortcutHelp } from '../src/help.js';
import { SHORTCUTS, shortcutKeys } from '../src/shortcuts.js';

/** Read the renderer source. Same fallback as the fixture() in element.test.ts. */
function readElementSource(): string {
  try {
    return readFileSync(fileURLToPath(new URL('../src/element.ts', import.meta.url)), 'utf8');
  } catch {
    return readFileSync(resolve(process.cwd(), 'src/element.ts'), 'utf8');
  }
}

/**
 * The key set `_onKeyDown` handles, extracted from its own
 * source — bounded to that one method (from `private
 * _onKeyDown` to its closing `};`), from its `case 'X':`
 * labels and its `e.key === 'X'` / `e.key.toLowerCase() ===
 * 'X'` checks. Digits are handled by one regex
 * (`/^[0-9]$/`), so they contribute ten keys, not ten
 * cases. Tab is handled (the menu branch lets it leave)
 * but it is browser focus movement, not a deck shortcut —
 * the inclusion rule (§6.12) excludes it from the table.
 */
function handledKeys(): Set<string> {
  const src = readElementSource();
  const start = src.indexOf('private _onKeyDown');
  expect(start).toBeGreaterThanOrEqual(0);
  const end = src.indexOf('\n  };', start);
  expect(end).toBeGreaterThan(start);
  const body = src.slice(start, end);
  expect(body).toContain('switch (e.key)');
  const keys = new Set<string>();
  for (const m of body.matchAll(/case '([^']+)':/g)) keys.add(m[1]);
  for (const m of body.matchAll(/e\.key(?:\.toLowerCase\(\))? === '([^']+)'/g)) keys.add(m[1]);
  if (body.includes('/^[0-9]$/')) {
    for (let d = 0; d <= 9; d++) keys.add(String(d));
  }
  keys.delete('Tab');
  return keys;
}

describe('the shortcut table (§6.12, issue #173)', () => {
  it('has one row per shortcut, each with keys, a label and an action', () => {
    expect(SHORTCUTS.length).toBe(16);
    for (const row of SHORTCUTS) {
      expect(row.keys.length).toBeGreaterThan(0);
      expect(row.label.length).toBeGreaterThan(0);
      expect(row.action.length).toBeGreaterThan(0);
    }
    // No key may appear in two rows — a key does one thing.
    const seen = new Set<string>();
    for (const row of SHORTCUTS) {
      for (const key of row.keys) {
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
    expect(seen.size).toBe(shortcutKeys().size);
  });

  it('the M row toggles Markdown mode (issue #329)', () => {
    const m = SHORTCUTS.find((row) => row.keys.includes('m'));
    expect(m).toBeDefined();
    expect(m?.keys).toEqual(['m', 'M']);
    expect(m?.label).toBe('M');
    expect(m?.action).toBe('View / edit the Markdown source');
  });

  it('the P row pauses and resumes auto-advance (issue #190 — it opened the presenter view before)', () => {
    const p = SHORTCUTS.find((row) => row.keys.includes('p'));
    expect(p).toBeDefined();
    expect(p?.keys).toEqual(['p', 'P']);
    expect(p?.action).toBe('Pause / resume auto-advance');
  });

  it('the drift test: the table lists exactly the keys the handler handles', () => {
    // This test fails if a binding is added to `_onKeyDown`
    // without a table row — or a row is added without a
    // binding. That correspondence is the point of the issue:
    // the help list cannot drift from the real bindings.
    const handled = handledKeys();
    const table = shortcutKeys();
    const missing = [...handled].filter((key) => !table.has(key));
    const extra = [...table].filter((key) => !handled.has(key));
    expect(missing).toEqual([]);
    expect(extra).toEqual([]);
    expect(table.size).toBe(39);
  });

  it('the help overlay renders exactly the table rows, in table order', () => {
    const { list } = buildHelp();
    const rows = [...list.querySelectorAll('.wd-help-row')];
    expect(rows.length).toBe(SHORTCUTS.length);
    expect(
      rows.map((row) => ({
        label: row.querySelector('.wd-help-key kbd')?.textContent,
        action: row.querySelector('.wd-help-action')?.textContent,
      })),
    ).toEqual(SHORTCUTS.map((row) => ({ label: row.label, action: row.action })));
  });
});

describe('the ShortcutHelp class (§6.12, issue #173)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('open unhides the overlay, marks the deck, and focuses the container', () => {
    const { help, el, deck, screen } = buildHelp();
    help.open();
    expect(help.isOpen).toBe(true);
    expect(el.hidden).toBe(false);
    expect(deck.classList.contains('wd-deck--help-open')).toBe(true);
    expect(document.activeElement).toBe(el);
    expect(screen.contains(document.activeElement)).toBe(false);
  });

  it('close hides the overlay and returns focus to the screen region', () => {
    const { help, el, deck, screen } = buildHelp();
    help.open();
    help.close();
    expect(help.isOpen).toBe(false);
    expect(el.hidden).toBe(true);
    expect(deck.classList.contains('wd-deck--help-open')).toBe(false);
    expect(document.activeElement).toBe(screen);
  });

  it('close(false) hides the overlay without moving focus', () => {
    const { help, el } = buildHelp();
    help.open();
    const elsewhere = document.createElement('button');
    document.body.append(elsewhere);
    elsewhere.focus();
    help.close(false);
    expect(el.hidden).toBe(true);
    expect(document.activeElement).toBe(elsewhere);
  });

  it('Tab leaving the overlay closes the help (focusin containment)', () => {
    const { help, el, deck } = buildHelp();
    help.open();
    // Focus staying inside the overlay (on the container
    // itself) leaves the help open.
    const inside = new window.FocusEvent('focusin', { bubbles: true, composed: true });
    Object.defineProperty(inside, 'target', { value: el });
    help.handleFocusIn(inside);
    expect(help.isOpen).toBe(true);
    // Focus moving outside the overlay (Tab to a control
    // beyond it) closes it — the help must not stay up behind
    // the user's back.
    const outside = document.createElement('button');
    document.body.append(outside);
    const out = new window.FocusEvent('focusin', { bubbles: true, composed: true });
    Object.defineProperty(out, 'target', { value: outside });
    help.handleFocusIn(out);
    expect(help.isOpen).toBe(false);
    expect(el.hidden).toBe(true);
    expect(deck.classList.contains('wd-deck--help-open')).toBe(false);
  });

  it('focus leaving the overlay closes the help (focusout containment, issue #268)', () => {
    const { help, el, deck, screen } = buildHelp();
    help.open();
    // The destination is `relatedTarget`: focus staying inside
    // the overlay (on the container itself) leaves it open.
    help.handleFocusOut(new window.FocusEvent('focusout', { relatedTarget: el }));
    expect(help.isOpen).toBe(true);
    // Focus moving to another deck element (the screen region)
    // closes it.
    help.handleFocusOut(new window.FocusEvent('focusout', { relatedTarget: screen }));
    expect(help.isOpen).toBe(false);
    expect(el.hidden).toBe(true);
    expect(deck.classList.contains('wd-deck--help-open')).toBe(false);
    // And focus falling to <body> (a null destination) closes
    // it too — no focusin fires for that move at all.
    help.open();
    help.handleFocusOut(new window.FocusEvent('focusout', { relatedTarget: null }));
    expect(help.isOpen).toBe(false);
  });
});

/** A help overlay wired to a plain deck + screen, for class-level tests. */
function buildHelp(): {
  help: ShortcutHelp;
  el: HTMLElement;
  list: HTMLDListElement;
  deck: HTMLElement;
  screen: HTMLElement;
} {
  const deck = document.createElement('div');
  const screen = document.createElement('div');
  screen.tabIndex = -1;
  deck.append(screen);
  const el = document.createElement('div');
  el.className = 'wd-help';
  el.tabIndex = -1;
  const list = document.createElement('dl');
  list.className = 'wd-help-list';
  el.append(list);
  deck.append(el);
  document.body.append(deck);
  const help = new ShortcutHelp(el, list, deck, screen);
  return { help, el, list, deck, screen };
}
