// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { Walkdown } from '../src/index.js';

describe('<Walkdown> SSR (#310)', () => {
  it('imports in Node and renders a placeholder leaking neither Markdown nor values', () => {
    const html = renderToString(
      <Walkdown
        markdown="# {{customer.name}}"
        variables={{ customer: { name: 'Secret Customer' }, apiToken: 'secret-token-value' }}
      />,
    );
    expect(html).toContain('data-walkdown-placeholder');
    expect(html).not.toContain('Secret Customer');
    expect(html).not.toContain('secret-token-value');
    expect(html).not.toContain('customer.name');
    expect(html).not.toContain('walkdown-deck');
  });

  it('renders a custom placeholder verbatim', () => {
    const html = renderToString(
      <Walkdown markdown="# Hi" placeholder={<p>Loading deck</p>} />,
    );
    expect(html).toContain('Loading deck');
    expect(html).not.toContain('Hi');
  });
});
