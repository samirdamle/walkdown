/**
 * Layout engine (spec §7.2, docs/design-policies.md §2–§6).
 *
 * Pure function of (panel count, content lengths, container
 * size) → CSS variables + column count. It measures the
 * container (not necessarily the window — a deck can be
 * embedded), chooses columns and a type scale, and emits
 * layout as CSS variables; CSS does the distribution. No JS
 * measuring per frame. Re-run on resize (Phase 3, via
 * ResizeObserver, debounced), on screen change, and on zoom
 * change — never on step change: the fit is computed once per
 * screen from the TOTAL content of all its panels, and the
 * fitted size is fixed for that screen, so revealing another
 * panel never changes the type size.
 *
 * Body type is content-fit (§2.2): the engine chooses the
 * largest body size whose estimated screen height fits the
 * container, between the floor and the ceiling (14px / 80px at
 * the 16px default root; both scale with the user's root font
 * size, §7.3, so the range keeps its 5.71× ratio), after
 * reserving the bottom controls' height plus clearance (see
 * `reservedBottomPx`). The estimate is conservative (average
 * glyph ≈ 0.5em for proportional text, 0.6em for a
 * monospace-body theme — `themeAvgCharWidthEm`, issue #226;
 * line-height 1.55); the renderer measures for real and
 * shrinks further if the estimate was optimistic.
 *
 * Degradation (§7.3, §7.5): type never goes below the floor
 * (14px at the default root, root-scaled above it) — when even
 * the floor does not fit, the floor wins and the screen scrolls.
 * That is correct behaviour, not a bug.
 */
import {
  COLS_MAX,
  FONT_BODY_MAX_PX,
  FONT_CODE_MIN_PX,
  FONT_CODE_RATIO,
  FONT_FLOOR_PX,
  FONT_SMALL_PX,
  FONT_TITLE_MAX_PX,
  FONT_TITLE_MIN_PX,
  FONT_TITLE_PX,
  FONT_TITLE_VW,
  GAP_PANEL_MAX_PX,
  GAP_PANEL_MIN_PX,
  GAP_PANEL_PX,
  GAP_PANEL_VW,
  GAP_TITLE_MAX_PX,
  GAP_TITLE_MIN_PX,
  GAP_TITLE_PX,
  GAP_TITLE_VW,
  HERO_MAX_HEIGHT_PX,
  HERO_MAX_WIDTH_PX,
  HERO_MIN_HEIGHT_PX,
  HERO_MIN_HEIGHT_VH,
  IMAGE_MAX_HEIGHT_PX,
  IMAGE_MAX_HEIGHT_VH,
  LINE_HEIGHT_BODY,
  LINE_HEIGHT_TITLE,
  MONOSPACE_THEMES,
  PAD_PANEL_MAX_PX,
  PAD_PANEL_MIN_PX,
  PAD_PANEL_PX,
  PAD_PANEL_VW,
  PANEL_MIN_WIDTH_PX,
  PORTRAIT_SINGLE_COL_MAX_WIDTH_PX,
  RADIUS_MAX_PX,
  RADIUS_MIN_PX,
  RADIUS_PX,
  RADIUS_VW,
  SPACE_MAX_PX,
  SPACE_MIN_PX,
  SPACE_PX,
  SPACE_SCREEN_X_MAX_PX,
  SPACE_SCREEN_X_MIN_PX,
  SPACE_SCREEN_X_PX,
  SPACE_SCREEN_X_VW,
  SPACE_SCREEN_Y_MAX_PX,
  SPACE_SCREEN_Y_MIN_PX,
  SPACE_SCREEN_Y_PX,
  SPACE_SCREEN_Y_VH,
  SPACE_VW,
} from './tokens.js';
import { zoomFactor } from './model.js';
import type { LayoutInput, LayoutResult, Panel, Theme } from './types.js';

/** Re-exported so the public import path is unchanged (the constant now lives in tokens.generated.ts, from `--wd-font-body` max, Proposal). */
export { FONT_BODY_MAX_PX };

export function clampPx(min: number, preferred: number, max: number): number {
  return Math.min(max, Math.max(min, preferred));
}

/**
 * Root-font scale factor (§7.3, issue #76): the factor by
 * which the fitted type scales with the user's root font size
 * — `(rootPx / 16)`, never below 1. A larger browser default
 * (or OS text scaling) gets a proportionally larger deck; a
 * smaller root still gets the settled 14px floor / 80px
 * ceiling, never smaller. Non-finite or non-positive roots
 * fall back to the 16px default.
 */
export function fontScaleFactor(rootFontSizePx: number): number {
  const root = Number.isFinite(rootFontSizePx) && rootFontSizePx > 0 ? rootFontSizePx : 16;
  return Math.max(1, root / 16);
}

/** Average glyph width, in em — the estimation constant (§7.4). */
export const AVG_CHAR_WIDTH_EM = 0.5;

/**
 * Average glyph width of MONOSPACE text, in em — the
 * estimation constant for monospace-body themes (issue #226).
 * A monospace advance is 0.6em by construction (every glyph
 * the same width); the code comment in `codeSizePx` already
 * asserts it (code at 0.85× has effective advance
 * ~0.85 × 0.6em ≈ 0.51em, in line with the 0.5em average).
 * The fit reads it through `themeAvgCharWidthEm`, never by
 * naming a theme — a theme joins MONOSPACE_THEMES by adopting
 * the monospace stack, and the estimator follows.
 */
export const MONO_CHAR_WIDTH_EM = 0.6;

/**
 * The estimator's average glyph width for a theme (issue
 * #226): 0.6em when the theme's body font is the monospace
 * stack, 0.5em otherwise. The renderer passes this into the
 * fit, so a monospace deck is fitted at its real advance —
 * fitting it at 0.5em would count ~20% more characters per
 * line than exist and pick a size that clips, leaving the
 * measurement pass to shrink it back down. The heading word
 * bound needs no such parameter: headings render bold at the
 * 0.65em bold advance, which already covers a 0.6em monospace
 * word.
 */
export function themeAvgCharWidthEm(theme: Theme): number {
  return MONOSPACE_THEMES.includes(theme) ? MONO_CHAR_WIDTH_EM : AVG_CHAR_WIDTH_EM;
}

/**
 * Average glyph width of BOLD text, in em — the estimation
 * constant for heading words (issue #178). Headings render
 * bold, and bold advances are wider than the 0.5em body
 * average: measured 2026-12-02 with fontTools on the word
 * "Walkdown" at weight 700 — Inter Bold 4.959em (0.620
 * em/char), Open Sans Bold 4.858em (0.607 em/char), the two
 * fonts a panel heading can render in (the renderer default
 * is Inter; the sample deck overrides the title family to
 * Open Sans). 0.65 covers both with margin. Regular-weight
 * mixed-case text measures 0.506–0.510 em/char in both fonts,
 * so the 0.5em body average stands.
 */
export const BOLD_CHAR_WIDTH_EM = 0.65;

/**
 * Panel-heading sizes, as factors of the panel's font size
 * (issue #178). The renderer's stylesheet sets these exact
 * factors in em — the sizes are explicit, never the browser's
 * default — and the fit reads them here, so the two agree
 * (pinned by a renderer test). h2 is 1.25, not the 1.5em UA
 * default the hero used to inherit: at 1.5 the hero's body
 * collapsed to 35.5px on a phone to fit the heading word,
 * while 1.25 keeps the body at 42.6px for the same absolute
 * heading size — the word's width fixes the heading's size,
 * the ratio only trades body against heading. h1 never occurs
 * in a panel (`#` demotes to h2, §2.3) but is listed so the
 * scale is complete.
 */
export const HEADING_FONT_FACTORS: Readonly<Record<number, number>> = {
  1: 1.5,
  2: 1.25,
  3: 1.125,
  4: 1,
  5: 0.875,
  6: 0.75,
};

/**
 * The hero panel's rendered size is 1.15× the fitted body
 * size (`.wd-screen--hero .wd-panel` in the renderer's
 * stylesheet, design-policies §4.3) — the fit must account
 * for it, or a hero screen fits at the ceiling and clips
 * (issue #143: the 80px fit renders at 92px on the first
 * screen). The renderer passes `isHero` to `computeLayout`
 * for a one-panel screen; the fit then evaluates the
 * estimate at the multiplied size. The CSS literal and this
 * constant are pinned to agree by a renderer test.
 */
export const HERO_FONT_FACTOR = 1.15;

/**
 * Length (characters) of the longest unbreakable word in the
 * screen's plain text — the word that bounds the fit from
 * above when it is wider than a line (issue #143): a word
 * cannot wrap, so a size that makes the longest word wider
 * than the panel's content width clips no matter how short
 * the text is overall. Words are whitespace-separated runs;
 * a panel with no words (or no panels) has no bound (0).
 */
export function longestWordLength(texts: string[]): number {
  let longest = 0;
  for (const text of texts) {
    for (const word of text.split(/\s+/)) {
      if (word.length > longest) longest = word.length;
    }
  }
  return longest;
}

/**
 * Longest heading word on the screen, in EFFECTIVE body
 * characters (issue #178): for each heading block, the
 * longest word's length times the rendered heading level's
 * size factor — the size the word actually renders at,
 * relative to body text. The rendered level is the level the
 * markdown renderer emits (`#` demotes to h2, §2.3), read
 * from the block's markdown; a block with no `#` prefix
 * cannot occur (the parser only makes heading blocks from
 * `#`-led lines) and falls back to h2. The caller multiplies
 * by `BOLD_CHAR_WIDTH_EM`, not the 0.5em body average —
 * headings render bold, and the fit's word bound must use
 * the bold advance, or a bold heading word clips even when
 * the bound says it fits (the hero's "Walkdown" did exactly
 * that at 46.2px: 8 chars × 1.5em × 0.5em said 319px, the
 * real bold word is ~390px). Panels with no headings return
 * 0 — the body word bound covers them.
 */
export function longestHeadingWordLength(panels: Panel[]): number {
  let longest = 0;
  for (const panel of panels) {
    for (const block of panel.blocks) {
      if (block.type !== 'heading') continue;
      const level = /^#{1,6}/.exec(block.markdown)?.[0].length ?? 2;
      const factor = HEADING_FONT_FACTORS[Math.max(2, level)] ?? 1;
      for (const word of block.text.split(/\s+/)) {
        const effective = word.length * factor;
        if (effective > longest) longest = effective;
      }
    }
  }
  return longest;
}

export interface ScreenHeightEstimate {
  fontBodyPx: number;
  /** Plain-text lengths of the panels being fitted (all panels on the screen). */
  contentLengths: number[];
  /**
   * Which panels are video panels (issue #163), parallel to
   * `contentLengths`: a video panel's height is its fixed player
   * height (`videoHeightPx`) plus the height of its caption
   * text, when it has one (issue #234) — a bare player has no
   * text, so for it the fixed height is the whole height.
   */
  videoPanels?: boolean[];
  /** Fixed player height (CSS px) for a video panel — see `videoHeightPx`. */
  videoHeightPx?: number;
  /**
   * Hard breaks per panel (issue #341), parallel to
   * `contentLengths`: each hard break renders as a blank line
   * (§3.2, `<br><br>`), so it adds one line-height of panel
   * height on top of the lines the plain-text length counts.
   * Without it the fit would pick a size that overflows by one
   * line per break. Default: no breaks — omitting it changes
   * nothing for existing callers.
   */
  hardBreaks?: number[];
  /**
   * Average glyph width, in em, for the text being fitted
   * (issue #226): 0.5em for proportional body text, 0.6em for
   * a monospace-body theme (`themeAvgCharWidthEm`). Default
   * 0.5 — omitting it changes nothing for existing callers.
   */
  avgCharWidthEm?: number;
  columns: number;
  columnWidth: number;
  screenPadYPx: number;
  titlePx: number;
  gapTitlePx: number;
  padPanelPx: number;
  gapPanelPx: number;
  /**
   * Authored arrangement (§2.9, issue #379): each panel's
   * resolved width (its column share, or full width when
   * stacked / outside a region) and the vertical blocks in
   * document order — a block is columns of panel indexes; its
   * height is the tallest column (rows content-sized, D11).
   * A full-width panel is a one-column block; a stacked
   * region contributes one block per panel. Absent = the
   * engine grid (`columns` × `columnWidth`).
   */
  arrangement?: { panelWidths: number[]; blocks: number[][][] };
  /** Fixed player height per panel (authored widths differ per panel), parallel to `contentLengths`. Overrides `videoHeightPx` per panel. */
  videoHeightsPx?: number[];
}

/**
 * Estimated total screen height at a given body size (§7.4):
 * title + one row per row of panels, each panel's height from
 * its content length at that size (average glyph ≈ 0.5em,
 * line-height 1.55). Conservative by design: underestimating
 * would clip, overestimating only scrolls sooner. The
 * renderer measures for real and corrects it.
 */
/**
 * Characters per line of body text in a column (issue #211):
 * the estimator's line length — the content width inside the
 * panel padding, divided by the average glyph advance (0.5em
 * of the body size for proportional text, 0.6em for a
 * monospace-body theme — `avgCharWidthEm`, issue #226),
 * floored, never below 1. This is the function
 * `estimateScreenHeight` counts lines with, factored out so
 * the layout-engine check (§2.3) can measure the same value
 * the fit used — one definition, not two that can drift.
 * It is a measurement, not an input: the fit does not cap or
 * target it (there is no 60ch cap in the estimator — see
 * design-policies §2.2, issue #211), so a short or long line
 * is the fit's output, and the check in `layout.test.ts` pins
 * what the fitted result actually is.
 */
export function charsPerLine(
  columnWidth: number,
  padPanelPx: number,
  fontBodyPx: number,
  avgCharWidthEm: number = AVG_CHAR_WIDTH_EM,
): number {
  const contentWidth = Math.max(1, columnWidth - 2 * padPanelPx);
  return Math.max(1, Math.floor(contentWidth / (fontBodyPx * avgCharWidthEm)));
}

export function estimateScreenHeight(e: ScreenHeightEstimate): number {
  // The line width is the content width INSIDE the panel
  // padding — a character at the panel's edge is not
  // available for text (issue #143: the estimate used the
  // full column width, so it counted ~2 characters per line
  // that do not exist). And the floor is 1, not 10: at a
  // large fitted size on a narrow screen the real
  // characters-per-line is 8, and flooring at 10 made the
  // fit believe 50 characters were 5 lines when they are 7.
  // Both live in `charsPerLine` above; this is its one caller.
  // The average glyph advance is the theme's
  // (`avgCharWidthEm`, issue #226): a monospace deck counts
  // fewer characters per line at the same size, so it needs
  // more lines — the estimate must know the font, or it
  // underestimates the height and the fit picks a size that
  // clips (the measurement pass would shrink it back, but
  // the fit's job is to land right first time).
  const avgChar = e.avgCharWidthEm ?? AVG_CHAR_WIDTH_EM;
  const cpl = charsPerLine(e.columnWidth, e.padPanelPx, e.fontBodyPx, avgChar);
  const panelHeights = (e.contentLengths.length > 0 ? e.contentLengths : [0]).map((len, i) => {
    // Authored panels measure characters-per-line at their
    // resolved width (§2.9): a narrow column wraps sooner.
    const panelCpl = e.arrangement
      ? charsPerLine(e.arrangement.panelWidths[i] ?? e.columnWidth, e.padPanelPx, e.fontBodyPx, avgChar)
      : cpl;
    // A video panel is a fixed-height player (issue #163), not
    // text: its height is the player height plus the panel
    // padding, whatever the fitted size — plus the height of
    // its caption when it has one (issue #234: a paragraph and
    // a code block may ride in the video's panel). Its text
    // length is 0 for a bare player, so without the fixed height
    // the fit would believe the panel is one empty line tall
    // and the video would overflow the screen; with a caption
    // the fixed height alone would undercount by the caption,
    // so the caption's lines count at body size like any text.
    // The code block in the panel adds one line at code size
    // (0.85× body); the estimator counts a code panel as one
    // body line already, and the measurement pass (§7.4) is
    // the authority for the last line either way.
    // A hard break is a blank line (§3.2, issue #341): one
    // extra line-height per break, on top of the lines the
    // plain-text length counts — the break itself is not in
    // the length (`plainText` drops it), so without this the
    // estimate would be short by one line per break.
    const breaks = Math.max(0, e.hardBreaks?.[i] ?? 0);
    const videoH = e.videoHeightsPx?.[i] ?? e.videoHeightPx ?? 0;
    if (e.videoPanels?.[i] === true && videoH > 0) {
      const lines = Math.ceil(len / panelCpl);
      return videoH + (lines + breaks) * e.fontBodyPx * LINE_HEIGHT_BODY + 2 * e.padPanelPx;
    }
    const lines = Math.max(1, Math.ceil(len / panelCpl));
    return (lines + breaks) * e.fontBodyPx * LINE_HEIGHT_BODY + 2 * e.padPanelPx;
  });
  let height = 2 * e.screenPadYPx + e.titlePx * 1.1 + e.gapTitlePx;
  if (e.arrangement) {
    // Authored blocks (§2.9): a block is as tall as its
    // tallest column; rows inside a column are content-sized
    // with the panel gap between them (D11).
    e.arrangement.blocks.forEach((block, b) => {
      const colHeights = block.map((col) =>
        col.reduce((sum, i) => sum + (panelHeights[i] ?? 0), 0) + Math.max(0, col.length - 1) * e.gapPanelPx,
      );
      height += Math.max(...colHeights, 0);
      if (b < e.arrangement!.blocks.length - 1) height += e.gapPanelPx;
    });
    return height;
  }
  const rows = Math.ceil(panelHeights.length / e.columns);
  for (let r = 0; r < rows; r++) {
    const rowPanels = panelHeights.slice(r * e.columns, (r + 1) * e.columns);
    height += Math.max(...rowPanels, 0);
    if (r < rows - 1) height += e.gapPanelPx;
  }
  return height;
}

export interface FitFontSizeInput {
  containerHeight: number;
  /** Plain-text lengths of the panels being fitted (all panels on the screen). */
  contentLengths: number[];
  /**
   * Which panels are video panels (issue #163), parallel to
   * `contentLengths` — see `ScreenHeightEstimate`.
   */
  videoPanels?: boolean[];
  /** Fixed player height (CSS px) for a video panel — see `videoHeightPx`. */
  videoHeightPx?: number;
  /**
   * Hard breaks per panel (issue #341), parallel to
   * `contentLengths` — see `ScreenHeightEstimate`.
   */
  hardBreaks?: number[];
  /**
   * Height (CSS px) reserved at the bottom of the screen for the
   * navigation controls plus a small clearance (§7.2). Subtracted
   * from the container height before fitting, so the fitted text
   * never runs underneath the bottom controls. Default 0.
   */
  reservedBottomPx?: number;
  columns: number;
  columnWidth: number;
  screenPadYPx: number;
  titlePx: number;
  gapTitlePx: number;
  padPanelPx: number;
  gapPanelPx: number;
  /**
   * Floor / ceiling for the fit (CSS px). Default the settled
   * 14px floor / 80px ceiling; the renderer passes the
   * root-scaled bounds (§7.3), so the fitted range keeps its
   * 5.71× ratio at any root size.
   */
  fontFloorPx?: number;
  fontCeilingPx?: number;
  /**
   * Hero multiplier (§4.3, issue #143): the panel's rendered
   * size is `fontBodyPx × heroFactor` on a hero screen, so
   * the estimate runs at the multiplied size — a fit of 80px
   * that renders at 92px is not a fit at all. Default 1
   * (no multiplier, every non-hero screen).
   */
  heroFactor?: number;
  /**
   * Average glyph width, in em, for the text being fitted
   * (issue #226) — see `ScreenHeightEstimate`: 0.5em for
   * proportional body text, 0.6em for a monospace-body theme.
   * The body-word bound divides by it below, and the height
   * estimate receives it. Default 0.5 — omitting it changes
   * nothing for existing callers. The heading-word bound
   * does NOT use it: headings render bold at the 0.65em bold
   * advance, which already covers a 0.6em monospace word.
   */
  avgCharWidthEm?: number;
  /**
   * Longest unbreakable word on the screen, in characters
   * (from `longestWordLength`, issue #143). It caps the fit:
   * the longest word at the fitted size must fit one line of
   * the panel's content width, or the word clips. Default 0
   * (no word bound — the caller has no word information).
   */
  longestWordLength?: number;
  /**
   * Longest HEADING word on the screen, in effective body
   * characters (from `longestHeadingWordLength`, issue
   * #178): the longest heading word's length times its
   * rendered level's size factor. It caps the fit alongside
   * `longestWordLength`, but at the BOLD advance
   * (`BOLD_CHAR_WIDTH_EM`): headings render bold, and a
   * heading word is wider per character than body text, so
   * bounding it at the 0.5em body average clips it — the
   * hero's "Walkdown" (8 chars, h2) is effectively a 10-char
   * body word at the bold advance. Default 0 (no headings).
   */
  longestHeadingWordLength?: number;
  /** Authored arrangement (§2.9) — see `ScreenHeightEstimate.arrangement`. The word bound then uses the narrowest panel width. */
  arrangement?: { panelWidths: number[]; blocks: number[][][] };
  /** Per-panel video heights — see `ScreenHeightEstimate.videoHeightsPx`. */
  videoHeightsPx?: number[];
}

/**
 * Content-fit body size (design-policies §2.2): the largest
 * body size in [floor, ceiling] whose estimated screen height
 * fits the container — after reserving `reservedBottomPx` at
 * the bottom for the navigation controls plus clearance
 * (§7.2), so the fitted text never runs underneath them. The
 * bounds default to the settled 14px floor / 80px ceiling;
 * the renderer passes the root-scaled bounds (§7.3), so the
 * fitted range keeps its 5.71× ratio at any root size. Binary
 * search over a non-decreasing step function — as the size
 * grows, lines only get longer and taller, so the estimate
 * never shrinks. Returns the floor when even the floor does
 * not fit; the caller then scrolls instead of shrinking
 * further.
 */
export function fitFontSize(input: FitFontSizeInput): number {
  const reserved = Math.max(0, input.reservedBottomPx ?? 0);
  const height = Math.max(1, input.containerHeight - reserved);
  const floor = input.fontFloorPx ?? FONT_FLOOR_PX;
  const ceiling = input.fontCeilingPx ?? FONT_BODY_MAX_PX;
  // The hero multiplier (issue #143): the estimate runs at
  // the size the panel actually renders at — the fitted size
  // times the hero factor — so a hero screen's fit is the
  // body size whose RENDERED size fits, not one that clips
  // once the 1.15× applies.
  const heroFactor = input.heroFactor ?? 1;
  // The longest-word bound (issue #143, extended by #178):
  // the longest word, at the fitted size times the hero
  // factor, must fit one line of the panel's content width
  // (column width minus both paddings). A word cannot wrap,
  // so without this the fit can return a size that clips a
  // single long word even when the total height fits. The
  // bound is the WIDER of the body word (at the 0.5em body
  // average) and the heading word (at the 0.65em bold
  // average, on its effective length — word length times its
  // level's size factor): a bold heading word is wider per
  // character, and bounding it at the body average is what
  // clipped the hero's "Walkdown" at 46.2px. The bound never
  // takes the fit below the floor: a word longer than the
  // line at the floor degrades like any other overflow —
  // the floor wins and the screen scrolls (§7.3).
  const wordLength = input.longestWordLength ?? 0;
  const headingLength = input.longestHeadingWordLength ?? 0;
  const narrowest = input.arrangement ? Math.min(input.columnWidth, ...input.arrangement.panelWidths) : input.columnWidth;
  const contentWidth = Math.max(1, narrowest - 2 * input.padPanelPx);
  // The body word is measured at the theme's average advance
  // (issue #226): a monospace word is 0.6em per character,
  // so at the 0.5em default it would be allowed a size ~20%
  // too large and clip. The heading word stays at the bold
  // advance — 0.65em already covers a 0.6em monospace word.
  // The height estimate receives the same width through the
  // `{ ...input }` spread in `fits` below.
  const avgCharWidthEm = input.avgCharWidthEm ?? AVG_CHAR_WIDTH_EM;
  const wordBound = Math.max(wordLength * avgCharWidthEm, headingLength * BOLD_CHAR_WIDTH_EM);
  const wordCeiling = wordBound > 0 ? contentWidth / (wordBound * heroFactor) : ceiling;
  const effectiveCeiling = Math.min(ceiling, wordCeiling);
  const fits = (f: number): boolean =>
    estimateScreenHeight({ ...input, fontBodyPx: f * heroFactor }) <= height;
  // Binary search approaches the boundary from below and never
  // lands on it — so check the ceiling (and the floor) exactly
  // first, and only search the open interval between them.
  // The ceiling returned here is the effective ceiling
  // (word-capped when the word binds), rounded down to one
  // decimal — rounding down can only make the estimate
  // smaller, so it still fits — and never below the floor.
  if (fits(effectiveCeiling)) return Math.max(floor, Math.min(ceiling, Math.floor(effectiveCeiling * 10) / 10));
  if (!fits(floor)) return floor;
  let lo = floor;
  let hi = effectiveCeiling;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  // Round DOWN: the estimate is a step function (a 0.1px rise
  // can drop a character per line and add a whole line), so
  // rounding up could land on a size that no longer fits.
  return Math.floor(lo * 10) / 10;
}

/** Video aspect ratio (issue #163): the player is 16:9. The CSS literal `aspect-ratio: 16 / 9` and this constant are pinned to agree by a renderer test. */
export const VIDEO_ASPECT_RATIO = 16 / 9;

/**
 * Fixed player height for a video panel (issue #163): 16:9 at
 * full panel content width (column width minus both paddings),
 * capped at the image max-height (`min(45vh, 1000px)`) — the
 * same cap the CSS applies to the player box, so the fit and
 * the render agree. Rounded UP to one decimal: the estimate
 * must never be optimistic about a fixed height, or the
 * measurement pass would shrink text to fix a video-caused
 * overflow it cannot fix.
 */
export function videoHeightPx(columnWidth: number, padPanelPx: number, containerHeight: number): number {
  const contentWidth = Math.max(1, columnWidth - 2 * padPanelPx);
  const uncapped = contentWidth / VIDEO_ASPECT_RATIO;
  const cap = Math.min((IMAGE_MAX_HEIGHT_VH * Math.max(1, containerHeight)) / 100, IMAGE_MAX_HEIGHT_PX);
  return Math.ceil(Math.min(uncapped, cap) * 10) / 10;
}

/** Title factor (§2.1): the title shrinks less than body text — it is one line shared by all panels. */
export function titleFactor(panelCount: number): number {
  if (panelCount <= 1) return 1.0;
  if (panelCount <= 3) return 0.95;
  if (panelCount <= 6) return 0.88;
  return 0.85;
}

/**
 * Column count (§7.2, issue #154, issue #200): the largest c such that each
 * column stays above the minimum readable width (260px), capped
 * at `maxColumns` and at the panel count. `maxColumns` is the
 * author's `columns:` (1–4) when the parser resolved one, else
 * the token default `COLS_MAX` (3) — a maximum, not an exact
 * count, so a narrow container still falls back by width. This
 * reproduces the reference arrangements at the default cap:
 * 3 panels → 3 columns wide, 1 column narrow; 6 panels → 3×2
 * wide, 2×3 medium, 1×6 narrow.
 *
 * The minimum applies to the width the columns actually occupy
 * (issue #200): `contentWidth` is the container minus screen
 * padding, and each column also pays its share of the panel
 * gaps, so the test is `(contentWidth − (c − 1) × gap) / c`.
 * The old rule divided the FULL container width, so screen
 * padding and gaps — ~74px at iPad widths — never counted:
 * at 820px it allowed 3 columns of 235px panels, below the
 * minimum the rule claims to enforce. With the honest divisor
 * the 2→3 column threshold moves from 780px to 905px (the
 * band between them is where the behaviour changes).
 */
export function columnCount(contentWidth: number, gapPanelPx: number, panelCount: number, maxColumns: number = COLS_MAX): number {
  const max = Math.min(maxColumns, Math.max(1, panelCount));
  for (let c = max; c >= 1; c--) {
    if ((contentWidth - (c - 1) * gapPanelPx) / c >= PANEL_MIN_WIDTH_PX) return c;
  }
  return 1;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Round *down* to one decimal — used for the fitted body size, so rounding can never push it over a line-count cliff the binary search just found. */
function floor1(n: number): number {
  return Math.floor(n * 10) / 10;
}

function px(n: number): string {
  return `${round1(n)}px`;
}

/**
 * Base spacing unit (`--wd-space`, generated from the token):
 * the unit every other spacing value is a multiple of,
 * including the bottom-controls clearance (half a space unit,
 * C12). The bottom reserve itself lives in `reserve.ts`
 * (`bottomReservePx`), which reads this function — the renderer
 * never computes the clearance directly.
 */
export function spaceUnitPx(containerWidth: number): number {
  return round1(clampPx(SPACE_MIN_PX, (SPACE_VW * containerWidth) / 100 + SPACE_PX, SPACE_MAX_PX));
}

/**
 * Code size from a fitted body size (§7.3, issue #136): 0.85×
 * the body, floored at the scaled code minimum (14px at the
 * default root). The body passed in is already root-scaled and
 * zoomed, so the ratio inherits both — never apply them a
 * second time. No ceiling of its own: the ratio inherits the
 * body's ceiling (68px at body 80px, 1.0 root). The 0.85 keeps
 * code's effective advance (~0.85 × 0.6em ≈ 0.51em per char)
 * in line with the fit's 0.5em assumption, so the fit stays
 * honest on code-heavy panels. The renderer measurement pass
 * calls this too, so body and code shrink in lockstep there.
 */
export function codeSizePx(fontBodyPx: number, scale: number): number {
  return round1(Math.max(FONT_CODE_MIN_PX * scale, FONT_CODE_RATIO * fontBodyPx));
}

export function computeLayout(input: LayoutInput): LayoutResult {
  const width = Math.max(1, input.containerWidth);
  const height = Math.max(1, input.containerHeight);
  const panelCount = Math.max(1, input.panelCount);
  const zoom = input.zoom ?? 0;
  const vw = width / 100;
  const vh = height / 100;

  const tf = titleFactor(panelCount);

  // Type scale (§2.1/§2.2, §7.3): the fitted sizes scale with
  // the user's root font size — factor (rootPx / 16), never
  // below 1 — so a larger browser default (or OS text scaling)
  // gets a proportionally larger deck, and the fitted range
  // keeps its 5.71× ratio (floor and ceiling scale together).
  // At the 16px default root the sizes are unchanged. The
  // title keeps its viewport clamp (the title factor scales
  // preferred + ceiling, never the floor); the body is
  // content-fit — the largest size that fits the screen's TOTAL
  // content, floor to ceiling, after reserving the bottom
  // controls' height plus clearance. Code is not a clamp at
  // all: it follows the fitted body size at 0.85× (issue
  // #136), computed after the fit below. Zoom multiplies the
  // computed size after the fit (§2.4), then the (scaled) floor
  // applies — zooming out can never take text below the floor.
  const scale = fontScaleFactor(input.rootFontSizePx ?? 16);
  const floorPx = FONT_FLOOR_PX * scale;
  const ceilingPx = FONT_BODY_MAX_PX * scale;
  const reserved = Math.max(0, input.reservedBottomPx ?? 0);
  const applyZoom = (size: number): number => Math.max(floorPx, size * zoomFactor(zoom));
  const titleBasePx = clampPx(FONT_TITLE_MIN_PX * scale, (FONT_TITLE_VW * vw + FONT_TITLE_PX) * tf * scale, FONT_TITLE_MAX_PX * tf * scale);
  const fontTitlePx = round1(applyZoom(titleBasePx));
  // Small text is a fixed 14px at the default root: the floor
  // raise makes its min and max coincide, so the old `0.85vw +
  // 7px` preferred term can never apply — it is gone, not
  // clamped. It scales with the root like the rest of the type.
  // Zoom still multiplies it (and the floor still bounds it
  // below).
  const fontSmallPx = round1(applyZoom(FONT_SMALL_PX * scale));

  // Stack pile (§4.2, issue #146): the pile is one card wide —
  // one column, however wide the container — and the fit below
  // sizes the type for the longest panel alone.
  const isStack = input.isStack ?? false;
  // The column decision needs the spacing first (issue #200):
  // the minimum now applies to the width the columns actually
  // occupy — content width minus gaps — so the gap and the
  // screen padding are computed before the columns, not after.
  const gapPanelPx = round1(clampPx(GAP_PANEL_MIN_PX, GAP_PANEL_VW * vw + GAP_PANEL_PX, GAP_PANEL_MAX_PX));
  const padPanelPx = round1(clampPx(PAD_PANEL_MIN_PX, PAD_PANEL_VW * vw + PAD_PANEL_PX, PAD_PANEL_MAX_PX));
  const screenPadXPx = round1(clampPx(SPACE_SCREEN_X_MIN_PX, SPACE_SCREEN_X_VW * vw + SPACE_SCREEN_X_PX, SPACE_SCREEN_X_MAX_PX));

  // No content-width cap (issue #133): the content fills the
  // container width minus screen padding, so a projected deck
  // occupies the full width of the display. Columns still cap
  // at the maximum (3 by default, or the author's `columns:`
  // — issue #154) and each column stays above the minimum
  // readable width (260px), so the layout bounds are the
  // column cap and the type ceilings, not a width cap.
  const contentWidth = width - 2 * screenPadXPx;
  // Portrait single column (§7.2, issue #200): a portrait
  // container (height > width) at or below the token width
  // (1024px — every iPad in portrait) renders one column.
  // Vertical space is abundant in portrait, so stacked
  // full-width panels read far better than the narrow columns
  // the width rule would allow (at 820px: 3 columns of 235px
  // panels, 2–3 words per line). The cap composes with the
  // author's `columns:` maximum — the effective cap is the
  // smaller of the two — so a `columns: 4` screen on a
  // portrait tablet still falls back to one column. Above the
  // token width, portrait screens use the width rule unchanged.
  const isPortraitSingleColumn = height > width && width <= PORTRAIT_SINGLE_COL_MAX_WIDTH_PX;
  // Author column cap (issue #154): the screen's resolved
  // `maxColumns` replaces the token default (3) as the cap
  // `columnCount` starts from — the width and panel-count
  // clamps still apply below it.
  const authorMax = input.maxColumns ?? COLS_MAX;
  const maxColumns = isPortraitSingleColumn ? Math.min(authorMax, 1) : authorMax;
  // Authored regions (§2.9, issue #379): the author's columns
  // govern — the `columns:` cap does not apply (D9). A region
  // holds while every column clears the 260px minimum on the
  // width it actually occupies (content minus gaps, split by
  // shares) and the container is not portrait ≤1024px;
  // otherwise it stacks in document order, ratios ignored.
  const authored = !isStack && (input.authoredRegions?.length ?? 0) > 0 ? input.authoredRegions! : undefined;
  const authoredStacked: boolean[] = [];
  const panelWidths: number[] = Array.from({ length: panelCount }, () => contentWidth);
  const blocks: number[][][] = [];
  if (authored) {
    const regionOf = new Map<number, number>();
    authored.forEach((region, r) => {
      const totalShare = region.shares.reduce((a, b) => a + b, 0) || region.columns.length;
      const occupied = contentWidth - (region.columns.length - 1) * gapPanelPx;
      const colWidths = region.columns.map((_, c) => (occupied * (region.shares[c] ?? 1)) / totalShare);
      const stacked = isPortraitSingleColumn || colWidths.some((w) => w < PANEL_MIN_WIDTH_PX);
      authoredStacked.push(stacked);
      region.columns.forEach((col, c) => {
        for (const i of col) {
          regionOf.set(i, r);
          if (!stacked) panelWidths[i] = Math.max(1, colWidths[c]!);
        }
      });
    });
    const emitted = new Set<number>();
    for (let i = 0; i < panelCount; i++) {
      const r = regionOf.get(i);
      if (r === undefined) {
        blocks.push([[i]]);
      } else if (!emitted.has(r)) {
        emitted.add(r);
        const region = authored[r]!;
        if (authoredStacked[r]) {
          for (const col of region.columns) for (const j of col) blocks.push([[j]]);
        } else {
          blocks.push(region.columns.map((col) => [...col]));
        }
      }
    }
  }
  const arrangement = authored ? { panelWidths, blocks } : undefined;
  const columns = isStack
    ? 1
    : authored
      ? Math.max(...authored.map((r) => r.columns.length))
      : columnCount(contentWidth, gapPanelPx, panelCount, maxColumns);

  const spacePx = spaceUnitPx(width);
  const gapTitlePx = round1(clampPx(GAP_TITLE_MIN_PX, GAP_TITLE_VW * vw + GAP_TITLE_PX, GAP_TITLE_MAX_PX));
  const radiusPx = round1(clampPx(RADIUS_MIN_PX, RADIUS_VW * vw + RADIUS_PX, RADIUS_MAX_PX));
  const screenPadYPx = round1(clampPx(SPACE_SCREEN_Y_MIN_PX, SPACE_SCREEN_Y_VH * vh + SPACE_SCREEN_Y_PX, SPACE_SCREEN_Y_MAX_PX));

  const columnWidth = Math.max(1, (contentWidth - (columns - 1) * gapPanelPx) / columns);

  // Content-fit body size (§2.2): the fit runs on ALL panels'
  // lengths (the renderer passes the whole screen's content),
  // so the fitted size is fixed for the screen across steps —
  // revealing another panel never changes the type. Columns
  // come from the total panel count, so the grid — and every
  // visible panel's position in it — stays put across steps.
  // Hero screens (issue #143): a one-panel screen renders
  // its panel at 1.15× the fitted body size (§4.3), so the
  // fit evaluates the estimate at the multiplied size — and
  // caps the fit so the longest word fits one line — against
  // the hero box's width (720px cap), or the hero fits at
  // the ceiling and clips, as the first screen did on a
  // phone. The title, gap and padding are unchanged: only
  // the panel's rendered size and the fit column change.
  // A lone panel inside an authored region is not a hero:
  // the region's columns are its arrangement (§2.9).
  const isHero = (input.isHero ?? false) && !authored;
  const heroFactor = isHero ? HERO_FONT_FACTOR : 1;
  const fitColumnWidth = isHero ? Math.min(columnWidth, HERO_MAX_WIDTH_PX) : columnWidth;
  // Stack pile (§4.2, issue #146): the pile shows one card at
  // a time and stretches to fill the available height, so the
  // fit sizes the type for the LONGEST panel alone — one
  // column, full content width — instead of the grid of all
  // panels. The longest panel is the tallest front card across
  // steps, so the fitted size is still fixed for the screen.
  const fitLengths =
    isStack && input.contentLengths.length > 0
      ? [Math.max(...input.contentLengths)]
      : input.contentLengths;
  // Hard breaks (issue #341): the fit sizes type from the
  // LONGEST panel alone on a stack screen, so its breaks are
  // the most breaks on any panel — conservative, like the
  // length: a short panel with many breaks never makes the
  // fit smaller than the tallest card needs, it only ever
  // makes it smaller than the longest panel alone needs.
  // (The estimator is conservative by design: overestimating
  // only scrolls sooner.) On a grid screen every panel's own
  // breaks ride with its own length.
  const fitBreaks =
    isStack && (input.hardBreaks?.length ?? 0) > 0
      ? [Math.max(...(input.hardBreaks ?? [0]))]
      : (input.hardBreaks ?? []);
  // Video panels (issue #163): the fit reserves each video
  // panel's fixed player height — 16:9 at the fitted column
  // width (hero-capped, like the panel box itself), capped at
  // the image max-height. Only when the screen has a video
  // panel; otherwise the height is 0 and the estimate is
  // unchanged. On a stack screen the pile sizes type from its
  // text panels only (see `LayoutInput.videoPanels`).
  const hasVideoPanel = (input.videoPanels ?? []).some(Boolean);
  const fitVideoHeightPx = hasVideoPanel ? videoHeightPx(fitColumnWidth, padPanelPx, height) : 0;
  // Authored video panels size to their column (§2.9).
  const fitVideoHeightsPx = authored
    ? panelWidths.map((w) => videoHeightPx(w, padPanelPx, height))
    : undefined;
  const fitBodyPx = fitFontSize({
    containerHeight: height,
    reservedBottomPx: reserved,
    contentLengths: fitLengths,
    hardBreaks: fitBreaks,
    videoPanels: isStack ? undefined : input.videoPanels,
    videoHeightPx: isStack ? undefined : fitVideoHeightPx,
    arrangement,
    videoHeightsPx: isStack ? undefined : fitVideoHeightsPx,
    columns,
    columnWidth: fitColumnWidth,
    screenPadYPx,
    titlePx: titleBasePx,
    gapTitlePx,
    padPanelPx,
    gapPanelPx,
    fontFloorPx: floorPx,
    fontCeilingPx: ceilingPx,
    heroFactor,
    // The estimator's average glyph advance is the theme's
    // (issue #226): 0.6em for a monospace-body theme, 0.5em
    // otherwise — the renderer passes it, so the fit sizes
    // monospace text at its real advance.
    avgCharWidthEm: input.avgCharWidthEm,
    longestWordLength: input.longestWordLength ?? 0,
    longestHeadingWordLength: input.longestHeadingWordLength ?? 0,
  });
  const fontBodyPx = floor1(applyZoom(fitBodyPx));

  // Code follows the fitted body size (§7.3, issue #136) — it
  // is computed here, after the fit, not with the clamps
  // above: 0.85× the body, floored at the scaled code minimum.
  const fontCodePx = codeSizePx(fontBodyPx, scale);

  const vars: Record<string, string> = {
    '--wd-cols': String(columns),
    '--wd-font-body': px(fontBodyPx),
    '--wd-font-title': px(fontTitlePx),
    '--wd-font-code': px(fontCodePx),
    '--wd-font-small': px(fontSmallPx),
    '--wd-font-floor': px(floorPx),
    '--wd-line-height-body': String(LINE_HEIGHT_BODY),
    '--wd-line-height-title': String(LINE_HEIGHT_TITLE),
    '--wd-space': px(spacePx),
    '--wd-space-screen-x': px(screenPadXPx),
    '--wd-space-screen-y': px(screenPadYPx),
    '--wd-gap-panel': px(gapPanelPx),
    '--wd-gap-title': px(gapTitlePx),
    '--wd-reserve-bottom': px(reserved),
    '--wd-pad-panel': px(padPanelPx),
    '--wd-radius-panel': px(radiusPx),
    '--wd-hero-max-width': px(HERO_MAX_WIDTH_PX),
    '--wd-hero-min-height': `clamp(${HERO_MIN_HEIGHT_PX}px, ${HERO_MIN_HEIGHT_VH}vh, ${HERO_MAX_HEIGHT_PX}px)`,
    '--wd-image-max-height': `min(${IMAGE_MAX_HEIGHT_VH}vh, ${IMAGE_MAX_HEIGHT_PX}px)`,
  };

  return {
    columns,
    ...(authored ? { authoredStacked } : {}),
    fontBodyPx,
    fontTitlePx,
    // The measurement pass's estimate inputs (§7.4, issue
    // #269): exactly the inputs the fit ran on — same
    // content lengths, columns, column width, video heights
    // and geometry — except `titlePx`, which is the RENDERED
    // (zoomed) title, not the base the fit solved against.
    // The pass asks `estimateScreenHeight` with these whether
    // the size it is testing should fit; it only shrinks
    // while the estimate says it fits, so zoom-caused
    // overflow degrades to scroll instead of shrinking the
    // type back. `fontBodyPx` here is the fitted size; the
    // pass overrides it with the size under test.
    fitEstimate: {
      fontBodyPx: fitBodyPx,
      contentLengths: fitLengths,
      hardBreaks: fitBreaks,
      videoPanels: isStack ? undefined : input.videoPanels,
      videoHeightPx: isStack ? undefined : fitVideoHeightPx,
      arrangement,
      videoHeightsPx: isStack ? undefined : fitVideoHeightsPx,
      avgCharWidthEm: input.avgCharWidthEm,
      columns,
      columnWidth: fitColumnWidth,
      screenPadYPx,
      titlePx: fontTitlePx,
      gapTitlePx,
      padPanelPx,
      gapPanelPx,
    },
    fitAvailableHeightPx: Math.max(1, height - reserved),
    heroFactor,
    vars,
  };
}
