import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/index.js';
import type { WalkdownDeckElement } from '../src/element.js';

/**
 * Delimiter impl 4/6 (issue #380, epic #371): reveal/step
 * semantics for layout regions in the element — unit arrival,
 * hidden panels, current-panel class, column effect/duration,
 * progress/hash counting units. Geometry (no neighbour shift)
 * is probed in Chromium (e2e); jsdom pins state and classes.
 */

const UNIT_DECK = [
  '<!-- reveal: step -->',
  '',
  '# Layout',
  '',
  '* Above',
  '',
  ':::: 2:1',
  '<!-- reveal: all; effect: zoom-in; duration: 500ms -->',
  '* Left top',
  '',
  '**',
  '',
  '* Left bottom',
  ':::',
  '* Right top',
  '',
  '**',
  '',
  '* Right bottom',
  '::::',
  '',
  '* Below',
  '',
  '***',
  '',
  '* Next screen',
].join('\n');

function createDeck(markdown: string): WalkdownDeckElement {
  const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
  el.setContainerSize(1440, 900);
  el.markdown = markdown;
  document.body.appendChild(el);
  return el;
}
const panels = (el: WalkdownDeckElement) => [
  ...(el.shadowRoot?.querySelectorAll('.wd-panel') as NodeListOf<HTMLElement>),
];
const visibleTexts = (el: WalkdownDeckElement) =>
  panels(el)
    .filter((p) => !p.hasAttribute('hidden'))
    .map((p) => p.textContent?.trim());
const currentTexts = (el: WalkdownDeckElement) =>
  panels(el)
    .filter((p) => p.classList.contains('wd-panel--current'))
    .map((p) => p.textContent?.trim());

beforeEach(() => {
  window.location.hash = '';
  vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  document.body.innerHTML = '';
  window.location.hash = '';
});

describe('column reveal unit in the element (§2.9, D6)', () => {
  it('steps count units: 5 steps on the layout screen, 6 in the deck', () => {
    const el = createDeck(UNIT_DECK);
    expect(el.stepsTotal).toBe(6);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    expect(visibleTexts(el)).toEqual(['Above']);
    expect(currentTexts(el)).toEqual(['Above']);
  });

  it('one Next reveals the whole column, both panels animate with the column effect', () => {
    const el = createDeck(UNIT_DECK);
    el.next();
    expect(el.state.stepIndex).toBe(1);
    expect(visibleTexts(el)).toEqual(['Above', 'Left top', 'Left bottom']);
    expect(currentTexts(el)).toEqual(['Left bottom']);
    for (const text of ['Left top', 'Left bottom']) {
      const panel = panels(el).find((p) => p.textContent?.trim() === text)!;
      expect(panel.classList.contains('wd-enter--zoom-in')).toBe(true);
      expect(panel.style.getPropertyValue('--wd-anim-duration')).toBe('500ms');
    }
    // Hidden panels are inert: hidden + aria-hidden, no space.
    const right = panels(el).find((p) => p.textContent?.trim() === 'Right top')!;
    expect(right.hasAttribute('hidden')).toBe(true);
    expect(right.getAttribute('aria-hidden')).toBe('true');
  });

  it('panel-by-panel resumes after the unit; hash counts unit steps', () => {
    const el = createDeck(UNIT_DECK);
    el.next();
    el.next();
    expect(visibleTexts(el)).toEqual(['Above', 'Left top', 'Left bottom', 'Right top']);
    expect(currentTexts(el)).toEqual(['Right top']);
    expect(window.location.hash).toBe('#/1/3');
  });

  it('backward hides the whole column in one step', () => {
    const el = createDeck(UNIT_DECK);
    el.next();
    el.prev();
    expect(el.state.stepIndex).toBe(0);
    expect(visibleTexts(el)).toEqual(['Above']);
    expect(currentTexts(el)).toEqual(['Above']);
  });

  it('prev from the next screen lands fully revealed; deep link clamps to units', () => {
    const el = createDeck(UNIT_DECK);
    el.jumpTo(1);
    el.prev();
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 4, zoom: 0 });
    expect(visibleTexts(el)).toHaveLength(6);
    expect(currentTexts(el)).toEqual(['Below']);
  });

  it('progress bar counts unit steps', () => {
    const el = createDeck(UNIT_DECK);
    const bar = () =>
      (el.shadowRoot?.querySelector('.wd-progress-bar') as HTMLElement).style.width;
    expect(bar()).toBe(`${(1 / 6) * 100}%`);
    el.next();
    expect(bar()).toBe(`${(2 / 6) * 100}%`);
  });

  it('a panel marker inside the unit wins over the column marker', () => {
    const md = UNIT_DECK.replace('* Left bottom', '<!-- reveal: effect: slide-in -->\n* Left bottom');
    const el = createDeck(md);
    el.next();
    const bottom = panels(el).find((p) => p.textContent?.trim() === 'Left bottom')!;
    expect(bottom.classList.contains('wd-enter--slide-in-forward')).toBe(true);
    expect(bottom.classList.contains('wd-enter--zoom-in')).toBe(false);
  });

  it('without the marker the column reveals panel-by-panel (6 steps)', () => {
    const md = UNIT_DECK.replace('<!-- reveal: all; effect: zoom-in; duration: 500ms -->\n', '');
    const el = createDeck(md);
    expect(el.stepsTotal).toBe(7);
    el.next();
    expect(visibleTexts(el)).toEqual(['Above', 'Left top']);
    el.next();
    expect(visibleTexts(el)).toEqual(['Above', 'Left top', 'Left bottom']);
  });
});
