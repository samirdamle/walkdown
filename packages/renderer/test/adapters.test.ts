import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/index.js';
import type { WalkdownDeckElement } from '../src/element.js';
import { coerceAdapterValues, jsonPollingAdapter, urlQueryAdapter } from '../src/adapters.js';

const DECK = `---
theme: "{{brand.theme}}"
variables:
  revenue:
    type: number
    default: 10
    min: 0
  active:
    type: boolean
    default: false
  brandTheme:
    type: enum
    values: [light, dark, ocean]
    default: ocean
  tags:
    type: array
  customer:
    type: object
---
# {{customer.name}}
- Revenue {{revenue}} active {{active}} theme {{brandTheme}}
- [Open]({{customer.url}})
---
# Second
- Revenue again {{revenue}}
\`\`\`css
.wd-screen.accent { --wd-color-accent: {{brand.accent}}; }
\`\`\`
`;

function createDeck(markdown = DECK): WalkdownDeckElement {
  const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
  el.setContainerSize(1440, 900);
  document.body.appendChild(el);
  el.markdown = markdown;
  return el;
}

function titleText(el: WalkdownDeckElement): string {
  return el.shadowRoot?.querySelector('.wd-title')?.textContent ?? '';
}
function panelsText(el: WalkdownDeckElement): string {
  return el.shadowRoot?.querySelector('.wd-panels')?.textContent ?? '';
}
async function tick(): Promise<void> {
  // Macrotask flush: fetch/text() hops need more than microtasks on CI.
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(typeof payload === 'string' ? payload : JSON.stringify(payload), { status });
}

beforeEach(() => {
  window.location.hash = '';
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  document.body.innerHTML = '';
  window.location.hash = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('coerceAdapterValues (§12.11)', () => {
  const declarations = {
    revenue: { type: 'number' as const, min: 0 },
    active: { type: 'boolean' as const },
    brandTheme: { type: 'enum' as const, values: ['light', 'dark', 'ocean'] },
    tags: { type: 'array' as const },
    customer: { type: 'object' as const },
    when: { type: 'date' as const },
    site: { type: 'url' as const },
    accent: { type: 'color' as const },
    classes: { type: 'class-list' as const },
    sheets: { type: 'stylesheet-list' as const },
    name: { type: 'string' as const },
  };

  it('coerces query strings per declaration type', () => {
    const { values, diagnostics } = coerceAdapterValues(
      {
        revenue: '1250000.5',
        active: 'yes',
        brandTheme: 'dark',
        tags: ['a', 'b'],
        customer: { name: 'Acme' },
        when: '2026-12-08',
        site: 'https://example.com',
        accent: '#005a7a',
        classes: 'accent hero',
        sheets: 'https://example.com/brand.css',
        name: 42,
      },
      declarations,
    );
    expect(diagnostics).toEqual([]);
    expect(values).toEqual({
      revenue: 1250000.5,
      active: true,
      brandTheme: 'dark',
      tags: ['a', 'b'],
      customer: { name: 'Acme' },
      when: '2026-12-08',
      site: 'https://example.com',
      accent: '#005a7a',
      classes: 'accent hero',
      sheets: ['https://example.com/brand.css'],
      name: '42',
    });
  });

  it('invalid declared values are omitted with diagnostics that never echo the value', () => {
    const { values, diagnostics } = coerceAdapterValues(
      {
        revenue: '-5',
        active: 'maybe',
        brandTheme: 'neon-secret-value',
        when: 'next Friday',
        site: 'javascript:alert(1)',
        sheets: ['http://example.com/x.css'],
      },
      declarations,
    );
    expect(values).toEqual({});
    expect(diagnostics.map((d) => d.path)).toEqual(
      expect.arrayContaining(['revenue', 'active', 'brandTheme', 'when', 'site', 'sheets']),
    );
    expect(JSON.stringify(diagnostics)).not.toContain('neon-secret-value');
    expect(JSON.stringify(diagnostics)).not.toContain('javascript:');
  });

  it('undeclared values pass through unless declaredOnly; prototype keys are rejected', () => {
    const input = JSON.parse('{"extra":"kept","__proto__":{"polluted":true},"nested":{"constructor":1}}') as Record<
      string,
      unknown
    >;
    const open = coerceAdapterValues(input, declarations);
    expect(open.values.extra).toBe('kept');
    expect(open.values).not.toHaveProperty('__proto__');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(open.diagnostics.map((d) => d.code)).toContain('invalid-adapter-path');
    const closed = coerceAdapterValues({ extra: 'kept', revenue: '3' }, declarations, {
      declaredOnly: true,
    });
    expect(closed.values).toEqual({ revenue: 3 });
  });
});

describe('URL query adapter (§12.11)', () => {
  it('coerces declared values and nested paths through the renderer API', async () => {
    const el = createDeck();
    const adapter = urlQueryAdapter(el, {
      search: '?customer.name=Acme&customer.url=https%3A%2F%2Fexample.com&revenue=42&active=true&brandTheme=dark&tags=a&tags=b',
    });
    adapter.start();
    await tick();
    expect(titleText(el)).toBe('Acme');
    expect(panelsText(el)).toContain('Revenue 42 active true theme dark');
    expect(el.shadowRoot?.querySelector('.wd-panel a')?.getAttribute('href')).toBe('https://example.com');
    adapter.dispose();
    await tick();
    expect(panelsText(el)).toContain('Revenue 10');
  });

  it('precedence: defaults < adapters in registration order < host < updates', async () => {
    const el = createDeck();
    const first = urlQueryAdapter(el, { search: '?revenue=20&customer.name=First' });
    const second = urlQueryAdapter(el, { search: '?revenue=30' });
    first.start();
    second.start();
    await tick();
    expect(panelsText(el)).toContain('Revenue 30');
    expect(titleText(el)).toBe('First');
    el.variables = { revenue: 40 };
    await tick();
    expect(panelsText(el)).toContain('Revenue 40');
    el.setVariable('revenue', 50);
    await tick();
    expect(panelsText(el)).toContain('Revenue 50');
    second.refresh();
    await tick();
    expect(panelsText(el)).toContain('Revenue 50');
    el.clearVariables();
    await tick();
    expect(panelsText(el)).toContain('Revenue 30');
    second.dispose();
    await tick();
    expect(panelsText(el)).toContain('Revenue 20');
    first.dispose();
  });

  it('query values cannot inject structure, HTML, CSS, or markers end-to-end', async () => {
    const el = createDeck();
    const screensBefore = el.screens.length;
    const adapter = urlQueryAdapter(el, {
      search:
        '?customer.name=' +
        encodeURIComponent('# Injected\n---\n- <script>alert(1)</script>') +
        '&customer.url=' +
        encodeURIComponent('javascript:alert(1)') +
        '&brand.accent=' +
        encodeURIComponent('red; } .wd-panel { display: none') +
        '&revenue=7',
    });
    adapter.start();
    await tick();
    expect(el.screens.length).toBe(screensBefore);
    expect(el.shadowRoot?.querySelector('script')).toBeNull();
    expect(titleText(el)).toContain('# Injected');
    const link = el.shadowRoot?.querySelector('.wd-panel a');
    expect(link?.getAttribute('href') ?? '').not.toContain('javascript:');
    const inlineCss = el.shadowRoot?.querySelector('#wd-inline')?.textContent ?? '';
    expect(inlineCss).not.toContain('display: none');
    expect(panelsText(el)).toContain('Revenue 7');
    adapter.dispose();
  });

  it('params mapping reads only mapped parameters; invalid paths diagnose without echoing', async () => {
    const el = createDeck();
    const adapter = urlQueryAdapter(el, {
      search: '?rev=33&revenue=99&__proto__.polluted=yes&not%20a%20path=x',
      params: { rev: 'revenue' },
    });
    adapter.start();
    await tick();
    expect(panelsText(el)).toContain('Revenue 33');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    adapter.dispose();

    const unmapped = urlQueryAdapter(el, { search: '?__proto__.polluted=yes' });
    unmapped.start();
    await tick();
    expect(el.variableDiagnostics.map((d) => d.code)).toContain('invalid-adapter-path');
    expect(JSON.stringify(el.variableDiagnostics)).not.toContain('polluted');
    unmapped.dispose();
  });

  it('started before the deck loads, it re-coerces when declarations arrive', async () => {
    const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
    el.setContainerSize(1440, 900);
    document.body.appendChild(el);
    const adapter = urlQueryAdapter(el, { search: '?revenue=64&customer.name=Early' });
    adapter.start();
    el.markdown = DECK;
    await tick();
    expect(titleText(el)).toBe('Early');
    expect(panelsText(el)).toContain('Revenue 64');
    adapter.dispose();
  });

  it('stop freezes values; refresh is a no-op while stopped; dispose removes the layer', async () => {
    const el = createDeck();
    let search = '?revenue=21';
    const adapter = urlQueryAdapter(el, {
      get search() {
        return search;
      },
    });
    adapter.start();
    await tick();
    expect(panelsText(el)).toContain('Revenue 21');
    adapter.stop();
    search = '?revenue=22';
    adapter.refresh();
    await tick();
    expect(panelsText(el)).toContain('Revenue 21');
    adapter.start();
    await tick();
    expect(panelsText(el)).toContain('Revenue 22');
    adapter.dispose();
    await tick();
    expect(panelsText(el)).toContain('Revenue 10');
    expect(adapter.running).toBe(false);
  });
});

describe('JSON polling adapter (§12.11)', () => {
  it('fetches, coerces, and updates live preserving presenter place', async () => {
    const el = createDeck();
    el.jumpTo(1);
    const state = el.state;
    const hash = window.location.hash;
    const fetchMock = vi.fn(async () =>
      jsonResponse({ revenue: '88', customer: { name: 'Polled', url: 'https://example.com' } }),
    );
    const adapter = jsonPollingAdapter(el, { url: 'https://api.example.com/values', fetch: fetchMock as never });
    adapter.start();
    await tick();
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(panelsText(el)).toContain('Revenue again 88');
    expect(el.state).toEqual(state);
    expect(window.location.hash).toBe(hash);
    adapter.dispose();
    await tick();
    expect(panelsText(el)).toContain('Revenue again 10');
  });

  it('polls on the interval, keeps last-good on failure, and backs off', async () => {
    vi.useFakeTimers();
    const el = createDeck();
    let call = 0;
    const fetchMock = vi.fn(async () => {
      call += 1;
      if (call === 1) return jsonResponse({ revenue: 1 });
      if (call === 2) return jsonResponse('nope', 500);
      if (call === 3) throw new Error('network down with secret-token');
      return jsonResponse({ revenue: 2 });
    });
    const adapter = jsonPollingAdapter(el, {
      url: 'https://api.example.com/values',
      intervalMs: 1000,
      initialBackoffMs: 1000,
      maxBackoffMs: 10_000,
      fetch: fetchMock as never,
    });
    adapter.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(panelsText(el)).toContain('Revenue 1');
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(panelsText(el)).toContain('Revenue 1');
    expect(el.variableDiagnostics.map((d) => d.code)).toContain('adapter-fetch-failed');
    expect(JSON.stringify(el.variableDiagnostics)).not.toContain('secret-token');
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(panelsText(el)).toContain('Revenue 1');
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(panelsText(el)).toContain('Revenue 2');
    expect(el.variableDiagnostics.map((d) => d.code)).not.toContain('adapter-fetch-failed');
    adapter.dispose();
  });

  it('malformed JSON and non-object payloads degrade with diagnostics, never blanking', async () => {
    const el = createDeck();
    const payloads = ['{not json', '[1,2]', '"text"', 'null', '{"revenue": 5}'];
    let call = 0;
    const fetchMock = vi.fn(async () => jsonResponse(payloads[call++] as string));
    const adapter = jsonPollingAdapter(el, { url: 'https://api.example.com/v', fetch: fetchMock as never });
    adapter.start();
    await tick();
    expect(panelsText(el)).toContain('Revenue 10');
    expect(el.variableDiagnostics.map((d) => d.code)).toContain('adapter-invalid-json');
    await adapter.refresh();
    await tick();
    expect(el.variableDiagnostics.map((d) => d.code)).toContain('adapter-invalid-payload');
    await adapter.refresh();
    await adapter.refresh();
    expect(panelsText(el)).toContain('Revenue 10');
    await adapter.refresh();
    await tick();
    expect(panelsText(el)).toContain('Revenue 5');
    adapter.dispose();
  });

  it('abort on stop and stale completions are ignored', async () => {
    const el = createDeck();
    const resolvers: Array<(r: Response) => void> = [];
    const signals: AbortSignal[] = [];
    const fetchMock = vi.fn((_url: unknown, init?: RequestInit) => {
      signals.push(init?.signal as AbortSignal);
      return new Promise<Response>((resolve) => resolvers.push(resolve));
    });
    const adapter = jsonPollingAdapter(el, {
      url: 'https://api.example.com/v',
      intervalMs: 1000,
      fetch: fetchMock as never,
    });
    adapter.start();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const refresh = adapter.refresh();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(signals[0]?.aborted).toBe(true);
    resolvers[0]?.(jsonResponse({ revenue: 111 }));
    await tick();
    expect(panelsText(el)).toContain('Revenue 10');
    resolvers[1]?.(jsonResponse({ revenue: 222 }));
    await refresh;
    await tick();
    expect(panelsText(el)).toContain('Revenue 222');
    const again = adapter.refresh();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    adapter.stop();
    expect(signals[2]?.aborted).toBe(true);
    resolvers[2]?.(jsonResponse({ revenue: 333 }));
    await again;
    await tick();
    expect(panelsText(el)).toContain('Revenue 222');
    adapter.dispose();
  });

  it('host headers/auth are sent but never appear in diagnostics or events', async () => {
    const el = createDeck();
    const seen: string[] = [];
    el.addEventListener('variables-change', (e) => seen.push(JSON.stringify((e as CustomEvent).detail)));
    el.addEventListener('variables-diagnostics', (e) => seen.push(JSON.stringify((e as CustomEvent).detail)));
    let sentHeaders: HeadersInit | undefined;
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      sentHeaders = init?.headers;
      return jsonResponse('denied', 401);
    });
    const adapter = jsonPollingAdapter(el, {
      url: 'https://api.example.com/v',
      headers: () => ({ Authorization: 'Bearer super-secret-token' }),
      fetch: fetchMock as never,
    });
    adapter.start();
    await tick();
    await tick();
    expect(sentHeaders).toEqual({ Authorization: 'Bearer super-secret-token' });
    expect(seen.join(' ')).not.toContain('super-secret-token');
    expect(JSON.stringify(el.variableDiagnostics)).not.toContain('super-secret-token');
    expect(el.variableDiagnostics.map((d) => d.code)).toContain('adapter-fetch-failed');
    adapter.dispose();
  });

  it('select maps nested payloads; select failures keep last-good', async () => {
    const el = createDeck();
    let payload: unknown = { data: { revenue: 66 } };
    const fetchMock = vi.fn(async () => jsonResponse(payload));
    const adapter = jsonPollingAdapter(el, {
      url: 'https://api.example.com/v',
      select: (p) => (p as { data: unknown }).data,
      fetch: fetchMock as never,
    });
    adapter.start();
    await tick();
    await tick();
    expect(panelsText(el)).toContain('Revenue 66');
    payload = { data: null };
    await adapter.refresh();
    await tick();
    expect(panelsText(el)).toContain('Revenue 66');
    expect(el.variableDiagnostics.map((d) => d.code)).toContain('adapter-invalid-payload');
    adapter.dispose();
  });

  it('disconnect stops polling; dispose removes values and timers', async () => {
    vi.useFakeTimers();
    const el = createDeck();
    const fetchMock = vi.fn(async () => jsonResponse({ revenue: 9 }));
    const adapter = jsonPollingAdapter(el, {
      url: 'https://api.example.com/v',
      intervalMs: 1000,
      fetch: fetchMock as never,
    });
    adapter.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    el.remove();
    expect(adapter.running).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    adapter.dispose();
  });
});
