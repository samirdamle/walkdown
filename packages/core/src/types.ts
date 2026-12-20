/**
 * Deck model — spec §1.1. The model is the contract between
 * parser, layout engine, and renderer. The parser produces it
 * fully resolved (reveal settings computed, steps derived);
 * the renderer must not re-resolve defaults.
 */

import type { ScreenHeightEstimate } from './layout.js';

export type RevealEffect = 'fade-in' | 'slide-in' | 'zoom-in' | 'stack' | 'none';
export type RevealMode = 'step' | 'all';
/** The direction a `stack` front card flies when dismissed (§4.2). Ignored by every other effect. */
export type RevealDirection = 'left' | 'right' | 'up' | 'down';
/** A built-in theme (issue #164): the names in design-tokens.json `themes`. The generator emits one COLORS entry per theme, and the typecheck fails if this union and the JSON disagree. */
export type Theme = 'light' | 'dark' | 'ocean' | 'rose' | 'terracotta';
/** How the bottom nav bar behaves (issue #169, §6.5): `auto` hides it by default and shows it on pointer activity; `always` keeps today's behaviour (visible, auto-hide after idle on desktop, never on touch). */
export type ControlsMode = 'auto' | 'always';
export type PanelKind = 'text' | 'image' | 'code' | 'quote' | 'video' | 'table' | 'hr';

/**
 * A screen background (issue #166, §4.2): the `background:` value
 * in a screen marker, classified by `parseBackground` — either a
 * CSS colour or an image URL. The renderer paints it on the screen
 * element, behind the panels.
 */
export interface ScreenBackground {
  /** 'color' — a CSS colour value; 'image' — a URL/path to an image. */
  kind: 'color' | 'image';
  /** The value verbatim as authored (colour or image URL). */
  value: string;
}

/** A fully resolved reveal setting for one screen (spec §4.3). */
export interface Reveal {
  /** 'all' = everything visible on arrival (1 step); 'step' = one panel per step. */
  mode: RevealMode;
  /** Reveal order, as 0-based panel indices. Document order when no sequence is given. */
  sequence: number[];
  effect: RevealEffect;
  /** Enter animation duration, milliseconds, clamped to 0–2000. */
  durationMs: number;
  /** Dismiss direction for `stack` (§4.2): the front card flies this way; the default is `left`. Ignored by other effects. */
  direction: RevealDirection;
}

/** One block of content inside a panel (spec §2.5). */
export type BlockType =
  | 'paragraph'
  | 'list'
  | 'code'
  | 'image'
  | 'quote'
  | 'heading'
  | 'video'
  | 'table'
  | 'hr';

export interface Block {
  type: BlockType;
  /** Raw Markdown for this block (nested lists kept verbatim). */
  markdown: string;
  /** Rendered HTML for this block. */
  html: string;
  /** Plain text of the block, for layout estimation (content length). */
  text: string;
}

export interface Panel {
  kind: PanelKind;
  blocks: Block[];
  /**
   * Resolved class names for the panel element (style scope
   * by position, #416): panel-run scope classes first (a
   * `<!-- class: ... -->` above a panel scopes to it and
   * following panels on the screen/column), then the panel's
   * own inline `class:` (that panel only).
   */
  classNames: string[];
  /**
   * A panel's own enter animation, from a `reveal:` comment line
   * immediately before it (§4.1). Absent = inherit the screen's
   * reveal effect; the renderer falls back to `Screen.reveal`.
   */
  effect?: RevealEffect;
  /** A panel's own enter duration, ms (clamped 0–2000), from the same marker. Absent = the screen's duration. */
  durationMs?: number;
  /**
   * A screen-level image (issue #361): renders directly on the
   * screen — no card chrome, uncropped — instead of in a panel
   * card. Absent for every other panel, including a bullet
   * whose only content is an image (that stays a card).
   */
  directImage?: boolean;
  /**
   * A plain list (Approach F, §2.5): a top-level `-`/`+`/ordered
   * list rendered directly on the screen background — no card
   * chrome, one reveal unit in document order. Only `*` bullet
   * items are card panels. Absent for every card panel; a plain
   * list grouped into a `**` multi-block panel is content of
   * that card and does not carry this flag.
   */
  plainList?: boolean;
  /** Plain text of the whole panel, for layout estimation. */
  text: string;
}

/**
 * One authored column of a layout region (spec §2.9, issue
 * #378): its panels (rows, content-sized) in document order —
 * the same Panel objects as in the screen's flat `panels` —
 * plus the column-top marker, when present.
 */
export interface LayoutColumn {
  panels: Panel[];
  /** Column-scope classes (#416): above `:::` or inside the column before content. */
  classNames: string[];
  /**
   * `<!-- reveal: all -->` at the top of the column (§4.1,
   * decision D6): the whole column is a single reveal unit,
   * one step (see `revealUnits`). Absent = panel-by-panel.
   */
  revealAll?: boolean;
  /** The column marker's own enter animation, for the unit's arrival (§4.1). Absent = inherit the screen's. */
  effect?: RevealEffect;
  /** The column marker's own enter duration, ms (clamped 0–2000). Absent = the screen's. */
  durationMs?: number;
}

/**
 * An authored layout region (spec §2.9, issue #378): the
 * panels between a `:::: ratio` fence and its closing `::::`,
 * grouped into columns by `:::` separators. One level only
 * (D4); a screen may carry several regions, and panels outside
 * any region are full-width (D10). The flat `Screen.panels`
 * list stays document order — reveal, `sequence`, and steps
 * address panels by it; `layout` only groups them.
 */
export interface LayoutRegion {
  /**
   * One share per column, in authored order (§2.9, D5/D13):
   * relative widths — `2:1`, `4:2`, and `66:33` are the same
   * layout. Absent ratio = equal shares; a share-count
   * mismatch is normalised at parse time (missing = 1, extra
   * ignored), so `shares.length === columns.length` always.
   */
  shares: number[];
  columns: LayoutColumn[];
  /** Region-scope classes (#416): a style comment above `::::`. */
  classNames: string[];
}

export interface Screen {
  /** First `#` / `##` heading, if any; removed from the panel flow (§2.3). */
  title?: string;
  panels: Panel[];
  /**
   * Authored layout regions (§2.9), in document order. Absent
   * = the engine grid decides arrangement. When present,
   * authored columns win over the `columns:` cap (D9) — the
   * cap governs only the engine grid.
   */
  layout?: LayoutRegion[];
  /** Fully resolved reveal settings (§4.3). */
  reveal: Reveal;
  /** Resolved classes outer to inner (#416): document, section, screen scope, inside/reveal. Theme pins resolved innermost-wins. */
  classNames: string[];
  /**
   * Screen background (issue #166, §4.2): the `background:` value
   * in the screen marker, classified as a colour or an image.
   * Painted on the screen element behind the panels; absent = no
   * background (the screen is transparent over the deck).
   */
  background?: ScreenBackground;
  /**
   * Speaker notes for this screen (issue #162, §4.4): author
   * text (Markdown), from a `notes:` comment at the top of the
   * screen. Never rendered in the deck itself — only the
   * presenter view shows them (§6.7). Absent = no notes.
   */
  notes?: string;
  /**
   * Auto-advance delay for this screen in ms (issue #167,
   * §6.8): resolved at parse time — the screen marker's
   * `auto-advance:` wins over the deck frontmatter's, per
   * property like the reveal cascade (§4.3). 0 means this
   * screen never advances on its own, even when the deck has
   * a default. Absent = no auto-advance anywhere. The
   * renderer MUST NOT re-resolve it.
   */
  autoAdvanceMs?: number;
  /**
   * Author-specified maximum column count (issue #154): the
   * cap the layout uses instead of the token default (3) — a
   * maximum, not an exact count, so a narrow container still
   * falls back by width. Resolved at parse time from
   * frontmatter `columns:`, the Section marker's `columns:`,
   * or the screen marker's `columns:` — screen wins over
   * Section over deck. Absent = the default cap (3).
   */
  maxColumns?: number;
}

export interface Section {
  /** Absent for the single unnamed Section of a deck with no markers (§2.4). */
  title?: string;
  classNames: string[];
  screens: Screen[];
}

export interface DeckDiagnostic {
  code: string;
  severity: 'warning' | 'error';
  message: string;
}

export interface Deck {
  title?: string;
  /** Document-scope classes (#416): style comment above the first delimiter. Cascaded to every screen. */
  classNames: string[];
  /** Parser diagnostics (e.g. removed `panel-class:`); absent when none. */
  diagnostics?: DeckDiagnostic[];
  author?: string;
  theme: Theme;
  /** Nav-bar behaviour from frontmatter `controls:` (issue #169, §6.5): `auto` (the default) hides the bar from the first paint; `always` keeps today's behaviour. Resolved at parse time; the renderer MUST NOT re-resolve it. */
  controls: ControlsMode;
  /** External stylesheets from frontmatter (§2.1), in load order. The parser records them; the renderer fetches them (§11.4). */
  stylesheets: string[];
  /** Inline CSS block (§2.8), '' when the deck has none. */
  styles: string;
  sections: Section[];
}

/**
 * Structural source identity (spec §12.8, issue #308), parallel
 * to the Deck model: one entry per Section, Screen, and Panel,
 * in deck order. Authored units are identified by template
 * source position, embedded-fragment units by placeholder path
 * plus fragment-local position, and any unit may instead carry
 * an explicit marker `id:`. The renderer maps the presenter's
 * place across live structural updates by these identities.
 */
export interface DeckIdentity {
  sections: SectionIdentity[];
}

export interface SectionIdentity {
  id: string;
  screens: ScreenIdentity[];
}

export interface ScreenIdentity {
  id: string;
  panels: string[];
}

/** The entire walk state (spec §1.2): two numbers plus a zoom level. */
export interface WalkState {
  /** 0-based, over the deck's screens in flat order. */
  screenIndex: number;
  /** 0-based, over the steps of the current screen. */
  stepIndex: number;
  /** Reader's type zoom in steps from default; 0 = default (§7.3). */
  zoom: number;
}

/** Input to the layout engine (spec §7.2). */
export interface LayoutInput {
  /** Container width in CSS px — the element the deck is mounted in, not necessarily the window. */
  containerWidth: number;
  /** Container height in CSS px. */
  containerHeight: number;
  /** Number of panels on the screen (total, not just visible — the column count comes from this, so the grid stays put across steps). */
  panelCount: number;
  /**
   * Plain-text length (characters) of each panel on the screen — ALL
   * panels, in document order, not just the visible ones. The
   * content-fit (§2.2) runs on the total content, so the fitted
   * size is fixed for the screen across steps: revealing another
   * panel must never change the type size.
   */
  contentLengths: number[];
  /**
   * Hard breaks per panel (issue #341), parallel to
   * `contentLengths`: each hard break renders as a blank line
   * (§3.2), so the fit adds one line-height per break to that
   * panel's estimated height. The renderer counts them from
   * the panels' rendered HTML (`countHardBreaks`). Default:
   * no breaks.
   */
  hardBreaks?: number[];
  /**
   * Whether this screen renders as a stack pile (§4.2, issue
   * #146): the pile shows one card at a time and stretches to
   * fill the available height, so the fit sizes the type for the
   * LONGEST panel alone — one column, full content width —
   * instead of the grid of all panels. The longest panel is the
   * tallest front card across steps, so the fitted size is still
   * fixed for the screen. Default false (grid fit).
   */
  isStack?: boolean;
  /**
   * Author-specified maximum column count for this screen
   * (issue #154), resolved by the parser from frontmatter
   * `columns:`, the Section marker's `columns:`, or the screen
   * marker's `columns:` (1–4). The layout picks the largest
   * count up to this cap where each column stays above the
   * minimum readable width — the cap is a maximum, not an
   * exact count, so a narrow container still falls back.
   * Default: the token cap `COLS_MAX` (3).
   */
  maxColumns?: number;
  /**
   * A video panel's fixed height (CSS px, issue #163): a video
   * is 16:9 at full panel width, capped at the image max-height
   * (`min(45vh, 1000px)`) — so the fit reserves exactly the height
   * the player renders at, and the video never crushes the type
   * to the floor on a wide screen. A captioned video panel
   * (issue #234) reserves that height plus its caption text.
   * The renderer passes true for panels whose kind is `video`;
   * the layout computes the height itself (it knows the column
   * width). Default: no video panels.
   * On a stack screen the pile sizes type from its text panels
   * only — the pile stretches and scrolls, so a video card's
   * fixed height is handled by the pile, not the fit.
   */
  videoPanels?: boolean[];
  /**
   * Height (CSS px) reserved at the bottom of the screen for the
   * navigation controls plus a small clearance (§7.2). Subtracted
   * from the container height before fitting, so panels never sit
   * underneath the bottom controls. The renderer measures the
   * controls for real (and falls back to their built-in size when
   * it cannot measure yet). Default 0 — no controls to clear.
   */
  reservedBottomPx?: number;
  /** Zoom steps from default (default 0). */
  zoom?: number;
  /**
   * The user's root font size in CSS px (default 16) — read
   * from `getComputedStyle(document.documentElement).fontSize`
   * by the renderer. The fitted type scales by (rootPx / 16),
   * never below 1 (§7.3): a larger root gets a proportionally
   * larger deck, and the settled 14px floor / 80px ceiling are
   * the sizes at the 16px default root.
   */
  rootFontSizePx?: number;
  /**
   * Whether this screen is a hero (one-panel) screen (§4.3,
   * issue #143): its panel renders at 1.15× the fitted body
   * size, and the panel box is capped at the 720px hero width
   * — so the fit evaluates the estimate at the multiplied
   * size against the hero-capped column width. Default false.
   * The renderer passes true when the screen has one panel.
   */
  isHero?: boolean;
  /**
   * Average glyph width, in em, for the text being fitted
   * (issue #226) — see `FitFontSizeInput`: 0.5em for
   * proportional body text, 0.6em for a monospace-body theme
   * (`themeAvgCharWidthEm`). The renderer passes it from the
   * deck's theme. Default 0.5 — omitting it changes nothing
   * for existing callers.
   */
  avgCharWidthEm?: number;
  /**
   * Length (characters) of the longest unbreakable word on
   * the screen (from `longestWordLength`, issue #143): it caps
   * the fit, so a single long word cannot clip at the fitted
   * size. Default 0 (no word bound).
   */
  longestWordLength?: number;
  /**
   * Longest heading word on the screen, in effective body
   * characters (from `longestHeadingWordLength`, issue
   * #178): the longest heading word's length times its
   * rendered level's size factor. It caps the fit alongside
   * `longestWordLength`, at the bold advance — headings
   * render bold, so a heading word bounded at the body
   * average clips. Default 0 (no headings on the screen).
   */
  longestHeadingWordLength?: number;
  /**
   * Authored layout regions (§2.9, issue #379): shares and
   * columns as flat panel indexes, in authored order. When
   * present (and the screen is not a stack pile), the authored
   * columns govern arrangement and the font-fit — the
   * `columns:` cap does not apply (D9); a region stacks in
   * document order when any column would fall below the
   * 260px minimum or the container is portrait ≤1024px.
   */
  authoredRegions?: { shares: number[]; columns: number[][] }[];
}

/** Output of the layout engine: CSS variables + column count (§7.2). */
export interface LayoutResult {
  columns: number;
  /** Per authored region (§2.9): true when it stacks in document order at this container size. Absent without authored regions. */
  authoredStacked?: boolean[];
  /**
   * Computed body type size in px, after clamp and zoom — the
   * measurement pass's starting size (§7.4). The renderer
   * applies it as `--wd-font-body` and shrinks from it if the
   * real measurement overflows.
   */
  fontBodyPx: number;
  /** Computed title size in px, after clamp and zoom (§7.3) — the title the screen actually renders at. */
  fontTitlePx: number;
  /**
   * The height estimate's inputs at the RENDERED title (§7.4,
   * issue #269): the measurement pass asks
   * `estimateScreenHeight` with these inputs whether the
   * current body size should fit — it only shrinks while the
   * estimate says it fits, so zoom-caused overflow degrades
   * to scroll instead of shrinking the type back. The
   * `fontBodyPx` carried here is the fitted size; the pass
   * overrides it with the size it is testing (times
   * `heroFactor`, as the fit does). Mirrors exactly the
   * inputs the fit ran on — same content lengths, columns,
   * column width, video heights and geometry — except
   * `titlePx`, which is the zoomed title, not the base the
   * fit solved against.
   */
  fitEstimate: ScreenHeightEstimate;
  /** Available height (container minus bottom reserve) the estimate is judged against. */
  fitAvailableHeightPx: number;
  /** Hero multiplier applied to the body size in the estimate (§4.3). */
  heroFactor: number;
  /** CSS variables to set on `.wd-deck` — layout only (`--wd-cols`, `--wd-font-body`, …). Theme vars are NOT emitted here: they live in the renderer's `#wd-theme` stylesheet layer (spec §11.2, issue #75), so a deck stylesheet can override them without `!important`. */
  vars: Record<string, string>;
}
