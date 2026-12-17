import { describe, expect, it } from 'vitest';
import { parseDeck } from '../src/parser.js';
import { scanBlocks } from '../src/scan.js';
import { flatScreens, totalSteps } from '../src/model.js';

/**
 * Delimiter impl 2/6 (issue #378, epic #371): core model +
 * parser for authored layout regions — `:::: ratio` opens,
 * `:::` separates columns (between only, first implicit),
 * `::::` closes (spec §1.1, §2.9, §3.3; decisions D4–D6,
 * D9–D10). Renderer columns/stacking/RTL is #379, reveal
 * stepping #380, static render #381 — not here.
 */

const screenOf = (md: string) => {
  const screens = flatScreens(parseDeck(md));
  expect(screens).toHaveLength(1);
  return screens[0]!;
};
const texts = (md: string) => screenOf(md).panels.map((p) => p.text);
const columnTexts = (md: string) =>
  screenOf(md).layout?.map((r) => r.columns.map((c) => c.panels.map((p) => p.text)));

describe('scanBlocks — layout symbols', () => {
  it('classifies the fence (with ratio) and the column separator, with indent', () => {
    expect(scanBlocks([':::: 2:1'])[0]).toMatchObject({ type: 'layout-fence', indent: 0, ratio: '2:1' });
    expect(scanBlocks(['::::'])[0]).toMatchObject({ type: 'layout-fence', indent: 0 });
    expect(scanBlocks(['::::  '])[0]?.type).toBe('layout-fence');
    expect(scanBlocks(['  :::: 2:1'])[0]).toMatchObject({ type: 'layout-fence', indent: 2 });
    expect(scanBlocks([':::'])[0]).toMatchObject({ type: 'column-separator', indent: 0 });
    expect(scanBlocks([':::  '])[0]?.type).toBe('column-separator');
    expect(scanBlocks(['  :::'])[0]).toMatchObject({ type: 'column-separator', indent: 2 });
  });

  it('near-miss spellings stay text', () => {
    for (const line of [':::::', '::::: 2:1', '::::2:1', '::', '::: text', ':: :', ': : :']) {
      expect(scanBlocks([line])[0]?.type, line).toBe('text');
    }
  });

  it('a text run ends at a layout line', () => {
    expect(scanBlocks(['words', '::::', 'more']).map((b) => b.type)).toEqual([
      'text',
      'layout-fence',
      'text',
    ]);
    expect(scanBlocks(['words', ':::', 'more']).map((b) => b.type)).toEqual([
      'text',
      'column-separator',
      'text',
    ]);
  });
});

describe('layout regions — model (§1.1, §2.9)', () => {
  it('groups column panels; flat panels stay document order, same objects', () => {
    const screen = screenOf(':::: 2:1\n* Left\n:::\n* Right top\n**\n* Right bottom\n::::\n');
    expect(screen.panels.map((p) => p.text)).toEqual(['Left', 'Right top', 'Right bottom']);
    expect(screen.layout).toHaveLength(1);
    expect(screen.layout?.[0]?.shares).toEqual([2, 1]);
    expect(columnTexts(':::: 2:1\n* Left\n:::\n* Right top\n**\n* Right bottom\n::::\n')).toEqual([
      [['Left'], ['Right top', 'Right bottom']],
    ]);
    // The layout groups the SAME Panel objects as the flat list.
    expect(screen.layout?.[0]?.columns[0]?.panels[0]).toBe(screen.panels[0]);
    expect(screen.layout?.[0]?.columns[1]?.panels[1]).toBe(screen.panels[2]);
  });

  it('the spec §2.9 example parses as written', () => {
    const md = [
      '<!-- reveal: step -->',
      '',
      '# The offer',
      '',
      ':::: 2:1',
      '## Everything in one file',
      '',
      'Write Markdown. Walkdown lays it out.',
      '',
      ':::',
      '**Proof** — 27 screens, one file.',
      '',
      '**',
      '',
      '**Price** — free and open source.',
      '::::',
    ].join('\n');
    const screen = screenOf(md);
    expect(screen.title).toBe('The offer');
    expect(screen.layout?.[0]?.shares).toEqual([2, 1]);
    expect(screen.layout?.[0]?.columns.map((c) => c.panels.length)).toEqual([1, 2]);
    expect(screen.panels).toHaveLength(3);
  });

  it('full-width panels before and after a region stay outside it (D10)', () => {
    const md = '* Above\n\n::::\n* A\n:::\n* B\n::::\n\n* Below\n';
    expect(texts(md)).toEqual(['Above', 'A', 'B', 'Below']);
    expect(columnTexts(md)).toEqual([[['A'], ['B']]]);
  });

  it('multiple regions per screen, in document order', () => {
    const md =
      ':::: 3:1\n* A\n:::\n* B\n::::\n\n* Middle\n\n:::: 1:2\n* C\n:::\n* D\n::::\n';
    const screen = screenOf(md);
    expect(screen.panels.map((p) => p.text)).toEqual(['A', 'B', 'Middle', 'C', 'D']);
    expect(screen.layout?.map((r) => r.shares)).toEqual([
      [3, 1],
      [1, 2],
    ]);
  });

  it('a screen with no region has no layout key — existing decks identical', () => {
    const screen = screenOf('* A\n* B\n');
    expect('layout' in screen).toBe(false);
    expect(screen.panels.map((p) => p.text)).toEqual(['A', 'B']);
  });

  it('authored columns are modelled despite a columns: 1 cap (D9)', () => {
    const md = '<!-- reveal: step; columns: 1 -->\n\n:::: 1:1:1\n* A\n:::\n* B\n:::\n* C\n::::\n';
    const screen = screenOf(md);
    expect(screen.maxColumns).toBe(1);
    expect(screen.layout?.[0]?.columns).toHaveLength(3);
  });

  it('plain lists, multi-block panels, and tables work inside columns', () => {
    const md = [
      '::::',
      '- one',
      '- two',
      ':::',
      'Opening paragraph.',
      '',
      'Second paragraph.',
      '**',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '::::',
    ].join('\n');
    const screen = screenOf(md);
    expect(screen.panels).toHaveLength(3);
    expect(screen.panels[0]?.plainList).toBe(true);
    expect(screen.panels[1]?.blocks.map((b) => b.type)).toEqual(['paragraph', 'paragraph']);
    expect(screen.panels[2]?.kind).toBe('table');
    expect(screen.layout?.[0]?.columns.map((c) => c.panels.length)).toEqual([1, 2]);
  });

  it('panel-class: lands on column cards, not on plain lists in columns', () => {
    const md = '<!-- reveal: step; panel-class: card -->\n\n::::\n* A\n:::\n- plain\n::::\n';
    const screen = screenOf(md);
    expect(screen.panels[0]?.classNames).toEqual(['card']);
    expect(screen.panels[1]?.classNames).toEqual([]);
  });
});

describe('share ratios (§2.9, D5)', () => {
  const sharesOf = (fence: string, columns: number) => {
    const body = Array.from({ length: columns }, (_v, i) => `* C${i}`).join('\n:::\n');
    return screenOf(`${fence}\n${body}\n::::\n`).layout?.[0]?.shares;
  };

  it('absent ratio = equal shares; authored shares kept relative', () => {
    expect(sharesOf('::::', 3)).toEqual([1, 1, 1]);
    expect(sharesOf(':::: 2:1', 2)).toEqual([2, 1]);
    expect(sharesOf(':::: 4:2', 2)).toEqual([4, 2]);
    expect(sharesOf(':::: 66:33', 2)).toEqual([66, 33]);
    expect(sharesOf(':::: 1.5:1', 2)).toEqual([1.5, 1]);
    expect(sharesOf(':::: 2 : 1', 2)).toEqual([2, 1]);
  });

  it('share-count mismatch normalised: missing = 1, extra ignored (§3.3)', () => {
    expect(sharesOf(':::: 3', 3)).toEqual([3, 1, 1]);
    expect(sharesOf(':::: 5:4:3:2', 2)).toEqual([5, 4]);
  });

  it('invalid components count as 1, never an error', () => {
    expect(sharesOf(':::: banana', 2)).toEqual([1, 1]);
    expect(sharesOf(':::: 0:-2', 2)).toEqual([1, 1]);
    expect(sharesOf(':::: 2:', 2)).toEqual([2, 1]);
    expect(sharesOf(':::: :3', 2)).toEqual([1, 3]);
    expect(sharesOf(':::: 2:1:0', 3)).toEqual([2, 1, 1]);
    expect(sharesOf(':::: 999999999:1', 2)).toEqual([999999999, 1]);
    expect(sharesOf(':::: 2:1%', 2)).toEqual([2, 1]);
  });
});

describe('column-top marker (§4.1, D6/D7)', () => {
  it('reveal: all at the top of a column attaches to the column', () => {
    const md =
      '::::\n<!-- reveal: all; effect: zoom-in; duration: 500ms -->\n* A\n* B\n:::\n* C\n::::\n';
    const screen = screenOf(md);
    const [first, second] = screen.layout?.[0]?.columns ?? [];
    expect(first?.revealAll).toBe(true);
    expect(first?.effect).toBe('zoom-in');
    expect(first?.durationMs).toBe(500);
    expect(first?.panels.map((p) => p.text)).toEqual(['A', 'B']);
    expect(second?.revealAll).toBeUndefined();
    // The marker is consumed by the column, not left as panel content.
    expect(screen.panels.map((p) => p.text)).toEqual(['A', 'B', 'C']);
  });

  it('a marker after blank lines at the column top still counts', () => {
    const md = '::::\n* A\n:::\n\n<!-- reveal: all -->\n\n* B\n* C\n::::\n';
    expect(screenOf(md).layout?.[0]?.columns[1]?.revealAll).toBe(true);
  });

  it('reveal: step at a column top is panel-by-panel, effect still attaches', () => {
    const md = '::::\n<!-- reveal: step; effect: slide-in -->\n* A\n:::\n* B\n::::\n';
    const column = screenOf(md).layout?.[0]?.columns[0];
    expect(column?.revealAll).toBeUndefined();
    expect(column?.effect).toBe('slide-in');
  });

  it('stack in a column marker is ignored like a panel marker (§4.2)', () => {
    const md = '::::\n<!-- reveal: all; effect: stack -->\n* A\n:::\n* B\n::::\n';
    const column = screenOf(md).layout?.[0]?.columns[0];
    expect(column?.revealAll).toBe(true);
    expect(column?.effect).toBeUndefined();
  });

  it('a reveal marker mid-column keeps its per-panel meaning', () => {
    const md = '::::\n* A\n\n<!-- reveal: step; effect: zoom-in -->\n\n* B\n:::\n* C\n::::\n';
    const screen = screenOf(md);
    expect(screen.layout?.[0]?.columns[0]?.revealAll).toBeUndefined();
    expect(screen.panels[1]?.effect).toBe('zoom-in');
  });

  it('a malformed column marker degrades, content survives (§3.3)', () => {
    const md = '::::\n<!-- reveal: sideways -->\n* A\n:::\n* B\n::::\n';
    const screen = screenOf(md);
    expect(screen.panels.map((p) => p.text)).toEqual(['A', 'B']);
    expect(screen.layout?.[0]?.columns[0]?.revealAll).toBeUndefined();
  });
});

describe('error recovery (§3.3)', () => {
  it('an unclosed region closes at the next screen separator', () => {
    const screens = flatScreens(parseDeck(':::: 3:1\n* A\n:::\n* B\n***\n* Next\n'));
    expect(screens).toHaveLength(2);
    expect(screens[0]?.layout?.[0]?.shares).toEqual([3, 1]);
    expect(screens[1]?.panels.map((p) => p.text)).toEqual(['Next']);
    expect(screens[1]?.layout).toBeUndefined();
  });

  it('an unclosed region closes at a Section rule and at EOF', () => {
    const screens = flatScreens(parseDeck('::::\n* A\n:::\n* B\n**** Next\n* C\n'));
    expect(screens[0]?.layout?.[0]?.columns).toHaveLength(2);
    expect(screens[1]?.panels.map((p) => p.text)).toEqual(['C']);
    expect(screenOf('::::\n* A\n:::\n* B\n').layout?.[0]?.columns).toHaveLength(2);
  });

  it('a stray ::: outside a region is literal text', () => {
    const screen = screenOf('Hello\n\n:::\n\nWorld\n');
    expect(screen.layout).toBeUndefined();
    expect(screen.panels.map((p) => p.text)).toEqual(['Hello', ':::', 'World']);
    expect(screen.panels[1]?.blocks[0]?.html).toContain(':::');
  });

  it('empty columns and regions drop; the share drops with its column', () => {
    // Separator before the first column content: first column empty.
    const screen = screenOf(':::: 3:1\n:::\n* B\n::::\n');
    expect(screen.layout?.[0]?.columns).toHaveLength(1);
    expect(screen.layout?.[0]?.shares).toEqual([1]);
    // Consecutive separators: middle column empty.
    const mid = screenOf(':::: 3:2:1\n* A\n:::\n:::\n* C\n::::\n');
    expect(mid.layout?.[0]?.shares).toEqual([3, 1]);
    expect(columnTexts(':::: 3:2:1\n* A\n:::\n:::\n* C\n::::\n')).toEqual([[['A'], ['C']]]);
    // Trailing separator: last column empty.
    expect(screenOf('::::\n* A\n:::\n::::\n').layout?.[0]?.columns).toHaveLength(1);
    // Empty region: dropped, surrounding panels untouched.
    const empty = screenOf('* A\n\n::::\n::::\n\n* B\n');
    expect(empty.layout).toBeUndefined();
    expect(empty.panels.map((p) => p.text)).toEqual(['A', 'B']);
    // A screen of only an empty region is dropped entirely (§1.1).
    expect(flatScreens(parseDeck('::::\n::::\n'))).toHaveLength(0);
  });

  it('one level only (D4): a :::: inside a region closes it, never nests', () => {
    const md = '::::\n* A\n::::\n* B\n::::\n* C\n::::\n';
    const screen = screenOf(md);
    expect(screen.panels.map((p) => p.text)).toEqual(['A', 'B', 'C']);
    expect(columnTexts(md)).toEqual([[['A']], [['C']]]);
  });

  it('a single-column region is kept as authored', () => {
    const screen = screenOf(':::: 2\n* A\n* B\n::::\n');
    expect(screen.layout?.[0]?.shares).toEqual([2]);
    expect(screen.layout?.[0]?.columns).toHaveLength(1);
  });

  it('region at the very start and end of a screen', () => {
    expect(columnTexts('::::\n* A\n:::\n* B\n::::')).toEqual([[['A'], ['B']]]);
    const md = '# Title\n\n::::\n* A\n:::\n* B\n::::\n';
    expect(screenOf(md).title).toBe('Title');
    expect(columnTexts(md)).toEqual([[['A'], ['B']]]);
  });
});

describe('literalness — symbols inside other constructs (§2.9)', () => {
  it('inside fenced code, fences and separators are literal', () => {
    const screen = screenOf('```\n:::: 2:1\n:::\n::::\n```\n');
    expect(screen.layout).toBeUndefined();
    expect(screen.panels).toHaveLength(1);
    expect(screen.panels[0]?.kind).toBe('code');
    expect(screen.panels[0]?.blocks[0]?.markdown).toContain(':::: 2:1');
  });

  it('inside a loose fence (fence in a list item) they stay literal', () => {
    const md = '* item\n  ```\n::::\n:::\n  ```\n';
    const screen = screenOf(md);
    expect(screen.layout).toBeUndefined();
    expect(screen.panels.map((p) => p.text).join(' ')).toContain('::::');
  });

  it('inside a blockquote they are quoted text', () => {
    const screen = screenOf('> ::::\n> :::\n> quoted\n');
    expect(screen.layout).toBeUndefined();
    expect(screen.panels[0]?.kind).toBe('quote');
    expect(screen.panels[0]?.blocks[0]?.html).toContain('::::');
  });

  it('indented forms are content, not structure', () => {
    const screen = screenOf('* A\n\n  ::::\n\n  :::\n');
    expect(screen.layout).toBeUndefined();
    expect(screen.panels.map((p) => p.text).join(' ')).toContain('::::');
  });

  it('a fence line inside a list item does not open a region', () => {
    const md = '* item\n  ::::\n  :::\n* next\n';
    const screen = screenOf(md);
    expect(screen.layout).toBeUndefined();
    expect(screen.panels).toHaveLength(2);
  });

  it('colons in a table cell are cell text', () => {
    const md = '| A | B |\n| --- | --- |\n| :::: | ::: |\n';
    const screen = screenOf(md);
    expect(screen.layout).toBeUndefined();
    expect(screen.panels[0]?.kind).toBe('table');
    expect(screen.panels[0]?.blocks[0]?.html).toContain('::::');
  });

  it('five colons and ::: with text are literal paragraphs', () => {
    const screen = screenOf(':::::\n\n::: text\n');
    expect(screen.layout).toBeUndefined();
    expect(screen.panels.map((p) => p.text)).toEqual([':::::', '::: text']);
  });
});

describe('steps and identity stay flat (§1.3, §12.8)', () => {
  it('step count is per flat panel until #380', () => {
    const deck = parseDeck('<!-- reveal: step -->\n\n::::\n* A\n* B\n:::\n* C\n::::\n');
    expect(totalSteps(deck)).toBe(3);
  });
});
