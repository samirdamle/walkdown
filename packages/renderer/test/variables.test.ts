import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseDeck } from '@walkdown/core';
import '../src/index.js';
import type { WalkdownDeckElement } from '../src/element.js';

const DECK = `---
theme: "{{brand.theme}}"
variables:
  revenue:
    type: number
    default: 10
  apiToken:
    type: string
---
# {{customer.name}}
- Revenue {{revenue}}
- [Open]({{customer.url}})
---
<!-- reveal: step; class: {{brand.class}} -->
# Metrics
- Revenue is {{revenue}}
- Owner {{customer.name}}
---
<!-- reveal: step; class: wd-theme--terracotta -->
# Pinned
- Pinned {{revenue}}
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

function screenEl(el: WalkdownDeckElement): HTMLElement {
  return el.shadowRoot?.querySelector('.wd-screen') as HTMLElement;
}
function panelsText(el: WalkdownDeckElement): string {
  return el.shadowRoot?.querySelector('.wd-panels')?.textContent ?? '';
}
function key(el: WalkdownDeckElement, keyName: string): void {
  el.dispatchEvent(new window.KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true }));
}
/** Let the coalesced microtask flush run. */
async function tick(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  window.location.hash = '';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('/* sheet */', { status: 200 })),
  );
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  document.body.innerHTML = '';
  window.location.hash = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('deck variables API (§12.8)', () => {
  it('variables set before markdown resolve the deck; declarations and diagnostics are exposed', () => {
    const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
    el.setContainerSize(1440, 900);
    el.variables = {
      customer: { name: 'Acme', url: 'https://example.com/acme' },
      brand: { theme: 'ocean', class: 'accent', accent: '#005a7a' },
    };
    document.body.appendChild(el);
    el.markdown = DECK;
    expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Acme');
    expect(panelsText(el)).toContain('Revenue 10');
    expect(el.theme).toBe('ocean');
    expect(el.variableDeclarations.revenue).toMatchObject({ type: 'number', default: 10 });
    expect(el.variableDiagnostics).toEqual([]);
    // Accessors hand out clones: mutating them changes nothing.
    const declarations = el.variableDeclarations;
    (declarations.revenue as { default: unknown }).default = 999;
    expect(el.variableDeclarations.revenue?.default).toBe(10);
    const values = el.variables;
    (values.customer as Record<string, unknown>).name = 'Mutated';
    expect((el.variables.customer as Record<string, unknown>).name).toBe('Acme');
  });

  it('live metric update preserves screen/step, zoom, hash, and focus', async () => {
    const el = createDeck();
    el.variables = {
      customer: { name: 'Acme', url: 'https://example.com' },
      brand: { theme: 'ocean', class: 'accent', accent: '#005a7a' },
    };
    await tick();
    el.jumpTo(1);
    el.next();
    el.zoomInStep();
    const nextBtn = el.shadowRoot?.querySelector('.wd-next') as HTMLButtonElement;
    nextBtn.focus();
    const hash = window.location.hash;
    const state = el.state;
    el.setVariable('revenue', 42);
    await tick();
    expect(panelsText(el)).toContain('Revenue is 42');
    expect(el.state).toEqual(state);
    expect(window.location.hash).toBe(hash);
    expect(el.shadowRoot?.activeElement).toBe(nextBtn);
    // Keyboard navigation still works after the update.
    key(el, 'ArrowRight');
    expect(el.state.screenIndex).toBe(2);
  });

  it('focus inside a rebuilt panel is restored to the equivalent link', async () => {
    const el = createDeck();
    el.variables = {
      customer: { name: 'Acme', url: 'https://example.com/acme' },
      brand: { theme: 'ocean', class: 'accent', accent: '#005a7a' },
    };
    await tick();
    const link = el.shadowRoot?.querySelector('.wd-panel a') as HTMLAnchorElement;
    link.focus();
    expect(el.shadowRoot?.activeElement).toBe(link);
    el.setVariable('revenue', 77);
    await tick();
    const restored = el.shadowRoot?.activeElement as HTMLAnchorElement;
    expect(restored.tagName).toBe('A');
    expect(restored.getAttribute('href')).toBe('https://example.com/acme');
    expect(panelsText(el)).toContain('Revenue 77');
  });

  it('precedence: updates beat host values, clearVariables returns to defaults', async () => {
    const el = createDeck();
    el.variables = { revenue: 20, customer: { name: 'Acme', url: 'https://example.com' } };
    await tick();
    expect(panelsText(el)).toContain('Revenue 20');
    el.setVariable('revenue', 30);
    await tick();
    expect(panelsText(el)).toContain('Revenue 30');
    // Replacing host values does not override the explicit update.
    el.variables = { revenue: 25, customer: { name: 'Beta', url: 'https://example.com' } };
    await tick();
    expect(panelsText(el)).toContain('Revenue 30');
    expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Beta');
    el.clearVariables();
    await tick();
    expect(panelsText(el)).toContain('Revenue 10');
    expect(el.variables).toEqual({});
  });

  it('updateVariables merges objects recursively and replaces arrays', async () => {
    const el = createDeck('# {{customer.name}} {{customer.tags}}\n\n- {{items}}\n');
    el.variables = { customer: { name: 'Acme', tags: 'a' }, items: [1, 2] };
    await tick();
    el.updateVariables({ customer: { name: 'Beta' } });
    await tick();
    expect(el.variables).toEqual({ customer: { name: 'Beta', tags: 'a' }, items: [1, 2] });
    el.updateVariables({ items: [3] });
    await tick();
    expect(el.variables.items).toEqual([3]);
    el.setVariable('customer.health.score', 9);
    await tick();
    expect(el.variables.customer).toEqual({ name: 'Beta', tags: 'a', health: { score: 9 } });
  });

  it('variables attribute: JSON applies, invalid JSON keeps last good values and diagnoses', async () => {
    const el = createDeck();
    const diagnosticsEvents: unknown[] = [];
    el.addEventListener('variables-diagnostics', (e) => diagnosticsEvents.push((e as CustomEvent).detail));
    el.setAttribute('variables', JSON.stringify({ customer: { name: 'Attr', url: 'https://example.com' } }));
    await tick();
    expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Attr');
    el.setAttribute('variables', '{not json');
    await tick();
    expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Attr');
    expect(el.variableDiagnostics.map((d) => d.code)).toContain('invalid-variables-attribute');
    expect(diagnosticsEvents.length).toBeGreaterThan(0);
    el.setAttribute('variables', JSON.stringify({ customer: { name: 'Fixed', url: 'https://example.com' } }));
    await tick();
    expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Fixed');
    expect(el.variableDiagnostics.map((d) => d.code)).not.toContain('invalid-variables-attribute');
    el.removeAttribute('variables');
    await tick();
    expect(el.variables).toEqual({});
  });

  it('no-op changes are skipped: no event, same deck, same DOM', async () => {
    const el = createDeck();
    el.variables = { revenue: 20, customer: { name: 'Acme', url: 'https://example.com' } };
    await tick();
    const deck = el.deck;
    const panel = el.shadowRoot?.querySelector('.wd-panel');
    const events: unknown[] = [];
    el.addEventListener('variables-change', (e) => events.push(e));
    el.setVariable('revenue', 20);
    el.updateVariables({ customer: { name: 'Acme' } });
    await tick();
    expect(events).toEqual([]);
    expect(el.deck).toBe(deck);
    expect(el.shadowRoot?.querySelector('.wd-panel')).toBe(panel);
  });

  it('rapid updates coalesce into one event and one re-resolve', async () => {
    const el = createDeck();
    const events: Array<{ changedPaths: string[] }> = [];
    el.addEventListener('variables-change', (e) => events.push((e as CustomEvent).detail));
    el.setVariable('revenue', 1);
    el.setVariable('revenue', 2);
    el.setVariable('customer.name', 'Coalesced');
    await tick();
    expect(events).toHaveLength(1);
    expect(events[0]?.changedPaths).toEqual(expect.arrayContaining(['revenue', 'customer.name']));
    expect(panelsText(el)).toContain('Revenue 2');
    expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Coalesced');
  });

  it('dependency-aware skip: unrelated paths do not re-resolve; ancestor changes do', async () => {
    const el = createDeck();
    el.variables = { customer: { name: 'Acme', url: 'https://example.com' } };
    await tick();
    const deck = el.deck;
    const panel = el.shadowRoot?.querySelector('.wd-panel');
    el.setVariable('unrelated.deep.value', 1);
    await tick();
    expect(el.deck).toBe(deck);
    expect(el.shadowRoot?.querySelector('.wd-panel')).toBe(panel);
    el.updateVariables({ customer: { name: 'Ancestor', url: 'https://example.com' } });
    await tick();
    expect(el.deck).not.toBe(deck);
    expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Ancestor');
  });

  it('events and diagnostics never expose raw secret values', async () => {
    const el = createDeck();
    const seen: string[] = [];
    el.addEventListener('variables-change', (e) => seen.push(JSON.stringify((e as CustomEvent).detail)));
    el.addEventListener('variables-diagnostics', (e) => seen.push(JSON.stringify((e as CustomEvent).detail)));
    el.setVariable('apiToken', 'sk-live-super-secret-value');
    await tick();
    // A type-invalid secret value diagnoses without echoing it.
    el.setVariable('apiToken', 12345 as never);
    await tick();
    expect(seen.join(' ')).not.toContain('sk-live-super-secret-value');
    expect(JSON.stringify(el.variableDiagnostics)).not.toContain('sk-live-super-secret-value');
    expect(seen.join(' ')).toContain('apiToken');
  });

  it('invalid paths and hostile values diagnose, never throw, never pollute', async () => {
    const el = createDeck();
    el.setVariable('__proto__.polluted', 'yes');
    el.setVariable('customer.constructor.name', 'x');
    el.setVariable('not a path!', 'x');
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    el.setVariable('customer', cyclic as never);
    let getterInvoked = false;
    const hostile: Record<string, unknown> = {};
    Object.defineProperty(hostile, 'name', {
      enumerable: true,
      get() {
        getterInvoked = true;
        return 'Hacked';
      },
    });
    el.updateVariables({ customer: hostile as never });
    await tick();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(getterInvoked).toBe(false);
    const codes = el.variableDiagnostics.map((d) => d.code);
    expect(codes).toContain('rejected-path-segment');
    expect(el.screens.length).toBeGreaterThan(0);
  });

  it('dynamic theme, class, and CSS value update live; pinned theme class stays pinned', async () => {
    const el = createDeck();
    el.variables = {
      customer: { name: 'Acme', url: 'https://example.com' },
      brand: { theme: 'ocean', class: 'accent', accent: '#005a7a' },
    };
    await tick();
    expect(el.theme).toBe('ocean');
    el.jumpTo(1);
    expect(screenEl(el).classList.contains('accent')).toBe(true);
    el.updateVariables({ brand: { theme: 'rose', class: 'highlight', accent: '#a62b4f' } });
    await tick();
    expect(el.theme).toBe('rose');
    expect(screenEl(el).classList.contains('highlight')).toBe(true);
    expect(screenEl(el).classList.contains('accent')).toBe(false);
    const inline = el.shadowRoot?.querySelector('#wd-inline')?.textContent ?? '';
    expect(inline).toContain('#a62b4f');
    el.jumpTo(2);
    expect(screenEl(el).classList.contains('wd-theme--terracotta')).toBe(true);
    el.setVariable('brand.theme', 'dark');
    await tick();
    expect(el.theme).toBe('dark');
    expect(screenEl(el).classList.contains('wd-theme--terracotta')).toBe(true);
  });

  it('structure shrink clamps to the nearest previous screen and rewrites the hash', async () => {
    const el = createDeck('# One\n\n- A {{revenue}}\n\n---\n\n{{{extra}}}\n');
    el.variables = { revenue: 1, extra: '# Two\n\n- B\n\n---\n\n# Three\n\n- C\n' };
    await tick();
    expect(el.screens).toHaveLength(3);
    el.jumpTo(2);
    el.zoomInStep();
    expect(window.location.hash).toBe('#/3/1');
    el.setVariable('extra', '# Two\n\n- B\n');
    await tick();
    expect(el.screens).toHaveLength(2);
    expect(el.state).toEqual({ screenIndex: 1, stepIndex: 0, zoom: 1 });
    expect(window.location.hash).toBe('#/2/1');
  });

  it('blank, pending jump, and overlays survive a variables update', async () => {
    const el = createDeck();
    el.variables = { customer: { name: 'Acme', url: 'https://example.com' } };
    await tick();
    key(el, '2');
    expect(el.pendingJump).toBe('2');
    el.setVariable('revenue', 55);
    await tick();
    expect(el.pendingJump).toBe('2');
    key(el, 'Enter');
    expect(el.state.screenIndex).toBe(1);
    key(el, 'b');
    expect(el.blank).toBe('black');
    el.setVariable('revenue', 56);
    await tick();
    expect(el.blank).toBe('black');
    expect(el.state.screenIndex).toBe(1);
    key(el, 'Escape');
    expect(el.blank).toBeNull();
    key(el, 'o');
    const overview = el.shadowRoot?.querySelector('.wd-overview') as HTMLElement;
    expect(overview.hidden).toBe(false);
    el.setVariable('revenue', 57);
    await tick();
    expect(overview.hidden).toBe(false);
    key(el, 'Escape');
    expect(overview.hidden).toBe(true);
    key(el, '?');
    const help = el.shadowRoot?.querySelector('.wd-help') as HTMLElement;
    expect(help.hidden).toBe(false);
    el.setVariable('revenue', 58);
    await tick();
    expect(help.hidden).toBe(false);
  });

  it('nav menu stays open with focus inside it across an update', async () => {
    const el = createDeck();
    el.variables = { customer: { name: 'Acme', url: 'https://example.com' } };
    await tick();
    (el.shadowRoot?.querySelector('.wd-progress-text') as HTMLButtonElement).click();
    const menu = el.shadowRoot?.querySelector('.wd-nav-menu') as HTMLElement;
    expect(menu.hidden).toBe(false);
    expect(menu.contains(el.shadowRoot?.activeElement as Node)).toBe(true);
    el.setVariable('revenue', 99);
    await tick();
    expect(menu.hidden).toBe(false);
    expect(menu.contains(el.shadowRoot?.activeElement as Node)).toBe(true);
  });

  it('pause latch and auto-advance countdown survive a metric update', async () => {
    vi.useFakeTimers();
    const el = createDeck(
      '---\nauto-advance: 2\n---\n\n<!-- reveal: step -->\n\n# A\n\n- One {{revenue}}\n- Two\n- Three\n',
    );
    el.variables = { revenue: 1 };
    await Promise.resolve();
    await Promise.resolve();
    // Countdown is running: 1.5s in, a metric update must not
    // restart it — the advance lands 0.5s later, not 2s later.
    vi.advanceTimersByTime(1500);
    el.setVariable('revenue', 2);
    await Promise.resolve();
    await Promise.resolve();
    vi.advanceTimersByTime(600);
    expect(el.state.stepIndex).toBe(1);
    // Latched pause survives updates too.
    key(el, 'p');
    const btn = el.shadowRoot?.querySelector('.wd-auto-advance') as HTMLButtonElement;
    expect(btn.getAttribute('aria-label')).toBe('Resume auto-advance');
    el.setVariable('revenue', 3);
    await Promise.resolve();
    await Promise.resolve();
    expect(btn.getAttribute('aria-label')).toBe('Resume auto-advance');
    vi.advanceTimersByTime(60_000);
    expect(el.state.stepIndex).toBe(1);
  });

  it('setting markdown again keeps host values; deck property flow still works', async () => {
    const el = createDeck();
    el.variables = { customer: { name: 'Kept', url: 'https://example.com' }, revenue: 5 };
    await tick();
    el.markdown = '# {{customer.name}} again\n\n- Revenue {{revenue}}\n';
    expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Kept again');
    expect(panelsText(el)).toContain('Revenue 5');
    el.deck = parseDeck('# Plain\n\n- No variables\n');
    expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Plain');
    el.setVariable('revenue', 6);
    await tick();
    expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Plain');
    el.markdown = '# Revenue {{revenue}}\n\n- Back\n';
    expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Revenue 6');
  });

  it('resolved stylesheet list applies through the existing loading path; unchanged styles do not refetch', async () => {
    const fetchMock = vi.fn(async (url: string) => new Response(`.x { --sheet: "${url}"; }`, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const el = createDeck(
      '---\nstylesheets: "{{brand.sheets}}"\n---\n# Styled {{revenue}}\n\n- One\n',
    );
    el.variables = { revenue: 1, brand: { sheets: ['https://example.com/a.css'] } };
    const external = el.shadowRoot?.querySelector('#wd-external') as HTMLStyleElement;
    await vi.waitFor(() => expect(external.textContent).toContain('a.css'));
    const callsAfterLoad = fetchMock.mock.calls.length;
    el.setVariable('revenue', 2);
    await tick();
    await tick();
    expect(fetchMock.mock.calls.length).toBe(callsAfterLoad);
    el.setVariable('brand.sheets', ['https://example.com/b.css']);
    await vi.waitFor(() => expect(external.textContent).toContain('b.css'));
    expect(external.textContent).not.toContain('a.css');
  });

  it('missing required value diagnoses, then clears when supplied', async () => {
    const el = createDeck(
      '---\nvariables:\n  customer:\n    type: string\n    required: true\n---\n# Hello {{customer}}\n\n- One\n',
    );
    const events: Array<{ diagnostics: Array<{ code: string }> }> = [];
    el.addEventListener('variables-diagnostics', (e) => events.push((e as CustomEvent).detail));
    expect(el.variableDiagnostics.map((d) => d.code)).toContain('missing-required-variable');
    expect(el.screens).toHaveLength(1);
    el.setVariable('customer', 'Acme');
    await tick();
    expect(el.variableDiagnostics).toEqual([]);
    expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Hello Acme');
    expect(events.length).toBeGreaterThan(0);
    expect(events[events.length - 1]?.diagnostics).toEqual([]);
  });

  it('decks without placeholders render identically and ignore unrelated updates', async () => {
    const el = createDeck('# Plain\n\n- One\n- Two\n');
    const deck = el.deck;
    el.setVariable('anything', 1);
    await tick();
    expect(el.deck).toBe(deck);
    expect(panelsText(el)).toContain('One');
    expect(el.variableDiagnostics).toEqual([]);
  });
});

describe('structural identity live updates (§12.8/§12.10, issue #308)', () => {
  const STRUCT = '# One\n- a\n---\n\n{{{extra}}}\n\n---\n<!-- reveal: step -->\n# Three\n- x\n- y\n';
  const title = (el: WalkdownDeckElement): string =>
    screenEl(el).querySelector('.wd-title')?.textContent ?? '';
  const currentPanelText = (el: WalkdownDeckElement): string =>
    el.shadowRoot?.querySelector('.wd-panel--current')?.textContent ?? '';

  it('insertion before the current screen preserves place by identity', async () => {
    const el = createDeck(STRUCT);
    el.variables = { extra: '' };
    await tick();
    el.jumpTo(1);
    el.zoomInStep();
    screenEl(el).focus();
    expect(title(el)).toBe('Three');
    expect(window.location.hash).toBe('#/2/1');
    el.setVariable('extra', '# Two\n- inserted');
    await tick();
    expect(el.screens).toHaveLength(3);
    expect(title(el)).toBe('Three');
    expect(el.state).toEqual({ screenIndex: 2, stepIndex: 0, zoom: 1 });
    expect(window.location.hash).toBe('#/3/1');
    expect(el.shadowRoot?.activeElement).toBe(screenEl(el));
    // No navigation animation for a resolution-driven hash rewrite.
    expect(screenEl(el).className).not.toContain('wd-screen-enter');
    key(el, 'ArrowLeft');
    expect(title(el)).toBe('Two');
    key(el, 'ArrowRight');
    expect(title(el)).toBe('Three');
  });

  it('insertion after the current screen does not move place or hash', async () => {
    const el = createDeck(STRUCT);
    el.variables = { extra: '' };
    await tick();
    expect(title(el)).toBe('One');
    const hash = window.location.hash;
    el.setVariable('extra', '# Two\n- inserted');
    await tick();
    expect(title(el)).toBe('One');
    expect(el.state.screenIndex).toBe(0);
    expect(window.location.hash).toBe(hash);
    key(el, 'ArrowRight');
    expect(title(el)).toBe('Two');
  });

  it('removing the current screen falls back to the nearest previous surviving screen', async () => {
    const el = createDeck(STRUCT);
    el.variables = { extra: '# Two\n- inserted' };
    await tick();
    el.jumpTo(1);
    expect(title(el)).toBe('Two');
    el.setVariable('extra', '');
    await tick();
    expect(title(el)).toBe('One');
    expect(el.state.screenIndex).toBe(0);
    expect(window.location.hash).toBe('#/1/1');
    key(el, 'ArrowRight');
    expect(title(el)).toBe('Three');
  });

  it('removing the first screen while on it clamps to the first surviving screen', async () => {
    const el = createDeck('{{{extra}}}\n\n---\n# One\n- a\n---\n# Two\n- b\n');
    el.variables = { extra: '# Zero\n- inserted\n---' };
    await tick();
    // Place was preserved on One when Zero inserted before it.
    expect(title(el)).toBe('One');
    el.jumpTo(0);
    expect(title(el)).toBe('Zero');
    el.setVariable('extra', '');
    await tick();
    expect(title(el)).toBe('One');
    expect(el.state.screenIndex).toBe(0);
  });

  it('panel insertion/removal preserves the current panel by identity', async () => {
    const el = createDeck('<!-- reveal: step -->\n# S\n- a\n\n{{{extra}}}\n\n- c\n');
    el.variables = { extra: '' };
    await tick();
    el.next();
    expect(currentPanelText(el)).toContain('c');
    expect(el.state.stepIndex).toBe(1);
    el.setVariable('extra', '- b');
    await tick();
    expect(currentPanelText(el)).toContain('c');
    expect(el.state.stepIndex).toBe(2);
    el.setVariable('extra', '- b\n- b2');
    await tick();
    expect(currentPanelText(el)).toContain('c');
    expect(el.state.stepIndex).toBe(3);
    // Step back onto b2, then remove it: nearest previous surviving panel (b).
    el.prev();
    expect(currentPanelText(el)).toContain('b2');
    el.setVariable('extra', '- b');
    await tick();
    expect(currentPanelText(el)).toContain('b');
    expect(currentPanelText(el)).not.toContain('b2');
    expect(el.state.stepIndex).toBe(1);
  });

  it('panel focus follows its panel when a panel is inserted before it', async () => {
    const el = createDeck(
      '# S\n- [A](https://example.com/a)\n\n{{{extra}}}\n\n- [C](https://example.com/c)\n',
    );
    el.variables = { extra: '' };
    await tick();
    const links = Array.from(el.shadowRoot?.querySelectorAll('.wd-panels a') ?? []) as HTMLElement[];
    links.find((link) => link.textContent === 'C')?.focus();
    expect((el.shadowRoot?.activeElement as HTMLElement)?.textContent).toBe('C');
    el.setVariable('extra', '- [B](https://example.com/b)');
    await tick();
    expect((el.shadowRoot?.activeElement as HTMLElement)?.textContent).toBe('C');
  });

  it('nav menu focus follows its Section when a Section is inserted before it', async () => {
    const el = createDeck(
      '<!-- section: Alpha -->\n# One\n- a\n---\n\n{{{extra}}}\n\n---\n<!-- section: Gamma -->\n# Three\n- z\n',
    );
    el.variables = { extra: '' };
    await tick();
    (el.shadowRoot?.querySelector('.wd-progress-text') as HTMLButtonElement).click();
    const items = () =>
      Array.from(el.shadowRoot?.querySelectorAll('.wd-nav-menu-item') ?? []) as HTMLElement[];
    items().find((item) => item.textContent === 'Gamma')?.focus();
    expect((el.shadowRoot?.activeElement as HTMLElement)?.textContent).toBe('Gamma');
    el.setVariable('extra', '<!-- section: Beta -->\n# Two\n- inserted');
    await tick();
    expect((el.shadowRoot?.activeElement as HTMLElement)?.textContent).toBe('Gamma');
  });

  it('overview focus follows its screen when a screen is inserted before it', async () => {
    const el = createDeck(STRUCT);
    el.variables = { extra: '' };
    await tick();
    key(el, 'o');
    const tiles = () =>
      Array.from(el.shadowRoot?.querySelectorAll('.wd-overview-tile') ?? []) as HTMLElement[];
    tiles().find((tile) => tile.textContent?.includes('Three'))?.focus();
    expect((el.shadowRoot?.activeElement as HTMLElement)?.textContent).toContain('Three');
    el.setVariable('extra', '# Two\n- inserted');
    await tick();
    expect((el.shadowRoot?.activeElement as HTMLElement)?.textContent).toContain('Three');
    key(el, 'ArrowLeft');
    expect((el.shadowRoot?.activeElement as HTMLElement)?.textContent).toContain('Two');
  });

  it('last-good fragment survives an invalid update; clear and new templates do not resurrect it', async () => {
    const el = createDeck(STRUCT);
    el.variables = { extra: '# Two\n- inserted' };
    await tick();
    el.jumpTo(1);
    expect(title(el)).toBe('Two');
    el.setVariable('extra', 42 as unknown as string);
    await tick();
    expect(title(el)).toBe('Two');
    expect(el.variableDiagnostics.map((d) => d.code)).toContain('fragment-last-good');
    // A new template is a new presentation: no last-good leak.
    el.markdown = STRUCT;
    expect(el.screens.map((screen) => screen.title)).toEqual(['One', 'Three']);
    // Clear is an intentional reset to defaults.
    el.setVariable('extra', '# Two\n- inserted');
    await tick();
    expect(el.screens).toHaveLength(3);
    el.clearVariables();
    await tick();
    expect(el.screens.map((screen) => screen.title)).toEqual(['One', 'Three']);
  });

  it('blank, zoom, and step totals survive structural insertion', async () => {
    const el = createDeck(STRUCT);
    el.variables = { extra: '' };
    await tick();
    el.jumpTo(1);
    el.zoomInStep();
    const stepsBefore = el.stepsTotal;
    key(el, 'b');
    expect(el.blank).toBe('black');
    el.setVariable('extra', '<!-- reveal: step -->\n# Two\n- p\n- q');
    await tick();
    expect(el.blank).toBe('black');
    expect(el.state.zoom).toBe(1);
    expect(title(el)).toBe('Three');
    expect(el.stepsTotal).toBe(stepsBefore + 2);
    key(el, 'Escape');
    expect(el.blank).toBeNull();
  });
});
