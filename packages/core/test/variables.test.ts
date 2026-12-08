import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDeck } from '../src/parser.js';
import {
  effectiveDeckVariableValues,
  formatVariableValue,
  parseDeckTemplate,
  parseVariableFormatters,
  parseVariablePath,
  resolveVariablePath,
  validateDeckVariableValue,
  validateVariableValue,
  validateVariableValues,
  VARIABLE_MAX_ARRAY_LENGTH,
  VARIABLE_MAX_DEPTH,
  VARIABLE_MAX_STRING_LENGTH,
  type DeckVariableValue,
  type VariableDeclaration,
} from '../src/variables.js';

function contextsByPath(markdown: string): Map<string, string[]> {
  const template = parseDeckTemplate(markdown);
  const out = new Map<string, string[]>();
  for (const placeholder of template.placeholders) {
    const list = out.get(placeholder.normalizedPath) ?? [];
    list.push(placeholder.context);
    out.set(placeholder.normalizedPath, list);
  }
  return out;
}

function codes(markdown: string): string[] {
  return parseDeckTemplate(markdown).diagnostics.map((d) => d.code);
}

describe('deck variables scanner contexts (spec §12.4)', () => {
  it('classifies every placeholder context', () => {
    const markdown = `---
title: "{{fm.title}}"
stylesheets:
  - "{{sheet.one}}"
variables:
  ignored:
    type: string
    default: "{{notADependency}}"
---

<!-- section: {{section.title}}; class: {{section.class}} -->
<!-- notes: Note for {{note.name}} -->
<!-- reveal: step; class: {{screen.class}}; background: {{screen.background}}; panel-class: {{screen.panelClass}} -->
<!-- video: {{video.url}} -->

# Heading {{heading.name}}

- Text {{body.name}}
- [Open {{link.label}}]({{link.url}} "Title {{link.title}}")
- ![{{image.alt}}]({{image.src}} "{{image.title}}")
- Inline code \`{{code.inline}}\`

\`\`\`markdown
{{code.fenced}}
\`\`\`

{{{intro.markdown}}}

\`\`\`css
.wd-screen.{{css.class}} .wd-panel { border-color: {{css.color}}; }
{{{css.fragment}}}
\`\`\`
`;
    const contexts = contextsByPath(markdown);
    expect(contexts.get('fm.title')).toEqual(['frontmatter']);
    expect(contexts.get('sheet.one')).toEqual(['frontmatter-list']);
    expect(contexts.get('section.title')).toEqual(['text']);
    expect(contexts.get('section.class')).toEqual(['marker']);
    expect(contexts.get('note.name')).toEqual(['notes']);
    expect(contexts.get('screen.class')).toEqual(['marker']);
    expect(contexts.get('screen.background')).toEqual(['background']);
    expect(contexts.get('screen.panelClass')).toEqual(['marker']);
    expect(contexts.get('video.url')).toEqual(['video-url']);
    expect(contexts.get('heading.name')).toEqual(['heading']);
    expect(contexts.get('body.name')).toEqual(['text']);
    expect(contexts.get('link.label')).toEqual(['text']);
    expect(contexts.get('link.url')).toEqual(['link-destination']);
    expect(contexts.get('link.title')).toEqual(['link-title']);
    expect(contexts.get('image.alt')).toEqual(['alt-text']);
    expect(contexts.get('image.src')).toEqual(['image-destination']);
    expect(contexts.get('image.title')).toEqual(['image-title']);
    expect(contexts.get('code.inline')).toEqual(['code']);
    expect(contexts.get('code.fenced')).toEqual(['code']);
    expect(contexts.get('intro.markdown')).toEqual(['markdown-fragment']);
    expect(contexts.get('css.class')).toEqual(['css-selector']);
    expect(contexts.get('css.color')).toEqual(['css-value']);
    expect(contexts.get('css.fragment')).toEqual(['css-fragment']);
    expect(contexts.has('notADependency')).toBe(false);
  });

  it('classifies a stylesheet-list placeholder in frontmatter scalar form', () => {
    const template = parseDeckTemplate(`---\nstylesheets: "{{brand.stylesheets}}"\n---\n\n# T\n`);
    expect(template.placeholders[0]?.context).toBe('frontmatter-list');
    expect(template.dependencies).toEqual(['brand.stylesheets']);
  });

  it('reports source ranges with 1-based line and column', () => {
    const markdown = '# Title\n\n- Hello {{customer.name}}\n';
    const placeholder = parseDeckTemplate(markdown).placeholders[0];
    expect(placeholder?.source.line).toBe(3);
    expect(placeholder?.source.column).toBe(9);
    expect(markdown.slice(placeholder?.source.start, placeholder?.source.end)).toBe('{{customer.name}}');
  });

  it('extracts dependencies once, in first-use order, excluding literals and malformed placeholders', () => {
    const template = parseDeckTemplate(
      '{{b}} {{a}} {{b}} \\{{c}} `{{d}}` {{items[0].title}} {{#if x}}y{{/if}}',
    );
    expect(template.dependencies).toEqual(['b', 'a', 'items.0.title']);
  });
});

describe('escapes, code literalness, and malformed placeholders (spec §12.2)', () => {
  it('treats escaped and single-brace placeholders as literal text', () => {
    const template = parseDeckTemplate('\\{{name}} \\{{{name}}} {name} {{name}}');
    expect(template.placeholders.map((p) => [p.raw, p.literal])).toEqual([
      ['\\{{name}}', true],
      ['\\{{{name}}}', true],
      ['{{name}}', false],
    ]);
    expect(template.dependencies).toEqual(['name']);
    expect(template.diagnostics).toEqual([]);
  });

  it('keeps inline code and fenced code literal, including triple braces', () => {
    const template = parseDeckTemplate('`{{a}}` ``{{{b}}}`` {{c}}\n\n```js\n{{d}}\n{{{e}}}\n```\n');
    expect(template.placeholders.map((p) => [p.normalizedPath, p.context, p.literal])).toEqual([
      ['a', 'code', true],
      ['b', 'code', true],
      ['c', 'text', false],
      ['d', 'code', true],
      ['e', 'code', true],
    ]);
    expect(template.dependencies).toEqual(['c']);
  });

  it.each([
    ['{{name}', 'malformed-placeholder'],
    ['{{}}', 'malformed-path'],
    ['{{ }}', 'malformed-path'],
    ['{{customer-name}}', 'malformed-path'],
    ['{{customer..name}}', 'malformed-path'],
    ['{{customer.}}', 'malformed-path'],
    ['{{0customer}}', 'malformed-path'],
    ['{{items[]}}', 'malformed-path'],
    ['{{items[-1]}}', 'malformed-path'],
    ['{{items[0}}', 'malformed-path'],
    ['{{ {{name}} }}', 'malformed-placeholder'],
    ['{{name | }}', 'malformed-formatter'],
    ['{{name | nope}}', 'unknown-formatter'],
    ['{{#if ready}}yes{{/if}}', 'reserved-logic'],
    ['{{#each items}}x{{/each}}', 'reserved-logic'],
    ['{{__proto__.polluted}}', 'rejected-path-segment'],
    ['{{customer.constructor.name}}', 'rejected-path-segment'],
    ['{{customer.prototype}}', 'rejected-path-segment'],
  ])('diagnoses malformed/reserved/rejected placeholder %s', (markdown, code) => {
    const template = parseDeckTemplate(markdown);
    expect(template.diagnostics.map((d) => d.code)).toContain(code);
    expect(template.dependencies).toEqual([]);
    for (const diagnostic of template.diagnostics) {
      expect(diagnostic.severity).toBe('error');
      expect(diagnostic.source?.line).toBe(1);
      expect(diagnostic.context).toBeDefined();
    }
  });

  it('does not diagnose placeholders inside code even when malformed or rejected', () => {
    const template = parseDeckTemplate('`{{__proto__}}` `{{#if x}}`\n\n```\n{{unclosed\n```\n');
    expect(template.diagnostics).toEqual([]);
    expect(template.dependencies).toEqual([]);
    expect(template.placeholders).toHaveLength(3);
    expect(template.placeholders.every((p) => p.literal)).toBe(true);
  });
});

describe('declaration parsing (spec §12.3)', () => {
  it('parses nested defaults, lists, block scalars, quoted strings, and scalar types', () => {
    const template = parseDeckTemplate(`---
variables:
  customer:
    type: object
    label: Customer
    default:
      name: Acme
      active: true
      score: 12.5
      missing: null
      tags: [enterprise, "two words", 'three']
      stylesheets:
        - ./a.css
        - https://example.com/b.css
      contacts:
        - name: Ada
          role: Owner
        - name: Grace
          role: Sponsor
  revenue:
    type: number
    format: currency:USD
    required: true
    min: 0
    max: 10000000
    default: 1250000
  brandTheme:
    type: enum
    values: [light, dark, ocean]
    default: ocean
  intro:
    type: markdown
    default: |
      ## Welcome {{customer.name}}

      - One
      - Two
  folded:
    type: string
    default: >
      one
      two
  emptyList:
    type: stylesheet-list
    default: []
---
# T
`);
    expect(template.diagnostics).toEqual([]);
    expect(template.declarations.customer?.default).toEqual({
      name: 'Acme',
      active: true,
      score: 12.5,
      missing: null,
      tags: ['enterprise', 'two words', 'three'],
      stylesheets: ['./a.css', 'https://example.com/b.css'],
      contacts: [
        { name: 'Ada', role: 'Owner' },
        { name: 'Grace', role: 'Sponsor' },
      ],
    });
    expect(template.declarations.revenue).toMatchObject({
      type: 'number',
      format: 'currency:USD',
      required: true,
      min: 0,
      max: 10000000,
      default: 1250000,
    });
    expect(template.declarations.brandTheme?.values).toEqual(['light', 'dark', 'ocean']);
    expect(template.declarations.intro?.default).toBe('## Welcome {{customer.name}}\n\n- One\n- Two\n');
    expect(template.declarations.folded?.default).toBe('one two\n');
    expect(template.declarations.emptyList?.default).toEqual([]);
    expect(template.dependencies).toEqual([]);
  });

  it.each([
    ['unknown field', 'variables:\n  a:\n    type: string\n    bogus: 1\n', 'unknown-declaration-field'],
    ['invalid type', 'variables:\n  a:\n    type: widget\n', 'invalid-declaration'],
    ['invalid name', 'variables:\n  bad-name:\n    type: string\n', 'invalid-declaration'],
    ['rejected name', 'variables:\n  __proto__:\n    type: string\n', 'invalid-declaration'],
    ['non-map declaration', 'variables:\n  a: string\n', 'invalid-declaration'],
    ['required not boolean', 'variables:\n  a:\n    required: yes\n', 'invalid-declaration'],
    ['min not number', 'variables:\n  a:\n    type: number\n    min: low\n', 'invalid-declaration'],
    ['min greater than max', 'variables:\n  a:\n    type: number\n    min: 10\n    max: 1\n', 'invalid-declaration'],
    ['enum without values', 'variables:\n  a:\n    type: enum\n', 'invalid-declaration'],
    ['values not strings', 'variables:\n  a:\n    type: enum\n    values: [1, 2]\n', 'invalid-declaration'],
    ['unknown format', 'variables:\n  a:\n    type: string\n    format: nope\n', 'unknown-formatter'],
    ['unsafe pattern', 'variables:\n  a:\n    type: string\n    pattern: "(a+)+$"\n', 'unsafe-pattern'],
    ['invalid pattern', 'variables:\n  a:\n    type: string\n    pattern: "["\n', 'invalid-pattern'],
    ['anchor', 'variables:\n  a:\n    type: string\n    default: &x Acme\n', 'unsupported-yaml'],
    ['duplicate key', 'variables:\n  a:\n    type: string\n    type: number\n', 'duplicate-declaration-key'],
  ])('diagnoses invalid declaration: %s', (_name, frontmatter, code) => {
    expect(codes(`---\n${frontmatter}---\n# T\n`)).toContain(code);
  });

  it('diagnoses tab indentation and non-map variables without throwing', () => {
    expect(codes('---\nvariables:\n\ta:\n\t\ttype: string\n---\n# T\n')).toContain('invalid-declaration');
    expect(codes('---\nvariables: nope\n---\n# T\n')).toContain('invalid-declaration');
    expect(parseDeckTemplate('---\nvariables: {}\n---\n# T\n').declarations).toEqual({});
  });

  it('warns on declaration/context type mismatch', () => {
    const template = parseDeckTemplate(`---
variables:
  intro:
    type: number
  sheet:
    type: number
stylesheets: "{{sheet}}"
---
{{{intro}}}
`);
    expect(template.diagnostics.map((d) => d.code)).toEqual([
      'context-type-mismatch',
      'context-type-mismatch',
    ]);
  });
});

describe('paths and precedence', () => {
  it('normalises dot and bracket index forms equivalently', () => {
    expect(parseVariablePath('items[0].title')).toMatchObject({
      normalizedPath: 'items.0.title',
      segments: ['items', 0, 'title'],
      diagnostics: [],
    });
    expect(parseVariablePath(' items.0.title ').normalizedPath).toBe('items.0.title');
    expect(parseVariablePath('$customer._name1').diagnostics).toEqual([]);
  });

  it('resolves nested objects, arrays, and numeric object keys', () => {
    const values = { customer: { name: 'Acme' }, items: [{ title: 'First' }], map: { 0: 'zero' } };
    expect(resolveVariablePath(values, 'customer.name')).toMatchObject({ found: true, value: 'Acme' });
    expect(resolveVariablePath(values, 'items[0].title')).toMatchObject({ found: true, value: 'First' });
    expect(resolveVariablePath(values, 'map.0')).toMatchObject({ found: true, value: 'zero' });
    expect(resolveVariablePath(values, 'customer.missing.deep').found).toBe(false);
    expect(resolveVariablePath(values, 'items[9].title').diagnostics[0]?.code).toBe('missing-variable');
  });

  it('never traverses prototypes or invokes getters', () => {
    let getterCalled = false;
    const values: Record<string, DeckVariableValue> = {};
    Object.defineProperty(values, 'secret', {
      enumerable: true,
      get() {
        getterCalled = true;
        return 'leaked';
      },
    });
    expect(resolveVariablePath(values, 'secret').diagnostics[0]?.code).toBe('getter-not-allowed');
    expect(getterCalled).toBe(false);
    expect(resolveVariablePath(values, 'toString').found).toBe(false);
    expect(resolveVariablePath(values, '__proto__').diagnostics[0]?.code).toBe('rejected-path-segment');
  });

  it('merges defaults, adapters, host values, and updates by precedence without mutating inputs', () => {
    const declarations: Record<string, VariableDeclaration> = {
      customer: { type: 'object', default: { name: 'Default', health: 'green', tags: ['a'] } },
      revenue: { type: 'number', default: 1 },
    };
    const adapter = { customer: { health: 'amber', region: 'EU' }, revenue: 2 };
    const host = { customer: { name: 'Host', tags: ['b', 'c'] } };
    const updates = { revenue: 3 };
    const effective = effectiveDeckVariableValues({
      declarations,
      adapterValues: [adapter],
      hostValues: host,
      updates,
    });
    expect(effective.diagnostics).toEqual([]);
    expect(effective.values).toEqual({
      customer: { name: 'Host', health: 'amber', region: 'EU', tags: ['b', 'c'] },
      revenue: 3,
    });
    expect(adapter.customer.health).toBe('amber');
    expect(host.customer.tags).toEqual(['b', 'c']);
    (effective.values.customer as Record<string, DeckVariableValue>).name = 'Mutated';
    expect(host.customer.name).toBe('Host');
  });

  it('rejects prototype-pollution keys while merging', () => {
    const hostile = JSON.parse('{"__proto__":{"polluted":true},"safe":1}') as Record<string, DeckVariableValue>;
    const effective = effectiveDeckVariableValues({ hostValues: hostile });
    expect(effective.values).toEqual({ safe: 1 });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(effective.diagnostics.map((d) => d.code)).toContain('rejected-path-segment');
  });
});

describe('formatters (spec §12.6)', () => {
  it.each([
    [1234.5, 'number', '1,234.5'],
    [1234.567, 'number:2', '1,234.57'],
    [1250000, 'currency:USD', '$1,250,000.00'],
    [0.256, 'percent:1', '25.6%'],
    ['2026-12-31', 'date', 'Dec 31, 2026'],
    ['2026-12-31T15:04:05Z', 'time', '3:04:05 PM'],
    ['hello world', 'upper', 'HELLO WORLD'],
    ['HELLO WORLD', 'lower', 'hello world'],
    ['green health-check', 'title', 'Green Health-Check'],
    [undefined, 'default:"Guest"', 'Guest'],
    ['', 'default:"Guest"', 'Guest'],
    [null, 'default:"Guest"', 'Guest'],
    [['a', 'b'], 'join:", "', 'a, b'],
    [['a', 'b'], 'join', 'a, b'],
    [{ a: 1 }, 'json', '{"a":1}'],
    [undefined, 'default:"guest" | upper', 'GUEST'],
  ] as Array<[DeckVariableValue | undefined, string, string]>)('formats %s with %s', (value, chain, expected) => {
    expect(formatVariableValue(value, chain)).toEqual({ text: expected, diagnostics: [] });
  });

  it('formats datetime and honours explicit locale/time zone deterministically', () => {
    expect(formatVariableValue('2026-12-31T15:04:05Z', 'datetime').text).toContain('Dec 31, 2026');
    expect(formatVariableValue(1234.5, 'number', { locale: 'de-DE' }).text).toBe('1.234,5');
    expect(formatVariableValue('2026-12-31T00:30:00Z', 'date', { timeZone: 'America/New_York' }).text).toBe(
      'Dec 30, 2026',
    );
  });

  it.each([
    ['not-a-number', 'number'],
    [Number.NaN, 'number'],
    [10, 'currency:US'],
    [10, 'currency:USDD'],
    ['2026-13-40', 'date'],
    [{}, 'upper'],
    ['not-array', 'join'],
    [[{ nested: true }], 'join'],
    [{}, 'nope'],
    [10, 'number:99'],
    [0.1, 'percent:-1'],
  ] as Array<[DeckVariableValue, string]>)('diagnoses invalid formatter input %s / %s', (value, chain) => {
    const result = formatVariableValue(value, chain, { path: 'x' });
    expect(result.text).toBe('');
    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(result.diagnostics[0]?.path).toBe('x');
  });

  it('parses quoted formatter arguments containing separators', () => {
    const parsed = parseVariableFormatters('default:"a|b,c" | join:"; "');
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.formatters).toEqual([
      { name: 'default', args: ['a|b,c'], raw: 'default:"a|b,c"' },
      { name: 'join', args: ['; '], raw: 'join:"; "' },
    ]);
  });

  it('requires join/json for objects and arrays without a formatter', () => {
    expect(formatVariableValue({ a: 1 }, []).diagnostics[0]?.code).toBe('non-scalar-value');
    expect(formatVariableValue([1, 2], []).diagnostics[0]?.code).toBe('non-scalar-value');
    expect(formatVariableValue(true, [])).toEqual({ text: 'true', diagnostics: [] });
    expect(formatVariableValue(undefined, [])).toEqual({ text: '', diagnostics: [] });
  });
});

describe('validation (spec §12.6)', () => {
  it.each([
    ['string', 'Acme', true],
    ['string', 1, false],
    ['number', 1.5, true],
    ['number', Number.POSITIVE_INFINITY, false],
    ['boolean', false, true],
    ['boolean', 'false', false],
    ['date', '2026-12-31', true],
    ['date', '2026-02-30', false],
    ['date', 'next Friday', false],
    ['object', { a: 1 }, true],
    ['object', [], false],
    ['array', [1, 2], true],
    ['array', {}, false],
    ['any', { nested: [1, 'two'] }, true],
    ['url', 'https://example.com/a', true],
    ['url', './relative.png', true],
    ['url', 'javascript:alert(1)', false],
    ['url', 'data:text/html,hi', false],
    ['url', '//evil.example/x', false],
    ['color', '#20B2AA', true],
    ['color', 'rgb(1, 2, 3)', true],
    ['color', 'red; background:url(evil)', false],
    ['class-list', 'acme card-1', true],
    ['class-list', ['acme', 'card'], true],
    ['class-list', 'bad class!', false],
    ['class-list', 'x; } .wd-panel { display:none', false],
    ['stylesheet-list', './theme.css', true],
    ['stylesheet-list', ['https://example.com/a.css', './b.css'], true],
    ['stylesheet-list', ['http://example.com/a.css'], false],
    ['stylesheet-list', ['data:text/css,body{}'], false],
    ['stylesheet-list', ['blob:https://example.com/id'], false],
    ['stylesheet-list', ['//example.com/a.css'], false],
    ['markdown', '## Hi', true],
    ['markdown', 42, false],
    ['css', '.a { color: red; }', true],
    ['css', { color: 'red' }, false],
  ] as Array<[VariableDeclaration['type'], DeckVariableValue, boolean]>)(
    'validates %s value %j as %s',
    (type, value, valid) => {
      const diagnostics = validateVariableValue('x', value, { type });
      expect(diagnostics.length === 0).toBe(valid);
    },
  );

  it('validates required, enum, range, and pattern', () => {
    expect(validateVariableValue('revenue', undefined, { type: 'number', required: true })[0]?.code).toBe(
      'missing-required-variable',
    );
    expect(validateVariableValue('revenue', null, { type: 'number', required: true })[0]?.code).toBe(
      'missing-required-variable',
    );
    expect(validateVariableValue('theme', 'midnight', { type: 'enum', values: ['light', 'dark'] })[0]?.code).toBe(
      'invalid-enum-value',
    );
    expect(validateVariableValue('revenue', -1, { type: 'number', min: 0 })[0]?.code).toBe('variable-below-min');
    expect(validateVariableValue('revenue', 11, { type: 'number', max: 10 })[0]?.code).toBe('variable-above-max');
    expect(validateVariableValue('code', 'abc', { type: 'string', pattern: '^[A-Z]+$' })[0]?.code).toBe(
      'variable-pattern-mismatch',
    );
    expect(validateVariableValue('code', 'ABC', { type: 'string', pattern: '^[A-Z]+$' })).toEqual([]);
    expect(validateVariableValue('code', 'aaaa', { type: 'string', pattern: '(a+)+$' })[0]?.code).toBe(
      'unsafe-pattern',
    );
  });

  it('validates all declarations against effective values', () => {
    const diagnostics = validateVariableValues(
      {
        revenue: { type: 'number', required: true, min: 0 },
        theme: { type: 'enum', values: ['light', 'dark'] },
      },
      { theme: 'ocean' },
    );
    expect(diagnostics.map((d) => [d.path, d.code])).toEqual([
      ['revenue', 'missing-required-variable'],
      ['theme', 'invalid-enum-value'],
    ]);
  });

  it('caps depth, string length, array length, cycles, functions, Dates, and getters', () => {
    let deep: DeckVariableValue = 'leaf';
    for (let i = 0; i <= VARIABLE_MAX_DEPTH + 1; i++) deep = { child: deep };
    expect(validateDeckVariableValue(deep).map((d) => d.code)).toContain('value-too-deep');
    expect(validateDeckVariableValue('x'.repeat(VARIABLE_MAX_STRING_LENGTH + 1))[0]?.code).toBe('value-too-large');
    expect(validateDeckVariableValue(Array.from({ length: VARIABLE_MAX_ARRAY_LENGTH + 1 }, () => 1))[0]?.code).toBe(
      'value-too-large',
    );
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(validateDeckVariableValue(cyclic).map((d) => d.code)).toContain('cyclic-value');
    expect(validateDeckVariableValue(() => 1)[0]?.code).toBe('invalid-value');
    expect(validateDeckVariableValue(new Date())[0]?.code).toBe('invalid-value');
    const withGetter: Record<string, unknown> = {};
    Object.defineProperty(withGetter, 'x', { enumerable: true, get: () => 1 });
    expect(validateDeckVariableValue(withGetter).map((d) => d.code)).toContain('getter-not-allowed');
  });
});

describe('regressions and pending fixtures', () => {
  it('does not change parseDeck behaviour for a non-template deck', () => {
    const deck = parseDeck(`---
title: Plain
theme: ocean
stylesheets:
  - ./theme.css
---

# Plain

- One {name}
- Two
`);
    expect(deck.title).toBe('Plain');
    expect(deck.theme).toBe('ocean');
    expect(deck.stylesheets).toEqual(['./theme.css']);
    expect(deck.sections[0]?.screens[0]?.panels.map((p) => p.text)).toEqual(['One {name}', 'Two']);
  });

  it('leaves parseDeck literal while the template scanner sees declarations/placeholders', () => {
    const markdown = `---
title: "{{customer.name}}"
variables:
  customer:
    type: object
    default:
      name: Acme
---

# {{customer.name}}
`;
    const deck = parseDeck(markdown);
    expect(deck.title).toBe('{{customer.name}}');
    const template = parseDeckTemplate(markdown);
    expect(template.declarations.customer?.default).toEqual({ name: 'Acme' });
    expect(template.dependencies).toEqual(['customer.name']);
  });

  it('scans the pending spec fixtures without marking them resolved', () => {
    const load = (name: string): string =>
      readFileSync(new URL(`../../../examples/fixtures/deck-variables/${name}.md`, import.meta.url), 'utf8');

    const personalised = parseDeckTemplate(load('personalised-text'));
    expect(personalised.dependencies).toContain('customer.name');
    expect(personalised.dependencies).toContain('revenue');
    expect(personalised.placeholders.some((p) => p.context === 'notes')).toBe(true);
    expect(personalised.placeholders.some((p) => p.context === 'image-destination')).toBe(true);

    const dynamic = parseDeckTemplate(load('dynamic-theme-stylesheets'));
    expect(dynamic.placeholders.map((p) => p.context)).toContain('frontmatter-list');
    expect(dynamic.placeholders.map((p) => p.context)).toContain('css-selector');
    expect(dynamic.placeholders.map((p) => p.context)).toContain('css-fragment');

    const invalid = parseDeckTemplate(load('invalid-missing-values'));
    expect(invalid.diagnostics.map((d) => d.code)).toContain('rejected-path-segment');

    const code = parseDeckTemplate(load('code-literal'));
    expect(code.placeholders.filter((p) => p.context === 'code').every((p) => p.literal)).toBe(true);
    expect(code.placeholders.some((p) => p.context === 'css-value' && !p.literal)).toBe(true);

    const literal = parseDeckTemplate(load('literal-placeholders'));
    expect(literal.dependencies).toEqual(['name']);
    expect(literal.placeholders.filter((p) => p.literal)).toHaveLength(2);
  });
});

describe('additional adversarial coverage', () => {
  it('classifies CSS placeholders inside @media and declaration properties', () => {
    const template = parseDeckTemplate(`# T

\`\`\`css
@media (min-width: {{css.breakpoint}}) {
  .wd-panel { {{css.property}}: {{css.value}}; }
}
\`\`\`
`);
    expect(template.placeholders.map((p) => [p.normalizedPath, p.context])).toEqual([
      ['css.breakpoint', 'css-selector'],
      ['css.property', 'css-selector'],
      ['css.value', 'css-value'],
    ]);
  });

  it('gives declaration diagnostics a source range and path', () => {
    const template = parseDeckTemplate('---\nvariables:\n  revenue:\n    type: widget\n---\n# T\n');
    expect(template.diagnostics[0]).toMatchObject({
      code: 'invalid-declaration',
      severity: 'warning',
      path: 'revenue',
      source: { line: 3, column: 1 },
    });
  });

  it('applies adapter values in registration order', () => {
    const effective = effectiveDeckVariableValues({
      adapterValues: [{ a: 1, nested: { x: 1, y: 1 } }, { a: 2, nested: { y: 2 } }],
    });
    expect(effective.values).toEqual({ a: 2, nested: { x: 1, y: 2 } });
  });

  it('caps object keys and total nodes', () => {
    const manyKeys: Record<string, DeckVariableValue> = {};
    for (let i = 0; i < 1001; i++) manyKeys[`k${i}`] = i;
    expect(validateDeckVariableValue(manyKeys).map((d) => d.code)).toContain('value-too-large');
    const manyNodes = Array.from({ length: 1000 }, () => Array.from({ length: 20 }, () => 1));
    expect(validateDeckVariableValue(manyNodes).map((d) => d.code)).toContain('value-too-large');
  });

  it('rejects oversized patterns and class/stylesheet injection shapes', () => {
    expect(validateVariableValue('x', 'a', { type: 'string', pattern: 'a'.repeat(201) })[0]?.code).toBe(
      'unsafe-pattern',
    );
    expect(validateVariableValue('x', ['ok', 'bad!'], { type: 'class-list' })[0]?.code).toBe(
      'invalid-class-list-value',
    );
    expect(validateVariableValue('x', 42, { type: 'stylesheet-list' })[0]?.code).toBe(
      'invalid-stylesheet-list-value',
    );
    expect(validateVariableValue('x', 'red } .wd-panel { display:none', { type: 'color' })[0]?.code).toBe(
      'invalid-color-value',
    );
  });
});
