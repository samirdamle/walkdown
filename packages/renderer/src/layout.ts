/**
 * Layout and the font-fit measurement pass (spec §7.2, §7.4).
 *
 * Owns the container measurement, the bottom-controls reserve,
 * the `computeLayout` pass, the measurement pass that shrinks
 * overflowing type to the floor, and the scroll cue. The element
 * only tells it the current facts and state; the fitted
 * body size lives here, never in the element.
 */
import { AVG_CHAR_WIDTH_EM, bottomReservePx, codeSizePx, computeLayout, controlsHeightFallbackPx, estimateScreenHeight, fontScaleFactor, longestHeadingWordLength, longestWordLength } from '@walkdown/core/layout';
import { countHardBreaks } from '@walkdown/core/markdown';
import { FONT_FLOOR_PX } from '@walkdown/core/theme';
import type { LayoutResult, WalkState } from '@walkdown/core';
import type { DeckFacts } from './facts.js';
import { isStackScreen } from './stack.js';

/** The container size, in CSS px. */
export interface ContainerSize {
  width: number;
  height: number;
}

/**
 * The user's root font size (CSS px) — read from the host's
 * document (§7.3, issue #76). Falls back to the 16px default
 * when unreadable (jsdom reports no computed root size, or
 * the document has no view). The fitted type scales by
 * (rootPx / 16), never below 1 — see `fontScaleFactor`.
 */
export function readRootFontSizePx(host: HTMLElement): number {
  const view = host.ownerDocument.defaultView;
  if (view === null) return 16;
  const px = parseFloat(view.getComputedStyle(host.ownerDocument.documentElement).fontSize);
  return Number.isFinite(px) && px > 0 ? px : 16;
}

/** Measure the container the element lays out in. Falls back to a desktop-sized viewport when there is no layout yet (jsdom, or not yet painted), so the first render is still correct. */
export function measureContainer(
  override: ContainerSize | null,
  host: HTMLElement,
): ContainerSize {
  if (override !== null) return override;
  const w = host.clientWidth || 0;
  const h = host.clientHeight || 0;
  return { width: w > 0 ? w : 1440, height: h > 0 ? h : 900 };
}

/**
 * Bottom reserve (§7.2): the height the bottom controls
 * occupy, plus a small clearance, so panels never sit
 * underneath them. Measured for real when the element has
 * layout; the fallback is the width-aware
 * `controlsHeightFallbackPx` (control size + 2× space at the
 * container width — the TS side of the CSS `--wd-reserve-bottom`
 * fallback), which covers jsdom / not-yet-painted.
 * Auto-hide only changes the controls' opacity, never their
 * height, so the reserve is the same whether they are
 * currently visible or idle-hidden — they can reappear at
 * any moment, and the layout must already clear them.
 * The formula is the core's bottomReservePx — this only
 * supplies the height side of it.
 */
export function controlsReservePx(controlsEl: HTMLElement, containerWidth: number): number {
  const measured = controlsEl?.offsetHeight ?? 0;
  return bottomReservePx(measured > 0 ? measured : controlsHeightFallbackPx(containerWidth), containerWidth);
}

export class LayoutController {
  /** Body size the last layout pass fitted (§2.2) — the measurement pass shrinks from here, never grows. */
  private _fittedBodyPx = 0;
  /** Measured container size override (tests / embedded contexts); null means measure the host. */
  private _containerSize: ContainerSize | null = null;
  /** Last layout pass's per-region stacking verdict (§2.9), so step re-renders keep the arrangement. */
  authoredStacked: boolean[] = [];

  /**
   * @param deckEl the `.wd-deck` element (carries the layout CSS variables).
   * @param screenEl the `.wd-screen` scroll container.
   * @param controlsEl the `.wd-controls` element (its height sets the reserve).
   * @param scrollCueEl the `.wd-scroll-cue` element.
   * @param host the custom element itself (measured when there is no override).
   */
  constructor(
    private readonly _deckEl: HTMLDivElement,
    private readonly _screenEl: HTMLDivElement,
    private readonly _controlsEl: HTMLDivElement,
    private readonly _scrollCueEl: HTMLDivElement,
    private readonly _host: HTMLElement,
  ) {}

  /** Override the measured container size (CSS px). Pass null to go back to measuring. */
  setContainerSize(size: ContainerSize | null): void {
    this._containerSize = size;
  }

  /** The container size this pass lays out in. */
  measureContainer(): ContainerSize {
    return measureContainer(this._containerSize, this._host);
  }

  /** The bottom reserve for a container width (§7.2). */
  controlsReservePx(containerWidth: number): number {
    return controlsReservePx(this._controlsEl, containerWidth);
  }

  /** Re-run the layout engine for the current screen (spec §7.2). Debounced by ResizeObserver's own cadence. */
  applyLayout(facts: DeckFacts, state: WalkState, avgCharWidthEm: number = AVG_CHAR_WIDTH_EM): void {
    const screen = facts.screen(state.screenIndex);
    if (screen === undefined) return;
    const { width, height } = this.measureContainer();
    // The fit runs on ALL panels' content — the whole screen,
    // visible or not yet revealed — so the fitted size is fixed
    // for the screen: a step that reveals another panel never
    // changes the type. The column count comes from the total
    // panel count (inside computeLayout), so the grid — and
    // every visible panel's position in it — stays put across
    // steps; only the type size changes, never a position.
    // Stack pile (§4.2, issue #146): the pile shows one card
    // at a time and stretches to fill the available height, so
    // the fit sizes the type for the LONGEST panel alone — one
    // column, full content width (computeLayout's `isStack`).
    // The fit also reserves the bottom controls' height plus
    // clearance, so panels never run underneath them.
    // The fitted type scales with the user's root font size
    // (§7.3): read fresh on every layout pass, so a changed
    // browser default takes effect on the next pass (resize,
    // screen change, zoom change).
    const rootFontSizePx = readRootFontSizePx(this._host);
    const result = computeLayout({
      containerWidth: width,
      containerHeight: height,
      panelCount: screen.panels.length,
      contentLengths: screen.panels.map((p) => p.text.length),
      // Hard breaks (issue #341): each renders as a blank
      // line (§3.2), so the fit adds one line-height per break
      // to that panel's estimated height — counted from the
      // panels' rendered block HTML, the one place the breaks
      // survive as markup.
      hardBreaks: screen.panels.map((p) =>
        p.blocks.reduce((n, b) => n + countHardBreaks(b.html), 0),
      ),
      isStack: isStackScreen(screen),
      // Author column cap (issue #154): the screen's resolved
      // `maxColumns` replaces the token default (3) as the cap
      // — a maximum, not an exact count, so a narrow container
      // still falls back by width. Absent = the default cap.
      maxColumns: screen.maxColumns,
      reservedBottomPx: this.controlsReservePx(width),
      zoom: state.zoom,
      rootFontSizePx,
      // A video panel is a fixed-height player (issue #163):
      // the fit reserves its 16:9 height (capped at the image
      // max-height) plus its caption text, when it has one
      // (issue #234) — a bare player has no text, so for it the
      // fixed height is the whole height. Without this the fit
      // would believe the panel is one empty line tall and the
      // player would overflow the screen.
      videoPanels: screen.panels.map((p) => p.kind === 'video'),
      // A one-panel screen is a hero (§4.3): its panel
      // renders at 1.15× the fitted body size, so the fit
      // evaluates the estimate at the multiplied size and
      // caps it so the longest word fits one line (issue
      // #143) — otherwise the hero fits at the ceiling and
      // clips, as the first screen did on a phone. The
      // longest HEADING word caps it too, at the bold advance
      // (issue #178): a heading renders bold at its level's
      // explicit size, so its word is wider per character
      // than body text — the hero's "Walkdown" (h2) is the
      // binding word, not "presentation".
      isHero: screen.panels.length === 1,
      // The estimator's average glyph advance is the theme's
      // (issue #226): 0.6em for a monospace-body theme, 0.5em
      // otherwise — the element passes `themeAvgCharWidthEm`
      // of the deck's theme, so a monospace deck is fitted at
      // its real advance and the fit lands right first time
      // instead of leaving the measurement pass to shrink it.
      avgCharWidthEm,
      longestWordLength: longestWordLength(screen.panels.map((p) => p.text)),
      longestHeadingWordLength: longestHeadingWordLength(screen.panels),
      // Authored regions (§2.9, issue #379): shares + columns
      // as flat panel indexes; the engine decides stacking
      // and fits type at each panel's resolved width. The
      // columns: cap does not apply to authored columns (D9).
      authoredRegions: screen.layout?.map((region) => ({
        shares: region.shares,
        columns: region.columns.map((column) =>
          column.panels.map((panel) => screen.panels.indexOf(panel)),
        ),
      })),
    });
    for (const [k, v] of Object.entries(result.vars)) this._deckEl.style.setProperty(k, v);
    this._fittedBodyPx = result.fontBodyPx;
    // Stacking verdict (§2.9): remember it for step
    // re-renders and apply it to the live region boxes, so a
    // resize restacks without a re-render.
    this.authoredStacked = result.authoredStacked ?? [];
    this._screenEl.querySelectorAll('.wd-layout-region').forEach((el, r) => {
      el.classList.toggle('wd-layout-region--stacked', this.authoredStacked[r] === true);
    });
    this._fitMeasuredFont(result, rootFontSizePx);
    this.updateScrollCue();
  }

  /** The scroll cue shows only when the screen is scrollable and not at the bottom. */
  updateScrollCue(): void {
    const el = this._screenEl;
    const scrollable = el.scrollHeight > el.clientHeight + 4;
    el.classList.toggle('wd-screen--scrolling', scrollable);
    const notAtBottom = el.scrollTop + el.clientHeight < el.scrollHeight - 4;
    this._scrollCueEl.classList.toggle('wd-scroll-cue--visible', scrollable && notAtBottom);
  }

  /**
   * Measurement is the authority (§7.4): the fit is an
   * estimate (average glyph ≈ 0.5em, uniform line-height), so
   * after layout, shrink the body size 1px at a time while the
   * screen still overflows — vertically OR horizontally —
   * down to the floor. At the floor the screen scrolls
   * internally and the scroll cue shows. The horizontal check
   * is the backstop for a word that clips sideways (issue
   * #143: the pass only checked vertical overflow, so a panel
   * that fit vertically but overflowed horizontally — the
   * hero's "Walkdown" at 92px — was never shrunk). Code
   * shrinks in lockstep (§7.3, issue #136): it follows the
   * body at 0.85×, so the pass re-derives it from the shrunken
   * body on every step — otherwise code would end up larger
   * than the body it sits in.
   * The pass checks each PANEL's overflow too, not just the
   * screen's (issue #178): a word spilling past its card
   * stays inside the viewport — the grid is minmax(0, 1fr)
   * and the panel is min-width: 0, so the panel never pushes
   * the screen wide — and the screen-only check never fires.
   * The panel's own scrollWidth sees it: a word past the
   * card's edge is the panel overflowing, and the pass
   * shrinks until the word is back inside the card. That is
   * what the screen-only pass missed on the hero: the word
   * spilled off the white card but stayed (just) inside the
   * viewport, so the screen reported no overflow at all.
   * This pass only ever shrinks — growing is the fit's job, on
   * the next layout pass (resize, screen change, zoom change,
   * webfont load — never a step change). The floor is the
   * root-scaled floor (§7.3): at a larger root the pass stops
   * at the scaled floor, never at the 14px default-root floor.
   *
   * Zoom, however, is not estimation error (issue #269): the
   * fit sizes the body at the unzoomed title, then zoom
   * multiplies body and title alike (§7.3) — so at zoom > 0
   * the rendered content is taller than the fit promised, by
   * construction, and a pass that shrank until the screen fit
   * would shrink the body BELOW its unzoomed size (screen 7:
   * 17.9px → 17.7px at +1, 16.6px at +4) — zooming in making
   * the text smaller. That overflow is zoom-caused, and
   * §7.3 says it degrades to internal scroll, not to smaller
   * type. So the pass only shrinks for vertical overflow
   * while the estimator says the current size SHOULD fit:
   * `estimateScreenHeight` at the rendered (zoomed) title
   * and the size under test, against the available height.
   * At zoom 0 the estimate fits at the fitted size by the
   * fit's own construction, so the pass behaves exactly as
   * before; at zoom > 0, when the estimate already exceeds
   * the height, the pass does not shrink at all and the
   * screen scrolls with its cue. Horizontal overflow is
   * different: a word past its card's edge cannot scroll
   * away, so the panel-width backstop still shrinks for it
   * regardless of the estimate — bounded in practice by the
   * word ceiling, which is never below the fitted size.
   *
   * The measurement sees the FULL screen, not just the visible
   * panels: hidden panels take no space (§5), so they are
   * revealed synchronously for the measurement (the
   * `wd-screen--measuring` class makes them take layout space
   * while staying invisible). The class is added and removed
   * in this same task, before any paint, so nothing flickers.
   * The screen's bottom clearance is a trailing in-flow spacer
   * carrying the controls reserve (`--wd-reserve-bottom`), so
   * the overflow check measures against the height available
   * above the controls. (It used to be bottom padding on the
   * screen — Safari does not count that toward a flex
   * container's scrollable overflow, issue #38.)
   * The pass measures at rest (issue #203): while it runs, the
   * `wd-screen--measuring` class also switches enter
   * animations off (styles.ts), so a panel mid-slide-in or
   * mid-fade-in is measured at its final position, not at its
   * `from` transform — a transformed panel extends the
   * screen's scrollable overflow, and the pass would otherwise
   * shrink the type for a transform, not for content.
   * Skipped when there is no layout yet (jsdom, or not yet
   * painted: clientHeight is 0 and there is nothing to measure).
   */
  private _fitMeasuredFont(result: LayoutResult, rootFontSizePx: number): void {
    const el = this._screenEl;
    if (el.clientHeight === 0 || this._fittedBodyPx <= 0) return;
    const floorPx = FONT_FLOOR_PX * fontScaleFactor(rootFontSizePx);
    const scale = fontScaleFactor(rootFontSizePx);
    this._screenEl.classList.add('wd-screen--measuring');
    try {
      let size = this._fittedBodyPx;
      let guard = 0;
      // The guard bounds the synchronous loop, not the shrink:
      // it must cover the whole distance from the fitted size
      // to the floor. That distance grew with the 80px ceiling
      // (issue #131) and grows further with zoom, so it is
      // computed from the fitted size — the old constant 24
      // only covered the 32px ceiling at small roots.
      const maxSteps = Math.ceil(size - floorPx) + 1;
      // Overflow is the screen's OR any panel's (issue #178
      // — see the doc comment above): a panel's scrollWidth
      // counts its own overflowing content, so a word past
      // the card's edge is visible here even when the screen
      // itself reports no overflow. Hidden panels take layout
      // space under `wd-screen--measuring`, so they are
      // measured too; dismissed stack cards are display: none
      // during the pass and contribute nothing.
      //
      // The two overflows are judged differently (issue
      // #269): horizontal overflow — a word past its card's
      // edge — always shrinks, because it cannot scroll away;
      // vertical overflow only shrinks while the estimator
      // says the current size should fit, because at zoom > 0
      // the rendered content is taller than the fit promised
      // by construction, and shrinking for that would undo
      // the zoom. The estimator is non-decreasing in size, so
      // once it fits it keeps fitting as the pass shrinks —
      // and at zoom 0 it fits at the fitted size by the fit's
      // own construction, so the zoom-0 pass is unchanged.
      const hOverflows = (): boolean => {
        if (el.scrollWidth > el.clientWidth + 4) return true;
        for (const panel of Array.from(el.querySelectorAll('.wd-panel'))) {
          if (panel.scrollWidth > panel.clientWidth + 4) return true;
        }
        // A table whose minimum content overflows its wrapper
        // (issue #355): the wrapper clips it, so neither the
        // screen nor the panel reports overflow — but the
        // table's width is proportional to the type size, so
        // shrinking can make it fit, and a table that can fit
        // must not clip a column. Shrink only when shrinking
        // actually reaches a fit above the floor: the size
        // that fits is size × client/scroll (both widths scale
        // with the type), and a genuinely wide table — one
        // that would still scroll at the floor — keeps the
        // fitted size and scrolls, as issue #338 settled.
        for (const wrap of Array.from(el.querySelectorAll('.wd-table'))) {
          // No +4 tolerance here, unlike the screen/panel
          // checks above: a 2px table overflow is a clipped
          // column edge, and CI's wider fonts landed exactly
          // there (scrollWidth 319, clientWidth 317) while the
          // local fonts fit exactly.
          if (
            wrap.scrollWidth > wrap.clientWidth &&
            (size * wrap.clientWidth) / wrap.scrollWidth >= floorPx
          ) {
            return true;
          }
        }
        return false;
      };
      const vOverflows = (): boolean => el.scrollHeight > el.clientHeight + 4;
      const estimateFits = (bodyPx: number): boolean =>
        estimateScreenHeight({ ...result.fitEstimate, fontBodyPx: bodyPx * result.heroFactor }) <=
        result.fitAvailableHeightPx;
      while (size > floorPx && guard < maxSteps && (hOverflows() || (vOverflows() && estimateFits(size)))) {
        size = Math.max(floorPx, size - 1);
        this._deckEl.style.setProperty('--wd-font-body', `${size}px`);
        this._deckEl.style.setProperty('--wd-font-code', `${codeSizePx(size, scale)}px`);
        guard++;
      }
    } finally {
      this._screenEl.classList.remove('wd-screen--measuring');
    }
    this.updateScrollCue();
  }
}
