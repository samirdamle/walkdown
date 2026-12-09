import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createRef, StrictMode } from 'react';
import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { Walkdown } from '../src/index.js';
import type { WalkdownDeckElement, WalkdownVariables } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DECK = `---
variables:
  revenue:
    type: number
    default: 10
  apiToken:
    type: string
---
# {{customer.name}}
- Revenue {{revenue}}
---
# Metrics
- Revenue is {{revenue}}
- Owner {{customer.name}}
`;

let container: HTMLDivElement;
let root: Root;

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function render(element: ReactElement): Promise<void> {
  await act(async () => {
    root.render(element);
  });
  // The renderer module loads dynamically after mount; wait
  // until the deck element exists and has rendered panels.
  for (let i = 0; i < 500; i++) {
    const el = container.querySelector('walkdown-deck');
    if (el?.shadowRoot?.querySelector('.wd-panels')?.textContent) break;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
  await flush();
}

function deckEl(): WalkdownDeckElement {
  return container.querySelector('walkdown-deck') as WalkdownDeckElement;
}

function panelsText(): string {
  return deckEl().shadowRoot?.querySelector('.wd-panels')?.textContent ?? '';
}

beforeEach(() => {
  window.location.hash = '';
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(DECK, { status: 200 })),
  );
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  window.location.hash = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('<Walkdown> deck variables (#310)', () => {
  it('renders controlled variables and updates live preserving screen, hash, and focus', async () => {
    const onVariablesChange = vi.fn();
    const variables: WalkdownVariables = { customer: { name: 'Acme' }, revenue: 42 };
    await render(
      <Walkdown markdown={DECK} variables={variables} onVariablesChange={onVariablesChange} />,
    );
    expect(panelsText()).toContain('Revenue 42');

    const el = deckEl();
    el.jumpTo(1);
    await flush();
    const prevBtn = el.shadowRoot?.querySelector('.wd-prev') as HTMLButtonElement;
    prevBtn.focus();
    const state = el.state;
    const hash = window.location.hash;
    onVariablesChange.mockClear();

    await render(
      <Walkdown
        markdown={DECK}
        variables={{ customer: { name: 'Acme' }, revenue: 99 }}
        onVariablesChange={onVariablesChange}
      />,
    );
    expect(panelsText()).toContain('Revenue is 99');
    expect(el.state).toEqual(state);
    expect(window.location.hash).toBe(hash);
    expect(el.shadowRoot?.activeElement).toBe(prevBtn);
    expect(onVariablesChange).toHaveBeenCalledWith({ changedPaths: ['revenue'] });
  });

  it('re-render with equal values under a new identity does not touch the deck', async () => {
    const onVariablesChange = vi.fn();
    await render(
      <Walkdown
        markdown={DECK}
        variables={{ customer: { name: 'Acme' }, revenue: 42 }}
        onVariablesChange={onVariablesChange}
      />,
    );
    const el = deckEl();
    el.jumpTo(1);
    await flush();
    const state = el.state;
    onVariablesChange.mockClear();

    await render(
      <Walkdown
        markdown={DECK}
        variables={{ customer: { name: 'Acme' }, revenue: 42 }}
        onVariablesChange={() => {}}
      />,
    );
    expect(el.state).toEqual(state);
    expect(panelsText()).toContain('Revenue is 42');
    expect(onVariablesChange).not.toHaveBeenCalled();
  });

  it('invalid values diagnose without leaking the raw value; invalid shape keeps last-good', async () => {
    const onVariablesDiagnostics = vi.fn();
    await render(
      <Walkdown
        markdown={DECK}
        variables={{ customer: { name: 'Acme' }, revenue: 42 }}
        onVariablesDiagnostics={onVariablesDiagnostics}
      />,
    );
    expect(panelsText()).toContain('Revenue 42');
    onVariablesDiagnostics.mockClear();

    const secret = 'secret-token-value';
    await render(
      <Walkdown
        markdown={DECK}
        variables={{ customer: { name: 'Acme' }, revenue: secret }}
        onVariablesDiagnostics={onVariablesDiagnostics}
      />,
    );
    expect(onVariablesDiagnostics).toHaveBeenCalled();
    const payload = JSON.stringify(onVariablesDiagnostics.mock.calls);
    expect(payload).not.toContain(secret);
    expect(payload).toContain('revenue');
    expect(panelsText()).not.toContain(secret);
    // §12.7: an invalid declared value degrades to empty
    // rendering for that scalar — never the invalid value,
    // never a blanked deck.
    expect(panelsText()).toContain('Revenue');

    // A non-record variables prop is diagnosed by the element
    // and last-good values stay.
    await render(
      <Walkdown
        markdown={DECK}
        variables={{ customer: { name: 'Acme' }, revenue: 42 }}
        onVariablesDiagnostics={onVariablesDiagnostics}
      />,
    );
    expect(panelsText()).toContain('Revenue 42');
    onVariablesDiagnostics.mockClear();
    await render(
      <Walkdown
        markdown={DECK}
        variables={null as unknown as WalkdownVariables}
        onVariablesDiagnostics={onVariablesDiagnostics}
      />,
    );
    expect(panelsText()).toContain('Revenue 42');
    expect(JSON.stringify(onVariablesDiagnostics.mock.calls)).toContain('invalid-variables');
  });

  it('removing the variables prop clears back to declaration defaults', async () => {
    await render(
      <Walkdown markdown={DECK} variables={{ customer: { name: 'Acme' }, revenue: 42 }} />,
    );
    expect(panelsText()).toContain('Revenue 42');
    await render(<Walkdown markdown={DECK} />);
    expect(panelsText()).toContain('Revenue 10');
  });

  it('theme and src props drive the element; ref forwards the element', async () => {
    const ref = createRef<WalkdownDeckElement>();
    await render(
      <Walkdown
        ref={ref}
        src="deck.md"
        theme="ocean"
        variables={{ customer: { name: 'Acme' }, revenue: 7 }}
      />,
    );
    await flush();
    expect(ref.current).toBe(deckEl());
    expect(deckEl().getAttribute('theme')).toBe('ocean');
    expect(panelsText()).toContain('Revenue 7');
  });

  it('unmount removes listeners: later events and hash changes call nothing', async () => {
    const onVariablesChange = vi.fn();
    const onVariablesDiagnostics = vi.fn();
    const onNavigate = vi.fn();
    await render(
      <Walkdown
        markdown={DECK}
        variables={{ customer: { name: 'Acme' }, revenue: 42 }}
        onVariablesChange={onVariablesChange}
        onVariablesDiagnostics={onVariablesDiagnostics}
        onNavigate={onNavigate}
      />,
    );
    const el = deckEl();
    await act(async () => {
      root.unmount();
    });
    onVariablesChange.mockClear();
    onVariablesDiagnostics.mockClear();
    onNavigate.mockClear();
    el.dispatchEvent(new CustomEvent('variables-change', { detail: { changedPaths: ['revenue'] } }));
    el.dispatchEvent(new CustomEvent('variables-diagnostics', { detail: { diagnostics: [] } }));
    window.dispatchEvent(new Event('hashchange'));
    expect(onVariablesChange).not.toHaveBeenCalled();
    expect(onVariablesDiagnostics).not.toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();
    // Recreate the root so afterEach unmount stays valid.
    root = createRoot(container);
  });

  it('StrictMode double-mount renders once and keeps updating', async () => {
    await render(
      <StrictMode>
        <Walkdown markdown={DECK} variables={{ customer: { name: 'Acme' }, revenue: 42 }} />
      </StrictMode>,
    );
    expect(container.querySelectorAll('walkdown-deck')).toHaveLength(1);
    expect(panelsText()).toContain('Revenue 42');
    await render(
      <StrictMode>
        <Walkdown markdown={DECK} variables={{ customer: { name: 'Acme' }, revenue: 43 }} />
      </StrictMode>,
    );
    expect(panelsText()).toContain('Revenue 43');
  });

  it('getter-bearing values are never invoked by the wrapper', async () => {
    let calls = 0;
    const hostile = { customer: { name: 'Acme' } } as WalkdownVariables;
    Object.defineProperty(hostile, 'revenue', {
      enumerable: true,
      get() {
        calls++;
        return 'secret-token-value';
      },
    });
    await render(<Walkdown markdown={DECK} variables={hostile} />);
    await render(<Walkdown markdown={DECK} variables={hostile} />);
    expect(calls).toBe(0);
    expect(panelsText()).not.toContain('secret-token-value');
  });

  it('onNavigate reports position on hash change and onLoad fires once', async () => {
    const onNavigate = vi.fn();
    const onLoad = vi.fn();
    await render(
      <Walkdown
        markdown={DECK}
        variables={{ customer: { name: 'Acme' }, revenue: 42 }}
        onNavigate={onNavigate}
        onLoad={onLoad}
      />,
    );
    expect(onLoad).toHaveBeenCalledTimes(1);
    deckEl().jumpTo(1);
    await flush();
    window.dispatchEvent(new Event('hashchange'));
    expect(onNavigate).toHaveBeenCalledWith(expect.objectContaining({ screenIndex: 1 }));
    await render(
      <Walkdown
        markdown={DECK}
        variables={{ customer: { name: 'Acme' }, revenue: 43 }}
        onNavigate={onNavigate}
        onLoad={onLoad}
      />,
    );
    expect(onLoad).toHaveBeenCalledTimes(1);
  });
});
