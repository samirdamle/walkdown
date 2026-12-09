import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileDeck, parseDeckTemplate } from '../src/compile.js';
import {
  DeckExportError,
  WALKDOWN_VERSION,
  exportDeckSnapshot,
  exportResolvedDeck,
  isSecretVariablePath,
  redactSecretVariableValues,
} from '../src/export.js';
import { flatScreens } from '../src/model.js';
import { renderStatic } from '../src/static.js';
import type { DeckVariableValue } from '../src/variables.js';

const AT = '2026-12-09T12:00:00.000Z';
const sha256 = (text: string): string =>
  `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;

function loadExample(): string {
  return readFileSync(new URL('../../../examples/dynamic-deck.md', import.meta.url), 'utf8');
}
function loadFixture(name: string): string {
  return readFileSync(
    new URL(`../../../examples/fixtures/deck-variables/${name}.md`, import.meta.url),
    'utf8',
  );
}
function readRepo(path: string): string {
  return readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
}

describe('resolved snapshot export (spec §12.12, issue #312)', () => {
  it('exports exactly the resolved deck as static HTML, with a complete manifest', () => {
    const markdown = '# {{customer.name}}\n\n- Revenue {{revenue | currency:USD}}\n';
    const values = { customer: { name: 'Acme' }, revenue: 42 };
    const result = exportDeckSnapshot(markdown, values, { exportedAt: AT });
    const resolved = compileDeck(markdown, values);
    expect(result.deck).toEqual(resolved.deck);
    expect(result.html).toBe(renderStatic(resolved.deck));
    expect(result.html).toContain('Acme');
    expect(result.html).toContain('$42.00');
    expect(result.html).not.toContain('{{');
    expect(result.manifest).toMatchObject({
      format: 'walkdown.deck-export/v1',
      walkdownVersion: WALKDOWN_VERSION,
      exportedAt: AT,
      strict: false,
      templateHash: sha256(markdown),
      diagnostics: [],
      dependencies: ['customer.name', 'revenue'],
      deck: { sections: 1, screens: 1, panels: 1, steps: 1 },
    });
    // Canonical (sorted-key) redacted values, hashed independently.
    expect(result.manifest.valuesHash).toBe(
      sha256('{"customer":{"name":"Acme"},"revenue":42}'),
    );
    expect(result.manifest.values).toBeUndefined();
    expect(result.manifest.redactedPaths).toEqual([]);
  });

  it('hashes are stable across value key order and change with template or public values', () => {
    const markdown = '# {{a}} {{b}}\n\n- x\n';
    const one = exportDeckSnapshot(markdown, { a: 1, b: { y: 2, x: 3 } }, { exportedAt: AT });
    const two = exportDeckSnapshot(markdown, { b: { x: 3, y: 2 }, a: 1 }, { exportedAt: AT });
    expect(two.manifest.valuesHash).toBe(one.manifest.valuesHash);
    expect(two.manifest.templateHash).toBe(one.manifest.templateHash);
    const changed = exportDeckSnapshot(markdown, { a: 2, b: { x: 3, y: 2 } }, { exportedAt: AT });
    expect(changed.manifest.valuesHash).not.toBe(one.manifest.valuesHash);
    const otherTemplate = exportDeckSnapshot(`${markdown}\n`, { a: 1, b: { x: 3, y: 2 } });
    expect(otherTemplate.manifest.templateHash).not.toBe(one.manifest.templateHash);
    // Unicode templates hash as UTF-8, matching the independent oracle.
    const unicode = '# Café {{a}}\n\n- ☕\n';
    expect(exportDeckSnapshot(unicode, { a: '☕' }).manifest.templateHash).toBe(sha256(unicode));
    expect(exportDeckSnapshot('', {}).manifest.templateHash).toBe(sha256(''));
  });

  it('honours §12.3 precedence layers passed through export options', () => {
    const markdown = `---
variables:
  name:
    type: string
    default: Default
---

# {{name}}

- x
`;
    const result = exportDeckSnapshot(markdown, { name: 'Host' }, {
      adapterValues: [{ name: 'Adapter' }],
      updates: { name: 'Update' },
      exportedAt: AT,
    });
    expect(result.html).toContain('Update');
    expect(result.resolved.values).toEqual({ name: 'Update' });
    const hostOnly = exportDeckSnapshot(markdown, { name: 'Host' }, {
      adapterValues: [{ name: 'Adapter' }],
    });
    expect(hostOnly.html).toContain('Host');
  });

  it('exportResolvedDeck matches exportDeckSnapshot for a scanned template', () => {
    const markdown = '# {{name}}\n\n- x\n';
    const viaTemplate = exportResolvedDeck(parseDeckTemplate(markdown), { name: 'Acme' }, {
      exportedAt: AT,
    });
    const viaMarkdown = exportDeckSnapshot(markdown, { name: 'Acme' }, { exportedAt: AT });
    expect(viaTemplate.html).toBe(viaMarkdown.html);
    expect(viaTemplate.manifest).toEqual(viaMarkdown.manifest);
  });

  it('records an injected Date timestamp and version override', () => {
    const result = exportDeckSnapshot('# A\n\n- x\n', {}, {
      exportedAt: new Date(AT),
      walkdownVersion: '9.9.9-test',
    });
    expect(result.manifest.exportedAt).toBe(AT);
    expect(result.manifest.walkdownVersion).toBe('9.9.9-test');
  });

  it('WALKDOWN_VERSION matches every package version (docs cannot drift)', () => {
    for (const path of [
      'package.json',
      'packages/core/package.json',
      'packages/renderer/package.json',
      'packages/react/package.json',
    ]) {
      expect(JSON.parse(readRepo(path)).version).toBe(WALKDOWN_VERSION);
    }
  });
});

describe('strict export (spec §12.7/§12.12)', () => {
  it('fails on the invalid/missing fixture with secret-free diagnostics and manifest', () => {
    let caught: unknown;
    try {
      exportDeckSnapshot(loadFixture('invalid-missing-values'), {}, {
        strict: true,
        exportedAt: AT,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DeckExportError);
    const failure = caught as DeckExportError;
    expect(failure.diagnostics.map((d) => d.code)).toEqual(
      expect.arrayContaining([
        'missing-required-variable',
        'missing-variable',
        'rejected-path-segment',
        'invalid-theme-value',
        'invalid-class-token',
        'invalid-url-value',
      ]),
    );
    expect(failure.diagnostics.every((d) => d.severity === 'error' || d.code === 'missing-variable')).toBe(true);
    expect(failure.manifest.strict).toBe(true);
    expect(failure.manifest.exportedAt).toBe(AT);
    expect(JSON.stringify(failure.manifest)).not.toContain('javascript:');
    expect(failure.message).not.toContain('javascript:');
  });

  it.each([
    ['missing required', '---\nvariables:\n  revenue:\n    type: number\n    required: true\n---\n\n# {{revenue}}\n\n- x\n', {}],
    ['missing undeclared', '# {{nope}}\n\n- x\n', {}],
    [
      'invalid enum',
      '---\nvariables:\n  theme:\n    type: enum\n    values: [light, dark]\n---\n\n# {{theme}}\n\n- x\n',
      { theme: 'neon-secret-value' },
    ],
    ['malformed placeholder', '# {{ }}\n\n- x\n', {}],
    ['non-scalar without formatter', '# {{customer}}\n\n- x\n', { customer: { name: 'Acme' } }],
  ])('strict export fails on %s; non-strict degrades and records diagnostics', (_label, markdown, values) => {
    expect(() =>
      exportDeckSnapshot(markdown, values as Record<string, DeckVariableValue>, { strict: true }),
    ).toThrow(DeckExportError);
    const relaxed = exportDeckSnapshot(markdown, values as Record<string, DeckVariableValue>, {
      exportedAt: AT,
    });
    expect(
      relaxed.diagnostics.some((d) => d.severity === 'error' || d.code === 'missing-variable'),
    ).toBe(true);
    expect(relaxed.manifest.diagnostics).toEqual(relaxed.diagnostics);
    expect(relaxed.html).toContain('wd-static-deck');
    expect(JSON.stringify(relaxed.manifest)).not.toContain('neon-secret-value');
  });

  it('strict export passes with only warning diagnostics', () => {
    const markdown = `---
variables:
  name:
    type: string
    default: &anchor Acme
---

# {{name}}

- x
`;
    const result = exportDeckSnapshot(markdown, {}, { strict: true, exportedAt: AT });
    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(result.diagnostics.every((d) => d.severity !== 'error')).toBe(true);
    expect(result.manifest.strict).toBe(true);
  });

  it('strict output retains only literal/code braces, never unresolved placeholders', () => {
    const result = exportDeckSnapshot(loadFixture('literal-placeholders'), {}, { strict: true });
    expect(result.diagnostics).toEqual([]);
    expect(result.html).toContain('{{name}}');
    expect(result.html).toContain('Acme');
    const code = exportDeckSnapshot(loadFixture('code-literal'), {}, { strict: true });
    expect(code.diagnostics).toEqual([]);
    expect(code.html).toContain('{{name}}');
  });
});

describe('manifest redaction (spec §12.11/§12.12)', () => {
  const markdown = '# {{customer.name}}\n\n- x\n';
  const secretValues = {
    customer: { name: 'Acme', apiKey: 'sk-live-123', nested: { password: 'hunter2' } },
    apiToken: 'tok-456',
    internalNote: 'do-not-export',
    author: 'Samir',
    visits: [{ cookie: 'session-cookie-value', label: 'ok' }],
  };

  it('hash mode leaks no secret and the hash ignores secret-only changes', () => {
    const result = exportDeckSnapshot(markdown, secretValues, {
      exportedAt: AT,
      secretPaths: ['internalNote'],
    });
    const manifestJson = JSON.stringify(result.manifest);
    for (const secret of ['sk-live-123', 'hunter2', 'tok-456', 'do-not-export', 'session-cookie-value']) {
      expect(manifestJson).not.toContain(secret);
    }
    expect(result.manifest.redactedPaths).toEqual(
      expect.arrayContaining([
        'customer.apiKey',
        'customer.nested.password',
        'apiToken',
        'internalNote',
        'visits.0.cookie',
      ]),
    );
    const rotated = exportDeckSnapshot(
      markdown,
      { ...secretValues, apiToken: 'tok-rotated', internalNote: 'changed' },
      { exportedAt: AT, secretPaths: ['internalNote'] },
    );
    expect(rotated.manifest.valuesHash).toBe(result.manifest.valuesHash);
  });

  it('redacted mode embeds only redacted values; none mode records neither hash nor values', () => {
    const redacted = exportDeckSnapshot(markdown, secretValues, {
      manifestValues: 'redacted',
      secretPaths: ['internalNote'],
      exportedAt: AT,
    });
    expect(redacted.manifest.values).toEqual({
      customer: { name: 'Acme', nested: {} },
      author: 'Samir',
      visits: [{ label: 'ok' }],
    });
    expect(redacted.manifest.valuesHash).toBeDefined();
    const none = exportDeckSnapshot(markdown, secretValues, {
      manifestValues: 'none',
      secretPaths: ['internalNote'],
    });
    expect(none.manifest.valuesHash).toBeUndefined();
    expect(none.manifest.values).toBeUndefined();
    expect(none.manifest.redactedPaths).toContain('apiToken');
    expect(JSON.stringify(none.manifest)).not.toContain('sk-live-123');
  });

  it('secret-path convention: credential names caught, author/authorship not', () => {
    expect(isSecretVariablePath('apiToken')).toBe(true);
    expect(isSecretVariablePath('customer.password')).toBe(true);
    expect(isSecretVariablePath('auth')).toBe(true);
    expect(isSecretVariablePath('authToken')).toBe(true);
    expect(isSecretVariablePath('author')).toBe(false);
    expect(isSecretVariablePath('customer.name')).toBe(false);
  });

  it('redaction never invokes getters, survives cycles, and does not mutate input', () => {
    let invoked = false;
    const values: Record<string, DeckVariableValue> = { name: 'Acme' };
    Object.defineProperty(values, 'token', {
      enumerable: true,
      get() {
        invoked = true;
        return 'getter-secret';
      },
    });
    const cyclic: Record<string, DeckVariableValue> = { name: 'Loop' };
    cyclic.self = cyclic;
    values.cyclic = cyclic;
    const { values: redacted, excludedPaths } = redactSecretVariableValues(values);
    expect(invoked).toBe(false);
    expect(JSON.stringify(redacted)).not.toContain('getter-secret');
    expect(excludedPaths).toContain('token');
    expect(redacted).toEqual({ name: 'Acme', cyclic: { name: 'Loop', self: {} } });
    expect(values.name).toBe('Acme');
  });

  it('a getter-bearing secret in host values never reaches the manifest', () => {
    let invoked = false;
    const values: Record<string, DeckVariableValue> = { customer: { name: 'Acme' } };
    Object.defineProperty(values, 'apiToken', {
      enumerable: true,
      get() {
        invoked = true;
        return 'getter-secret';
      },
    });
    const result = exportDeckSnapshot(markdown, values, {
      manifestValues: 'redacted',
      exportedAt: AT,
    });
    expect(invoked).toBe(false);
    expect(JSON.stringify(result.manifest)).not.toContain('getter-secret');
  });
});

describe('dynamic example deck (issue #312)', () => {
  it('compiles strict-clean from declaration defaults and renders as documented', () => {
    const result = exportDeckSnapshot(loadExample(), {}, { strict: true, exportedAt: AT });
    expect(result.diagnostics).toEqual([]);
    expect(result.manifest.deck).toEqual({ sections: 1, screens: 4, panels: 11, steps: 5 });
    expect(result.deck.title).toBe('Acme quarterly review');
    expect(result.deck.theme).toBe('ocean');
    expect(result.deck.stylesheets).toEqual(['./walkdown-theme.css']);
    expect(result.deck.styles).toContain('--wd-color-accent: #20B2AA');
    expect(result.deck.styles).toContain('.wd-screen.acme .wd-panel');
    const screens = flatScreens(result.deck);
    expect(screens.map((s) => s.title)).toEqual([
      'Acme',
      'Welcome Acme',
      'Embedded screen',
      'Next steps',
    ]);
    const texts = screens.flatMap((s) => s.panels.map((p) => p.text));
    expect(texts).toContain('Revenue is $1,250,000.00.');
    expect(texts).toContain('Health is Green.');
    expect(texts).toContain('The result was strong growth this quarter.');
    expect(texts).toContain('Code stays literal: {{customer.name}}');
    expect(texts).toContain('Escaped braces stay literal: {{customer.name}}');
    expect(screens[3]?.classNames).toEqual(['acme']);
    expect(result.html).toContain('Revenue is $1,250,000.00.');
    expect(result.html).toContain('Embedded screen');
  });

  it('re-renders from supplied values: content, fragment, theme, and styling follow', () => {
    const result = exportDeckSnapshot(
      loadExample(),
      {
        customer: { name: 'Globex', health: 'amber', url: 'https://example.com/globex' },
        revenue: 2500000,
        brand: {
          theme: 'rose',
          stylesheets: ['./globex.css'],
          accent: '#C2185B',
          class: 'globex',
        },
        intro: '## Hello {{customer.name}}\n\n- Custom intro\n',
        summary: '**steady growth**',
      },
      { strict: true, exportedAt: AT },
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.deck.title).toBe('Globex quarterly review');
    expect(result.deck.theme).toBe('rose');
    expect(result.deck.stylesheets).toEqual(['./globex.css']);
    expect(result.deck.styles).toContain('#C2185B');
    expect(result.deck.styles).toContain('.wd-screen.globex .wd-panel');
    const screens = flatScreens(result.deck);
    expect(screens.map((s) => s.title)).toEqual(['Globex', 'Hello Globex', 'Next steps']);
    expect(result.html).toContain('Revenue is $2,500,000.00.');
    expect(result.html).toContain('steady growth');
    expect(result.html).not.toContain('Acme');
  });

  it('docs name the shipped export API and example (no plan-only claims)', () => {
    const guide = readRepo('docs/deck-variables.md');
    for (const needle of [
      'exportDeckSnapshot',
      'DeckExportError',
      'manifestValues',
      'secretPaths',
      'examples/dynamic-deck.md',
      '{{customer.name}}',
      '{{{intro}}}',
    ]) {
      expect(guide).toContain(needle);
    }
    expect(readRepo('README.md')).toContain('docs/deck-variables.md');
    expect(readRepo('README.md')).toContain('examples/dynamic-deck.md');
    expect(readRepo('packages/core/README.md')).toContain('exportDeckSnapshot');
    expect(readRepo('docs/custom-themes.md')).toContain('deck-variables.md');
    expect(readRepo('examples/fixtures/deck-variables/README.md')).toContain(
      'export asserted (#312)',
    );
    for (const name of [
      'personalised-text',
      'dynamic-theme-stylesheets',
      'embedded-markdown',
      'invalid-missing-values',
      'literal-placeholders',
      'code-literal',
    ]) {
      expect(loadFixture(name)).not.toContain('PENDING');
      expect(loadFixture(name)).not.toContain('pending-deck-variables');
    }
  });
});
