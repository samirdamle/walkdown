import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/index.js';
import type { WalkdownDeckElement } from '../src/element.js';
import { DEFAULT_CSS } from '../src/styles.js';

/**
 * Delimiter impl 3/6 (issue #379, epic #371): renderer
 * authored columns — region/column DOM at share tracks,
 * full-width panels around regions, stacking class from the
 * layout pass, RTL logical flow (D13). Real geometry is
 * probed in Chromium (e2e); jsdom pins structure and classes.
 */

const REGION_DECK = [
  '<!-- reveal: step -->',
  '',
  '# Layout',
  '',
  '* Full width above',
  '',
  ':::: 2:1',
  '* Left column',
  '',
  ':::',
  '* Right top',
  '',
  '**',
  '',
  '* Right bottom',
  '::::',
  '',
  '* Full width below',
].join('\n');

function createDeck(markdown: string, width = 1440, height = 900): WalkdownDeckElement {
  const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
  el.setContainerSize(width, height);
  el.markdown = markdown;
  document.body.appendChild(el);
  return el;
}
const q = (el: WalkdownDeckElement, sel: string) => el.shadowRoot?.querySelector(sel) as HTMLElement | null;
const qa = (el: WalkdownDeckElement, sel: string) => [
  ...(el.shadowRoot?.querySelectorAll(sel) as NodeListOf<HTMLElement>),
];

beforeEach(() => {
  window.location.hash = '';
  vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  document.body.innerHTML = '';
  window.location.hash = '';
});

describe('authored columns — DOM', () => {
  it('renders region, columns at share tracks, full-width panels around', () => {
    const el = createDeck(REGION_DECK);
    expect(q(el, '.wd-panels')!.classList.contains('wd-panels--authored')).toBe(true);
    const region = q(el, '.wd-layout-region')!;
    expect(region.style.getPropertyValue('--wd-region-cols')).toBe('minmax(0, 2fr) minmax(0, 1fr)');
    const columns = qa(el, '.wd-layout-column');
    expect(columns).toHaveLength(2);
    expect(columns[0]!.textContent).toContain('Left column');
    expect(columns[1]!.textContent).toContain('Right top');
    expect(columns[1]!.textContent).toContain('Right bottom');
    // Document order at the top level: above, region, below.
    const top = [...q(el, '.wd-panels')!.children].map((c) => c.className);
    expect(top[0]).toContain('wd-panel');
    expect(top[1]).toContain('wd-layout-region');
    expect(top[2]).toContain('wd-panel');
    expect(qa(el, '.wd-panel')).toHaveLength(5);
  });

  it('a screen without regions renders the plain engine grid', () => {
    const el = createDeck('# Plain\n\n* One\n* Two\n');
    expect(q(el, '.wd-layout-region')).toBeNull();
    expect(q(el, '.wd-panels')!.classList.contains('wd-panels--authored')).toBe(false);
    expect(qa(el, '.wd-panels > .wd-panel')).toHaveLength(2);
  });

  it('hidden panels stay in their column; current panel still marked', () => {
    const el = createDeck(REGION_DECK);
    const panels = qa(el, '.wd-panel');
    expect(panels[0]!.hidden).toBe(false);
    expect(panels[1]!.hidden).toBe(true);
    expect(panels[1]!.closest('.wd-layout-column')).not.toBeNull();
    expect(q(el, '.wd-panel--current')!.textContent).toContain('Full width above');
  });
});

describe('authored columns — stacking', () => {
  it('stacks at phone width, holds at desktop, restacks on resize', () => {
    const el = createDeck(REGION_DECK, 390, 844);
    expect(q(el, '.wd-layout-region')!.classList.contains('wd-layout-region--stacked')).toBe(true);
    el.setContainerSize(1440, 900);
    expect(q(el, '.wd-layout-region')!.classList.contains('wd-layout-region--stacked')).toBe(false);
    el.setContainerSize(390, 844);
    expect(q(el, '.wd-layout-region')!.classList.contains('wd-layout-region--stacked')).toBe(true);
  });

  it('portrait tablet stacks; landscape holds', () => {
    const el = createDeck(REGION_DECK, 1024, 1180);
    expect(q(el, '.wd-layout-region')!.classList.contains('wd-layout-region--stacked')).toBe(true);
    el.setContainerSize(1024, 768);
    expect(q(el, '.wd-layout-region')!.classList.contains('wd-layout-region--stacked')).toBe(false);
  });

  it('stacking survives a step re-render', () => {
    const el = createDeck(REGION_DECK, 390, 844);
    el.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(q(el, '.wd-layout-region')!.classList.contains('wd-layout-region--stacked')).toBe(true);
  });
});

describe('authored columns — CSS contract', () => {
  it('region grid uses share tracks and logical flow, no pinned placement', () => {
    expect(DEFAULT_CSS).toContain('grid-template-columns: var(--wd-region-cols');
    expect(DEFAULT_CSS).toContain('.wd-layout-region--stacked');
    const regionCss = DEFAULT_CSS.slice(
      DEFAULT_CSS.indexOf('.wd-layout-region {'),
      DEFAULT_CSS.indexOf('.wd-layout-column {'),
    );
    expect(regionCss).not.toMatch(/direction:\s*ltr|grid-column|order:|left:|right:/);
    expect(regionCss).toContain('gap: var(--wd-gap-panel)');
  });
});
