import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StylesheetManager, resolveStylesheetUrl } from '../src/loader.js';
import { sanitizeCss } from '../src/sanitize.js';
import '../src/index.js';
import type { WalkdownDeckElement } from '../src/element.js';

const DECK_URL = 'https://example.com/decks/d.md';

function ok(css: string): Response {
  return new Response(css, { status: 200, headers: { 'Content-Type': 'text/css' } });
}

interface Deferred {
  promise: Promise<Response>;
  resolve: (res: Response) => void;
  reject: (err: Error) => void;
}
function deferred(): Deferred {
  let resolve!: (res: Response) => void;
  let reject!: (err: Error) => void;
  const promise = new Promise<Response>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  document.body.innerHTML = '';
  window.location.hash = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('resolveStylesheetUrl hardening (§12.9)', () => {
  it.each([
    'http://example.com/t.css',
    '//example.com/t.css',
    '\\\\example.com\\t.css',
    'data:text/css,.a{}',
    'blob:https://example.com/id',
    'javascript:alert(1)',
    'java\tscript:alert(1)',
    '#fragment',
    'ftp://example.com/t.css',
  ])('rejects %s', (url) => {
    expect(resolveStylesheetUrl(url, DECK_URL)).toBeNull();
  });

  it('keeps https and relative URLs', () => {
    expect(resolveStylesheetUrl('https://cdn.example.com/t.css', DECK_URL)).toBe(
      'https://cdn.example.com/t.css',
    );
    expect(resolveStylesheetUrl('./t.css', DECK_URL)).toBe('https://example.com/decks/t.css');
    expect(resolveStylesheetUrl('/shared/t.css', DECK_URL)).toBe('https://example.com/shared/t.css');
  });
});

describe('StylesheetManager (§12.9, issue #307)', () => {
  it('adds, removes, and reorders sheets from cache without refetching', async () => {
    const fetchMock = vi.fn(async (url: string) => ok(`.x { --sheet: "${url.split('/').pop()}"; color: red; }`));
    const manager = new StylesheetManager(fetchMock as typeof fetch);
    const first = await manager.update(['./a.css', './b.css'], DECK_URL, []);
    expect(first?.applied).toBe(true);
    expect(first?.css.indexOf('a.css')).toBeLessThan(first?.css.indexOf('b.css') ?? -1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Reorder + remove: synchronous cache hit, no new fetches.
    const reordered = manager.tryApplyCached(['./b.css'], DECK_URL, []);
    expect(reordered?.css).toContain('b.css');
    expect(reordered?.css).not.toContain('a.css');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const removed = manager.tryApplyCached([], DECK_URL, []);
    expect(removed?.css).toBe('');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Re-adding a cached sheet is also fetch-free.
    const readded = await manager.update(['./a.css'], DECK_URL, []);
    expect(readded?.css).toContain('a.css');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('fetches in parallel and preserves listed cascade order under out-of-order completion', async () => {
    const slow = deferred();
    const started: string[] = [];
    const fetchMock = vi.fn((url: string) => {
      started.push(url);
      return url.endsWith('a.css') ? slow.promise : Promise.resolve(ok('.b { color: blue; }'));
    });
    const manager = new StylesheetManager(fetchMock as typeof fetch);
    const pending = manager.update(['./a.css', './b.css'], DECK_URL, []);
    // Both fetches started before either resolved (parallel).
    expect(started).toHaveLength(2);
    slow.resolve(ok('.a { color: red; }'));
    const result = await pending;
    expect(result?.css.indexOf('.a')).toBeLessThan(result?.css.indexOf('.b') ?? -1);
  });

  it('keeps last-good sheets when a live swap fails, diagnoses without raw URLs, and retries', async () => {
    let failB = true;
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('b.css') && failB) return new Response('nope', { status: 500 });
      return ok(`.x { --sheet: "${url.split('/').pop()}"; color: red; }`);
    });
    const manager = new StylesheetManager(fetchMock as typeof fetch);
    const good = await manager.update(['https://example.com/a.css?token=secret-a'], DECK_URL, []);
    expect(good?.applied).toBe(true);

    const failed = await manager.update(['https://example.com/b.css?token=secret-b'], DECK_URL, []);
    expect(failed?.applied).toBe(false);
    expect(failed?.css).toBe(good?.css);
    expect(failed?.diagnostics.map((d) => d.code)).toContain('stylesheet-load-failed');
    expect(JSON.stringify(failed?.diagnostics)).not.toContain('secret');

    failB = false;
    const retried = await manager.update(['https://example.com/b.css?token=secret-b'], DECK_URL, []);
    expect(retried?.applied).toBe(true);
    expect(retried?.css).toContain('b.css');
  });

  it('first load degrades: applies whatever loaded, diagnoses the failure', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith('bad.css') ? new Response('nope', { status: 404 }) : ok('.ok { color: red; }'),
    );
    const manager = new StylesheetManager(fetchMock as typeof fetch);
    const result = await manager.update(['./bad.css', './ok.css'], DECK_URL, []);
    expect(result?.applied).toBe(true);
    expect(result?.css).toContain('.ok');
    expect(result?.diagnostics.map((d) => d.code)).toContain('stylesheet-load-failed');
  });

  it('aborts superseded fetches and ignores stale completions', async () => {
    const slow = deferred();
    const signals = new Map<string, AbortSignal>();
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (init?.signal) signals.set(url, init.signal);
      return url.endsWith('slow.css') ? slow.promise : Promise.resolve(ok('.fast { color: red; }'));
    });
    const manager = new StylesheetManager(fetchMock as typeof fetch);
    const stale = manager.update(['./slow.css'], DECK_URL, []);
    const fresh = await manager.update(['./fast.css'], DECK_URL, []);
    expect(fresh?.css).toContain('.fast');
    expect(signals.get('https://example.com/decks/slow.css')?.aborted).toBe(true);
    // The stale fetch resolves late (ignoring abort): dropped.
    slow.resolve(ok('.slow { color: blue; }'));
    await expect(stale).resolves.toBeNull();
    const after = manager.tryApplyCached(['./fast.css'], DECK_URL, []);
    expect(after?.css).toContain('.fast');
    expect(after?.css).not.toContain('.slow');
  });

  it('rejects disallowed variable-supplied URLs with diagnostics and no fetch', async () => {
    const fetchMock = vi.fn(async () => ok('.x { color: red; }'));
    const manager = new StylesheetManager(fetchMock as typeof fetch);
    const result = await manager.update(
      [
        'http://example.com/a.css',
        '//example.com/b.css',
        'data:text/css,.a{}',
        'blob:https://example.com/id',
        'javascript:alert(1)',
      ],
      DECK_URL,
      [],
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result?.css).toBe('');
    expect(result?.diagnostics.filter((d) => d.code === 'invalid-stylesheet-url')).toHaveLength(5);
  });

  it('sanitises external CSS with the same rules as inline CSS (parity)', async () => {
    const hostile = [
      '@import url("https://evil.example.com/x.css");',
      '.wd-panel { display: none !important; color: red; }',
      '* { visibility: hidden; }',
      '.hero { opacity: 0; }',
      'p { background: url(https://evil.example.com/bg.png); }',
      '.wd-screen { animation: hide 1s forwards; }',
      '.ok { color: green; }',
    ].join('\n');
    const inline = sanitizeCss(hostile, { deckClasses: ['hero'], warn: false });
    const manager = new StylesheetManager(vi.fn(async () => ok(hostile)) as typeof fetch);
    const result = await manager.update(['https://example.com/hostile.css'], DECK_URL, ['hero']);
    expect(result?.css).toBe(inline);
    expect(result?.css).not.toContain('@import');
    expect(result?.css).not.toContain('display: none');
    expect(result?.css).not.toContain('visibility: hidden');
    expect(result?.css).not.toContain('opacity: 0');
    expect(result?.css).not.toContain('evil.example.com');
    expect(result?.css).not.toContain('animation:');
    expect(result?.css).toContain('.ok { color: green; }');
    expect(result?.diagnostics.map((d) => d.code)).toContain('stylesheet-css-sanitised');
  });

  it('re-sanitises cached sheets when deck classes change, without refetching', async () => {
    const fetchMock = vi.fn(async () => ok('.hero { display: none; color: red; }'));
    const manager = new StylesheetManager(fetchMock as typeof fetch);
    const before = await manager.update(['./a.css'], DECK_URL, []);
    expect(before?.css).toContain('display: none');
    const after = manager.tryApplyCached(['./a.css'], DECK_URL, ['hero']);
    expect(after?.css).not.toContain('display: none');
    expect(after?.css).toContain('color: red');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fetches a duplicated URL once and applies it twice in order', async () => {
    const fetchMock = vi.fn(async () => ok('.dup { color: red; }'));
    const manager = new StylesheetManager(fetchMock as typeof fetch);
    const result = await manager.update(['./a.css', './a.css'], DECK_URL, []);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result?.css.match(/\.dup/g)).toHaveLength(2);
  });

  it('reset forgets last-good and aborts in-flight, but keeps the cache', async () => {
    const slow = deferred();
    const signals: AbortSignal[] = [];
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal);
      return url.endsWith('slow.css') ? slow.promise : Promise.resolve(ok('.a { color: red; }'));
    });
    const manager = new StylesheetManager(fetchMock as typeof fetch);
    await manager.update(['./a.css'], DECK_URL, []);
    const pending = manager.update(['./slow.css'], DECK_URL, []);
    manager.reset();
    expect(signals[signals.length - 1]?.aborted).toBe(true);
    slow.resolve(ok('.slow { color: blue; }'));
    await expect(pending).resolves.toBeNull();
    // Cache survives reset; last-good does not (a failing first
    // load of the new deck applies the loaded subset, not .a).
    const cached = manager.tryApplyCached(['./a.css'], DECK_URL, []);
    expect(cached?.css).toContain('.a');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('dynamic stylesheets while presenting (element)', () => {
  const DECK = `---
stylesheets: "{{brand.sheets}}"
---
# One
- First
---
<!-- reveal: step -->
# Two
- Alpha
- Beta
`;

  function createDeck(): WalkdownDeckElement {
    const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
    el.setContainerSize(1440, 900);
    document.body.appendChild(el);
    el.markdown = DECK;
    return el;
  }
  async function tick(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
  }

  it('swaps sheets live, sanitises them, preserves position/focus/hash/keyboard; failure keeps last-good', async () => {
    let failNext = false;
    const fetchMock = vi.fn(async (url: string) => {
      if (failNext) return new Response('nope', { status: 500 });
      if (url.includes('hostile')) {
        return ok('.wd-panel { display: none; } .brand { color: rgb(1, 2, 3); }');
      }
      return ok('.brand { color: rgb(4, 5, 6); }');
    });
    vi.stubGlobal('fetch', fetchMock);
    const el = createDeck();
    el.variables = { brand: { sheets: ['https://example.com/brand.css'] } };
    const external = el.shadowRoot?.querySelector('#wd-external') as HTMLStyleElement;
    await vi.waitFor(() => expect(external.textContent).toContain('rgb(4, 5, 6)'));

    el.jumpTo(1);
    const screen = el.shadowRoot?.querySelector('.wd-screen') as HTMLElement;
    screen.focus();
    const hashBefore = window.location.hash;
    expect(el.state).toMatchObject({ screenIndex: 1, stepIndex: 0 });

    // Live swap to a hostile sheet: sanitised, state preserved.
    el.setVariable('brand.sheets', ['https://example.com/hostile.css']);
    await vi.waitFor(() => expect(external.textContent).toContain('rgb(1, 2, 3)'));
    expect(external.textContent).not.toContain('display: none');
    expect(el.state).toMatchObject({ screenIndex: 1, stepIndex: 0 });
    expect(window.location.hash).toBe(hashBefore);
    expect(el.shadowRoot?.activeElement).toBe(screen);
    el.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(el.state.stepIndex).toBe(1);

    // Failed swap: last-good styling stays, diagnostic surfaces, deck intact.
    failNext = true;
    el.setVariable('brand.sheets', ['https://example.com/other.css']);
    await vi.waitFor(() =>
      expect(el.variableDiagnostics.map((d) => d.code)).toContain('stylesheet-load-failed'),
    );
    expect(external.textContent).toContain('rgb(1, 2, 3)');
    expect(el.state).toMatchObject({ screenIndex: 1, stepIndex: 1 });
    expect(el.screens).toHaveLength(2);
    await tick();
  });

  it('variable-supplied disallowed sheet URLs diagnose and never fetch', async () => {
    const fetchMock = vi.fn(async () => ok('.x { color: red; }'));
    vi.stubGlobal('fetch', fetchMock);
    const el = createDeck();
    el.variables = { brand: { sheets: ['http://example.com/a.css', '//example.com/b.css'] } };
    await tick();
    await tick();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(el.variableDiagnostics.map((d) => d.code)).toContain('invalid-stylesheet-url');
    expect(el.screens).toHaveLength(2);
  });
});
