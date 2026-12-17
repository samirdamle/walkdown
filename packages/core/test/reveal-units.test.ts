import { describe, expect, it } from 'vitest';
import { parseDeck } from '../src/parser.js';
import {
  clampState,
  endState,
  flatScreens,
  hashFor,
  jumpToScreen,
  nextState,
  prevState,
  revealUnits,
  stateFromHash,
  stepsForScreen,
  totalSteps,
  visiblePanelIndexes,
} from '../src/model.js';

/**
 * Delimiter impl 4/6 (issue #380, epic #371): reveal/step
 * semantics for layout regions — panel-by-panel in document
 * order by default, a `reveal: all` column as one unit/step,
 * sequence interaction, backward/jump/deep-link landings.
 */

const screenOf = (md: string) => {
  const screen = flatScreens(parseDeck(md))[0];
  if (!screen) throw new Error('no screen');
  return screen;
};
const texts = (md: string, step: number) =>
  visiblePanelIndexes(screenOf(md), step).map((i) => screenOf(md).panels[i]?.text);

// Full-width, region (left 2 rows, right 2 rows), full-width.
const REGION = [
  '<!-- reveal: step -->',
  '',
  '* Above',
  '',
  ':::: 2:1',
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
].join('\n');

const UNIT = REGION.replace(':::: 2:1\n* Left top', ':::: 2:1\n<!-- reveal: all -->\n* Left top');

describe('panel-by-panel default (§2.9, D6)', () => {
  it('steps reveal document order, column-major within the region', () => {
    const screen = screenOf(REGION);
    expect(stepsForScreen(screen)).toBe(6);
    expect(texts(REGION, 0)).toEqual(['Above']);
    expect(texts(REGION, 1)).toEqual(['Above', 'Left top']);
    expect(texts(REGION, 2)).toEqual(['Above', 'Left top', 'Left bottom']);
    expect(texts(REGION, 3)).toEqual(['Above', 'Left top', 'Left bottom', 'Right top']);
    expect(texts(REGION, 5)).toEqual([
      'Above',
      'Left top',
      'Left bottom',
      'Right top',
      'Right bottom',
      'Below',
    ]);
  });

  it('every panel is its own unit without a column marker', () => {
    expect(revealUnits(screenOf(REGION)).map((u) => u.panels)).toEqual([
      [0],
      [1],
      [2],
      [3],
      [4],
      [5],
    ]);
  });
});

describe('reveal: all column unit (§1.3, §4.1, D6)', () => {
  it('the whole column arrives in one step; step count drops by rows-1', () => {
    const screen = screenOf(UNIT);
    expect(stepsForScreen(screen)).toBe(5);
    expect(revealUnits(screen).map((u) => u.panels)).toEqual([[0], [1, 2], [3], [4], [5]]);
    expect(texts(UNIT, 1)).toEqual(['Above', 'Left top', 'Left bottom']);
    expect(texts(UNIT, 2)).toEqual(['Above', 'Left top', 'Left bottom', 'Right top']);
  });

  it('two units on one screen each count once', () => {
    const md = UNIT.replace(':::\n* Right top', ':::\n<!-- reveal: all -->\n* Right top');
    expect(stepsForScreen(screenOf(md))).toBe(4);
    expect(texts(md, 2)).toEqual(['Above', 'Left top', 'Left bottom', 'Right top', 'Right bottom']);
  });

  it('a one-panel unit is one step, same as panel-by-panel', () => {
    const md = '<!-- reveal: step -->\n\n::::\n<!-- reveal: all -->\n* Only\n:::\n* Other\n::::\n';
    expect(stepsForScreen(screenOf(md))).toBe(2);
    expect(texts(md, 0)).toEqual(['Only']);
  });

  it('a unit that is the whole screen is a single step', () => {
    const md = '<!-- reveal: step -->\n\n::::\n<!-- reveal: all -->\n* A\n\n**\n\n* B\n::::\n';
    expect(stepsForScreen(screenOf(md))).toBe(1);
    expect(texts(md, 0)).toEqual(['A', 'B']);
  });

  it('mode all stays one step with everything visible, units or not', () => {
    const md = UNIT.replace('reveal: step', 'reveal: all');
    expect(stepsForScreen(screenOf(md))).toBe(1);
    expect(visiblePanelIndexes(screenOf(md), 0)).toHaveLength(6);
  });

  it('column marker effect/duration ride on the unit', () => {
    const md = UNIT.replace(
      '<!-- reveal: all -->',
      '<!-- reveal: all; effect: zoom-in; duration: 500ms -->',
    );
    const unit = revealUnits(screenOf(md))[1];
    expect(unit?.effect).toBe('zoom-in');
    expect(unit?.durationMs).toBe(500);
  });

  it('a panel-by-panel column marker still carries effect/duration per panel', () => {
    const md = REGION.replace(
      ':::: 2:1\n* Left top',
      ':::: 2:1\n<!-- reveal: step; effect: slide-in; duration: 250ms -->\n* Left top',
    );
    const units = revealUnits(screenOf(md));
    expect(units.map((u) => u.panels)).toEqual([[0], [1], [2], [3], [4], [5]]);
    expect(units[1]?.effect).toBe('slide-in');
    expect(units[2]?.durationMs).toBe(250);
    expect(units[3]?.effect).toBeUndefined();
  });
});

describe('sequence interaction (§4.2)', () => {
  it('a unit arrives at its first panel turn, bringing the whole column', () => {
    // Sequence: Below(6), Right bottom(5), Left bottom(3), Above(1), Left top(2), Right top(4).
    // Left unit's first turn is Left bottom at position 3.
    const md = UNIT.replace('reveal: step', 'reveal: step; sequence: 6, 5, 3, 1, 2, 4');
    const screen = screenOf(md);
    expect(stepsForScreen(screen)).toBe(5);
    expect(texts(md, 0)).toEqual(['Below']);
    expect(texts(md, 1)).toEqual(['Below', 'Right bottom']);
    expect(texts(md, 2)).toEqual(['Below', 'Right bottom', 'Left bottom', 'Left top']);
    expect(texts(md, 4)).toHaveLength(6);
  });

  it('sequence can pull a unit first', () => {
    const md = UNIT.replace('reveal: step', 'reveal: step; sequence: 2, 6, 5, 4, 3, 1');
    expect(texts(md, 0)).toEqual(['Left top', 'Left bottom']);
  });
});

describe('walk state with units (§1.4, §5, §6.2)', () => {
  const deck = parseDeck(`${UNIT}\n\n***\n\n* Next screen\n`);

  it('total steps, end state, and hash count units', () => {
    expect(totalSteps(deck)).toBe(5 + 1);
    expect(endState(deck)).toEqual({ screenIndex: 1, stepIndex: 0, zoom: 0 });
    expect(hashFor({ screenIndex: 0, stepIndex: 1, zoom: 0 })).toBe('#/1/2');
  });

  it('next/prev walk units, backward hides the whole column', () => {
    let state = { screenIndex: 0, stepIndex: 0, zoom: 0 };
    state = nextState(deck, state);
    expect(state.stepIndex).toBe(1);
    expect(visiblePanelIndexes(flatScreens(deck)[0]!, state.stepIndex)).toEqual([0, 1, 2]);
    state = prevState(deck, state);
    expect(visiblePanelIndexes(flatScreens(deck)[0]!, state.stepIndex)).toEqual([0]);
  });

  it('prev from the next screen lands on the last unit step, fully revealed', () => {
    const state = prevState(deck, { screenIndex: 1, stepIndex: 0, zoom: 0 });
    expect(state).toEqual({ screenIndex: 0, stepIndex: 4, zoom: 0 });
    expect(visiblePanelIndexes(flatScreens(deck)[0]!, state.stepIndex)).toHaveLength(6);
  });

  it('jumps land on unit steps; deep links clamp to the unit count', () => {
    expect(jumpToScreen(deck, 0, 'backward').stepIndex).toBe(4);
    expect(stateFromHash(deck, '#/1/2').stepIndex).toBe(1);
    expect(stateFromHash(deck, '#/1/99').stepIndex).toBe(4);
    expect(clampState(deck, { screenIndex: 0, stepIndex: 99, zoom: 0 }).stepIndex).toBe(4);
  });
});

describe('no-region decks are identical', () => {
  it('plain stepped screen: one unit per panel, sequence order kept', () => {
    const md = '<!-- reveal: step; sequence: 3, 1, 2 -->\n\n* One\n* Two\n* Three\n';
    expect(revealUnits(screenOf(md)).map((u) => u.panels)).toEqual([[2], [0], [1]]);
    expect(stepsForScreen(screenOf(md))).toBe(3);
    expect(texts(md, 1)).toEqual(['Three', 'One']);
  });

  it('out-of-range and negative steps clamp to the unit list', () => {
    expect(visiblePanelIndexes(screenOf(UNIT), 99)).toHaveLength(6);
    expect(visiblePanelIndexes(screenOf(UNIT), -1)).toEqual([]);
  });
});
