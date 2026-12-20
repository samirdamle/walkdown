/**
 * VariablesController seam (issue #407 step 4): the controller
 * owns layers/flush/diagnostics/stylesheets and routes effects
 * through its host; events carry changed paths only, never raw
 * values. Behaviour itself is pinned by variables.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { VariablesController } from '../src/variables-controller.js';
import type { VariablesHost } from '../src/variables-controller.js';
import type { ResolvedDeck } from '@walkdown/core';

function fixture() {
  const events: Array<{ type: string; detail: unknown }> = [];
  const applied: ResolvedDeck[] = [];
  const calls: string[] = [];
  const external = document.createElement('style');
  const inline = document.createElement('style');
  const host: VariablesHost = {
    hasDeck: () => true,
    applyResolvedDeck: (resolved) => applied.push(resolved),
    dispatchEvent: (event) => {
      events.push({ type: event.type, detail: (event as CustomEvent).detail });
      return true;
    },
    markStylesLoaded: () => calls.push('stylesLoaded'),
    applyLayout: () => calls.push('layout'),
  };
  return { controller: new VariablesController(external, inline, host), events, applied, calls, external, inline };
}

const tick = () => new Promise<void>((resolve) => queueMicrotask(resolve));

describe('VariablesController', () => {
  it('flush re-resolves through the host; variables-change carries paths only, never the secret value', async () => {
    const { controller, events, applied } = fixture();
    controller.compileMarkdown(
      '---\nvariables:\n  apiToken:\n    type: string\n    default: none\n---\n# Token {{apiToken}}\n\n* One\n',
    );
    controller.setVariable('apiToken', 's3cr3t-value');
    await tick();
    expect(applied).toHaveLength(1);
    const change = events.find((e) => e.type === 'variables-change');
    expect(change?.detail).toEqual({ changedPaths: ['apiToken'] });
    expect(JSON.stringify(events)).not.toContain('s3cr3t-value');
  });

  it('no-op update never flushes an event or a re-resolve', async () => {
    const { controller, events, applied } = fixture();
    controller.compileMarkdown('# Plain\n\n* One\n');
    controller.updateVariables({});
    await tick();
    expect(applied).toEqual([]);
    expect(events.filter((e) => e.type === 'variables-change')).toEqual([]);
  });

  it('adapter callbacks route declarations/disconnect and survive throwing adapters', () => {
    const { controller } = fixture();
    const calls: string[] = [];
    controller.setAdapterVariables({}, { a: 1 }, {
      onDeclarationsChange: () => calls.push('decl'),
      onDisconnect: () => calls.push('disc'),
    });
    controller.setAdapterVariables({}, { b: 2 }, {
      onDeclarationsChange: () => {
        throw new Error('boom');
      },
    });
    controller.notifyDeclarationsChange();
    controller.disconnectAdapters();
    expect(calls).toEqual(['decl', 'disc']);
  });

  it('invalid variables attribute diagnoses and keeps last-good host values', async () => {
    const { controller, events } = fixture();
    controller.variables = { keep: 'yes' };
    await tick();
    controller.handleVariablesAttribute('{not json');
    await tick();
    expect(controller.variables).toEqual({ keep: 'yes' });
    expect(controller.variableDiagnostics.map((d) => d.code)).toContain(
      'invalid-variables-attribute',
    );
    expect(events.some((e) => e.type === 'variables-diagnostics')).toBe(true);
    controller.handleVariablesAttribute('{"keep":"updated"}');
    await tick();
    expect(controller.variables).toEqual({ keep: 'updated' });
    expect(controller.variableDiagnostics.map((d) => d.code)).not.toContain(
      'invalid-variables-attribute',
    );
  });

  it('applyDeckStyles writes inline CSS once per signature and resets on null deck', () => {
    const { controller, inline, external } = fixture();
    const resolved = controller.compileMarkdown('# Styled\n\n* One\n\n```css\n.wd-panel { color: red; }\n```\n');
    controller.applyDeckStyles(resolved.deck, undefined);
    const first = inline.textContent;
    expect(first).toContain('color: red');
    inline.textContent = 'sentinel';
    controller.applyDeckStyles(resolved.deck, undefined); // same signature: no reload
    expect(inline.textContent).toBe('sentinel');
    controller.applyDeckStyles(null, undefined);
    expect(inline.textContent).toBe('');
    expect(external.textContent).toBe('');
  });
});
