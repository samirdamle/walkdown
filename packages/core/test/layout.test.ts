import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  AVG_CHAR_WIDTH_EM,
  BOLD_CHAR_WIDTH_EM,
  FONT_BODY_MAX_PX,
  HEADING_FONT_FACTORS,
  HERO_FONT_FACTOR,
  MONO_CHAR_WIDTH_EM,
  VIDEO_ASPECT_RATIO,
  charsPerLine,
  clampPx,
  codeSizePx,
  columnCount,
  computeLayout,
  estimateScreenHeight,
  fitFontSize,
  fontScaleFactor,
  longestHeadingWordLength,
  longestWordLength,
  spaceUnitPx,
  themeAvgCharWidthEm,
  titleFactor,
  videoHeightPx,
} from '../src/layout.js';
import * as walkdown from '../src/index.js';
import { flatScreens } from '../src/model.js';
import { parseDeck } from '../src/parser.js';
import { fallbackReservePx } from '../src/reserve.js';
import type { LayoutResult, Panel, Screen } from '../src/types.js';
import {
  FONT_FLOOR_PX,
  HERO_MAX_WIDTH_PX,
  IMAGE_MAX_HEIGHT_PX,
  IMAGE_MAX_HEIGHT_VH,
  LINE_HEIGHT_BODY,
  LINE_LENGTH_MAX_CH,
  LINE_LENGTH_MIN_CH,
  LINE_LENGTH_PANEL_MIN_CH,
  NAV_MENU_MAX_HEIGHT_CSS,
  PAD_PANEL_MAX_PX,
  PAD_PANEL_MIN_PX,
  PAD_PANEL_PX,
  PAD_PANEL_VW,
  PANEL_MIN_WIDTH_PX,
} from '../src/tokens.js';

function layout(width: number, height: number, panels: number, chars = 120, zoom = 0, longestWord = 0, maxColumns?: number) {
  return computeLayout({
    containerWidth: width,
    containerHeight: height,
    panelCount: panels,
    contentLengths: Array.from({ length: panels }, () => chars),
    zoom,
    // A one-panel screen is a hero (§4.3): the fit evaluates
    // the estimate at the 1.15× rendered size against the
    // 720px hero box (issue #143) — so 1-panel cases in this
    // file are hero fits, matching what the renderer passes.
    isHero: panels === 1,
    longestWordLength: longestWord,
    maxColumns,
  });
}

/**
 * Read a `--wd-*` var back as a number. Layout is asserted
 * through the vars (§7.2): the numeric fields the result used
 * to carry are the same numbers, now read from the record the
 * renderer actually consumes.
 */
function varPx(result: LayoutResult, name: string): number {
  return parseFloat(result.vars[name] ?? '');
}

describe('column count (§7.2 reference arrangements)', () => {
  // columnCount takes the width the columns actually occupy —
  // content width (container minus screen padding) and the
  // panel gap — not the container width (issue #200). The
  // pairs below are the (contentWidth, gap) a container of
  // that width produces: 1440 → (1344, 32.8); 768 → (698.6,
  // 19.4); 360 → (323.2, 12); 2560 → (2464, 55.2).
  it('3 panels → 3 columns wide, 1 column narrow', () => {
    expect(columnCount(1344, 32.8, 3)).toBe(3);
    expect(columnCount(323.2, 12, 3)).toBe(1);
  });

  it('6 panels → 3×2 wide, 2×3 medium, 1×6 narrow', () => {
    expect(columnCount(1344, 32.8, 6)).toBe(3);
    expect(columnCount(698.6, 19.4, 6)).toBe(2);
    expect(columnCount(323.2, 12, 6)).toBe(1);
  });

  it('never exceeds 3 columns or the panel count', () => {
    expect(columnCount(2464, 55.2, 8)).toBe(3);
    expect(columnCount(1344, 32.8, 1)).toBe(1);
    expect(columnCount(1344, 32.8, 2)).toBe(2);
  });
});

describe('the minimum applies to the actual column width (issue #200)', () => {
  it('screen padding and gaps count: the 2→3 threshold is 905px, not 780px', () => {
    // The old rule divided the FULL container width, so at
    // 780px it allowed 3 columns of 223.5px panels — below
    // the 260px minimum it claimed to enforce. The honest
    // divisor is (contentWidth − 2 × gap) / 3: at 780px that
    // is 223.5px (2 columns), at 904px 259.8px (still 2), at
    // 905px 260.1px (3 columns). The band 780–904px is where
    // the behaviour changes; either side of it the rule agrees
    // with the old one.
    expect(columnCount(709.6, 19.6, 6)).toBe(2);
    expect(columnCount(823.7, 22.1, 6)).toBe(2);
    expect(columnCount(824.6, 22.1, 6)).toBe(3);
    // Same band through computeLayout, landscape heights so
    // the portrait cap (§7.2) does not also apply.
    expect(layout(780, 700, 6).columns).toBe(2);
    expect(layout(904, 700, 6).columns).toBe(2);
    expect(layout(905, 700, 6).columns).toBe(3);
  });

  it('a wider viewport never produces a panel below the 260px minimum', () => {
    // Columns are integers, so the count still steps — but
    // the step can no longer drop a panel below the minimum:
    // at every width from 320 to 2560, each actual column
    // (content width minus gaps, divided by the count) is
    // ≥ 260px. The old rule failed this at 780–904px.
    for (let w = 320; w <= 2560; w += 8) {
      const r = layout(w, 700, 6);
      const padX = varPx(r, '--wd-space-screen-x');
      const gap = varPx(r, '--wd-gap-panel');
      const contentWidth = w - 2 * padX;
      const columnWidth = (contentWidth - (r.columns - 1) * gap) / r.columns;
      expect(columnWidth).toBeGreaterThanOrEqual(260);
    }
  });
});

describe('portrait single column (§7.2, issue #200)', () => {
  it('every iPad in portrait renders one column', () => {
    // 768×1024 (iPad mini), 820×1180 (iPad Air 11"),
    // 834×1194 (iPad Pro 11"), 1024×1366 (iPad Pro 12.9"):
    // all at or below the 1024px token, all one column.
    expect(layout(768, 1024, 6).columns).toBe(1);
    expect(layout(820, 1180, 6).columns).toBe(1);
    expect(layout(834, 1194, 6).columns).toBe(1);
    expect(layout(1024, 1366, 6).columns).toBe(1);
    // Text width ≥ ~600px on both reported sizes.
    for (const [w, h] of [[768, 1024], [820, 1180]] as const) {
      const r = layout(w, h, 3);
      const pad = varPx(r, '--wd-pad-panel');
      const padX = varPx(r, '--wd-space-screen-x');
      expect(r.columns).toBe(1);
      expect(w - 2 * padX - 2 * pad).toBeGreaterThanOrEqual(600);
    }
  });

  it('the portrait cap ends at the token: 1025px wide falls back to the width rule', () => {
    // 1024×1366 is one column; one pixel wider, the width
    // rule resumes — 3 columns of ~295px panels, still above
    // the 260px minimum. No real device sits on either side
    // of the boundary (the widest iPad in portrait is exactly
    // 1024px); a portrait window resized across it steps, as
    // any integer column count must.
    expect(layout(1024, 1366, 6).columns).toBe(1);
    expect(layout(1025, 1366, 6).columns).toBe(3);
    // A square container is not portrait (height > width),
    // so the width rule applies there too.
    expect(layout(1025, 1025, 6).columns).toBe(3);
  });

  it('landscape is unchanged: iPad landscape keeps multi-column layouts', () => {
    expect(layout(1024, 768, 6).columns).toBe(3);
    expect(layout(1180, 820, 6).columns).toBe(3);
    expect(layout(1440, 900, 6).columns).toBe(3);
  });

  it('the portrait cap composes with the author cap: the smaller wins', () => {
    // `columns: 4` on a portrait tablet still falls back to
    // one column; on a desktop the same cap engages at 4.
    expect(layout(820, 1180, 6, 120, 0, 0, 4).columns).toBe(1);
    expect(layout(768, 1024, 6, 120, 0, 0, 4).columns).toBe(1);
    expect(layout(1440, 900, 6, 120, 0, 0, 4).columns).toBe(4);
    // And `columns: 1` on a desktop is still 1 — the cap is a
    // maximum, the portrait rule never raises it.
    expect(layout(1440, 900, 6, 120, 0, 0, 1).columns).toBe(1);
  });

  it('the 768 → 820 cliff is gone: a wider portrait viewport gives wider panels', () => {
    // Before the fix, 768px rendered 2 columns of 339.6px
    // panels and 820px rendered 3 of 235.2px — a wider screen
    // giving narrower panels. Now both are one column, and
    // the panel width grows with the viewport (698.6 → 746.4).
    const narrow = layout(768, 1024, 3);
    const wide = layout(820, 1180, 3);
    expect(narrow.columns).toBe(1);
    expect(wide.columns).toBe(1);
    const panelW = (r: LayoutResult, w: number) => w - 2 * varPx(r, '--wd-space-screen-x');
    expect(panelW(wide, 820)).toBeGreaterThan(panelW(narrow, 768));
  });
});

describe('author column cap (issue #154)', () => {
  it('caps the count: 1, 2, and 4 engage where the width allows', () => {
    expect(columnCount(1344, 32.8, 6, 1)).toBe(1);
    expect(columnCount(1344, 32.8, 6, 2)).toBe(2);
    expect(columnCount(1344, 32.8, 6, 4)).toBe(4);
    expect(columnCount(2464, 55.2, 8, 4)).toBe(4);
  });

  it('the author cap is still width- and panel-count-clamped', () => {
    // A phone cannot fit two 260px columns, however high the cap.
    expect(columnCount(323.2, 12, 6, 4)).toBe(1);
    // Two panels cannot fill four columns.
    expect(columnCount(1344, 32.8, 2, 4)).toBe(2);
    // 768px fits two 260px columns, not four.
    expect(columnCount(698.6, 19.4, 6, 4)).toBe(2);
  });

  it('fewer columns means more rows and smaller type (8 panels, 1440×900)', () => {
    const one = layout(1440, 900, 8, 120, 0, 0, 1);
    expect(one.columns).toBe(1);
    // One column of eight panels hits the 14px floor — the
    // honest cost of a single-column list.
    expect(varPx(one, '--wd-font-body')).toBeCloseTo(14, 1);
    const two = layout(1440, 900, 8, 120, 0, 0, 2);
    expect(two.columns).toBe(2);
    // The 1440px fits shrink again after the scaling audit
    // (#213): the title gap (36 → 42px) takes height and the
    // screen padding (48 → 61.6px) narrows the columns, so
    // the same content fits a touch smaller — 19.3 → 18.9,
    // 23.5 → 22.8, 25.8 → 25.6. Below 1200px nothing moves.
    expect(varPx(two, '--wd-font-body')).toBeCloseTo(18.9, 1);
    const three = layout(1440, 900, 8, 120, 0, 0, 3);
    expect(three.columns).toBe(3);
    expect(varPx(three, '--wd-font-body')).toBeCloseTo(22.8, 1);
    const four = layout(1440, 900, 8, 120, 0, 0, 4);
    expect(four.columns).toBe(4);
    expect(varPx(four, '--wd-font-body')).toBeCloseTo(25.6, 1);
  });

  it('a phone falls back to one column even with max 2', () => {
    const r = layout(390, 844, 6, 120, 0, 0, 2);
    expect(r.columns).toBe(1);
    expect(varPx(r, '--wd-font-body')).toBeCloseTo(15.9, 1);
  });

  it('stack ignores the author cap (one column by construction)', () => {
    const stack = computeLayout({
      containerWidth: 1440,
      containerHeight: 900,
      panelCount: 6,
      contentLengths: Array.from({ length: 6 }, () => 120),
      isStack: true,
      maxColumns: 4,
    });
    expect(stack.columns).toBe(1);
  });

  it('a hero is one column either way, and its fit is unchanged by the cap', () => {
    const plain = layout(1440, 900, 1);
    const capped = layout(1440, 900, 1, 120, 0, 0, 4);
    expect(capped.columns).toBe(1);
    expect(varPx(capped, '--wd-font-body')).toBe(varPx(plain, '--wd-font-body'));
  });
});

describe('type scale (design-policies §2.2 computed values)', () => {
  it('matches the table at 360 / 768 / 1440', () => {
    // Screen title: 1 panel → 24 / 34.6 / 56.1; 2–3 → 24 / 32.9 / 53.3; 4–6 → 24 / 30.4 / 49.4; 7–8 → 24 / 29.4 / 47.7
    expect(varPx(layout(360, 800, 1), '--wd-font-title')).toBeCloseTo(24, 1);
    expect(varPx(layout(768, 800, 1), '--wd-font-title')).toBeCloseTo(34.6, 0);
    expect(varPx(layout(1440, 900, 1), '--wd-font-title')).toBeCloseTo(56.1, 1);
    expect(varPx(layout(768, 800, 3), '--wd-font-title')).toBeCloseTo(32.9, 0);
    expect(varPx(layout(1440, 900, 3), '--wd-font-title')).toBeCloseTo(53.3, 1);
    expect(varPx(layout(768, 800, 6), '--wd-font-title')).toBeCloseTo(30.4, 0);
    expect(varPx(layout(1440, 900, 6), '--wd-font-title')).toBeCloseTo(49.4, 1);
    expect(varPx(layout(768, 800, 8), '--wd-font-title')).toBeCloseTo(29.4, 0);
    expect(varPx(layout(1440, 900, 8), '--wd-font-title')).toBeCloseTo(47.7, 1);

    // Panel body is content-fit now (§2.2), not a viewport
    // formula — 120 chars per panel: 1 → 37.1 / 56.6 / 56.2;
    // 2–3 → 24.2 / 32.5 / 47; 4–6 → 14.5 / 16.1 / 29.7;
    // 7–8 → 14 / 14 / 22.8. The 1-panel row is a hero fit
    // (issue #143): the estimate runs at the 1.15× rendered
    // size against the 720px hero box, so a sparse hero no
    // longer reaches the 80px ceiling at desktop widths — 56.2px
    // at 1440px, 37.1px on a phone. Every row is lower than
    // the pre-#143 table because the characters-per-line now
    // counts the content width inside the panel padding, not
    // the full column width. The 1440px column is lower again
    // after #138: the wider panel padding (36.8px, was 32px)
    // and gap (32.8px, was 28px) narrow the text columns, so
    // the same content needs more lines — 57 → 56.2,
    // 48.7 → 47.4, 31.3 → 30, 24.3 → 23.5. The 1440px column
    // moves again after the scaling audit (#213): the title
    // gap (36 → 42px) and the screen padding (48 → 61.6px)
    // now scale past 1200px too, so the same content fits a
    // touch smaller — 47.4 → 47, 30 → 29.7, 23.5 → 22.8.
    // The 360px and 768px columns are unchanged by #213:
    // below ~1200px the old caps never bound, so the values
    // are identical. The 768px column moves again after
    // #200: 768×800 is portrait, so it is a
    // ONE-column fit now — 3 panels 29.2 → 32.5 (wider columns
    // win on height too for sparse screens: 3 lines per panel
    // in one column beats 6 lines per panel in two), 6 panels
    // 21.4 → 16.1 and 8 panels 17.4 → 14 (dense screens trade
    // type for line length: six full-width rows are
    // height-bound). The 360px column is unchanged: below
    // ~1200px the old caps never bound, so the values are
    // identical. Sparse screens still grow to the ceiling on
    // wide screens when the panel is short enough (30 chars →
    // 80px); on a phone the fit is height-bound well below it;
    // only dense screens shrink.
    // (The 1440px column is the combined state: the 80px
    // ceiling from #134 with the full-width columns from #133
    // and the honest estimator from #143.)
    expect(layout(360, 800, 1).fontBodyPx).toBeCloseTo(37.1, 0);
    // The hero tagline is 42 chars: it still fits at the 80px
    // ceiling at desktop widths — but on a phone the hero
    // factor and the 720px box pull it to 61.8px (issue #143:
    // the old fit said 80px because it ignored both).
    expect(layout(1440, 900, 1, 42).fontBodyPx).toBe(80);
    expect(layout(360, 800, 1, 42).fontBodyPx).toBeCloseTo(61.8, 0);
    expect(layout(768, 800, 1).fontBodyPx).toBeCloseTo(56.6, 0);
    expect(layout(1440, 900, 1).fontBodyPx).toBe(56.2);
    expect(layout(360, 800, 3).fontBodyPx).toBeCloseTo(24.2, 0);
    expect(layout(768, 800, 3).fontBodyPx).toBeCloseTo(32.5, 0);
    expect(layout(1440, 900, 3).fontBodyPx).toBeCloseTo(47, 0);
    expect(layout(360, 800, 6).fontBodyPx).toBeCloseTo(14.5, 0);
    expect(layout(768, 800, 6).fontBodyPx).toBeCloseTo(16.1, 0);
    expect(layout(1440, 900, 6).fontBodyPx).toBeCloseTo(29.7, 0);
    expect(layout(360, 800, 8).fontBodyPx).toBe(14);
    expect(layout(768, 800, 8).fontBodyPx).toBe(14);
    expect(layout(1440, 900, 8).fontBodyPx).toBeCloseTo(22.8, 0);

    // Code follows the fitted body size at 0.85× (§7.3,
    // issue #136), floored at 14px — 120 chars per panel:
    // 1 → 31.5 / 48.1 / 47.8; 2–3 → 20.6 / 27.6 / 39.9;
    // 4–6 → 14 / 14 / 25.2; 7–8 → 14 / 14 / 19.4.
    // The 1440px column follows the body down after #213
    // (0.85× the new body sizes); the 360px and 768px
    // columns are unchanged.
    // Caption: 14 / 14 / 14 (small text is a fixed 14px —
    // its min and max coincide).
    expect(varPx(layout(360, 800, 1), '--wd-font-code')).toBeCloseTo(31.5, 0);
    expect(varPx(layout(768, 800, 1), '--wd-font-code')).toBeCloseTo(48.1, 0);
    expect(varPx(layout(1440, 900, 1), '--wd-font-code')).toBeCloseTo(47.8, 0);
    expect(varPx(layout(360, 800, 3), '--wd-font-code')).toBeCloseTo(20.6, 0);
    expect(varPx(layout(768, 800, 3), '--wd-font-code')).toBeCloseTo(27.6, 0);
    expect(varPx(layout(1440, 900, 3), '--wd-font-code')).toBeCloseTo(39.9, 0);
    expect(varPx(layout(360, 800, 6), '--wd-font-code')).toBeCloseTo(14, 1);
    expect(varPx(layout(768, 800, 6), '--wd-font-code')).toBeCloseTo(14, 1);
    expect(varPx(layout(1440, 900, 6), '--wd-font-code')).toBeCloseTo(25.2, 0);
    expect(varPx(layout(360, 800, 8), '--wd-font-code')).toBeCloseTo(14, 1);
    expect(varPx(layout(768, 800, 8), '--wd-font-code')).toBeCloseTo(14, 1);
    expect(varPx(layout(1440, 900, 8), '--wd-font-code')).toBeCloseTo(19.4, 0);
    expect(varPx(layout(360, 800, 1), '--wd-font-small')).toBeCloseTo(14, 1);
    expect(varPx(layout(768, 800, 1), '--wd-font-small')).toBeCloseTo(14, 0);
    expect(varPx(layout(1440, 900, 1), '--wd-font-small')).toBeCloseTo(14, 1);
  });

  it('small text is a fixed 14px at every width', () => {
    expect(varPx(layout(360, 800, 1), '--wd-font-small')).toBe(14);
    expect(varPx(layout(768, 800, 1), '--wd-font-small')).toBe(14);
    expect(varPx(layout(1440, 900, 1), '--wd-font-small')).toBe(14);
  });

  it('the title factor scales preferred + ceiling, never the floor', () => {
    expect(titleFactor(1)).toBe(1.0);
    expect(titleFactor(3)).toBe(0.95);
    expect(titleFactor(6)).toBe(0.88);
    expect(titleFactor(8)).toBe(0.85);
    // The body sits at the 14px absolute floor on a dense
    // phone screen: the fit grows a sparse phone screen to
    // 37.1px (1×120 chars — height-bound, not ceiling-bound)
    // and only a dense one reaches the floor (8×120 chars →
    // 14px, scrolling).
    expect(layout(360, 800, 1, 120).fontBodyPx).toBeCloseTo(37.1, 0);
    expect(layout(360, 800, 8, 120).fontBodyPx).toBe(14);
  });
});

describe('code follows the fitted body size (§7.3, issue #136)', () => {
  function layoutAtRoot(width: number, height: number, panels: number, chars = 120, zoom = 0, root = 16) {
    return computeLayout({
      containerWidth: width,
      containerHeight: height,
      panelCount: panels,
      contentLengths: Array.from({ length: panels }, () => chars),
      zoom,
      rootFontSizePx: root,
    });
  }

  it('codeSizePx is 0.85× the body, floored at the scaled code minimum', () => {
    expect(codeSizePx(80, 1)).toBe(68);
    expect(codeSizePx(26.8, 1)).toBe(22.8);
    expect(codeSizePx(14, 1)).toBe(14);
    // Below the floor the minimum wins, not the ratio.
    expect(codeSizePx(15.8, 1)).toBe(14);
    // At a larger root the floor scales with it — and the
    // ratio still applies above it.
    expect(codeSizePx(100, 1.25)).toBe(85);
    expect(codeSizePx(14, 1.25)).toBe(17.5);
    expect(codeSizePx(17.5, 1.25)).toBe(17.5);
  });

  it('sparse large → 68px, dense large → 20.7px, floor → 14px', () => {
    // One short panel fits at the 80px ceiling; code is 68.
    const sparse = layout(1440, 900, 1, 42);
    expect(sparse.fontBodyPx).toBe(80);
    expect(varPx(sparse, '--wd-font-code')).toBe(68);
    // Four panels of 200 characters: the fit shrinks to
    // 23.6px and code follows to 20.1px (the honest estimator
    // from #143 counts the content width inside the panel
    // padding, so the dense fit is 26.8px → 25.1px — and the
    // wider panel padding/gap from #138 narrow the columns
    // further, 25.1px → 24.3px — and the title gap and
    // screen padding from #213 narrow them again, 24.3px
    // → 23.6px).
    const dense = layout(1440, 900, 4, 200);
    expect(dense.fontBodyPx).toBeCloseTo(23.6, 0);
    expect(varPx(dense, '--wd-font-code')).toBeCloseTo(20.1, 0);
    // Very long content bottoms out at the 14px floor — and
    // code bottoms out with it, never below it.
    const floored = layout(360, 640, 8, 900);
    expect(floored.fontBodyPx).toBe(14);
    expect(varPx(floored, '--wd-font-code')).toBe(14);
  });

  it('code never exceeds the body, at any width, density, zoom, or root', () => {
    for (const w of [320, 360, 768, 1440, 1920]) {
      for (const n of [1, 3, 6, 8]) {
        for (const z of [-4, 0, 4]) {
          for (const root of [16, 20, 32]) {
            const l = layoutAtRoot(w, 900, n, 120, z, root);
            const code = varPx(l, '--wd-font-code');
            expect(code).toBeLessThanOrEqual(l.fontBodyPx);
            expect(code).toBeGreaterThanOrEqual(14 * (root / 16));
            expect(code).toBeCloseTo(Math.max(14 * (root / 16), 0.85 * l.fontBodyPx), 0);
          }
        }
      }
    }
  });

  it('root scaling: body 100 → code 85 at a 20px root', () => {
    const scaled = layoutAtRoot(1440, 900, 1, 42, 0, 20);
    expect(scaled.fontBodyPx).toBe(100);
    expect(varPx(scaled, '--wd-font-code')).toBe(85);
  });

  it('zoom multiplies on top: body 117.1 → code 99.5 at +4, 54.6 → 46.4 at −4', () => {
    // The 80px ceiling, zoomed: ×1.4641 in, ×0.6830 out.
    const zoomedIn = layout(1440, 900, 1, 42, 4);
    expect(zoomedIn.fontBodyPx).toBeCloseTo(117.1, 0);
    expect(varPx(zoomedIn, '--wd-font-code')).toBeCloseTo(99.5, 0);
    const zoomedOut = layout(1440, 900, 1, 42, -4);
    expect(zoomedOut.fontBodyPx).toBeCloseTo(54.6, 0);
    expect(varPx(zoomedOut, '--wd-font-code')).toBeCloseTo(46.4, 0);
  });
});

describe('panel radius (design-policies §9.5, issue #135)', () => {
  it('grows with the viewport: 8.4 / 14.5 / 18.4 / 24.6 / 31.8 / 60.6', () => {
    // clamp(8px, 1.5vw + 3px, 64px) — the radius tracks the
    // window, not the content: a small card and a large card
    // on the same screen share one radius, which is what
    // makes them read as a set (§9.5). At 1920px the radius
    // is 31.8px — 0.4x the 80px body ceiling landing in #131 —
    // where the old 18px cap read as square next to it.
    expect(varPx(layout(360, 800, 1), '--wd-radius-panel')).toBeCloseTo(8.4, 1);
    expect(varPx(layout(768, 800, 1), '--wd-radius-panel')).toBeCloseTo(14.5, 0);
    expect(varPx(layout(1024, 900, 1), '--wd-radius-panel')).toBeCloseTo(18.4, 0);
    expect(varPx(layout(1440, 900, 1), '--wd-radius-panel')).toBeCloseTo(24.6, 0);
    expect(varPx(layout(1920, 1080, 1), '--wd-radius-panel')).toBeCloseTo(31.8, 0);
    expect(varPx(layout(3840, 2160, 1), '--wd-radius-panel')).toBeCloseTo(60.6, 0);
  });

  it('is the same on every screen at one viewport width', () => {
    // Radius is a function of the container (§9.5), not of
    // the content — unlike the fitted body size, it does not
    // vary with panel count, so the deck reads as a set
    // while walking it.
    for (const n of [1, 3, 6, 8]) {
      expect(varPx(layout(1920, 1080, n), '--wd-radius-panel')).toBeCloseTo(31.8, 0);
    }
  });

  it('keeps growing past 1920px and only caps at 64px', () => {
    expect(varPx(layout(2560, 1440, 1), '--wd-radius-panel')).toBeCloseTo(41.4, 0);
    // The 64px max binds only above ~4067px wide.
    expect(varPx(layout(5120, 2880, 1), '--wd-radius-panel')).toBe(64);
  });

  it('never drops below the 8px floor', () => {
    expect(varPx(layout(320, 800, 1), '--wd-radius-panel')).toBe(8);
  });
});

describe('panel padding and gap (design-policies §3.2, issue #138)', () => {
  it('grows with the viewport: pad 16 / 23.4 / 28.5 / 36.8 / 46.4 / 84.8; gap 12 / 19.4 / 24.5 / 32.8 / 42.4 / 80.8', () => {
    // clamp(16px, 2vw + 8px, 88px) and clamp(12px, 2vw + 4px,
    // 84px) — the vw terms are unchanged from the old 32px /
    // 28px caps; only the maxima moved, so the small-screen
    // values are identical and the spacing keeps growing with
    // the viewport instead of freezing from ~1200px. At
    // 1920px the padding is 46.4px — 0.58× the 80px body
    // ceiling — and the gap 42.4px, 0.53×, where the old caps
    // read 0.4× / 0.35× next to the same type.
    for (const [w, h, pad, gap] of [
      [360, 800, 16, 12],
      [768, 800, 23.4, 19.4],
      [1024, 900, 28.5, 24.5],
      [1440, 900, 36.8, 32.8],
      [1920, 1080, 46.4, 42.4],
      [3840, 2160, 84.8, 80.8],
    ] as const) {
      expect(varPx(layout(w, h, 1), '--wd-pad-panel')).toBeCloseTo(pad, 1);
      expect(varPx(layout(w, h, 1), '--wd-gap-panel')).toBeCloseTo(gap, 1);
    }
  });

  it('is the same on every screen at one viewport width', () => {
    // Padding and gap are functions of the container (§3.2),
    // not of the content — unlike the fitted body size, they
    // do not vary with panel count, so the deck reads as a
    // set while walking it.
    for (const n of [1, 3, 6, 8]) {
      expect(varPx(layout(1920, 1080, n), '--wd-pad-panel')).toBeCloseTo(46.4, 0);
      expect(varPx(layout(1920, 1080, n), '--wd-gap-panel')).toBeCloseTo(42.4, 0);
    }
  });

  it('keeps growing past 1920px and only caps at 88px / 84px', () => {
    expect(varPx(layout(2560, 1440, 1), '--wd-pad-panel')).toBeCloseTo(59.2, 0);
    expect(varPx(layout(2560, 1440, 1), '--wd-gap-panel')).toBeCloseTo(55.2, 0);
    // Both maxima bind at exactly 4000px wide (2vw + 8 = 88,
    // 2vw + 4 = 84) — the same "grows freely through 4K" as
    // the radius, whose 64px binds only above ~4067px.
    expect(varPx(layout(4000, 2250, 1), '--wd-pad-panel')).toBe(88);
    expect(varPx(layout(4000, 2250, 1), '--wd-gap-panel')).toBe(84);
    expect(varPx(layout(5120, 2880, 1), '--wd-pad-panel')).toBe(88);
    expect(varPx(layout(5120, 2880, 1), '--wd-gap-panel')).toBe(84);
  });

  it('never drops below the floors on a small screen', () => {
    expect(varPx(layout(320, 800, 1), '--wd-pad-panel')).toBe(16);
    expect(varPx(layout(320, 800, 1), '--wd-gap-panel')).toBe(12);
  });
});

describe('type floor and zoom (§7.3)', () => {
  it('no text renders below the 14px floor, at any width or zoom', () => {
    for (const w of [320, 360, 768, 1440]) {
      for (const n of [1, 3, 6, 8]) {
        for (const z of [-4, 0, 4]) {
          const l = layout(w, 800, n, 120, z);
          for (const size of [l.fontBodyPx, varPx(l, '--wd-font-title'), varPx(l, '--wd-font-code'), varPx(l, '--wd-font-small')]) {
            expect(size).toBeGreaterThanOrEqual(14);
          }
        }
      }
    }
  });

  it('zoom multiplies the computed size and is bounded by the floor below', () => {
    // 1440px, 1 panel, 120 chars: body 56.2px at zoom 0 (the
    // honest hero fit from #143) → ×1.4641 at +4.
    expect(layout(1440, 900, 1, 120, 4).fontBodyPx).toBeCloseTo(56.2 * 1.4641, 0);
    // 360px, 1 panel: body 37.1px at zoom 0, 25.3px zoomed fully
    // out; a dense screen already at the floor stays there
    // when zooming out (zooming in from the floor grows again).
    expect(layout(360, 800, 1, 120, -4).fontBodyPx).toBeCloseTo(25.3, 0);
    expect(layout(360, 800, 8, 900, -4).fontBodyPx).toBe(14);
    expect(layout(360, 800, 8, 900, 0).fontBodyPx).toBe(14);
  });
});

describe('measurement pass estimate inputs (§7.4, issue #269)', () => {
  it('computeLayout exposes the rendered title and the estimate inputs', () => {
    const l = layout(1440, 900, 4, 200);
    // The rendered title is the zoomed title, not the base
    // the fit solved against — and the estimate carries it.
    expect(l.fontTitlePx).toBe(parseFloat(l.vars['--wd-font-title'] ?? ''));
    expect(l.fitEstimate.titlePx).toBe(l.fontTitlePx);
    // The available height is the container minus the bottom
    // reserve (0 here — no reserve passed).
    expect(l.fitAvailableHeightPx).toBe(900);
    const reserved = computeLayout({ containerWidth: 1440, containerHeight: 900, panelCount: 4, contentLengths: [200, 200, 200, 200], reservedBottomPx: 64 });
    expect(reserved.fitAvailableHeightPx).toBe(836);
    // The hero factor rides along: 1 for a grid screen, 1.15
    // for a hero.
    expect(l.heroFactor).toBe(1);
    expect(layout(1440, 900, 1, 120).heroFactor).toBe(HERO_FONT_FACTOR);
    // The estimate mirrors the fit's inputs: same columns and
    // column width, same content lengths.
    expect(l.fitEstimate.columns).toBe(l.columns);
    expect(l.fitEstimate.contentLengths).toEqual([200, 200, 200, 200]);
  });

  it('the estimator itself sees the zoom-caused overflow (issue #269)', () => {
    // Four panels of 200 characters at 1440×900: the fit is
    // height-bound at 23.6px. At zoom 0 the estimate at the
    // rendered size fits the available height — so a
    // measurement pass that only shrinks while the estimate
    // fits behaves exactly as before. At zoom +1 the SAME
    // estimate at the zoomed body and zoomed title is 994px
    // against 900px available: the overflow is zoom-caused,
    // not estimation error, and the pass must not shrink for
    // it — the screen degrades to scroll instead (§7.3).
    const base = layout(1440, 900, 4, 200, 0);
    const atBase = estimateScreenHeight({ ...base.fitEstimate, fontBodyPx: base.fontBodyPx * base.heroFactor });
    expect(atBase).toBeLessThanOrEqual(base.fitAvailableHeightPx);
    const zoomed = layout(1440, 900, 4, 200, 1);
    expect(zoomed.fontBodyPx).toBeGreaterThan(base.fontBodyPx);
    expect(zoomed.fontTitlePx).toBeGreaterThan(base.fontTitlePx);
    const atZoomed = estimateScreenHeight({ ...zoomed.fitEstimate, fontBodyPx: zoomed.fontBodyPx * zoomed.heroFactor });
    expect(atZoomed).toBeGreaterThan(zoomed.fitAvailableHeightPx);
    // And at +4 the gap is larger still — the estimate grows
    // with the zoom, so the pass stays out of the way at
    // every zoom-in step.
    const zoomed4 = layout(1440, 900, 4, 200, 4);
    const atZoomed4 = estimateScreenHeight({ ...zoomed4.fitEstimate, fontBodyPx: zoomed4.fontBodyPx * zoomed4.heroFactor });
    expect(atZoomed4).toBeGreaterThan(atZoomed);
  });
});

describe('content-fit font sizing (design-policies §2.2)', () => {
  it('a single short panel gets the 80px ceiling', () => {
    // Samir's example: one bullet, ~30 characters → huge.
    // (At zoom 0 the fit is the body size, so fontBodyPx is the
    // fit here; the pre-zoom fit has no var of its own.)
    expect(layout(1440, 900, 1, 30).fontBodyPx).toBe(80);
  });

  it('a one-word panel reaches the 80px ceiling (issue #131)', () => {
    // Samir's accepted case: a sparse screen on a large
    // viewport may render body text at the 80px ceiling.
    expect(layout(1440, 900, 1, 5).fontBodyPx).toBe(80);
  });

  it('a phone viewport fits smaller under the honest estimator (issues #131, #143)', () => {
    // These fits were below the old 32px ceiling, so the #131
    // raise could not move them — but the #143 estimator can:
    // counting the content width inside the panel padding
    // (not the full column width) lowers them again — 15.8 →
    // 14.5, 30.1 → 29.2, 22.6 → 21.4. The dense floor case
    // is unchanged (the floor, not the estimator, binds).
    // The 768px values move again after #200: 768×800 is
    // portrait, so it is a one-column fit now — 3 panels
    // 29.2 → 32.5, 6 panels 21.4 → 16.1 (see the §2.2 table
    // test above for why the sparse case grows and the dense
    // case shrinks).
    expect(layout(360, 800, 6, 120).fontBodyPx).toBeCloseTo(14.5, 0);
    expect(layout(360, 800, 8, 120).fontBodyPx).toBe(14);
    expect(layout(768, 800, 3, 120).fontBodyPx).toBeCloseTo(32.5, 0);
    expect(layout(768, 800, 6, 120).fontBodyPx).toBeCloseTo(16.1, 0);
  });

  it('denser content gets a distinctly smaller size that still fits', () => {
    // Four panels of 200 characters: the fit shrinks well
    // below the ceiling, and the screen still does not scroll.
    // 23.6px after #213 (was 24.3px): the title gap and
    // screen padding now scale past 1200px.
    const dense = layout(1440, 900, 4, 200);
    expect(dense.fontBodyPx).toBeCloseTo(23.6, 0);
    expect(dense.fontBodyPx).toBeLessThan(80);
  });

  it('very long content bottoms out at the 14px floor', () => {
    const long = layout(360, 640, 8, 900);
    expect(long.fontBodyPx).toBe(14);
  });

  it('more content never yields a larger size', () => {
    const sizes = [30, 120, 400, 900].map((chars) => layout(1440, 900, 4, chars).fontBodyPx);
    // The 120-char case now fits at 29.7px (the honest
    // estimator from #143 counts the content width inside
    // the panel padding) and the 400-char case at 17.1px;
    // the 30-char case is 59.5px — its fit is height-bound
    // at two rows, and the wider padding/gap from #138 cost
    // it the same way (62.7px → 60.1px): taller rows plus a
    // wider gap leave less height for the type. The scaling
    // audit (#213) costs it the same way again — the title
    // gap (36 → 42px) and screen padding (48 → 61.6px) now
    // scale past 1200px — 60.1px → 59.5px, 30px → 29.7px,
    // 17.6px → 17.1px. The order still never rises.
    expect(sizes).toEqual([59.5, 29.7, 17.1, 14]);
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeLessThanOrEqual(sizes[i - 1]);
  });

  it('the fit honours the ceiling, the floor, and the line-length cap', () => {
    const geo = {
      containerHeight: 900,
      columns: 1,
      columnWidth: 1200,
      screenPadYPx: 35,
      titlePx: 56,
      gapTitlePx: 36,
      padPanelPx: 32,
      gapPanelPx: 28,
    };
    // One short panel fits at the ceiling.
    expect(fitFontSize({ ...geo, contentLengths: [30] })).toBe(80);
    // A wall of text does not fit even at the floor.
    expect(fitFontSize({ ...geo, contentLengths: [20000] })).toBe(14);
    // The estimate never exceeds the container at the fitted size…
    const fit = fitFontSize({ ...geo, contentLengths: [200, 200, 200, 200], columns: 3, columnWidth: 381 });
    expect(estimateScreenHeight({ ...geo, columns: 3, columnWidth: 381, contentLengths: [200, 200, 200, 200], fontBodyPx: fit })).toBeLessThanOrEqual(900);
    // …and one pixel more would not fit (the fit is the largest fitting size, to 0.1px).
    expect(
      estimateScreenHeight({ ...geo, columns: 3, columnWidth: 381, contentLengths: [200, 200, 200, 200], fontBodyPx: fit + 0.2 }),
    ).toBeGreaterThan(900);
    expect(FONT_BODY_MAX_PX).toBe(80);
  });

  it('the fit reserves the bottom controls (§7.2)', () => {
    const geo = {
      containerHeight: 900,
      columns: 1,
      columnWidth: 1200,
      screenPadYPx: 35,
      titlePx: 56,
      gapTitlePx: 36,
      padPanelPx: 32,
      gapPanelPx: 28,
    };
    // 950 characters in one panel fits the full 900px viewport
    // at 30.8px — but the fit shrinks once the controls'
    // height + clearance (64px) is reserved from the
    // available height. (30.8px, not the old 32.4px: the
    // estimator from #143 counts the content width inside the
    // panel padding, so the same content needs more lines.)
    const noReserve = fitFontSize({ ...geo, contentLengths: [950] });
    expect(noReserve).toBeCloseTo(30.8, 1);
    const reserved = fitFontSize({ ...geo, contentLengths: [950], reservedBottomPx: 64 });
    expect(reserved).toBeLessThan(noReserve);
    expect(reserved).toBeGreaterThan(14);
    // The reserved fit really fits the reduced height.
    expect(estimateScreenHeight({ ...geo, contentLengths: [950], fontBodyPx: reserved })).toBeLessThanOrEqual(900 - 64);
    // No reserve is the default: omitting it changes nothing.
    expect(fitFontSize({ ...geo, contentLengths: [950] })).toBe(noReserve);
  });

  it('computeLayout passes the reserve through and reports it', () => {
    const base = { containerWidth: 1440, containerHeight: 900, panelCount: 6, contentLengths: [200, 200, 200, 200, 200, 200] };
    const noReserve = computeLayout(base);
    const reserved = computeLayout({ ...base, reservedBottomPx: 64 });
    expect(reserved.fontBodyPx).toBeLessThan(noReserve.fontBodyPx);
    expect(reserved.vars['--wd-reserve-bottom']).toBe('64px');
    expect(noReserve.vars['--wd-reserve-bottom']).toBe('0px');
  });
});

describe('hero fit (issue #143)', () => {
  it('a hero fit accounts for the 1.15x rendered size', () => {
    // The same content fitted as a hero is smaller than fitted
    // plain: the estimate runs at the rendered size against
    // the 720px hero box, so the hero's body must leave room
    // for the 1.15x multiplier — the old fit returned 80px
    // for both and the hero rendered at 92px.
    const plain = computeLayout({ containerWidth: 1440, containerHeight: 900, panelCount: 1, contentLengths: [120] });
    const hero = computeLayout({ containerWidth: 1440, containerHeight: 900, panelCount: 1, contentLengths: [120], isHero: true });
    expect(plain.fontBodyPx).toBe(80);
    expect(hero.fontBodyPx).toBe(56.2);
    // And the hero's RENDERED size still fits the estimate:
    // at 56.2 × 1.15 = 64.6px, 120 chars are 6 lines in the
    // 720px box and the screen estimates to ~842px ≤ 900px.
    const estimate = estimateScreenHeight({
      fontBodyPx: hero.fontBodyPx * HERO_FONT_FACTOR,
      contentLengths: [120], columns: 1, columnWidth: 720,
      screenPadYPx: 35, titlePx: 56.1, gapTitlePx: 36, padPanelPx: 36.8, gapPanelPx: 32.8,
    });
    expect(estimate).toBeLessThanOrEqual(900);
  });

  it('the reported hero fits at 42.6px on a 390px phone (issues #143, #178)', () => {
    // The sample deck's first screen — "Walkdown" plus
    // "Simple, magical presentation from Markdown" (51 chars,
    // longest word "presentation", 12 chars) — fitted at 80px
    // on develop and clipped ("Walkdo", "Simple, mag /
    // presentatio / from Marko"). The #143 fit was 46.2px:
    // the longest word caps it (12 chars × 0.5em × 1.15 over
    // a 318.8px content width), and at 46.2px the rendered
    // 53.1px text fits the 780px available height. But the
    // heading still clipped (#178): "Walkdown" is an h2, and
    // the fit never modelled its size — at 1.25em bold it is
    // effectively a 10-char word (8 × 1.25) at the 0.65em bold
    // advance, a 6.5 bound against the body's 6.0, so the
    // heading binds and the honest fit is 42.6px. At 42.6px
    // the panel renders at 49px and the h2 at 61.2px, where
    // "Walkdown" is 303.7px in Inter Bold (4.959em, measured)
    // and 297.5px in Open Sans Bold (4.858em) — inside the
    // 318.8px content width either way.
    const hero = computeLayout({
      containerWidth: 390, containerHeight: 844, panelCount: 1,
      contentLengths: [51], reservedBottomPx: 64,
      isHero: true, longestWordLength: 12, longestHeadingWordLength: 10,
    });
    expect(hero.fontBodyPx).toBe(42.6);
    expect(hero.fontBodyPx * HERO_FONT_FACTOR).toBeCloseTo(49, 0);
    expect(hero.fontBodyPx * HERO_FONT_FACTOR * HEADING_FONT_FACTORS[2]).toBeCloseTo(61.2, 0);
  });

  it('the longest word caps the fit below the height-only size', () => {
    // The same hero without word information fits at 59.7px
    // on height alone — but "presentation" (12 chars) at
    // 59.7px renders 412px wide in a 318.8px line, so it
    // clips. With the body word bound the fit is 46.2px,
    // where the word is exactly the line width — and with
    // the heading bound ("Walkdown", 8 chars at h2 1.25em =
    // 10 effective chars at the 0.65em bold advance) it is
    // 42.6px, where the heading word fits too.
    const base = { containerWidth: 390, containerHeight: 844, panelCount: 1, contentLengths: [51], reservedBottomPx: 64, isHero: true };
    const heightOnly = computeLayout({ ...base, longestWordLength: 0 });
    const wordCapped = computeLayout({ ...base, longestWordLength: 12 });
    const headingCapped = computeLayout({ ...base, longestWordLength: 12, longestHeadingWordLength: 10 });
    expect(heightOnly.fontBodyPx).toBeCloseTo(59.7, 0);
    expect(wordCapped.fontBodyPx).toBeLessThan(heightOnly.fontBodyPx);
    expect(wordCapped.fontBodyPx).toBe(46.2);
    expect(headingCapped.fontBodyPx).toBeLessThan(wordCapped.fontBodyPx);
    expect(headingCapped.fontBodyPx).toBe(42.6);
  });

  it('the word cap never takes the fit below the floor', () => {
    // A 40-char word on a phone line caps at ~13.9px — below
    // the 14px floor. The floor wins (§7.3): the screen
    // scrolls rather than shrinking below it, like any other
    // overflow at the floor.
    const fit = computeLayout({
      containerWidth: 390, containerHeight: 844, panelCount: 1,
      contentLengths: [40], reservedBottomPx: 64,
      isHero: true, longestWordLength: 40,
    });
    expect(fit.fontBodyPx).toBe(14);
  });

  it('longestWordLength counts the longest whitespace-separated word', () => {
    expect(longestWordLength(['Walkdown\nSimple, magical presentation from Markdown'])).toBe(12);
    expect(longestWordLength(['one two three', 'four'])).toBe(5);
    expect(longestWordLength([])).toBe(0);
    expect(longestWordLength(['', '   '])).toBe(0);
  });

  it('the bold advance covers the measured heading fonts (issue #178)', () => {
    // "Walkdown" at weight 700 measures 0.620 em/char in
    // Inter Bold and 0.607 in Open Sans Bold (fontTools,
    // 2026-12-02) — the two fonts a panel heading can render
    // in. The constant covers both with margin; if a font
    // change ever pushes the measured average past it, this
    // test is the tripwire — raise the constant, not the test.
    expect(BOLD_CHAR_WIDTH_EM).toBe(0.65);
    expect(BOLD_CHAR_WIDTH_EM).toBeGreaterThanOrEqual(0.62);
  });

  it('longestHeadingWordLength counts heading words at their rendered size (issue #178)', () => {
    // A heading block's markdown carries its level; the
    // rendered level is what the markdown renderer emits
    // (`#` demotes to h2, §2.3). The effective length is the
    // longest word times the level's size factor.
    const headingPanel = (markdown: string, text: string): Panel => ({
      kind: 'text',
      blocks: [{ type: 'heading', markdown, html: '', text }],
      classNames: [],
      text,
    });
    const textPanel = (text: string): Panel => ({
      kind: 'text',
      blocks: [{ type: 'paragraph', markdown: text, html: '', text }],
      classNames: [],
      text,
    });
    expect(longestHeadingWordLength([headingPanel('## Walkdown', 'Walkdown')])).toBe(10);
    expect(longestHeadingWordLength([headingPanel('# Walkdown', 'Walkdown')])).toBe(10);
    expect(longestHeadingWordLength([headingPanel('### Presentation', 'Presentation')])).toBe(13.5);
    expect(
      longestHeadingWordLength([
        headingPanel('## Short', 'Short'),
        headingPanel('### Presentation', 'Presentation'),
        textPanel('a verylongwordhere indeed'),
      ]),
    ).toBe(13.5);
    expect(longestHeadingWordLength([textPanel('no headings here')])).toBe(0);
    expect(longestHeadingWordLength([])).toBe(0);
  });

  it('a heading caps the fit on a generic screen, not just a hero (issue #178)', () => {
    // Three panels of 120 chars at 1440px fit at 47px on
    // height alone (the §2.2 table row), and the body word
    // bound (12 chars) would allow 58.8px — so neither binds.
    // A 12-char h2 word in one panel is 15 effective chars
    // at the 0.65em bold advance: a 9.75 bound over a 343.5px
    // content width caps the fit at 35.2px. (The content
    // width is narrower than the #178 value, 364.7px, because
    // the wider panel padding from #138 eats 9.6px of it —
    // and narrower again after #213, because the screen
    // padding now scales past 1200px: 48px → 61.6px eats
    // another 9.1px of each column.)
    const base = { containerWidth: 1440, containerHeight: 900, panelCount: 3, contentLengths: [120, 120, 120], longestWordLength: 12 };
    const noHeading = computeLayout({ ...base });
    const withHeading = computeLayout({ ...base, longestHeadingWordLength: 15 });
    expect(noHeading.fontBodyPx).toBeCloseTo(47, 0);
    expect(withHeading.fontBodyPx).toBeLessThan(noHeading.fontBodyPx);
    expect(withHeading.fontBodyPx).toBe(35.2);
  });

  it('the heading cap never takes the fit below the floor (issue #178)', () => {
    // A 40-char h2 word is 50 effective chars — the bound
    // caps at ~8.5px, below the 14px floor. The floor wins
    // (§7.3): the screen scrolls rather than shrinking below
    // it, like any other overflow at the floor.
    const fit = computeLayout({
      containerWidth: 390, containerHeight: 844, panelCount: 1,
      contentLengths: [40], reservedBottomPx: 64,
      isHero: true, longestWordLength: 12, longestHeadingWordLength: 50,
    });
    expect(fit.fontBodyPx).toBe(14);
  });

  it('characters-per-line counts the content width inside the panel padding', () => {
    // The same column with wider padding fits fewer
    // characters per line — and therefore a smaller size.
    // (The old estimator used the full column width, so it
    // counted ~2 characters per line that do not exist.)
    // 60 chars at 40px in a 350.8px column: 15 chars/line
    // with 16px padding (4 lines), 14 with 32px (5 lines).
    const geo = { fontBodyPx: 40, contentLengths: [60], columns: 1, columnWidth: 350.8, screenPadYPx: 32, titlePx: 24, gapTitlePx: 16, gapPanelPx: 12 };
    const narrow = estimateScreenHeight({ ...geo, padPanelPx: 16 });
    const wide = estimateScreenHeight({ ...geo, padPanelPx: 32 });
    expect(narrow).toBeCloseTo(386.4, 1);
    expect(wide).toBeCloseTo(480.4, 1);
    expect(wide).toBeGreaterThan(narrow);
  });

  it('characters-per-line floors at 1, not 10', () => {
    // At 80px on a 350.8px column the real characters-per-line
    // is 7 (318.8px content width) — the old floor of 10 made
    // the fit believe 50 characters were 5 lines when they are
    // 8. A floor of 1 keeps the estimate honest at any size,
    // and never divides by zero: even a single character wider
    // than the line still counts as one line.
    const estimate = estimateScreenHeight({
      fontBodyPx: 80, contentLengths: [50], columns: 1, columnWidth: 350.8,
      screenPadYPx: 32, titlePx: 24, gapTitlePx: 16, padPanelPx: 16, gapPanelPx: 12,
    });
    // 8 lines × 80px × 1.55 + 32px padding, under the 64px
    // screen padding, 26.4px title and 16px gap.
    expect(estimate).toBeCloseTo(1130.4, 1);
  });
});

describe('stack pile fit (§4.2, issue #146)', () => {
  // The demo's stack screen ("Screens, not slides"): three
  // panels, lengths [96, 67, 98]. The pile shows one card at
  // a time and stretches to fill the available height, so the
  // fit sizes the type for the LONGEST panel alone — one
  // column, full content width — instead of the grid of all
  // panels.
  const STACK = [96, 67, 98];
  function pile(width: number, height: number, reservedBottomPx = 0) {
    return computeLayout({
      containerWidth: width,
      containerHeight: height,
      panelCount: 3,
      contentLengths: STACK,
      reservedBottomPx,
      isStack: true,
    });
  }
  function grid(width: number, height: number, reservedBottomPx = 0) {
    return computeLayout({
      containerWidth: width,
      containerHeight: height,
      panelCount: 3,
      contentLengths: STACK,
      reservedBottomPx,
    });
  }

  it('a stack screen fits its longest panel alone (table convention, no reserve)', () => {
    // Three 120-char panels in a pile, at the §2.2 table sizes
    // (360×800 / 768×800 / 1440×900, before the reserve): the
    // pile fit is 42.6 / 65.1 / 80 — larger than the hero
    // 1-panel row (37.1 / 56.6 / 57), because a pile has no
    // 1.15× rendered size and no 720px box, and far larger
    // than the grid fit for the same content (24.2 / 32.5 /
    // 47): that gap is the bug — the pile was sized as a
    // grid it never renders. (Recomputed against the #148
    // estimator: the old numbers 46.1 / 67.5 / 80 came from
    // the pre-#143 chars-per-line, which counted padding as
    // text width. The 768px grid number moved again after
    // #200: 768×800 is portrait, so the grid is one column
    // now and fits at 32.5, not 29.2. The 1440px grid number
    // moves again after #213: 47.4 → 47, because the title
    // gap and screen padding now scale past 1200px.)
    const three120 = [120, 120, 120];
    const stack = (w: number, h: number) =>
      computeLayout({ containerWidth: w, containerHeight: h, panelCount: 3, contentLengths: three120, isStack: true });
    expect(stack(360, 800).fontBodyPx).toBeCloseTo(42.6, 1);
    expect(stack(768, 800).fontBodyPx).toBeCloseTo(65.1, 1);
    expect(stack(1440, 900).fontBodyPx).toBe(80);
    expect(layout(360, 800, 1, 120).fontBodyPx).toBeCloseTo(37.1, 1);
    expect(layout(768, 800, 1, 120).fontBodyPx).toBeCloseTo(56.6, 1);
    expect(layout(1440, 900, 1, 120).fontBodyPx).toBe(56.2);
    expect(layout(360, 800, 3, 120).fontBodyPx).toBeCloseTo(24.2, 1);
    expect(layout(768, 800, 3, 120).fontBodyPx).toBeCloseTo(32.5, 1);
    expect(layout(1440, 900, 3, 120).fontBodyPx).toBeCloseTo(47, 1);
  });

  it('the demo stack screen fits much larger as a pile than as a grid (rendered, reserve 64)', () => {
    // What Samir sees: the pile fit is the headline number of
    // the fix — the type nearly doubles on a phone and reaches
    // the ceiling on a desktop, because the pile is one tall
    // card, not three short ones. The 768px grid number moved
    // after #200 (29.2 → 34.7: one column on a portrait
    // tablet), so the pile-to-grid gap narrows there — the
    // pile is still nearly twice the grid. The 1440px grid
    // number moves again after #213: 50.3 → 49, because the
    // title gap and screen padding now scale past 1200px.
    expect(pile(390, 844, 64).fontBodyPx).toBeCloseTo(49, 1);
    expect(grid(390, 844, 64).fontBodyPx).toBeCloseTo(27.3, 1);
    expect(pile(768, 800, 64).fontBodyPx).toBeCloseTo(65.1, 1);
    expect(grid(768, 800, 64).fontBodyPx).toBeCloseTo(34.7, 1);
    expect(pile(1440, 900, 64).fontBodyPx).toBe(80);
    expect(grid(1440, 900, 64).fontBodyPx).toBeCloseTo(49, 1);
  });

  it('only the longest panel matters: shorter panels do not change the fit', () => {
    // The fit is the longest panel's fit: dropping the two
    // shorter panels, or padding them to the longest length,
    // changes nothing; lengthening the longest shrinks it.
    const base = pile(390, 844, 64).fontBodyPx;
    const alone = computeLayout({
      containerWidth: 390, containerHeight: 844, panelCount: 1,
      contentLengths: [98], reservedBottomPx: 64, isStack: true,
    }).fontBodyPx;
    expect(alone).toBe(base);
    const padded = computeLayout({
      containerWidth: 390, containerHeight: 844, panelCount: 3,
      contentLengths: [98, 98, 98], reservedBottomPx: 64, isStack: true,
    }).fontBodyPx;
    expect(padded).toBe(base);
    const longer = computeLayout({
      containerWidth: 390, containerHeight: 844, panelCount: 3,
      contentLengths: [200, 67, 98], reservedBottomPx: 64, isStack: true,
    }).fontBodyPx;
    expect(longer).toBeLessThan(base);
  });

  it('a stack screen is one column: --wd-cols is 1 at any width', () => {
    // The pile is one card wide — the grid column count never
    // applies — so --wd-cols is 1 even on a 1440px container
    // where the same three panels as a grid would be 3 columns.
    const r = pile(1440, 900, 64);
    expect(r.columns).toBe(1);
    expect(r.vars['--wd-cols']).toBe('1');
    expect(r.fontBodyPx).toBe(parseFloat(r.vars['--wd-font-body'] ?? ''));
    expect(grid(1440, 900, 64).columns).toBe(3);
  });

  it('isStack defaults to the grid fit, and empty content does not crash', () => {
    // Omitting isStack changes nothing: the grid fit is the
    // default, so every non-stack screen is untouched.
    expect(grid(390, 844, 64).fontBodyPx).toBeCloseTo(27.3, 1);
    expect(computeLayout({
      containerWidth: 390, containerHeight: 844, panelCount: 3,
      contentLengths: [], isStack: true,
    }).fontBodyPx).toBe(80);
  });
});

describe('LayoutResult shape (§7.2)', () => {
  it('returns columns, fontBodyPx, fontTitlePx, the estimate inputs, and vars (issue #269)', () => {
    const result = layout(1440, 900, 3);
    expect(Object.keys(result).sort()).toEqual([
      'columns',
      'fitAvailableHeightPx',
      'fitEstimate',
      'fontBodyPx',
      'fontTitlePx',
      'heroFactor',
      'vars',
    ]);
  });

  it('columns and fontBodyPx agree with the vars (one representation)', () => {
    for (const w of [200, 360, 768, 1440, 1920]) {
      for (const n of [1, 3, 6, 8]) {
        for (const z of [-4, 0, 4]) {
          const r = layout(w, 900, n, 120, z);
          expect(r.columns).toBe(Number(r.vars['--wd-cols']));
          expect(r.fontBodyPx).toBe(varPx(r, '--wd-font-body'));
          expect(r.fontTitlePx).toBe(varPx(r, '--wd-font-title'));
        }
      }
    }
  });
});

describe('CSS variables', () => {
  it('emits only layout tokens — no theme vars (issue #75)', () => {
    const light = layout(1440, 900, 3);
    expect(light.vars['--wd-cols']).toBe('3');
    // No --wd-content-max-width var any more (issue #133):
    // the content fills the container width minus padding.
    expect(light.vars['--wd-content-max-width']).toBeUndefined();
    expect(light.vars['--wd-image-max-height']).toBe('min(45vh, 1000px)');
    expect(light.vars['--wd-font-floor']).toBe('14px');
    // Theme vars live in the renderer's #wd-theme stylesheet
    // layer now (spec §11.2): computeLayout must not emit them,
    // or the layout pass would set them inline on .wd-deck and
    // a deck stylesheet could only override with !important.
    // The values themselves are still pinned — by themeVars()
    // in the renderer (styles.test.ts), not here.
    for (const name of Object.keys(light.vars)) {
      expect(name.startsWith('--wd-color-')).toBe(false);
      expect(name.startsWith('--wd-font-family-')).toBe(false);
    }
  });
});

describe('space unit (design-policies §3.1, C12)', () => {
  it('spaceUnitPx is clamp(8px, 1vw + 4px, 44px)', () => {
    // The 44px cap binds only above 4000px wide (1vw + 4 =
    // 44 at vw = 40) — the scaling audit (#213) raised the
    // old 16px cap, which bound at 1200px and froze the whole
    // spacing system on every desktop wider than that.
    expect(spaceUnitPx(200)).toBe(8); // 2 + 4 floored
    expect(spaceUnitPx(360)).toBe(8); // 3.6 + 4 floored
    expect(spaceUnitPx(768)).toBeCloseTo(11.7, 1); // 7.68 + 4
    expect(spaceUnitPx(1200)).toBe(16); // 12 + 4, still uncapped
    expect(spaceUnitPx(1440)).toBeCloseTo(18.4, 1);
    expect(spaceUnitPx(1920)).toBeCloseTo(23.2, 1);
    expect(spaceUnitPx(2560)).toBeCloseTo(29.6, 1);
    expect(spaceUnitPx(3840)).toBeCloseTo(42.4, 1);
    expect(spaceUnitPx(4000)).toBe(44);
  });

  it('computeLayout emits --wd-space equal to spaceUnitPx (no drift)', () => {
    for (const w of [200, 360, 768, 1200, 1440, 1920]) {
      expect(layout(w, 900, 3).vars['--wd-space']).toBe(`${spaceUnitPx(w)}px`);
    }
  });

  it('half the space unit is the bottom-controls clearance (C12)', () => {
    // The renderer's reserve is controls height + space/2:
    // 4px at phone width, 9.2px at 1440px, 11.6px at 1920px
    // — it scales with the screen instead of a fixed 8px,
    // now that the space unit itself scales past 1200px (#213).
    expect(spaceUnitPx(360) / 2).toBe(4);
    expect(spaceUnitPx(1440) / 2).toBeCloseTo(9.2, 1);
    expect(spaceUnitPx(1920) / 2).toBeCloseTo(11.6, 1);
  });
});

describe('projector scale: title max 120px (issue #132) and no width cap (issue #133)', () => {
  it('the title reaches 71.4px at 1920px and caps at 120px on very wide screens', () => {
    // Preferred term unchanged (3.2vw + 10): at 1920px it is
    // 71.44, no longer clamped to 56; the 120px cap binds only
    // above ~3437px wide.
    expect(varPx(layout(1920, 900, 1), '--wd-font-title')).toBeCloseTo(71.4, 1);
    expect(varPx(layout(1920, 900, 8), '--wd-font-title')).toBeCloseTo(60.7, 1);
    expect(varPx(layout(4000, 900, 1), '--wd-font-title')).toBe(120);
    expect(varPx(layout(4000, 900, 8), '--wd-font-title')).toBe(102);
    // Below 1440px nothing changes: the floor and the
    // preferred term bind, never the old 56px max.
    expect(varPx(layout(1440, 900, 1), '--wd-font-title')).toBeCloseTo(56.1, 1);
    expect(varPx(layout(360, 800, 1), '--wd-font-title')).toBe(24);
  });

  it('root scaling and zoom still apply to the title', () => {
    // 1920px, 1 panel: 71.44 at the 16px root → 89.3 at the
    // 20px root (×1.25); zoom +1 multiplies on top (×1.1).
    const scaled = computeLayout({ containerWidth: 1920, containerHeight: 900, panelCount: 1, contentLengths: [120], rootFontSizePx: 20 });
    expect(varPx(scaled, '--wd-font-title')).toBeCloseTo(89.3, 1);
    expect(varPx(layout(1920, 900, 1, 120, 1), '--wd-font-title')).toBeCloseTo(78.6, 1);
  });

  it('wide columns fit more: the 1920px fit grows when the cap goes', () => {
    // 3 panels × 900 chars at 1920×900: the old 1200px cap
    // gave 381px columns and an ~18.8px fit; with the cap gone
    // the columns are 558px and the same content fits at
    // 19.6px. (19.6px, not the 23.4px from #133: the honest
    // estimator from #143 counts the content width inside
    // the panel padding — charsPerLine = floor(465.1 /
    // (f × 0.5)), lines = ceil(900 / charsPerLine), height =
    // 70 + title×1.1 + 54 + lines×f×1.55 + 92.8; at f = 19.6
    // the height is 899.1 (fits), at 19.7 it is 902.2 (does
    // not fit). The 92.8 is the wider panel padding from #138,
    // 2 × 46.4px — under the old 32px padding the same content
    // fitted at 21.8px. The 54 is the title gap after the
    // scaling audit (#213): 36px → 54px at 1920px, and the
    // columns are 558px, not 580px, because the screen
    // padding now scales too (48px → 80.8px). 20.2px was the
    // pre-#213 fit for the same content.)
    expect(layout(1920, 900, 3, 900).fontBodyPx).toBeCloseTo(19.6, 1);
    // Columns still cap at 3 — wider, not more numerous.
    expect(layout(1920, 900, 8).columns).toBe(3);
    expect(layout(2560, 900, 8).columns).toBe(3);
  });

  it('a 360px viewport is unchanged by the cap removal', () => {
    // The cap never bound below 1200px, so the small-viewport
    // layout is identical to before: same title, same fit.
    // (24.2px, not the 24.6px from #133: the honest estimator
    // from #143 counts the content width inside the panel
    // padding.)
    const small = layout(360, 800, 3, 120);
    expect(varPx(small, '--wd-font-title')).toBe(24);
    expect(small.fontBodyPx).toBeCloseTo(24.2, 1);
    expect(layout(360, 800, 8, 120).fontBodyPx).toBe(14);
  });
});

describe('root font size scaling (§7.3, issue #76)', () => {
  it('fontScaleFactor is (rootPx / 16), never below 1', () => {
    expect(fontScaleFactor(16)).toBe(1);
    expect(fontScaleFactor(20)).toBe(1.25);
    expect(fontScaleFactor(24)).toBe(1.5);
    expect(fontScaleFactor(32)).toBe(2);
    // A smaller root still gets the settled sizes — the deck
    // never renders below the 14px floor / 80px ceiling.
    expect(fontScaleFactor(12)).toBe(1);
    expect(fontScaleFactor(8)).toBe(1);
    // Non-finite or non-positive roots fall back to 16.
    expect(fontScaleFactor(NaN)).toBe(1);
    expect(fontScaleFactor(Infinity)).toBe(1);
    expect(fontScaleFactor(0)).toBe(1);
    expect(fontScaleFactor(-4)).toBe(1);
  });

  it('the 16px default root is identical to omitting rootFontSizePx', () => {
    const cases = [
      { w: 1440, h: 900, n: 1, chars: 120, zoom: 0 },
      { w: 360, h: 800, n: 6, chars: 120, zoom: 0 },
      { w: 768, h: 800, n: 3, chars: 42, zoom: 2 },
      { w: 1440, h: 900, n: 8, chars: 500, zoom: -4 },
    ] as const;
    for (const c of cases) {
      const lengths = Array.from({ length: c.n }, () => c.chars);
      const base = computeLayout({ containerWidth: c.w, containerHeight: c.h, panelCount: c.n, contentLengths: lengths, zoom: c.zoom });
      const scaled = computeLayout({ containerWidth: c.w, containerHeight: c.h, panelCount: c.n, contentLengths: lengths, zoom: c.zoom, rootFontSizePx: 16 });
      expect(scaled).toEqual(base);
    }
  });

  it('a larger root scales the ceiling case proportionally', () => {
    // One short panel fits at the ceiling at both roots:
    // 80px at the 16px root, 100px at the 20px root. (30
    // chars, not 42: a 42-char hero binds at 91.5px at the
    // 20px root under the honest fit from #143 — the bigger
    // title leaves less height for the body — so the
    // ceiling-scaling claim needs a panel short enough to
    // reach the ceiling at both roots.)
    const base = layout(1440, 900, 1, 30);
    const scaled = computeLayout({ containerWidth: 1440, containerHeight: 900, panelCount: 1, contentLengths: [30], rootFontSizePx: 20, isHero: true });
    expect(base.fontBodyPx).toBe(80);
    expect(scaled.fontBodyPx).toBe(100);
    expect(varPx(scaled, '--wd-font-body')).toBe(100);
    expect(varPx(scaled, '--wd-font-floor')).toBe(17.5);
    expect(varPx(scaled, '--wd-font-small')).toBe(17.5);
    // Title and code scale by the same 1.25×.
    expect(varPx(scaled, '--wd-font-title')).toBeCloseTo(varPx(base, '--wd-font-title') * 1.25, 1);
    expect(varPx(scaled, '--wd-font-code')).toBeCloseTo(varPx(base, '--wd-font-code') * 1.25, 1);
    // The fitted range keeps its 5.71× ratio: 100 / 17.5.
    expect(100 / 17.5).toBeCloseTo(80 / 14, 3);
  });

  it('a smaller root is clamped: identical to the default root', () => {
    const base = layout(1440, 900, 3, 120);
    const small = computeLayout({ containerWidth: 1440, containerHeight: 900, panelCount: 3, contentLengths: [120, 120, 120], rootFontSizePx: 12 });
    expect(small).toEqual(base);
  });

  it('a dense screen bottoms out at the scaled floor (the fit is height-constrained)', () => {
    // 8×120 chars at 360px: the fit is height-bound, so the
    // scaled body is NOT 1.25× the default fit — the bigger
    // title leaves less height for the body. What the scale
    // guarantees is the bounds: the size stays inside the
    // scaled [17.5, 100] range, and here it lands on the
    // scaled floor (the screen scrolls rather than shrinking
    // below it, §7.3).
    const scaled = computeLayout({ containerWidth: 360, containerHeight: 800, panelCount: 8, contentLengths: Array.from({ length: 8 }, () => 120), rootFontSizePx: 20 });
    expect(scaled.fontBodyPx).toBe(17.5);
    expect(varPx(scaled, '--wd-font-floor')).toBe(17.5);
  });

  it('zoom multiplies on top of the scaled size, bounded by the scaled floor below', () => {
    // The dense phone screen sits at the 17.5px scaled floor;
    // zooming out cannot take it below 17.5.
    const dense = { containerWidth: 360, containerHeight: 800, panelCount: 8, contentLengths: Array.from({ length: 8 }, () => 120), rootFontSizePx: 20 };
    const out = computeLayout({ ...dense, zoom: -4 });
    expect(out.fontBodyPx).toBe(17.5);
    for (const name of ['--wd-font-body', '--wd-font-title', '--wd-font-code', '--wd-font-small']) {
      expect(varPx(out, name)).toBeGreaterThanOrEqual(17.5);
    }
    // Zooming in multiplies the scaled fit (100px ceiling → 110px at +1).
    const zoomed = computeLayout({ containerWidth: 1440, containerHeight: 900, panelCount: 1, contentLengths: [30], zoom: 1, rootFontSizePx: 20, isHero: true });
    expect(zoomed.fontBodyPx).toBeCloseTo(110, 0);
  });

  it('fitFontSize honours passed bounds', () => {
    const input = { containerHeight: 900, contentLengths: [42], columns: 1, columnWidth: 1000, screenPadYPx: 16, titlePx: 56, gapTitlePx: 16, padPanelPx: 16, gapPanelPx: 16 };
    expect(fitFontSize({ ...input, fontFloorPx: 17.5, fontCeilingPx: 40 })).toBe(40);
    expect(fitFontSize({ ...input, contentLengths: [5000], fontFloorPx: 17.5, fontCeilingPx: 40 })).toBe(17.5);
    // Defaults unchanged.
    expect(fitFontSize(input)).toBe(80);
    expect(fitFontSize({ ...input, contentLengths: [5000] })).toBe(14);
  });
});

describe('video panel fit (§7.2, issue #163)', () => {
  it('a video panel is 16:9 at full panel content width', () => {
    // 429.3px column, 32px panel padding: (429.3 − 64) × 9/16.
    expect(VIDEO_ASPECT_RATIO).toBeCloseTo(16 / 9, 10);
    expect(videoHeightPx(429.3, 32, 900)).toBeCloseTo(205.5, 1);
    expect(videoHeightPx(330, 16, 844)).toBeCloseTo(167.7, 1);
    expect(videoHeightPx(660, 23.4, 800)).toBeCloseTo(345, 1);
  });

  it('the video height caps at the image max-height (min(45vh, 1000px))', () => {
    // A 1344px column would be 720px tall at 16:9 — the 45vh
    // cap (405px at 900px height) binds instead; at 2000px the
    // same cap binds. The 1000px cap binds only above 2222px
    // tall (45vh = 1000 there): at 2400px the player is 1000px,
    // not 1080px — the scaling audit raised the old 420px cap
    // (issue #213), so a 4K screen's video is 972px, not 420px.
    expect(videoHeightPx(1344, 32, 900)).toBe(405);
    expect(videoHeightPx(2000, 32, 900)).toBe(405);
    expect(videoHeightPx(1000, 32, 900)).toBe(405);
    expect(videoHeightPx(2000, 32, 2200)).toBe(990);
    expect(videoHeightPx(2000, 32, 2400)).toBe(1000);
  });

  it('the estimate counts a video panel at its fixed height, not its (empty) text length', () => {
    // Two panels in two columns at 40px body: the video row is
    // 205.5 + 64 padding, the 10-char text row is one line —
    // without the video the screen is 237px tall, with it 380.5px.
    const base = {
      fontBodyPx: 40,
      contentLengths: [0, 10],
      columns: 2,
      columnWidth: 429.3,
      screenPadYPx: 20,
      titlePx: 50,
      gapTitlePx: 16,
      padPanelPx: 32,
      gapPanelPx: 28,
    };
    expect(estimateScreenHeight(base)).toBeCloseTo(237, 1);
    expect(estimateScreenHeight({ ...base, videoPanels: [true, false], videoHeightPx: 205.5 })).toBeCloseTo(380.5, 1);
  });

  it('a captioned video panel counts the player plus its caption lines (issue #234)', () => {
    // A 46-char caption at 40px body is 3 lines (18 chars per
    // line in a 429.3px column, as in the test above): the video
    // row is 205.5 + 3×62 + 64 padding — the caption, not just
    // the player. Without the video the same screen is 361px
    // (the 3-line caption row binds); with a bare player the
    // old value holds (380.5px, pinned above).
    const base = {
      fontBodyPx: 40,
      contentLengths: [46, 10],
      columns: 2,
      columnWidth: 429.3,
      screenPadYPx: 20,
      titlePx: 50,
      gapTitlePx: 16,
      padPanelPx: 32,
      gapPanelPx: 28,
    };
    expect(estimateScreenHeight(base)).toBeCloseTo(361, 1);
    expect(estimateScreenHeight({ ...base, videoPanels: [true, false], videoHeightPx: 205.5 })).toBeCloseTo(566.5, 1);
  });

  it('the demo video screen fits smaller on a phone and tablet, and the videos still do not bind on a desktop', () => {
    // Three panels (two videos + a 200-char text panel), reserve
    // 64: on a phone and a tablet the two fixed video rows bind
    // the fit — without the video height the fit would believe
    // the panels are empty lines and the players would overflow.
    // On a desktop the text panel is taller than the videos, so
    // the text binds and the fit is unchanged by the videos
    // (video and no-video are equal at 1440px, 34.7px — lower
    // than the 35.2px before #213 because the title gap
    // (36 → 42px) and screen padding (48 → 61.6px) from the
    // scaling audit narrow the text columns further, like
    // every other 1440px fit). On a portrait tablet the videos bind harder
    // after #200: the players are full-width now (one column),
    // so each is 360px tall — the 45vh cap — and two of them
    // plus the text panel drive the fit to the 14px floor,
    // where the screen scrolls (§7.3). That is the designed
    // degradation, not a regression: a 340px-wide video on a
    // tablet would be the wrong trade, and the floor is where
    // the fit stops rather than shrinking text that is already
    // unreadable. The no-video number rises on the tablet
    // (29.1 → 34.7) because the text alone fits larger in one
    // wide column.
    const video = (w: number, h: number) =>
      computeLayout({
        containerWidth: w, containerHeight: h, panelCount: 3,
        contentLengths: [0, 0, 200], videoPanels: [true, true, false], reservedBottomPx: 64,
      }).fontBodyPx;
    const noVideo = (w: number, h: number) =>
      computeLayout({
        containerWidth: w, containerHeight: h, panelCount: 3,
        contentLengths: [0, 0, 200], reservedBottomPx: 64,
      }).fontBodyPx;
    expect(video(390, 844)).toBeCloseTo(18.7, 1);
    expect(noVideo(390, 844)).toBeCloseTo(29.6, 1);
    expect(video(768, 800)).toBe(14);
    expect(noVideo(768, 800)).toBeCloseTo(34.7, 1);
    expect(video(1440, 900)).toBeCloseTo(34.7, 1);
    expect(noVideo(1440, 900)).toBeCloseTo(34.7, 1);
  });

  it('a video-only hero fits at the ceiling: a fixed height needs no type', () => {
    // One video panel, no text anywhere: the fit has nothing to
    // size, and the fixed 405px player fits the screen — so the
    // ceiling, not the floor, and the video never crushes type
    // that does not exist.
    for (const [w, h] of [[1440, 900], [390, 844]] as const) {
      expect(
        computeLayout({
          containerWidth: w, containerHeight: h, panelCount: 1,
          contentLengths: [0], videoPanels: [true], reservedBottomPx: 64, isHero: true,
        }).fontBodyPx,
      ).toBe(80);
    }
  });

  it('a stack screen sizes type from its text panels only, video or not', () => {
    // The pile stretches and scrolls, so a video card's fixed
    // height is the pile's business, not the fit's: flagging a
    // panel as video changes nothing on a stack screen.
    const stack = (videoPanels?: boolean[]) =>
      computeLayout({
        containerWidth: 1440, containerHeight: 900, panelCount: 3,
        contentLengths: [0, 120, 80], videoPanels, reservedBottomPx: 64, isStack: true,
      }).fontBodyPx;
    expect(stack([true, false, false])).toBe(stack(undefined));
    expect(stack([true, false, false])).toBe(80);
  });
});

describe('hard-break blank line in the fit (§7.2, issue #341)', () => {
  // Same fixture as the video-panel estimate above (40px body,
  // two panels in two columns): without breaks the screen is
  // 237px tall — one line per panel (62px) plus 64px padding,
  // under a 40 + 55 + 16 title block.
  const base = {
    fontBodyPx: 40,
    contentLengths: [0, 10],
    columns: 2,
    columnWidth: 429.3,
    screenPadYPx: 20,
    titlePx: 50,
    gapTitlePx: 16,
    padPanelPx: 32,
    gapPanelPx: 28,
  };

  it('estimateScreenHeight adds one line-height per hard break', () => {
    // Two breaks in the first panel: its row is 3 lines tall
    // (1 text line + 2 blank lines) — 3×62 + 64 = 250, so the
    // screen is 40 + 55 + 16 + 250 = 361.
    expect(estimateScreenHeight({ ...base, hardBreaks: [2, 0] })).toBeCloseTo(361, 1);
    // Three breaks in the second panel bind instead.
    expect(estimateScreenHeight({ ...base, hardBreaks: [0, 3] })).toBeCloseTo(423, 1);
    // One break in each: both panels two lines, 2×62 + 64 = 188.
    expect(estimateScreenHeight({ ...base, hardBreaks: [1, 1] })).toBeCloseTo(299, 1);
    // Omitting hardBreaks changes nothing — the old 237 holds.
    expect(estimateScreenHeight(base)).toBeCloseTo(237, 1);
    expect(estimateScreenHeight({ ...base, hardBreaks: [0, 0] })).toBeCloseTo(237, 1);
  });

  it('a captioned video panel counts its breaks on top of its caption lines', () => {
    // The 46-char caption is 3 lines (see the #234 test above):
    // with two breaks the caption block is 5 lines — the video
    // row is 205.5 + 5×62 + 64 = 579.5, screen 690.5.
    const captioned = { ...base, contentLengths: [46, 10], videoPanels: [true, false], videoHeightPx: 205.5 };
    expect(estimateScreenHeight({ ...captioned, hardBreaks: [2, 0] })).toBeCloseTo(690.5, 1);
  });

  it('fitFontSize shrinks with breaks, and the fitted size still fits with them counted', () => {
    const geo = {
      containerHeight: 900,
      columns: 3,
      columnWidth: 381,
      screenPadYPx: 35,
      titlePx: 56,
      gapTitlePx: 36,
      padPanelPx: 32,
      gapPanelPx: 28,
    };
    const lengths = [200, 200, 200, 200];
    const plain = fitFontSize({ ...geo, contentLengths: lengths });
    const broken = fitFontSize({ ...geo, contentLengths: lengths, hardBreaks: [2, 2, 2, 2] });
    expect(broken).toBeLessThan(plain);
    expect(broken).toBeGreaterThan(14);
    // The broken fit really fits the reduced height, and one
    // pixel more would not — the fit is the largest fitting
    // size with the breaks counted, to 0.1px.
    expect(
      estimateScreenHeight({ ...geo, contentLengths: lengths, hardBreaks: [2, 2, 2, 2], fontBodyPx: broken }),
    ).toBeLessThanOrEqual(900);
    expect(
      estimateScreenHeight({ ...geo, contentLengths: lengths, hardBreaks: [2, 2, 2, 2], fontBodyPx: broken + 0.2 }),
    ).toBeGreaterThan(900);
    // Zero breaks are the same as omitting them.
    expect(fitFontSize({ ...geo, contentLengths: lengths, hardBreaks: [0, 0, 0, 0] })).toBe(plain);
  });

  it('computeLayout passes hardBreaks through to the fit and the measurement estimate', () => {
    const baseLayout = {
      containerWidth: 1440,
      containerHeight: 900,
      panelCount: 4,
      contentLengths: [200, 200, 200, 200],
    };
    const plain = computeLayout(baseLayout);
    const broken = computeLayout({ ...baseLayout, hardBreaks: [2, 2, 2, 2] });
    expect(broken.fontBodyPx).toBeLessThan(plain.fontBodyPx);
    // The measurement pass reuses the fit estimate (§7.4,
    // issue #269): it must carry the same breaks, or the
    // pass would shrink for a height the fit never promised.
    expect(broken.fitEstimate.hardBreaks).toEqual([2, 2, 2, 2]);
    expect(plain.fitEstimate.hardBreaks).toEqual([]);
    // Omitting hardBreaks changes nothing.
    expect(computeLayout({ ...baseLayout, hardBreaks: [0, 0, 0, 0] }).fontBodyPx).toBe(plain.fontBodyPx);
  });

  it('a stack fit uses the most breaks on any panel (issue #146)', () => {
    // The pile sizes type for the longest panel alone — and
    // its breaks are the most breaks on any panel, so a short
    // panel with many breaks never makes the fit smaller than
    // the tallest card needs. Conservative, like the length:
    // the fit with breaks on a short panel is the same as the
    // fit with the same breaks on the longest panel.
    const baseLayout = {
      containerWidth: 1440,
      containerHeight: 900,
      panelCount: 2,
      contentLengths: [400, 50],
      isStack: true,
    };
    const onLong = computeLayout({ ...baseLayout, hardBreaks: [3, 0] });
    const onShort = computeLayout({ ...baseLayout, hardBreaks: [0, 3] });
    expect(onLong.fontBodyPx).toBe(onShort.fontBodyPx);
    expect(onLong.fontBodyPx).toBeLessThan(computeLayout(baseLayout).fontBodyPx);
    expect(onLong.fitEstimate.hardBreaks).toEqual([3]);
  });
});

describe('line length (§2.3, issue #211)', () => {
  // The token's 45–75ch range is a design note for a single
  // column, not a fit input: the fit sizes type from the
  // total text, and characters-per-line is whatever the
  // content width inside the panel padding holds at that
  // size. The panel half IS wired — the 260px minimum
  // column holds >=30ch at the 14px floor — and this
  // describe pins both halves: the panel guarantee, its
  // boundary, and the single-column deviations with the
  // reasons they are not violations.
  //
  // Every number below is computed from the fit's own
  // estimator (`charsPerLine`, the function
  // `estimateScreenHeight` counts lines with), never
  // re-derived: if the estimator changes, these fail.

  const demoScreens = flatScreens(
    parseDeck(readFileSync(new URL('../../../examples/walkdown-itself.md', import.meta.url), 'utf8')),
  );

  // One screen of the demo deck, fitted exactly as the
  // renderer fits it (same inputs, same reserve).
  function deckLayout(screen: Screen, width: number, height: number): LayoutResult {
    return computeLayout({
      containerWidth: width,
      containerHeight: height,
      panelCount: screen.panels.length,
      contentLengths: screen.panels.map((p) => p.text.length),
      isStack: screen.reveal.effect === 'stack',
      maxColumns: screen.maxColumns,
      reservedBottomPx: fallbackReservePx(width),
      zoom: 0,
      rootFontSizePx: 16,
      videoPanels: screen.panels.map((p) => p.kind === 'video'),
      isHero: screen.panels.length === 1,
      longestWordLength: longestWordLength(screen.panels.map((p) => p.text)),
      longestHeadingWordLength: longestHeadingWordLength(screen.panels),
    });
  }

  // The width one column actually occupies in a result.
  function columnWidthOf(result: LayoutResult, width: number): number {
    const padX = varPx(result, '--wd-space-screen-x');
    const gap = varPx(result, '--wd-gap-panel');
    return (width - 2 * padX - (result.columns - 1) * gap) / result.columns;
  }

  // The fitted characters-per-line of the panel text: a
  // hero measures inside the 720px box at the 1.15x
  // rendered size, exactly as the fit does.
  function fittedCharsPerLine(screen: Screen, width: number, height: number): number {
    const result = deckLayout(screen, width, height);
    const isHero = screen.panels.length === 1;
    const fitColumnWidth = isHero
      ? Math.min(columnWidthOf(result, width), HERO_MAX_WIDTH_PX)
      : columnWidthOf(result, width);
    const renderedBody = isHero ? result.fontBodyPx * HERO_FONT_FACTOR : result.fontBodyPx;
    return charsPerLine(fitColumnWidth, varPx(result, '--wd-pad-panel'), renderedBody);
  }

  // The same screen at the body-size floor: what the panel
  // half promises. The column width and pad depend only on
  // the width, so the height is arbitrary.
  function floorCharsPerLine(screen: Screen, width: number): number {
    const result = deckLayout(screen, width, 900);
    return charsPerLine(columnWidthOf(result, width), varPx(result, '--wd-pad-panel'), FONT_FLOOR_PX);
  }

  it('charsPerLine is the estimator’s line length: content width inside the pad, 0.5em glyphs, floored, never below 1', () => {
    // 1440px, a 3-column panel: 426.1px column, 36.8px pad,
    // 37.7px body → 18ch. 360px, a fitted screen at the
    // 14px floor: 323.2px, 16px pad, 14px body → 41ch.
    // A dense 768px screen: 698.6px, 23.4px pad, 14px → 93ch.
    expect(charsPerLine(426.1, 36.8, 37.7)).toBe(18);
    expect(charsPerLine(323.2, 16, 14)).toBe(41);
    expect(charsPerLine(698.6, 23.4, 14)).toBe(93);
    // A column narrower than its padding still holds one
    // character — the floor is 1, not 0 (issue #143).
    expect(charsPerLine(100, 60, 80)).toBe(1);
  });

  it('estimateScreenHeight counts lines with charsPerLine — the extraction is a rename, not a change', () => {
    // One panel, 120 chars, 426.1px column, 36.8px pad,
    // 37.7px body: 18ch/line → 7 lines.
    const body = 37.7;
    const cpl = charsPerLine(426.1, 36.8, body);
    const expected =
      2 * 20 + 50 * 1.1 + 10 + Math.ceil(120 / cpl) * body * LINE_HEIGHT_BODY + 2 * 36.8;
    expect(
      estimateScreenHeight({
        fontBodyPx: body,
        contentLengths: [120],
        columns: 1,
        columnWidth: 426.1,
        screenPadYPx: 20,
        titlePx: 50,
        gapTitlePx: 10,
        padPanelPx: 36.8,
        gapPanelPx: 32.8,
      }),
    ).toBeCloseTo(expected, 0);
  });

  it('the four line-length constants are exported from the package index', () => {
    expect(walkdown.LINE_LENGTH_MIN_CH).toBe(45);
    expect(walkdown.LINE_LENGTH_IDEAL_CH).toBe(60);
    expect(walkdown.LINE_LENGTH_MAX_CH).toBe(75);
    expect(walkdown.LINE_LENGTH_PANEL_MIN_CH).toBe(30);
  });

  it('the 260px minimum column holds >=30ch at the 14px floor only up to 850px wide — the erosion above is pinned', () => {
    // 30ch at the floor needs 210px of text (30 × 14 × 0.5);
    // a 260px column holds 260 − 2×pad, so the guarantee
    // holds while the fluid pad is ≤25px — width ≤850px —
    // and erodes by a measured amount above. The doc's
    // "260px ⇒ ≥30ch" read without the floor was false;
    // this is the true boundary (§2.3, issue #211).
    const padAt = (width: number) =>
      clampPx(PAD_PANEL_MIN_PX, (PAD_PANEL_VW * width) / 100 + PAD_PANEL_PX, PAD_PANEL_MAX_PX);
    for (const width of [320, 360, 480, 768, 850]) {
      expect(charsPerLine(PANEL_MIN_WIDTH_PX, padAt(width), FONT_FLOOR_PX))
        .toBeGreaterThanOrEqual(LINE_LENGTH_PANEL_MIN_CH);
    }
    expect(charsPerLine(PANEL_MIN_WIDTH_PX, padAt(850), FONT_FLOOR_PX)).toBe(30);
    expect(charsPerLine(PANEL_MIN_WIDTH_PX, padAt(851), FONT_FLOOR_PX)).toBe(29);
    const eroded: Array<[number, number]> = [[905, 29], [1200, 28], [1440, 26], [1920, 23]];
    for (const [width, cpl] of eroded) {
      expect(charsPerLine(PANEL_MIN_WIDTH_PX, padAt(width), FONT_FLOOR_PX)).toBe(cpl);
    }
  });

  it('every multi-column column of the demo deck holds >=30ch at the floor (1440px and 1920px)', () => {
    // The token's panel half, measured on the real deck:
    // the narrowest multi-column column is 417.1px at
    // 1440px (49ch) and 557.9px at 1920px (66ch) — both
    // clear of the 30ch minimum with room to spare. Narrower
    // than the #211 values (426.1px/50ch, 579.7px/69ch)
    // because the screen padding now scales past 1200px
    // (#213): 48px → 61.6px at 1440px, 48px → 80.8px at
    // 1920px, so each column loses a share of it.
    for (const [width, minCpl] of [[1440, 49], [1920, 66]] as const) {
      const multi = demoScreens.filter((s) => deckLayout(s, width, 900).columns > 1);
      expect(multi.length).toBeGreaterThan(0);
      const worst = Math.min(...multi.map((s) => floorCharsPerLine(s, width)));
      expect(worst).toBe(minCpl);
      expect(worst).toBeGreaterThanOrEqual(LINE_LENGTH_PANEL_MIN_CH);
    }
  });

  it('a single column does not hold 45–75ch on the fitted result — hero, stack, phone, dense screen', () => {
    // The token's range is a design note for a single
    // column, not a fit input (§2.3): the fit sizes type
    // from the total text, so line length is its output.
    // Pinned with the reasons, so a future change to the
    // fit fails loudly instead of silently moving the
    // numbers.
    const sizes: Array<[number, number]> = [[360, 800], [768, 800], [1440, 900], [1920, 1080]];

    // The hero: one panel, large type in a 720px box — 13–14ch.
    const hero = demoScreens[0];
    expect(hero.panels).toHaveLength(1);
    expect(sizes.map(([w, h]) => fittedCharsPerLine(hero, w, h))).toEqual([13, 14, 14, 13]);

    // The stack: one column of short piles — 13ch on a phone,
    // 41ch on a projector, never near 45. (41ch, not the 43ch
    // from #211: the screen padding now scales past 1200px
    // (#213), so the single column is narrower at 1920px.)
    const stack = demoScreens.find((s) => s.reveal.effect === 'stack');
    expect(stack).toBeDefined();
    expect(sizes.map(([w, h]) => fittedCharsPerLine(stack!, w, h))).toEqual([13, 20, 31, 41]);

    // A phone holds at most 41ch on any screen of the deck —
    // the 45ch minimum cannot apply to narrow screens.
    const phoneMax = Math.max(...demoScreens.map((s) => fittedCharsPerLine(s, 360, 800)));
    expect(phoneMax).toBe(41);
    expect(phoneMax).toBeLessThan(LINE_LENGTH_MIN_CH);

    // The dense screens at 768px exceed the 75ch maximum:
    // small type (14px floor) across a wide single column.
    const dense = demoScreens.filter((s) =>
      ['When a screen is too tall', 'A video, right here'].includes(s.title ?? ''),
    );
    expect(dense).toHaveLength(2);
    for (const screen of dense) {
      expect(fittedCharsPerLine(screen, 768, 800)).toBe(93);
      expect(fittedCharsPerLine(screen, 768, 800)).toBeGreaterThan(LINE_LENGTH_MAX_CH);
    }
  });
});

describe('scaling audit (§4.1/§5, issue #213)', () => {
  // Samir's standing directive (2026-11-30): everything scales
  // up and down elegantly. The projector-scale fixes so far —
  // body to 80px, title to 120px, radius to a 64px max, pad/gap
  // maxima to bind at 4000px — left four caps that stopped
  // scaling at ~1200px wide (or ~933px tall), exactly where
  // the projector scale-up lives. This describe pins the
  // audit: the measured table, the new bind points, and the
  // proof that nothing changes below the old ones.
  //
  // Every number below is computed by the layout engine
  // itself (`computeLayout` vars, `spaceUnitPx`,
  // `videoHeightPx`, the generated constants) on the demo
  // deck — never re-derived — so a token change fails here.

  const demoScreens = flatScreens(
    parseDeck(readFileSync(new URL('../../../examples/walkdown-itself.md', import.meta.url), 'utf8')),
  );

  function deckLayout(screen: Screen, width: number, height: number): LayoutResult {
    return computeLayout({
      containerWidth: width,
      containerHeight: height,
      panelCount: screen.panels.length,
      contentLengths: screen.panels.map((p) => p.text.length),
      isStack: screen.reveal.effect === 'stack',
      maxColumns: screen.maxColumns,
      reservedBottomPx: fallbackReservePx(width),
      zoom: 0,
      rootFontSizePx: 16,
      videoPanels: screen.panels.map((p) => p.kind === 'video'),
      isHero: screen.panels.length === 1,
      longestWordLength: longestWordLength(screen.panels.map((p) => p.text)),
      longestHeadingWordLength: longestHeadingWordLength(screen.panels),
    });
  }

  // The nav-menu cap is a CSS string, not a number: parse the
  // px cap out of it, so the numeric table below reads the
  // token instead of a second copy of the value.
  const navCapPx = Number(/min\(50vh, ([0-9]+)px\)/.exec(NAV_MENU_MAX_HEIGHT_CSS)![1]);

  it('the four caps bind at ~4000px: measured spacing on the demo deck', () => {
    // Widths 360 / 768 / 1440 / 1920 / 2560 / 3840, heights
    // 800 / 800 / 900 / 1080 / 1440 / 2160 (16:9 from 1440
    // up). The hero screen carries the table — its fitted
    // body and title sit alongside, so the audit reads as
    // one picture: the spacing grows while the type grows.
    const sizes: Array<[number, number]> = [[360, 800], [768, 800], [1440, 900], [1920, 1080], [2560, 1440], [3840, 2160]];
    const hero = demoScreens[0];
    expect(hero.panels).toHaveLength(1);
    const rows = sizes.map(([w, h]) => {
      const r = deckLayout(hero, w, h);
      return {
        space: spaceUnitPx(w),
        gapTitle: varPx(r, '--wd-gap-title'),
        padX: varPx(r, '--wd-space-screen-x'),
        padY: varPx(r, '--wd-space-screen-y'),
        // The image cap, as the fit sees it: a 2000px column
        // is 16:9-taller than any cap, so the video height is
        // the cap itself (45vh, capped at the px bound).
        imageCap: videoHeightPx(2000, 0, h),
        navCap: Math.min((50 * h) / 100, navCapPx),
        shadow: clampPx(
          walkdown.SHADOW_BLUR_MIN_PX,
          (walkdown.SHADOW_BLUR_VW * w) / 100 + walkdown.SHADOW_BLUR_PX,
          walkdown.SHADOW_BLUR_MAX_PX,
        ),
        body: r.fontBodyPx,
        title: varPx(r, '--wd-font-title'),
      };
    });
    // Space unit: 16px cap → 44px (1vw + 4 binds at 4000px).
    expect(rows.map((r) => r.space)).toEqual([8, 11.7, 18.4, 23.2, 29.6, 42.4]);
    // Title gap: 36px cap → 106px (2.5vw + 6 binds at 4000px).
    expect(rows.map((r) => r.gapTitle)).toEqual([16, 25.2, 42, 54, 70, 102]);
    // Screen padding, inline: 48px cap → 164px (4vw + 4 binds at 4000px).
    expect(rows.map((r) => r.padX)).toEqual([18.4, 34.7, 61.6, 80.8, 106.4, 157.6]);
    // Screen padding, block: 48px cap → 75px (3vh + 8 binds at 2233px tall, a ~4000px-wide 16:9 screen).
    expect(rows.map((r) => r.padY)).toEqual([32, 32, 35, 40.4, 51.2, 72.8]);
    // Image max-height: 420px cap → 1000px (45vh binds at 2222px tall; at 3840×2160 the image is 972px).
    expect(rows.map((r) => r.imageCap)).toEqual([360, 360, 405, 486, 648, 972]);
    // Nav-menu cap: 420px cap → 1125px (50vh binds at 2250px tall, a ~4000px-wide 16:9 screen).
    expect(rows.map((r) => r.navCap)).toEqual([400, 400, 450, 540, 720, 1080]);
    // Shadow blur: hardcoded 16px cap → tokenized 44px cap (1vw + 4 binds at 4000px).
    // Unrounded, unlike the space unit: the blur is pure CSS,
    // so the browser evaluates the formula, not the engine's
    // one-decimal rounding (11.68, not 11.7, at 768px).
    expect(rows.map((r) => r.shadow)).toEqual([8, 11.68, 18.4, 23.2, 29.6, 42.4]);
    // The fitted type alongside: the hero body at 1440px is
    // 77.9px, not the 79.5px before the audit — the gap and
    // padding now scale, so the height-bound fit pays for the
    // room. Every other width is unchanged (below the old
    // bind points, or at the ceiling).
    expect(rows.map((r) => r.body)).toEqual([38.9, 77.5, 77.9, 80, 80, 73.6]);
    expect(rows.map((r) => r.title)).toEqual([24, 34.6, 56.1, 71.4, 91.9, 120]);
  });

  it('nothing changes below the old bind points', () => {
    // The audit raises maxima only: at or below the old
    // bind points the values are the old values, exactly.
    // Space unit: old cap bound at 1200px (1vw + 4 = 16).
    expect(spaceUnitPx(360)).toBe(8);
    expect(spaceUnitPx(768)).toBeCloseTo(11.7, 1);
    expect(spaceUnitPx(1200)).toBe(16);
    // Title gap: old cap bound at 1200px (2.5vw + 6 = 36).
    expect(varPx(deckLayout(demoScreens[0], 1200, 800), '--wd-gap-title')).toBe(36);
    // Screen padding, inline: old cap bound at 1100px (4vw + 4 = 48).
    expect(varPx(deckLayout(demoScreens[0], 1100, 800), '--wd-space-screen-x')).toBe(48);
    // Screen padding, block: old cap bound at 1333px tall (3vh + 8 = 48).
    expect(varPx(layout(1440, 1333, 3), '--wd-space-screen-y')).toBe(48);
    // Image cap: old cap bound at 933px tall (45vh = 420).
    expect(videoHeightPx(2000, 0, 800)).toBe(360);
    expect(videoHeightPx(2000, 0, 900)).toBe(405);
    expect(videoHeightPx(2000, 0, 933)).toBe(419.9);
    // Nav-menu cap: old cap bound at 840px tall (50vh = 420).
    expect(Math.min((50 * 840) / 100, navCapPx)).toBe(420);
    // Shadow blur: same min and preferred as the hardcoded
    // clamp, so below 1200px the shadow is byte-identical.
    expect([walkdown.SHADOW_BLUR_MIN_PX, walkdown.SHADOW_BLUR_VW, walkdown.SHADOW_BLUR_PX]).toEqual([8, 1, 4]);
    expect(clampPx(8, (1 * 1200) / 100 + 4, 44)).toBe(16);
  });

  it('the shadow-blur and raised-cap constants are exported from the package index', () => {
    expect([
      walkdown.SHADOW_BLUR_MIN_PX,
      walkdown.SHADOW_BLUR_VW,
      walkdown.SHADOW_BLUR_PX,
      walkdown.SHADOW_BLUR_MAX_PX,
    ]).toEqual([8, 1, 4, 44]);
    expect(IMAGE_MAX_HEIGHT_VH).toBe(45);
    expect(IMAGE_MAX_HEIGHT_PX).toBe(1000);
    expect(NAV_MENU_MAX_HEIGHT_CSS).toBe('min(50vh, 1125px)');
    expect(navCapPx).toBe(1125);
  });
});

describe('monospace fit (issue #226)', () => {
  it('the estimator knows the two advances: 0.5em proportional, 0.6em monospace', () => {
    // The constants are the estimator's two glyph widths: a
    // proportional glyph averages 0.5em, a monospace glyph is
    // 0.6em by construction. The 0.6em is not a new guess —
    // the code comment in `codeSizePx` already asserts it
    // (code at 0.85× has effective advance ~0.85 × 0.6em).
    expect(AVG_CHAR_WIDTH_EM).toBe(0.5);
    expect(MONO_CHAR_WIDTH_EM).toBe(0.6);
    expect(themeAvgCharWidthEm('terracotta')).toBe(0.6);
    for (const theme of ['light', 'dark', 'ocean', 'rose'] as const) {
      expect(themeAvgCharWidthEm(theme)).toBe(0.5);
    }
    // The width follows MONOSPACE_THEMES, not a hard-coded
    // theme name: a theme joins the monospace list by adopting
    // the monospace stack (pinned in tokens.test.ts).
    expect(walkdown.MONOSPACE_THEMES).toEqual(['terracotta']);
  });

  it('charsPerLine counts fewer characters per line in monospace', () => {
    // A 381px column, 32px panel padding, 20px type: the
    // content width is 317px — 31 characters at the 0.5em
    // advance, 26 at the 0.6em advance. Fitting monospace at
    // 0.5em would count five characters per line that do not
    // exist and pick a size that clips.
    expect(charsPerLine(381, 32, 20)).toBe(31);
    expect(charsPerLine(381, 32, 20, 0.6)).toBe(26);
    // The default is the proportional advance: omitting the
    // width changes nothing for existing callers.
    expect(charsPerLine(381, 32, 20, AVG_CHAR_WIDTH_EM)).toBe(31);
  });

  it('a monospace deck fits smaller than the same content in a proportional font', () => {
    // Four panels of 200 characters, 3 columns of 381px: the
    // proportional fit is 23.2px; the monospace fit is 21.1px
    // — the same content needs more lines at the wider
    // advance, so the fit shrinks. The monospace fit is still
    // the largest fitting size: it fits at 21.1px, and 0.2px
    // more does not.
    const geo = {
      containerHeight: 900,
      columns: 3,
      columnWidth: 381,
      screenPadYPx: 35,
      titlePx: 56,
      gapTitlePx: 36,
      padPanelPx: 32,
      gapPanelPx: 28,
    };
    const fit = fitFontSize({ ...geo, contentLengths: [200, 200, 200, 200] });
    const fitMono = fitFontSize({ ...geo, contentLengths: [200, 200, 200, 200], avgCharWidthEm: 0.6 });
    expect(fit).toBe(23.2);
    expect(fitMono).toBe(21.1);
    expect(fitMono).toBeLessThan(fit);
    expect(
      estimateScreenHeight({ ...geo, columns: 3, columnWidth: 381, contentLengths: [200, 200, 200, 200], fontBodyPx: fitMono, avgCharWidthEm: 0.6 }),
    ).toBeLessThanOrEqual(900);
    expect(
      estimateScreenHeight({ ...geo, columns: 3, columnWidth: 381, contentLengths: [200, 200, 200, 200], fontBodyPx: fitMono + 0.2, avgCharWidthEm: 0.6 }),
    ).toBeGreaterThan(900);
    // Omitting the width is the proportional fit.
    expect(fitFontSize({ ...geo, contentLengths: [200, 200, 200, 200], avgCharWidthEm: 0.5 })).toBe(fit);
  });

  it('the longest-word bound is tighter in monospace, but the heading bound is not', () => {
    // A 20-character word in a 381px column (317px content
    // width): at 0.5em the word allows 31.7px, at 0.6em it
    // allows 26.4px — the word bound follows the theme's
    // advance, or a long monospace word clips at the fitted
    // size. The heading bound does NOT take the theme width:
    // headings render bold at the 0.65em advance, which
    // already covers a 0.6em monospace word.
    const geo = {
      containerHeight: 900,
      columns: 1,
      columnWidth: 381,
      screenPadYPx: 35,
      titlePx: 56,
      gapTitlePx: 36,
      padPanelPx: 32,
      gapPanelPx: 28,
    };
    expect(fitFontSize({ ...geo, contentLengths: [30], longestWordLength: 20 })).toBe(31.7);
    expect(fitFontSize({ ...geo, contentLengths: [30], longestWordLength: 20, avgCharWidthEm: 0.6 })).toBe(26.4);
    const heading = { ...geo, contentLengths: [30], longestHeadingWordLength: 10 };
    expect(fitFontSize(heading)).toBe(fitFontSize({ ...heading, avgCharWidthEm: 0.6 }));
  });

  it('computeLayout threads the theme width through, and the default is unchanged', () => {
    // Four panels of 200 characters at 1440×900: the
    // proportional fit is 23.6px, the monospace fit 22.3px.
    // Passing 0.5 explicitly is the default fit — omitting
    // the width changes nothing for existing callers.
    const base = { containerWidth: 1440, containerHeight: 900, panelCount: 4, contentLengths: [200, 200, 200, 200] };
    expect(computeLayout(base).fontBodyPx).toBe(23.6);
    expect(computeLayout({ ...base, avgCharWidthEm: 0.6 }).fontBodyPx).toBe(22.3);
    expect(computeLayout({ ...base, avgCharWidthEm: 0.5 }).fontBodyPx).toBe(computeLayout(base).fontBodyPx);
  });
});
