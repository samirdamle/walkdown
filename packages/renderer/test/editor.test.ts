import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseDeckTemplate } from '@walkdown/core';
import '../src/index.js';
import type { WalkdownDeckElement } from '../src/element.js';
import { urlQueryAdapter } from '../src/adapters.js';
import {
  clearOfflineVariablesSnapshot,
  fileVariablesAdapter,
  formatVariableFieldValue,
  isSecretVariablePath,
  loadOfflineVariablesSnapshot,
  parseVariableFieldValue,
  placeholderCompletions,
  redactSecretVariableValues,
  restoreOfflineVariablesSnapshot,
  saveOfflineVariablesSnapshot,
  variableFieldModels,
  wireVariableConnectors,
} from '../src/editor.js';
import type {
  SnapshotStorage,
  WalkdownVariablesPanelElement,
} from '../src/editor.js';

const DECK = `---
variables:
  customerName:
    type: string
    label: Customer name
    description: Shown on the title screen
    required: true
    default: DefaultCo
  revenue:
    type: number
    label: Revenue
    required: true
    min: 0
    default: 10
  active:
    type: boolean
    default: false
  brandTheme:
    type: enum
    values: [light, dark, ocean]
    default: ocean
  when:
    type: date
    default: 2026-12-08
  site:
    type: url
    default: https://example.com
  accent:
    type: color
    default: "#005a7a"
  classes:
    type: class-list
    default: accent
  sheets:
    type: stylesheet-list
    default: []
  intro:
    type: markdown
    default: "- Default intro"
  extraCss:
    type: css
    default: ".accent { color: red; }"
  customer:
    type: object
  tags:
    type: array
  anything:
    type: any
  apiToken:
    type: string
    pattern: "^[A-Z]+$"
---
# {{customerName}}
- Revenue {{revenue}} active {{active}} theme {{brandTheme}}
---
# Second
- Revenue again {{revenue}} for {{customerName}}
`;

function createDeck(markdown = DECK): WalkdownDeckElement {
  const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
  el.setContainerSize(1440, 900);
  document.body.appendChild(el);
  el.markdown = markdown;
  return el;
}

function createPanel(deck?: WalkdownDeckElement): WalkdownVariablesPanelElement {
  const panel = document.createElement(
    'walkdown-variables-panel',
  ) as WalkdownVariablesPanelElement;
  document.body.appendChild(panel);
  if (deck !== undefined) panel.deck = deck;
  return panel;
}

function field(
  panel: WalkdownVariablesPanelElement,
  path: string,
): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
  const el = panel.shadowRoot?.querySelector(
    `input[data-path="${path}"], select[data-path="${path}"], textarea[data-path="${path}"]`,
  );
  if (el === null || el === undefined) throw new Error(`no field ${path}`);
  return el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
}

function panelsText(el: WalkdownDeckElement): string {
  return el.shadowRoot?.querySelector('.wd-panels')?.textContent ?? '';
}
function titleText(el: WalkdownDeckElement): string {
  return el.shadowRoot?.querySelector('.wd-title')?.textContent ?? '';
}
async function tick(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}
function fire(el: HTMLElement, type: string): void {
  el.dispatchEvent(new window.Event(type, { bubbles: true, composed: true }));
}

class MemoryStorage implements SnapshotStorage {
  map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

beforeEach(() => {
  window.location.hash = '';
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  document.body.innerHTML = '';
  window.location.hash = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('field model and value parsing (§12.11)', () => {
  it('models label/type/required/default/value/diagnostics/secret per declaration', () => {
    const models = variableFieldModels(
      {
        revenue: { type: 'number', label: 'Revenue', required: true, default: 10 },
        'customer.name': { type: 'string', required: true },
        apiToken: { type: 'string' },
      },
      { revenue: 42 },
      [{ code: 'x', severity: 'warning', path: 'revenue', message: 'Heads up' }],
    );
    expect(models[0]).toMatchObject({
      path: 'revenue',
      label: 'Revenue',
      type: 'number',
      required: true,
      default: 10,
      value: 42,
      secret: false,
    });
    expect(models[0]?.diagnostics.map((d) => d.message)).toContain('Heads up');
    expect(models[1]?.diagnostics.map((d) => d.code)).toContain('missing-required-variable');
    expect(models[2]?.secret).toBe(true);
    expect(isSecretVariablePath('customer.apiKey')).toBe(true);
    expect(isSecretVariablePath('author')).toBe(false);
  });

  it('parses/formats every field type and rejects invalid input without echoing it', () => {
    expect(parseVariableFieldValue('42.5', { type: 'number', min: 0 }, 'revenue')).toEqual({
      ok: true,
      value: 42.5,
      diagnostics: [],
    });
    expect(parseVariableFieldValue(true, { type: 'boolean' }, 'active').value).toBe(true);
    expect(parseVariableFieldValue('dark', { type: 'enum', values: ['dark'] }, 'theme').ok).toBe(true);
    expect(parseVariableFieldValue('{"name":"Acme"}', { type: 'object' }, 'customer').value).toEqual({
      name: 'Acme',
    });
    expect(parseVariableFieldValue('[1,2]', { type: 'array' }, 'tags').value).toEqual([1, 2]);
    expect(
      parseVariableFieldValue('https://a.example/x.css\nhttps://b.example/y.css', { type: 'stylesheet-list' }, 'sheets').value,
    ).toEqual(['https://a.example/x.css', 'https://b.example/y.css']);
    expect(formatVariableFieldValue(['a.css', 'b.css'], { type: 'stylesheet-list' })).toBe('a.css\nb.css');
    expect(formatVariableFieldValue({ name: 'Acme' }, { type: 'object' })).toContain('"name": "Acme"');

    const bad = parseVariableFieldValue('secret-neon-value', { type: 'enum', values: ['dark'] }, 'theme');
    expect(bad.ok).toBe(false);
    expect(JSON.stringify(bad.diagnostics)).not.toContain('secret-neon-value');
    expect(parseVariableFieldValue('-1', { type: 'number', min: 0 }, 'revenue').ok).toBe(false);
    expect(parseVariableFieldValue('{nope', { type: 'object' }, 'customer').ok).toBe(false);
    expect(parseVariableFieldValue('javascript:alert(1)', { type: 'url' }, 'site').ok).toBe(false);
  });

  it('redacts secrets at any depth plus host-named paths, without invoking getters', () => {
    let getterCalls = 0;
    const values = {
      revenue: 42,
      customer: { name: 'Acme', apiKey: 'shh', nested: { password: 'shh2' } },
      internalNote: 'hide me',
    } as Record<string, never>;
    Object.defineProperty(values, 'token', {
      enumerable: true,
      get() {
        getterCalls++;
        return 'shh3';
      },
    });
    const { values: redacted, excludedPaths } = redactSecretVariableValues(values, {
      secretPaths: ['internalNote'],
    });
    expect(getterCalls).toBe(0);
    expect(redacted).toEqual({ revenue: 42, customer: { name: 'Acme', nested: {} } });
    expect(excludedPaths).toEqual(
      expect.arrayContaining(['customer.apiKey', 'customer.nested.password', 'internalNote']),
    );
    expect(JSON.stringify(redacted)).not.toContain('shh');
  });
});

describe('variables panel (§12.11)', () => {
  it('generates accessible fields from declarations; editing preserves presenter place', async () => {
    const deck = createDeck();
    deck.jumpTo(1);
    const state = deck.state;
    const hash = window.location.hash;
    const panel = createPanel(deck);
    const revenue = field(panel, 'revenue') as HTMLInputElement;
    expect(revenue.type).toBe('number');
    expect(revenue.required).toBe(true);
    expect(revenue.value).toBe('10');
    const label = panel.shadowRoot?.querySelector(`label[for="${revenue.id}"]`);
    expect(label?.textContent).toContain('Revenue *');
    expect(revenue.getAttribute('aria-describedby')).toContain('meta');
    expect(panel.shadowRoot?.textContent).toContain('revenue · number · required · default 10');
    expect((field(panel, 'active') as HTMLInputElement).type).toBe('checkbox');
    expect(field(panel, 'brandTheme').tagName).toBe('SELECT');
    expect((field(panel, 'when') as HTMLInputElement).type).toBe('date');
    expect((field(panel, 'apiToken') as HTMLInputElement).type).toBe('password');
    expect(field(panel, 'intro').tagName).toBe('TEXTAREA');
    expect(field(panel, 'customer').tagName).toBe('TEXTAREA');

    revenue.focus();
    revenue.value = '42';
    fire(revenue, 'input');
    await tick();
    expect(panelsText(deck)).toContain('Revenue again 42');
    expect(deck.state).toEqual(state);
    expect(window.location.hash).toBe(hash);
    expect(panel.shadowRoot?.activeElement).toBe(revenue);
    expect(revenue.value).toBe('42');
  });

  it('invalid edits diagnose inline, keep last-good, and never echo secret input', async () => {
    const deck = createDeck();
    deck.setVariable('revenue', 42);
    await tick();
    const panel = createPanel(deck);
    const revenue = field(panel, 'revenue') as HTMLInputElement;
    revenue.focus();
    revenue.value = '-5';
    fire(revenue, 'input');
    await tick();
    expect(panelsText(deck)).toContain('Revenue 42');
    expect(revenue.getAttribute('aria-invalid')).toBe('true');
    expect(panel.shadowRoot?.textContent).toContain('below its declared minimum');

    const token = field(panel, 'apiToken') as HTMLInputElement;
    token.value = 'lower-secret';
    fire(token, 'input');
    await tick();
    expect(token.getAttribute('aria-invalid')).toBe('true');
    const diagnosticsText = [...(panel.shadowRoot?.querySelectorAll('.wd-vars-diagnostics') ?? [])]
      .map((el) => el.textContent)
      .join(' ');
    expect(diagnosticsText).not.toContain('lower-secret');
    expect(deck.variables.apiToken).toBeUndefined();
  });

  it('enum/boolean/textarea edits push through; reset restores the default', async () => {
    const deck = createDeck();
    const panel = createPanel(deck);
    const theme = field(panel, 'brandTheme') as HTMLSelectElement;
    theme.value = 'dark';
    fire(theme, 'change');
    const active = field(panel, 'active') as HTMLInputElement;
    active.checked = true;
    fire(active, 'input');
    const customer = field(panel, 'customer') as HTMLTextAreaElement;
    customer.value = '{"name":"Acme"}';
    fire(customer, 'change');
    await tick();
    expect(panelsText(deck)).toContain('active true theme dark');
    expect(deck.variables.customer).toEqual({ name: 'Acme' });

    deck.setVariable('revenue', 99);
    await tick();
    panel.refresh();
    const reset = panel.shadowRoot?.querySelector(
      '[data-reset-for="revenue"]',
    ) as HTMLButtonElement;
    reset.click();
    await tick();
    expect(panelsText(deck)).toContain('Revenue 10');
  });

  it('binds via for attribute, Escape resets a bad edit, and the panel is opt-in', async () => {
    const deck = createDeck();
    deck.id = 'main-deck';
    expect(deck.shadowRoot?.querySelector('walkdown-variables-panel')).toBeNull();
    const panel = document.createElement(
      'walkdown-variables-panel',
    ) as WalkdownVariablesPanelElement;
    panel.setAttribute('for', 'main-deck');
    document.body.appendChild(panel);
    expect(panel.deck).toBe(deck);
    const revenue = field(panel, 'revenue') as HTMLInputElement;
    revenue.focus();
    revenue.value = '-1';
    fire(revenue, 'input');
    await tick();
    revenue.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }),
    );
    await tick();
    expect(revenue.value).toBe('10');
    expect(revenue.getAttribute('aria-invalid')).toBe('false');
    expect(panel.shadowRoot?.activeElement).toBe(revenue);
  });

  it('suppliedVariables layers adapters/host/updates over defaults and hands out clones', async () => {
    const deck = createDeck();
    const adapter = urlQueryAdapter(deck, { search: '?revenue=20&customerName=AdapterCo' });
    adapter.start();
    deck.variables = { revenue: 30 };
    deck.setVariable('revenue', 40);
    await tick();
    expect(deck.suppliedVariables).toMatchObject({ revenue: 40, customerName: 'AdapterCo' });
    expect(deck.suppliedVariables).not.toHaveProperty('brandTheme');
    const supplied = deck.suppliedVariables;
    supplied.revenue = 999;
    expect(deck.suppliedVariables.revenue).toBe(40);
    adapter.dispose();
  });
});

describe('preview data sets (§12.11)', () => {
  it('switching preview layers below live values and never clobbers them', async () => {
    const deck = createDeck();
    deck.variables = { revenue: 50 };
    await tick();
    const panel = createPanel(deck);
    panel.previewSets = [
      { name: 'Acme', values: { revenue: 99, customerName: 'Acme Preview' } },
      { name: 'Broken', values: { revenue: -1, customerName: 'BrokenCo' } },
    ];
    expect(panel.setPreview('Acme')).toBe(true);
    await tick();
    expect(titleText(deck)).toBe('Acme Preview');
    expect(panelsText(deck)).toContain('Revenue 50');
    expect(panel.shadowRoot?.textContent).toContain('Previewing "Acme" below live values');

    expect(panel.setPreview('Missing')).toBe(false);
    expect(panel.previewName).toBe('Acme');

    expect(panel.setPreview('Broken')).toBe(true);
    await tick();
    expect(titleText(deck)).toBe('BrokenCo');
    expect(panelsText(deck)).toContain('Revenue 50');
    expect(panel.shadowRoot?.textContent).toContain('below its declared minimum');

    panel.setPreview(null);
    await tick();
    expect(titleText(deck)).toBe('DefaultCo');
    expect(panelsText(deck)).toContain('Revenue 50');
    expect(deck.variables).toEqual({ revenue: 50 });
  });

  it('dispose clears preview but explicit panel edits stay', async () => {
    const deck = createDeck();
    const panel = createPanel(deck);
    panel.previewSets = [{ name: 'Acme', values: { customerName: 'Acme Preview' } }];
    panel.setPreview('Acme');
    const revenue = field(panel, 'revenue') as HTMLInputElement;
    revenue.value = '77';
    fire(revenue, 'input');
    await tick();
    panel.dispose();
    await tick();
    expect(titleText(deck)).toBe('DefaultCo');
    expect(panelsText(deck)).toContain('Revenue 77');
    expect(panel.deck).toBeNull();
  });
});

describe('placeholder autocomplete (§12.11)', () => {
  const declarations = {
    revenue: { type: 'number' as const, label: 'Revenue', required: true },
    customerName: { type: 'string' as const },
    intro: { type: 'markdown' as const },
  };

  it('completes partial value and markdown placeholders with replace ranges', () => {
    const source = 'Revenue {{rev';
    const [completion] = placeholderCompletions(source, source.length, declarations);
    expect(completion).toMatchObject({
      label: 'revenue',
      kind: 'value',
      insertText: 'revenue}}',
      replaceStart: source.indexOf('rev'),
      replaceEnd: source.length,
    });
    expect(completion?.detail).toContain('Revenue');

    const triple = '{{{int';
    expect(placeholderCompletions(triple, triple.length, declarations)[0]).toMatchObject({
      label: 'intro',
      kind: 'markdown',
      insertText: 'intro}}}',
    });

    const closed = '{{rev}}';
    expect(placeholderCompletions(closed, 5, declarations)[0]?.insertText).toBe('revenue');
  });

  it('completes formatters after a pipe and auto-discovered/value paths', () => {
    const source = '{{revenue | cur';
    expect(placeholderCompletions(source, source.length, declarations)[0]).toMatchObject({
      label: 'currency:USD',
      kind: 'formatter',
      insertText: 'currency:USD',
    });
    const templateSource = '# {{customer.name}} {{revenue}}\n- {{rev';
    const template = parseDeckTemplate(templateSource);
    const paths = placeholderCompletions(templateSource, templateSource.length, template).map((c) => c.path);
    expect(paths).toContain('revenue');
    const fromValues = placeholderCompletions('{{customer.', 11, {}, {
      values: { customer: { name: 'Acme' } },
    }).map((c) => c.path);
    expect(fromValues).toContain('customer.name');
  });

  it('escaped and code contexts complete nothing; the CSS fence still completes', () => {
    expect(placeholderCompletions('\\{{rev', 6, declarations)).toEqual([]);
    expect(placeholderCompletions('`{{rev`', 6, declarations)).toEqual([]);
    const fenced = '```md\n{{rev\n```';
    expect(placeholderCompletions(fenced, 10, declarations)).toEqual([]);
    const css = '```css\n.x { color: {{rev';
    expect(placeholderCompletions(css, css.length, declarations).map((c) => c.path)).toContain('revenue');
    expect(placeholderCompletions('{{rev!}}', 5, declarations)).toEqual([]);
    expect(placeholderCompletions('plain text', 5, declarations)).toEqual([]);
  });
});

describe('offline snapshot (§12.12)', () => {
  it('saves/loads/restores with stale state, secrets excluded, live values winning', async () => {
    const storage = new MemoryStorage();
    const now = () => new Date('2026-12-09T12:00:00Z');
    const saved = saveOfflineVariablesSnapshot(
      storage,
      'deck',
      { revenue: 33, customerName: 'SnapCo', apiToken: 'SECRET', customer: { password: 'x' } },
      { now },
    );
    expect(saved.snapshot?.savedAt).toBe('2026-12-09T12:00:00.000Z');
    expect(saved.excludedPaths).toEqual(expect.arrayContaining(['apiToken', 'customer.password']));
    expect(storage.map.get('deck')).not.toContain('SECRET');

    const loaded = loadOfflineVariablesSnapshot(storage, 'deck', {
      now: () => new Date('2026-12-09T13:00:00Z'),
    });
    expect(loaded.stale).toBe(true);
    expect(loaded.ageMs).toBe(3_600_000);
    expect(loaded.diagnostics.map((d) => d.code)).toContain('snapshot-stale');

    const deck = createDeck();
    deck.variables = { revenue: 50 };
    await tick();
    const restored = restoreOfflineVariablesSnapshot(deck, storage, 'deck', { now });
    await tick();
    expect(restored.applied).toBe(true);
    expect(titleText(deck)).toBe('SnapCo');
    expect(panelsText(deck)).toContain('Revenue 50');
    deck.clearVariables();
    await tick();
    expect(panelsText(deck)).toContain('Revenue 33');
    restored.dispose();
    await tick();
    expect(panelsText(deck)).toContain('Revenue 10');
  });

  it('corrupt/version/oversized/unwritable snapshots diagnose and keep the previous one', () => {
    const storage = new MemoryStorage();
    storage.map.set('deck', '{broken');
    expect(loadOfflineVariablesSnapshot(storage, 'deck').diagnostics[0]?.code).toBe('snapshot-invalid');
    storage.map.set('deck', JSON.stringify({ version: 2, savedAt: '2026-12-09T12:00:00Z', values: {} }));
    expect(loadOfflineVariablesSnapshot(storage, 'deck').snapshot).toBeNull();
    storage.map.set('deck', 'x'.repeat(50));
    expect(loadOfflineVariablesSnapshot(storage, 'deck', { maxChars: 10 }).diagnostics[0]?.code).toBe(
      'snapshot-too-large',
    );

    const good = saveOfflineVariablesSnapshot(storage, 'deck', { revenue: 1 });
    expect(good.snapshot).not.toBeNull();
    const tooBig = saveOfflineVariablesSnapshot(
      storage,
      'deck',
      { customerName: 'x'.repeat(200) },
      { maxChars: 50 },
    );
    expect(tooBig.snapshot).toBeNull();
    expect(loadOfflineVariablesSnapshot(storage, 'deck').snapshot?.values.revenue).toBe(1);

    const throwing: SnapshotStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    expect(saveOfflineVariablesSnapshot(throwing, 'deck', { revenue: 1 }).snapshot).toBeNull();
    expect(loadOfflineVariablesSnapshot(throwing, 'deck').snapshot).toBeNull();
    expect(clearOfflineVariablesSnapshot(throwing, 'deck')[0]?.code).toBe('snapshot-unavailable');
    expect(loadOfflineVariablesSnapshot(null, '').diagnostics[0]?.code).toBe('snapshot-unavailable');
  });

  it('panel snapshot controls save/restore with stale status; auto-restore on bind', async () => {
    const storage = new MemoryStorage();
    saveOfflineVariablesSnapshot(storage, 'deck', { customerName: 'OfflineCo', revenue: 33 });
    const deck = createDeck();
    const panel = createPanel();
    panel.snapshotStorage = storage;
    panel.snapshotKey = 'deck';
    panel.restoreOnConnect = true;
    panel.deck = deck;
    await tick();
    expect(titleText(deck)).toBe('OfflineCo');
    expect(panel.shadowRoot?.textContent).toContain('stale; live values win');

    deck.setVariable('apiToken', 'TOPSECRET');
    await tick();
    const result = panel.saveSnapshot();
    expect(result.excludedPaths).toContain('apiToken');
    expect(storage.map.get('deck')).not.toContain('TOPSECRET');
    expect(panel.shadowRoot?.textContent).toContain('Secret values excluded');

    panel.clearSnapshot();
    await tick();
    expect(storage.map.has('deck')).toBe(false);
    expect(titleText(deck)).toBe('DefaultCo');
  });
});

describe('connectors (§12.11)', () => {
  it('local-file JSON and Markdown connectors keep last-good on failure', async () => {
    const deck = createDeck();
    const file = fileVariablesAdapter(deck, {
      file: { name: 'data.json', text: async () => '{"revenue":44,"customerName":"FileCo"}' },
    });
    file.start();
    await tick();
    expect(titleText(deck)).toBe('FileCo');
    expect(panelsText(deck)).toContain('Revenue 44');

    await file.load({ text: async () => '{broken secret' });
    await tick();
    expect(panelsText(deck)).toContain('Revenue 44');
    expect(JSON.stringify(deck.variableDiagnostics)).not.toContain('secret');
    await file.load({
      text: async () => {
        throw new Error('gone');
      },
    });
    await tick();
    expect(panelsText(deck)).toContain('Revenue 44');
    file.dispose();
    await tick();
    expect(panelsText(deck)).toContain('Revenue 10');

    const mdDeck = createDeck('# Title\n\n{{{intro}}}\n');
    const md = fileVariablesAdapter(mdDeck, {
      path: 'intro',
      file: { name: 'intro.md', text: async () => '- From file' },
    });
    await md.load();
    await tick();
    expect(panelsText(mdDeck)).toContain('From file');
    md.dispose();
  });

  it('wireVariableConnectors manages URL/JSON/file/form lifecycle and precedence', async () => {
    const deck = createDeck();
    const panel = createPanel();
    let fetchCalls = 0;
    const connectors = wireVariableConnectors(deck, {
      url: { search: '?revenue=20&customerName=UrlCo' },
      json: {
        url: 'https://example.com/values.json',
        headers: { Authorization: 'Bearer TOPSECRET' },
        fetch: (async () => {
          fetchCalls++;
          return fetchCalls === 1
            ? new Response(JSON.stringify({ revenue: 30, customerName: 'JsonCo' }), { status: 200 })
            : new Response('nope', { status: 500 });
        }) as typeof fetch,
      },
      file: { file: { text: async () => '{"revenue":25}' } },
      form: panel,
    });
    connectors.start();
    await tick();
    expect(panel.deck).toBe(deck);
    expect(titleText(deck)).toBe('JsonCo');
    // Registration order URL < JSON < file; form edits win over all.
    expect(panelsText(deck)).toContain('Revenue 25');
    const revenue = field(panel, 'revenue') as HTMLInputElement;
    revenue.value = '60';
    fire(revenue, 'input');
    await tick();
    expect(panelsText(deck)).toContain('Revenue 60');

    await connectors.refresh();
    await tick();
    expect(titleText(deck)).toBe('JsonCo');
    expect(JSON.stringify(deck.variableDiagnostics)).not.toContain('TOPSECRET');

    connectors.dispose();
    await tick();
    expect(panel.deck).toBeNull();
    expect(titleText(deck)).toBe('DefaultCo');
    // Explicit form edit is the host's update layer and survives connector disposal.
    expect(panelsText(deck)).toContain('Revenue 60');
    deck.clearVariables();
    await tick();
    expect(panelsText(deck)).toContain('Revenue 10');
  });
});
