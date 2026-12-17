import { describe, expect, it } from 'vitest';
import { computeLayout, estimateScreenHeight } from '../src/layout.js';
import type { LayoutInput } from '../src/types.js';

/**
 * Delimiter impl 3/6 (issue #379, epic #371): authored
 * columns in the layout engine — stacking triggers (260px
 * minimum on occupied width, portrait ≤1024px), D9 cap
 * exemption, font-fit at resolved panel widths (§2.9,
 * design-policies §4.6). Renderer DOM/CSS is pinned in the
 * renderer tests; reveal stepping is #380.
 */

const twoCol = (over: Partial<LayoutInput> = {}): LayoutInput => ({
  containerWidth: 1440,
  containerHeight: 900,
  panelCount: 2,
  contentLengths: [50, 50],
  authoredRegions: [{ shares: [2, 1], columns: [[0], [1]] }],
  ...over,
});

describe('authored regions — stacking verdict', () => {
  it('holds at desktop width, stacks when the narrow share drops under 260px', () => {
    expect(computeLayout(twoCol()).authoredStacked).toEqual([false]);
    // 2:1 needs ~780px of occupied width for the 1-share
    // column to clear 260px; 900px container holds, 850 stacks.
    expect(computeLayout(twoCol({ containerWidth: 900 })).authoredStacked).toEqual([false]);
    expect(computeLayout(twoCol({ containerWidth: 850 })).authoredStacked).toEqual([true]);
    expect(computeLayout(twoCol({ containerWidth: 390, containerHeight: 844 })).authoredStacked).toEqual([true]);
  });

  it('portrait at most 1024px stacks even when columns would fit; wider portrait holds', () => {
    expect(computeLayout(twoCol({ containerWidth: 1024, containerHeight: 900 })).authoredStacked).toEqual([false]);
    expect(computeLayout(twoCol({ containerWidth: 1024, containerHeight: 1180 })).authoredStacked).toEqual([true]);
    expect(computeLayout(twoCol({ containerWidth: 1100, containerHeight: 1400 })).authoredStacked).toEqual([false]);
  });

  it('the columns: cap does not apply to authored columns (D9)', () => {
    const r = computeLayout(twoCol({ maxColumns: 1 }));
    expect(r.authoredStacked).toEqual([false]);
    expect(r.columns).toBe(2);
    const four = computeLayout(
      twoCol({
        panelCount: 4,
        contentLengths: [10, 10, 10, 10],
        maxColumns: 1,
        authoredRegions: [{ shares: [1, 1, 1, 1], columns: [[0], [1], [2], [3]] }],
      }),
    );
    expect(four.authoredStacked).toEqual([false]);
    expect(four.columns).toBe(4);
  });

  it('each region stacks on its own shares', () => {
    const r = computeLayout(
      twoCol({
        containerWidth: 900,
        panelCount: 4,
        contentLengths: [10, 10, 10, 10],
        authoredRegions: [
          { shares: [1, 1], columns: [[0], [1]] },
          { shares: [3, 1], columns: [[2], [3]] },
        ],
      }),
    );
    expect(r.authoredStacked).toEqual([false, true]);
  });

  it('no authored regions: no verdict, engine grid unchanged', () => {
    const r = computeLayout(twoCol({ authoredRegions: undefined }));
    expect(r.authoredStacked).toBeUndefined();
    expect(r.fitEstimate.arrangement).toBeUndefined();
  });

  it('a stack pile ignores authored regions', () => {
    const r = computeLayout(twoCol({ isStack: true }));
    expect(r.authoredStacked).toBeUndefined();
    expect(r.columns).toBe(1);
  });
});

describe('authored regions — font-fit at resolved widths', () => {
  it('panel widths follow shares; full-width panels keep content width', () => {
    const r = computeLayout(
      twoCol({
        panelCount: 3,
        contentLengths: [10, 10, 10],
        authoredRegions: [{ shares: [2, 1], columns: [[1], [2]] }],
      }),
    );
    const widths = r.fitEstimate.arrangement!.panelWidths;
    expect(widths[0]).toBeGreaterThan(widths[1]!);
    expect(widths[1]! / widths[2]!).toBeCloseTo(2, 5);
    expect(r.fitEstimate.arrangement!.blocks).toEqual([[[0]], [[1], [2]]]);
  });

  it('stacked regions estimate as document-order blocks at full width', () => {
    const r = computeLayout(twoCol({ containerWidth: 390, containerHeight: 844 }));
    const a = r.fitEstimate.arrangement!;
    expect(a.blocks).toEqual([[[0]], [[1]]]);
    expect(a.panelWidths[0]).toBe(a.panelWidths[1]);
  });

  it('long text in a narrow column fits smaller than the same text stacked full-width', () => {
    const long = 'word '.repeat(120).length;
    const authored = computeLayout(twoCol({ contentLengths: [10, long] }));
    const stacked = computeLayout(
      twoCol({ containerWidth: 850, contentLengths: [10, long] }),
    );
    expect(authored.fontBodyPx).toBeLessThan(stacked.fontBodyPx);
    expect(authored.fontBodyPx).toBeGreaterThanOrEqual(14);
  });

  it('region height is the tallest column, rows content-sized', () => {
    const base = {
      fontBodyPx: 20,
      contentLengths: [10, 10, 10],
      columns: 2,
      columnWidth: 600,
      screenPadYPx: 20,
      titlePx: 40,
      gapTitlePx: 10,
      padPanelPx: 20,
      gapPanelPx: 16,
    };
    const sideBySide = estimateScreenHeight({
      ...base,
      arrangement: { panelWidths: [600, 600, 600], blocks: [[[0, 1], [2]]] },
    });
    const stacked = estimateScreenHeight({
      ...base,
      arrangement: { panelWidths: [600, 600, 600], blocks: [[[0]], [[1]], [[2]]] },
    });
    // Two rows in the tall column vs three stacked panels:
    // exactly one panel height + one gap less.
    const panelH = 20 * 1.55 + 40;
    expect(stacked - sideBySide).toBeCloseTo(panelH + 16, 5);
  });

  it('the longest-word bound uses the narrowest authored panel', () => {
    const wide = computeLayout(twoCol({ longestWordLength: 30 }));
    const narrowShare = computeLayout(
      twoCol({
        longestWordLength: 30,
        authoredRegions: [{ shares: [3, 1], columns: [[0], [1]] }],
      }),
    );
    // 3:1 at 1440 still holds (narrow column > 260px) but the
    // word bound is measured against that narrow column.
    expect(narrowShare.authoredStacked).toEqual([false]);
    expect(narrowShare.fontBodyPx).toBeLessThan(wide.fontBodyPx);
  });
});
