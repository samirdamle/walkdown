/**
 * The `stack` reveal effect (issue #71, spec §4.2): a screen's
 * panels form a pile — a card deck — instead of a grid.
 *
 * Unit tests pin the pile geometry (stack.ts); element tests pin
 * the pile through the real element, including the WAAPI
 * choreography (stubbed — jsdom has no Web Animations API) and
 * the pure-function-of-state rule: a jump or deep link renders
 * the pile at the step with no animation.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseDeck } from '@walkdown/core';
import type { Screen } from '@walkdown/core';
import '../src/index.js';
import { DEFAULT_CSS } from '../src/styles.js';
import type { WalkdownDeckElement } from '../src/element.js';
import {
  animateStackStep,
  isStackScreen,
  stackDismissTransform,
  stackLevelBrightness,
  stackLevelFor,
  stackLevelTransform,
  stackPanelsHtml,
} from '../src/stack.js';

/** Read a repo fixture. Under the jsdom environment import.meta.url is not a file: URL, so fall back to cwd. */
function fixture(name: string): string {
  try {
    return readFileSync(fileURLToPath(new URL(`../../../examples/${name}`, import.meta.url)), 'utf8');
  } catch {
    return readFileSync(resolve(process.cwd(), '../../examples', name), 'utf8');
  }
}

const SAMPLE_DECK = fixture('walkdown-itself.md');

const STACK_DECK = `<!-- reveal: step; effect: stack; direction: left -->

# Pile

* One
* Two
* Three
`;

function stackScreen(markdown: string): Screen {
  return parseDeck(markdown).sections[0]!.screens[0]!;
}

function panelsContainer(el: WalkdownDeckElement): HTMLElement {
  return el.shadowRoot?.querySelector('.wd-panels') as HTMLElement;
}

function pile(el: WalkdownDeckElement): HTMLElement[] {
  return [...(el.shadowRoot?.querySelectorAll('.wd-panel') as NodeListOf<HTMLElement>)];
}

/** The pile levels in DOM order, from each panel's data-stack-level. */
function levels(el: WalkdownDeckElement): number[] {
  return pile(el).map((p) => Number(p.dataset.stackLevel));
}

function progressText(el: WalkdownDeckElement): string {
  return (el.shadowRoot?.querySelector('.wd-progress-text') as HTMLElement).textContent ?? '';
}

function createDeck(markdown: string): WalkdownDeckElement {
  const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
  el.setContainerSize(1440, 900);
  el.markdown = markdown;
  document.body.appendChild(el);
  return el;
}

beforeEach(() => {
  window.location.hash = '';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('not found', { status: 404 })),
  );
});

afterEach(() => {
  document.body.innerHTML = '';
  window.location.hash = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  // The WAAPI stub below defines Element.prototype.animate; jsdom
  // has none of its own, so remove it after each test.
  delete (window.Element.prototype as unknown as Record<string, unknown>).animate;
});

describe('stackLevelFor (stack.ts)', () => {
  it('levels count up from the front card at a step', () => {
    const screen = stackScreen(STACK_DECK);
    expect([0, 1, 2].map((i) => stackLevelFor(screen, 0, i))).toEqual([0, 1, 2]);
    expect([0, 1, 2].map((i) => stackLevelFor(screen, 1, i))).toEqual([-1, 0, 1]);
    expect([0, 1, 2].map((i) => stackLevelFor(screen, 2, i))).toEqual([-1, -1, 0]);
  });

  it('caps the visible peek at the front card + 2 behind', () => {
    const screen = stackScreen(`<!-- reveal: step; effect: stack -->

# Long pile

* One
* Two
* Three
* Four
* Five
* Six
* Seven
* Eight
`);
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((i) => stackLevelFor(screen, 0, i))).toEqual([0, 1, 2, 2, 2, 2, 2, 2]);
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((i) => stackLevelFor(screen, 3, i))).toEqual([-1, -1, -1, 0, 1, 2, 2, 2]);
  });

  it('follows the reveal order, not document order', () => {
    const screen = stackScreen(`<!-- reveal: step; sequence: 3, 1, 2; effect: stack -->

# Ordered pile

* One
* Two
* Three
`);
    // Sequence order is panel 3, then 1, then 2: panel 3 (index 2)
    // is on top at step 0, panel 1 (index 0) behind it.
    expect([0, 1, 2].map((i) => stackLevelFor(screen, 0, i))).toEqual([1, 2, 0]);
    expect([0, 1, 2].map((i) => stackLevelFor(screen, 1, i))).toEqual([0, 1, -1]);
  });
});

describe('stack pile geometry (stack.ts)', () => {
  it('isStackScreen is true only for the stack effect', () => {
    expect(isStackScreen(stackScreen(STACK_DECK))).toBe(true);
    expect(isStackScreen(stackScreen(`<!-- reveal: step; effect: fade-in -->\n\n# Plain\n\n* One\n`))).toBe(false);
  });

  it('a level is lifted by the peek offset and scaled down', () => {
    expect(stackLevelTransform(0)).toBe('translateY(0px) scale(1)');
    expect(stackLevelTransform(1)).toBe('translateY(-10px) scale(0.97)');
    expect(stackLevelTransform(2)).toBe('translateY(-20px) scale(0.94)');
  });

  it('a level is shaded darker the further back it sits', () => {
    expect(stackLevelBrightness(0)).toBe(1);
    expect(stackLevelBrightness(1)).toBe(0.93);
    expect(stackLevelBrightness(2)).toBe(0.86);
  });

  it('a dismissed card flies 130% in its direction with a slight rotate', () => {
    expect(stackDismissTransform('left')).toBe('translateX(-130%) rotate(-6deg)');
    expect(stackDismissTransform('right')).toBe('translateX(130%) rotate(6deg)');
    expect(stackDismissTransform('up')).toBe('translateY(-130%) rotate(-6deg)');
    expect(stackDismissTransform('down')).toBe('translateY(130%) rotate(6deg)');
  });

  it('stackPanelsHtml renders the whole pile with levels and z-index', () => {
    const screen = stackScreen(STACK_DECK);
    const html = stackPanelsHtml(screen, 1);
    // Panel 0 dismissed: hidden + aria-hidden, never the hidden
    // attribute (it must be able to fly back in).
    expect(html).toContain('data-stack-level="-1"');
    expect(html).toContain('wd-panel--stack-dismissed');
    expect(html).toContain('visibility: hidden; z-index: 0;');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain(' hidden ');
    // Panel 1 front (z-index 3), panel 2 behind (z-index 2).
    expect(html).toContain('data-stack-level="0" style="--wd-stack-level: 0; z-index: 3;"');
    expect(html).toContain('data-stack-level="1" style="--wd-stack-level: 1; z-index: 2;"');
  });

  it('stackPanelsHtml marks the front card wd-panel--current', () => {
    const screen = stackScreen(STACK_DECK);
    // Step 0: panel 0 front; step 1: panel 1 front; step 2: panel 2 front.
    for (const [step, front] of [
      [0, 0],
      [1, 1],
      [2, 2],
    ] as const) {
      const html = stackPanelsHtml(screen, step);
      expect(html).toMatch(new RegExp(`<div class="[^"]*wd-panel--current[^"]*" data-panel="${front}"`));
      expect(html.match(/wd-panel--current/g)).toHaveLength(1);
    }
  });

  it('animateStackStep returns null without WAAPI', () => {
    const screen = stackScreen(STACK_DECK);
    const host = document.createElement('div');
    host.innerHTML = stackPanelsHtml(screen, 0);
    // jsdom has no Element.animate: nothing to animate with.
    expect(animateStackStep(host, screen, 0, 1, true)).toBeNull();
  });

  it('stackLevelFor floors dismissed cards at -1 in all mode', () => {
    const screen = stackScreen(`<!-- reveal: all; effect: stack -->\n\n# Pile\n\n* One\n* Two\n* Three\n`);
    expect([0, 1, 2].map((i) => stackLevelFor(screen, 2, i))).toEqual([-1, -1, 0]);
    expect(stackLevelFor(screen, 5, 0)).toBe(-1);
  });

  // Panels 0,1 single; 2,3 a reveal:all column unit; 4,5,6 single.
  // Units/steps: 0:[0] 1:[1] 2:[2,3] 3:[4] 4:[5] 5:[6].
  const UNIT_STACK_DECK = [
    '<!-- reveal: step; effect: stack; direction: left -->',
    '',
    '# Pile',
    '',
    '* Before one',
    '* Before two',
    '',
    '::::',
    '<!-- reveal: all -->',
    '* Unit top',
    '',
    '**',
    '',
    '* Unit bottom',
    ':::',
    '* Right',
    '::::',
    '',
    '* After',
    '* Last',
  ].join('\n');

  function stubAnimate(): number[] {
    const animated: number[] = [];
    window.Element.prototype.animate = function (this: HTMLElement) {
      animated.push(Number(this.dataset.panel));
      return { finished: Promise.resolve(), cancel: () => undefined } as unknown as Animation;
    };
    return animated;
  }

  it('animateStackStep still animates single-panel steps around a reveal:all unit', () => {
    const screen = stackScreen(UNIT_STACK_DECK);
    const animated = stubAnimate();
    const host = document.createElement('div');

    // Forward before the unit: dismiss 0, promote 1, shift 2.
    host.innerHTML = stackPanelsHtml(screen, 0);
    expect(animateStackStep(host, screen, 0, 1, true)).not.toBeNull();
    expect(animated).toEqual([0, 1, 2]);

    // Forward after the unit: front card is 4 (not sequence[3]=3);
    // dismiss 4, promote 5, shift 6.
    animated.length = 0;
    host.innerHTML = stackPanelsHtml(screen, 3);
    expect(animateStackStep(host, screen, 3, 4, true)).not.toBeNull();
    expect(animated).toEqual([4, 5, 6]);

    // Backward after the unit: re-deal 4, demote 5, shift 6.
    animated.length = 0;
    host.innerHTML = stackPanelsHtml(screen, 4);
    expect(animateStackStep(host, screen, 4, 3, false)).not.toBeNull();
    expect(animated).toEqual([4, 5, 6]);
  });

  it('animateStackStep returns null only for steps arriving/leaving a multi-panel unit', () => {
    const screen = stackScreen(UNIT_STACK_DECK);
    stubAnimate();
    const host = document.createElement('div');
    host.innerHTML = stackPanelsHtml(screen, 1);
    expect(animateStackStep(host, screen, 1, 2, true)).toBeNull();
    host.innerHTML = stackPanelsHtml(screen, 2);
    expect(animateStackStep(host, screen, 2, 1, false)).toBeNull();
  });
});

describe('stack pile through the element', () => {
  it('renders a stack screen as a pile, all panels in the DOM', () => {
    const el = createDeck(STACK_DECK);
    const container = panelsContainer(el);
    expect(container.classList.contains('wd-panels--stack')).toBe(true);
    expect(container.dataset.stackDirection).toBe('left');
    expect(pile(el)).toHaveLength(3);
    expect(levels(el)).toEqual([0, 1, 2]);
    expect(progressText(el)).toBe('1 / 1');
  });

  it('steps forward dismiss the front card, synchronously without WAAPI', () => {
    const el = createDeck(STACK_DECK);
    el.next();
    expect(levels(el)).toEqual([-1, 0, 1]);
    const dismissed = pile(el)[0] as HTMLElement;
    expect(dismissed.classList.contains('wd-panel--stack-dismissed')).toBe(true);
    expect(dismissed.style.visibility).toBe('hidden');
    expect(dismissed.getAttribute('aria-hidden')).toBe('true');
    expect(progressText(el)).toBe('1 / 1');
    el.next();
    expect(levels(el)).toEqual([-1, -1, 0]);
    expect(progressText(el)).toBe('1 / 1');
  });

  it('the front card is wd-panel--current, and only it (issue #297)', () => {
    const el = createDeck(STACK_DECK);
    const current = (): number[] =>
      pile(el).map((p, i) => (p.classList.contains('wd-panel--current') ? i : -1)).filter((i) => i >= 0);
    expect(current()).toEqual([0]);
    el.next();
    expect(current()).toEqual([1]);
    el.next();
    expect(current()).toEqual([2]);
    el.prev();
    expect(current()).toEqual([1]);
    el.goToEnd();
    expect(current()).toEqual([2]);
  });

  it('steps back re-deal the dismissed card', () => {
    const el = createDeck(STACK_DECK);
    el.next();
    el.next();
    el.prev();
    expect(levels(el)).toEqual([-1, 0, 1]);
    el.prev();
    expect(levels(el)).toEqual([0, 1, 2]);
    expect(progressText(el)).toBe('1 / 1');
  });

  it('a jump renders the pile at the step with no animation', () => {
    const el = createDeck(STACK_DECK);
    // A jump to the last step of the screen: no reveal animation,
    // the pile simply is at step 2.
    el.goToEnd();
    expect(el.state.stepIndex).toBe(2);
    expect(levels(el)).toEqual([-1, -1, 0]);
  });

  it('a deep link renders the pile at the step with no animation', () => {
    window.location.hash = '#/1/3';
    const el = createDeck(STACK_DECK);
    expect(el.state.screenIndex).toBe(0);
    expect(el.state.stepIndex).toBe(2);
    expect(levels(el)).toEqual([-1, -1, 0]);
    expect(panelsContainer(el).classList.contains('wd-panels--stack')).toBe(true);
  });

  it('each direction variant lands on the container', () => {
    for (const direction of ['right', 'up', 'down'] as const) {
      document.body.innerHTML = '';
      const el = createDeck(`<!-- reveal: step; effect: stack; direction: ${direction} -->\n\n# Pile\n\n* One\n* Two\n`);
      expect(panelsContainer(el).dataset.stackDirection).toBe(direction);
    }
  });

  it('a non-stack screen has no pile class or direction', () => {
    const el = createDeck(`<!-- reveal: step; effect: fade-in -->\n\n# Plain\n\n* One\n* Two\n`);
    expect(panelsContainer(el).classList.contains('wd-panels--stack')).toBe(false);
    expect(panelsContainer(el).dataset.stackDirection).toBeUndefined();
  });

  it('renders no animation under prefers-reduced-motion, even with WAAPI', () => {
    const calls: unknown[] = [];
    Object.defineProperty(window.Element.prototype, 'animate', {
      value: vi.fn(function (this: HTMLElement) {
        calls.push(this);
        return { finished: Promise.resolve(), cancel: vi.fn() };
      }),
      configurable: true,
      writable: true,
    });
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(prefers-reduced-motion: reduce)',
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }) as MediaQueryList,
    );
    const el = createDeck(STACK_DECK);
    el.next();
    // No choreography started; the pile jumped to the new state.
    expect(calls).toHaveLength(0);
    expect(levels(el)).toEqual([-1, 0, 1]);
  });

  it('the demo screen is the stack pile, dismissing left', () => {
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(2);
    expect(el.state.screenIndex).toBe(2);
    expect(panelsContainer(el).classList.contains('wd-panels--stack')).toBe(true);
    expect(panelsContainer(el).dataset.stackDirection).toBe('left');
    expect(pile(el)).toHaveLength(3);
    expect(progressText(el)).toBe('3 / 27');
    el.next();
    expect(levels(el)).toEqual([-1, 0, 1]);
    expect(progressText(el)).toBe('3 / 27');
  });
});

describe('stack pile fit through the element (issue #146)', () => {
  function varOf(el: WalkdownDeckElement, name: string): string {
    return (el.shadowRoot?.querySelector('.wd-deck') as HTMLElement).style.getPropertyValue(name).trim();
  }

  it('the demo stack screen fits at the pile size, not the grid size', () => {
    // 390x844 (Samir's iPhone): the pile fit is 45.8px — the
    // grid fit for the same three panels is 27.3px. At
    // 1440x900 the pile fit is 75.3px — it used to reach the
    // 80px ceiling, but the blank lines pull it just below
    // it now; the grid fit is 50.3px. The fitted size is the
    // proof the renderer routes a stack screen through the
    // pile fit (isStack).
    // (Recomputed against the #148 estimator: 51.5 / 29.2 /
    // 55.9 were the pre-#143 chars-per-line values; 49 was
    // the pre-#341 value — this screen's three panels each
    // carry one hard break, and the pile fit now counts one
    // blank line for the most breaks on any panel, §7.2.)
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(2);
    el.setContainerSize(390, 844);
    expect(varOf(el, '--wd-font-body')).toBe('45.8px');
    expect(varOf(el, '--wd-cols')).toBe('1');
    el.setContainerSize(1440, 900);
    expect(varOf(el, '--wd-font-body')).toBe('75.3px');
    expect(varOf(el, '--wd-cols')).toBe('1');
  });

  it('a grid screen next to it still fits as a grid', () => {
    // Screen 1 ("What it is") has the same three-panel shape
    // but a grid effect: its fit is the grid fit, smaller than
    // the pile fit for the same panel count at the same size.
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(1);
    el.setContainerSize(390, 844);
    const gridBody = parseFloat(varOf(el, '--wd-font-body'));
    el.jumpTo(2);
    const pileBody = parseFloat(varOf(el, '--wd-font-body'));
    expect(pileBody).toBeGreaterThan(gridBody);
    expect(pileBody).toBeCloseTo(45.8, 1);
  });

  it('the fitted size is fixed across steps: dismissing a card never changes the type', () => {
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(2);
    el.setContainerSize(390, 844);
    expect(varOf(el, '--wd-font-body')).toBe('45.8px');
    el.next();
    expect(varOf(el, '--wd-font-body')).toBe('45.8px');
    el.next();
    expect(varOf(el, '--wd-font-body')).toBe('45.8px');
  });
});

describe('stack WAAPI choreography (stubbed)', () => {
  interface Call {
    el: HTMLElement;
    keyframes: Keyframe[];
    options: KeyframeAnimationOptions;
  }

  function stubWaapi(): Call[] {
    const calls: Call[] = [];
    Object.defineProperty(window.Element.prototype, 'animate', {
      value: vi.fn(function (this: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
        calls.push({ el: this, keyframes, options });
        return { finished: Promise.resolve(), cancel: vi.fn() };
      }),
      configurable: true,
      writable: true,
    });
    return calls;
  }

  /** Flushes the microtasks the choreography's finish promise needs. */
  async function flush(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  it('dismisses the front card, promotes the next, shifts the one behind', async () => {
    const calls = stubWaapi();
    const el = createDeck(STACK_DECK);
    el.next();
    // The swap is deferred until the choreography finishes: the
    // pile still shows step 0 right after the step.
    expect(levels(el)).toEqual([0, 1, 2]);
    expect(progressText(el)).toBe('1 / 1');
    expect(calls).toHaveLength(3);
    const [dismiss, promote, shift] = calls as [Call, Call, Call];
    expect(dismiss.el.dataset.panel).toBe('0');
    expect(dismiss.keyframes[0]?.transform).toBe('translateY(0px) scale(1)');
    expect(dismiss.keyframes[1]?.transform).toBe('translateX(-130%) rotate(-6deg)');
    expect(dismiss.keyframes[1]?.opacity).toBe('0');
    expect(dismiss.options.easing).toBe('ease-in');
    // Issue #147: the step runs at twice the reveal
    // duration's speed — STACK_DECK has the 300ms default
    // duration, so the dismiss runs at 150ms.
    expect(dismiss.options.duration).toBe(150);
    expect(promote.el.dataset.panel).toBe('1');
    expect(promote.keyframes[0]?.transform).toBe('translateY(-10px) scale(0.97)');
    expect(promote.keyframes[1]?.transform).toBe('translateY(0px) scale(1)');
    expect(promote.options.easing).toBe('ease-out');
    expect(shift.el.dataset.panel).toBe('2');
    expect(shift.keyframes[0]?.transform).toBe('translateY(-20px) scale(0.94)');
    expect(shift.keyframes[1]?.transform).toBe('translateY(-10px) scale(0.97)');
    expect(shift.options.easing).toBe('ease-in-out');
    await flush();
    expect(levels(el)).toEqual([-1, 0, 1]);
  });

  it('the last step dismisses with no card left to shift', async () => {
    const calls = stubWaapi();
    const el = createDeck(STACK_DECK);
    el.next();
    await flush();
    calls.length = 0;
    el.next();
    expect(calls).toHaveLength(2);
    expect(calls[0]?.el.dataset.panel).toBe('1');
    expect(calls[1]?.el.dataset.panel).toBe('2');
    await flush();
    expect(levels(el)).toEqual([-1, -1, 0]);
  });

  it('going back re-deals the dismissed card from the same direction', async () => {
    const calls = stubWaapi();
    const el = createDeck(STACK_DECK);
    el.next();
    await flush();
    el.next();
    await flush();
    calls.length = 0;
    el.prev();
    expect(calls).toHaveLength(2);
    const [redeal, demote] = calls as [Call, Call];
    expect(redeal.el.dataset.panel).toBe('1');
    expect(redeal.keyframes[0]?.transform).toBe('translateX(-130%) rotate(-6deg)');
    expect(redeal.keyframes[0]?.opacity).toBe('0');
    expect(redeal.keyframes[1]?.transform).toBe('translateY(0px) scale(1)');
    expect(redeal.options.easing).toBe('ease-out');
    expect(demote.el.dataset.panel).toBe('2');
    expect(demote.keyframes[0]?.transform).toBe('translateY(0px) scale(1)');
    expect(demote.keyframes[1]?.transform).toBe('translateY(-10px) scale(0.97)');
    await flush();
    expect(levels(el)).toEqual([-1, 0, 1]);
  });

  it('dismisses upward when the direction is up', async () => {
    const calls = stubWaapi();
    const el = createDeck(`<!-- reveal: step; effect: stack; direction: up -->\n\n# Pile\n\n* One\n* Two\n`);
    el.next();
    expect(calls).toHaveLength(2);
    expect(calls[0]?.keyframes[1]?.transform).toBe('translateY(-130%) rotate(-6deg)');
    await flush();
    expect(levels(el)).toEqual([-1, 0]);
  });

  it('the whole step shares the halved duration: dismiss, promote, and shift (issue #147)', async () => {
    // The dismiss and the promote are one coordinated handoff
    // — the next card arrives as the front card leaves — so
    // halving only the dismiss would leave the pile empty
    // mid-step. All three animations run at 150ms (half the
    // 300ms default duration).
    const calls = stubWaapi();
    const el = createDeck(STACK_DECK);
    el.next();
    expect(calls).toHaveLength(3);
    for (const call of calls) expect(call.options.duration).toBe(150);
    await flush();
    expect(levels(el)).toEqual([-1, 0, 1]);
  });

  it('the demo stack screen dismisses at 250ms: half its 500ms deck default (issue #147)', async () => {
    // Before / after, measured as the duration handed to
    // WAAPI: the demo deck's frontmatter default is 500ms, so
    // the fly-out was 500ms and is now 250ms.
    const calls = stubWaapi();
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(2);
    el.next();
    expect(calls).toHaveLength(3);
    for (const call of calls) expect(call.options.duration).toBe(250);
    await flush();
    expect(levels(el)).toEqual([-1, 0, 1]);
  });

  it('going back re-deals at the same halved duration (issue #147)', async () => {
    const calls = stubWaapi();
    const el = createDeck(STACK_DECK);
    el.next();
    await flush();
    calls.length = 0;
    el.prev();
    // Back from step 1 to step 0 the third card shifts too
    // (re-deal + demote + shift), like the forward step's
    // three animations — all at the halved 150ms.
    expect(calls).toHaveLength(3);
    for (const call of calls) expect(call.options.duration).toBe(150);
    await flush();
    expect(levels(el)).toEqual([0, 1, 2]);
  });

  it('a zero duration still means no animation, synchronously (issue #147)', () => {
    // Halving preserves zero: duration 0 / 2 is still 0, so
    // the step jumps with no choreography at all.
    const calls = stubWaapi();
    const el = createDeck(`<!-- reveal: step; effect: stack; duration: 0ms -->\n\n# Pile\n\n* One\n* Two\n`);
    el.next();
    expect(calls).toHaveLength(0);
    expect(levels(el)).toEqual([-1, 0]);
  });
});

describe('stack pile stylesheet', () => {
  it('carries the pile rules, the dismiss directions, and the measuring rule', () => {
    expect(DEFAULT_CSS).toContain('.wd-panels--stack');
    expect(DEFAULT_CSS).toContain('.wd-panel--stack-dismissed');
    expect(DEFAULT_CSS).toContain('--wd-stack-offset: 10px');
    expect(DEFAULT_CSS).toContain('--wd-stack-scale-step: 0.03');
    expect(DEFAULT_CSS).toContain('--wd-stack-shade-step: 0.07');
    expect(DEFAULT_CSS).toContain('--wd-stack-visible-behind: 2');
    expect(DEFAULT_CSS).toContain('.wd-panels--stack[data-stack-direction="left"]');
    expect(DEFAULT_CSS).toContain('.wd-panels--stack[data-stack-direction="up"]');
    expect(DEFAULT_CSS).toContain('--wd-stack-dismiss-x: -130%');
    // The measurement pass must not count dismissed cards.
    expect(DEFAULT_CSS).toContain('.wd-screen--measuring .wd-panel--stack-dismissed { display: none; }');
  });
});
