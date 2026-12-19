/**
 * `<walkdown-deck>` — the Walkdown renderer (Phase 3, spec §5–§8, §11).
 *
 * A Web Components custom element (Shadow DOM, spec §11.3) that
 * renders a parsed Deck from `@walkdown/core` with stepwise reveal,
 * navigation, themes, and fluid layout. It consumes the core —
 * it never re-parses Markdown or re-resolves defaults (§4.3:
 * `Screen.reveal` is fully computed by the parser).
 *
 * Usage:
 *
 * ```html
 * <walkdown-deck src="deck.md"></walkdown-deck>
 * <walkdown-deck id="d"></walkdown-deck>
 * <script type="module">
 *   import '@walkdown/renderer';
 *   import { parseDeck } from '@walkdown/core';
 *   document.querySelector('#d').markdown = await (await fetch('deck.md')).text();
 *   // or: document.querySelector('#d').deck = parseDeck(text);
 * </script>
 * ```
 *
 * Dark theme: the deck's frontmatter `theme:` (spec §2.1, default
 * `'light'`) drives the palette; a `theme` attribute on the element
 * overrides it. There is no automatic `prefers-color-scheme`
 * switching in v0.1 — the deck author chooses, explicitly.
 *
 * Document title: with the `document-title` attribute the element
 * owns `document.title` and updates it per screen (§6.2, issue
 * #86); without it the element never touches the page title, so
 * an embedded deck cannot hijack its host page's title. The demo
 * page opts in.
 *
 * Navigation (spec §6.1): wheel / ArrowUp/Down scroll within the
 * screen; ArrowRight or right-half click/tap = Next; ArrowLeft or
 * left-half click/tap = Previous; Space/PageDown = Next
 * (provisional, §10); Home/End = Start/End; `+`/`-` zoom.
 * Horizontal swipe advances/retreats (provisional threshold,
 * `swipeThreshold()` in `gestures.ts`); vertical swipe scrolls.
 * The two gestures never fight: `touch-action: pan-y` lets the
 * browser own vertical scrolling while horizontal movement
 * reaches this code.
 *
 * The element is the orchestrator; each job lives in its own
 * module: `facts.ts` (derived deck facts), `nav-menu.ts` (the
 * §6.6 menu), `overview.ts` (the §6.10 overview grid),
 * `markdown.ts` (the §6.13 Markdown mode),
 * `layout.ts` (layout + the font-fit measurement pass),
 * `gestures.ts` (swipe/tap), `effects.ts` (enter
 * animations), `scroll.ts` (reveal auto-scroll), `render.ts`
 * (panel markup).
 */

import {
  clampState,
  endState,
  hashFor,
  isEmptyDeck,
  jumpToScreen,
  nextState,
  parseDeckTemplate,
  renderStatic,
  resolveDeck,
  prevState,
  revealUnits,
  startState,
  stepsForScreen,
  stateFromHash,
  THEMES,
  visiblePanelIndexes,
  zoomIn,
  zoomOut,
} from '@walkdown/core';
import { themeAvgCharWidthEm } from '@walkdown/core/layout';
import { screenThemeFromClasses, THEME_SCHEMES } from '@walkdown/core/theme';
import { parseVariablePath, validateDeckVariableValue } from '@walkdown/core/variables';
import type {
  Deck,
  DeckIdentity,
  DeckTemplate,
  DeckVariableValue,
  Panel,
  ResolvedDeck,
  Screen,
  Theme,
  VariableDeclaration,
  VariableDiagnostic,
  WalkState,
} from '@walkdown/core';
import { animatePanelIn } from './effects.js';
import { DeckFacts } from './facts.js';
import { PointerTracker, isInteractiveTarget } from './gestures.js';
import { ShortcutHelp } from './help.js';
import { ImageZoom } from './image-zoom.js';
import { LayoutController } from './layout.js';
import { MarkdownMode } from './markdown.js';
import { NavMenu } from './nav-menu.js';
import { OverviewGrid } from './overview.js';
import { PresenterChannel, newPresenterChannelId, presenterPageUrl } from './presenter.js';
import type { PresenterMessage } from './presenter.js';
import { screenPanelsHtml } from './render.js';
import { panelContentRect, prefersReducedMotion, scrollPanelIntoView } from './scroll.js';
import { animateStackStep, isStackScreen, stackPanelsHtml } from './stack.js';
import { StylesheetManager } from './loader.js';
import type { StylesheetDiagnostic, StylesheetUpdateResult } from './loader.js';
import { deckClassesOf, sanitizeCss } from './sanitize.js';
import { DEFAULT_CSS, themeVarsCss } from './styles.js';
import {
  cloneVariables,
  combinedVariables,
  dedupeVariableDiagnostics,
  diffVariablePaths,
  isVariableRecord,
  layeredVariables,
  mergeVariables,
  pathsIntersectDependencies,
  setVariablePath,
  variableDiagnosticsEqual,
} from './variables.js';
import type { VariableValues } from './variables.js';

const IDLE_HIDE_MS = 2500;
const SCROLL_STEP_FRACTION = 0.4;
/** Markdown-mode edit debounce (§6.13): typing coalesces into one live apply. */
const MARKDOWN_EDIT_DEBOUNCE_MS = 300;

/** Pause / play icons for the auto-advance control (§6.8): inline SVGs like the chevrons (issue #145) — geometry exact, sized as a fraction of the button, never of the fitted body size. No aria-pressed: the label changes between Pause and Play, and the motion guide forbids both (a pressed "Play" would be announced). */
const AUTO_ADVANCE_PAUSE_SVG =
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M9 5v14M15 5v14"/></svg>';
const AUTO_ADVANCE_PLAY_SVG =
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l11 7-11 7"/></svg>';

/** Focus inside the panels, recorded before a rebuild so it can be restored after it (§5, issue #79). */
interface SavedPanelsFocus {
  /** The `data-panel` index of the panel holding focus. */
  panelIndex: number;
  /** The focused element's position among that panel's focusable descendants. */
  focusableIndex: number;
}

/**
 * A panel's focusable descendants, in document order. Links are the
 * case decks produce (`renderInline` emits real `<a href>`); the
 * rest covers author HTML. `[tabindex]` is included whole —
 * including `-1` — because save/restore matches by position, and
 * programmatic focus works on `-1` elements.
 */
function focusablesInPanel(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')).filter(
    (el): el is HTMLElement => el instanceof HTMLElement && !el.hasAttribute('hidden'),
  );
}

/** `variables-change` detail (§12.8): changed paths only, never raw values (§12.11). */
export interface VariablesChangeDetail {
  changedPaths: string[];
}

/** `variables-diagnostics` detail (§12.8): the full current diagnostic list. */
export interface VariablesDiagnosticsDetail {
  diagnostics: VariableDiagnostic[];
}

/** `markdown-change` detail (§6.13): the edited source, after a Markdown-mode edit applies. */
export interface MarkdownChangeDetail {
  markdown: string;
}

/** Options for the adapter seam (§12.11, issue #309). */
export interface AdapterVariablesOptions {
  /** Adapter diagnostics for this source; replaces the source's previous list. Never raw values. */
  diagnostics?: readonly VariableDiagnostic[];
  /** Called after a new template's declarations are known, so adapters can re-coerce. */
  onDeclarationsChange?: () => void;
  /** Called when the element disconnects, so adapters can stop timers/fetches. */
  onDisconnect?: () => void;
}

interface AdapterLayer {
  values: VariableValues;
  diagnostics: VariableDiagnostic[];
  onDeclarationsChange?: () => void;
  onDisconnect?: () => void;
}

export class WalkdownDeckElement extends HTMLElement {
  static observedAttributes = ['src', 'markdown', 'theme', 'document-title', 'variables'];

  private shadow: ShadowRoot;
  private deckEl!: HTMLDivElement;
  private screenEl!: HTMLDivElement;
  private panelsEl!: HTMLDivElement;
  private titleEl!: HTMLHeadingElement;
  private sectionEl!: HTMLDivElement;
  private progressBarEl!: HTMLDivElement;
  private progressTextEl!: HTMLButtonElement;
  private progressCountEl!: HTMLSpanElement;
  private progressCaretEl!: HTMLElement;
  private progressDescEl!: HTMLSpanElement;
  private prevBtn!: HTMLButtonElement;
  private nextBtn!: HTMLButtonElement;
  private autoAdvanceBtn!: HTMLButtonElement;
  private navMenuEl!: HTMLDivElement;
  /** The overview grid (`overview.ts`). */
  private overviewEl!: HTMLDivElement;
  /** The shortcut help overlay (`help.ts`). */
  private helpEl!: HTMLDivElement;
  /** The Markdown mode surface (`markdown.ts`). */
  private markdownEl!: HTMLDivElement;
  /** The image zoom lightbox (`image-zoom.ts`, issue #360). */
  private zoomEl!: HTMLDivElement;
  private markdownViewEl!: HTMLDivElement;
  private markdownEditorEl!: HTMLTextAreaElement;
  private markdownExitBtn!: HTMLButtonElement;
  private scrollCueEl!: HTMLDivElement;
  private controlsEl!: HTMLDivElement;
  /** The jump-by-number indicator (§6.11, issue #172). */
  private jumpEl!: HTMLDivElement;
  private endNoteEl!: HTMLDivElement;
  private restartBtn!: HTMLButtonElement;
  private emptyEl!: HTMLDivElement;
  private blankEl!: HTMLDivElement;
  private themeStyleEl!: HTMLStyleElement;
  private externalStyleEl!: HTMLStyleElement;
  private inlineStyleEl!: HTMLStyleElement;

  private _deck: Deck | null = null;
  /** Derived deck facts, rebuilt for each loaded deck (`facts.ts`). */
  private _facts: DeckFacts | null = null;
  private _state: WalkState = startState();
  /**
   * True while a tap inside an open overlay is in progress
   * (issue #278): Safari does not move focus to a `<button>`
   * on mousedown/tap, so the tap's `focusout` carries a null
   * destination — and the focusout close would hide the
   * overlay before the click fires, swallowing the
   * navigation. The suppression is armed by a pointerdown
   * inside an overlay and lasts until the tap's click lands
   * (or the next macrotask after pointerup, whichever comes
   * first): on iOS the tap's focusout arrives AFTER
   * pointerup — the compatibility mousedown is dispatched
   * after it — so clearing synchronously on pointerup (as
   * PR #280 did) leaves the focusout unsuppressed on iOS
   * while desktop Safari, whose blur lands at mousedown,
   * stays covered. A Tab-out has no preceding pointerdown,
   * so it still closes; a keydown clears the suppression
   * outright, so a Tab pressed while a disarm is pending
   * still closes. Reset on every pointerdown inside the
   * shadow tree (inside an overlay → true, elsewhere →
   * false), so a lost pointerup cannot stick the
   * suppression.
   */
  private _pointerDownInOverlay = false;
  /** Pending disarm of the #278 suppression, or null. */
  private _pointerDownInOverlayTimer: ReturnType<typeof setTimeout> | null = null;
  private _deckUrl: string | undefined;
  private _themeOverride: Theme | null = null;
  /**
   * Nav-bar mode from the deck frontmatter (§6.5, issue #169):
   * `always` keeps today's behaviour (visible, auto-hide after
   * idle on desktop, never on touch); `auto` (the default)
   * hides the bar from the first paint. Set in `loadDeck`;
   * false until a deck loads, so an empty deck starts idle.
   */
  private _controlsAlways = false;
  /** Layout + font-fit measurement pass (`layout.ts`). */
  private _layout!: LayoutController;
  /** Section-jump menu (`nav-menu.ts`). */
  private _navMenu!: NavMenu;
  /** Overview grid (`overview.ts`). */
  private _overview!: OverviewGrid;
  /** Shortcut help overlay (`help.ts`). */
  private _help!: ShortcutHelp;
  /** Markdown mode (`markdown.ts`, §6.13). */
  private _markdownMode!: MarkdownMode;
  /** Image zoom lightbox (`image-zoom.ts`, issue #360). */
  private _imageZoom!: ImageZoom;
  /** Pending debounced Markdown-mode edit (§6.13), null when none is waiting to apply. */
  private _pendingMarkdownText: string | null = null;
  private _markdownEditTimer: ReturnType<typeof setTimeout> | null = null;
  /** Swipe/tap state machine (`gestures.ts`). */
  private _tracker = new PointerTracker();
  /**
   * Horizontal drag inside a table (issue #338): the wrapper and
   * the pointer's start, so a drag scrolls the table instead of
   * advancing the deck. The screen's `pan-y` touch-action leaves
   * no native horizontal pan, so the move handler moves
   * `scrollLeft` by hand. Cleared on pointerup / pointercancel.
   */
  private _tableDrag: { el: HTMLElement; startX: number; startScrollLeft: number } | null = null;
  private _resizeObserver: ResizeObserver | null = null;
  private _idleTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * Auto-advance (§6.8, issue #167): the countdown to the next
   * step, and the resume timer that re-arms it after user
   * activity. `_autoAdvancePaused` is the latched pause from
   * the visible Pause control — it wins over the resume timer
   * and over manual navigation, until Play is pressed.
   */
  private _autoAdvanceTimer: ReturnType<typeof setTimeout> | null = null;
  private _autoAdvanceResumeTimer: ReturnType<typeof setTimeout> | null = null;
  private _autoAdvancePaused = false;
  /**
   * Blank screen (§6.9, issue #170): 'black' | 'white' while the
   * deck is blanked, null otherwise. Blanking never changes the
   * walk state — it only covers the deck — so un-blanking
   * returns to the exact screen/step.
   */
  private _blank: 'black' | 'white' | null = null;
  /**
   * Jump by number (§6.11, issue #172): the digits typed so
   * far, null when no jump is pending. A pending number is a
   * prefix, not a mode — the next key that is not a digit or
   * Enter cancels it (Escape cancels without jumping, any
   * other key cancels and behaves normally).
   */
  private _pendingJump: string | null = null;
  private _stylesLoaded = false;
  private _srcLoading: string | null = null;
  /** Presenter view (§6.7, issue #162): the open window and its sync channel, null when no presenter is open. */
  private _presenterWindow: Window | null = null;
  private _presenterChannel: PresenterChannel | null = null;
  private _presenterChannelName: string | null = null;
  /** Whether this element owns the deck on its presenter channel (it opened the presenter) — only the owner answers `hello` with the deck; a joined presenter window never does. */
  private _presenterOwnsDeck = false;
  /** When the presentation started (`Date.now()` at deck load): the presenter's elapsed timer counts from here, not from when the presenter window opened. */
  private _presentationStartedAt: number | null = null;
  /**
   * Deck variables (spec §12.8, issue #306): the scanned
   * template the current deck was resolved from (null when a
   * parsed Deck was set directly — there is no template to
   * re-resolve), the two host value layers (§12.3 precedence:
   * explicit updates over host initial values), and the last
   * resolution's diagnostics/dependencies. Rapid updates
   * coalesce into one microtask flush; changed paths
   * accumulate until it runs.
   */
  private _template: DeckTemplate | null = null;
  private _hostVariables: VariableValues = {};
  private _variableUpdates: VariableValues = {};
  /** Adapter value layers in registration order (§12.3, issue #309): below host, above defaults. */
  private _adapterLayers = new Map<object, AdapterLayer>();
  private _resolveDiagnostics: VariableDiagnostic[] = [];
  private _inputDiagnostics: VariableDiagnostic[] = [];
  private _variableDependencies: string[] = [];
  /** Structural source identity of the current resolved deck (§12.8, issue #308); null for a directly-loaded Deck. */
  private _identity: DeckIdentity | null = null;
  /** Effective fragments of the last resolve, retained as last-good on update failure (§12.10). */
  private _lastGoodFragments: Record<string, string> = {};
  /** clearVariables is an intentional reset: last-good fragments must not resurrect cleared values. */
  private _clearFragmentsOnNextResolve = false;
  private _pendingChangedPaths = new Set<string>();
  private _variableFlushScheduled = false;
  /** Diagnostics last reported via `variables-diagnostics`, for change detection. */
  private _reportedDiagnostics: VariableDiagnostic[] = [];
  /** Signature of the styles last applied, so a variables update that leaves styles untouched does not reload sheets. */
  private _appliedStylesKey: string | null = null;
  /** Dynamic stylesheet manager (§12.9, issue #307): diff/cache/abort/last-good. */
  private _stylesheetManager = new StylesheetManager();
  /** Stylesheet load/sanitisation diagnostics (never raw URLs or values). */
  private _stylesheetDiagnostics: StylesheetDiagnostic[] = [];

  constructor() {
    super();
    // The shadow root delegates focus (§6.1, issue #81): the host
    // stays a tab stop (tabIndex = 0 in connectedCallback), but
    // focusing it — Tab, click, or focus() — moves focus to the
    // first focusable element inside, the screen region, so Tab
    // never stops on the bare host, which has no role and no name.
    this.shadow = this.attachShadow({ mode: 'open', delegatesFocus: true });
    this.shadow.innerHTML = `
      <style id="wd-theme"></style>
      <style id="wd-default">${DEFAULT_CSS}</style>
      <style id="wd-external"></style>
      <style id="wd-inline"></style>
      <div class="wd-deck" part="deck">
        <div class="wd-progress" aria-hidden="true"><div class="wd-progress-bar"></div></div>
        <div class="wd-screen" tabindex="0" role="region">
          <div class="wd-section-label"></div>
          <h1 class="wd-title"></h1>
          <div class="wd-panels"></div>
        </div>
        <div class="wd-end-note" hidden><button class="wd-restart" type="button">Start over</button></div>
        <div class="wd-nav-menu" id="wd-nav-menu" role="menu" aria-label="Jump to" hidden></div>
        <div class="wd-controls">
          <button class="wd-prev" type="button" aria-label="Previous step"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5 8 12l7 7"/></svg></button>
          <div class="wd-controls-center">
            <button class="wd-progress-text" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="wd-nav-menu" aria-describedby="wd-progress-desc" aria-live="polite"><span class="wd-progress-count"></span><svg class="wd-progress-caret" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg></button>
            <div class="wd-scroll-cue" aria-hidden="true"><span>Scroll</span><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></div>
          </div>
          <span id="wd-progress-desc" class="wd-visually-hidden"></span>
          <button class="wd-next" type="button" aria-label="Next step"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg></button>
          <button class="wd-auto-advance" type="button" aria-label="Pause auto-advance" hidden><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M9 5v14M15 5v14"/></svg></button>
        </div>
        <div class="wd-jump" role="status" hidden></div>
        <div class="wd-empty" hidden><p>This deck is empty.</p></div>
        <div class="wd-blank" aria-hidden="true" hidden></div>
        <div class="wd-overview" role="dialog" aria-modal="true" aria-label="Overview" hidden><div class="wd-overview-grid"></div></div>
        <div class="wd-help" role="dialog" aria-modal="true" aria-labelledby="wd-help-title" tabindex="-1" hidden><h2 id="wd-help-title" class="wd-help-title">Keyboard shortcuts</h2><dl class="wd-help-list"></dl></div>
        <div class="wd-markdown" role="region" aria-label="Markdown mode" hidden><div class="wd-markdown-inner"><div class="wd-markdown-bar"><button class="wd-markdown-mode" type="button" aria-pressed="false">View</button><button class="wd-markdown-code" type="button" aria-pressed="false" aria-label="Walkdown Code Off">Walkdown Code Off</button><button class="wd-markdown-scheme" type="button" aria-pressed="false">Light</button><button class="wd-markdown-exit" type="button" aria-keyshortcuts="m">Walkdown <span class="wd-nav-menu-item-shortcut">(M)</span></button></div><div class="wd-markdown-view" tabindex="0" aria-label="Deck preview, read-only" hidden></div><textarea class="wd-markdown-editor" aria-label="Deck Markdown" spellcheck="false" hidden></textarea></div></div>
      <div class="wd-zoom" role="dialog" aria-modal="true" aria-label="Image zoom" tabindex="-1" hidden><img class="wd-zoom-img" alt=""><div class="wd-zoom-controls"><button class="wd-zoom-btn" type="button" data-zoom-action="out" aria-label="Zoom out"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M8 11h6"/></svg></button><button class="wd-zoom-btn" type="button" data-zoom-action="in" aria-label="Zoom in"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M11 8v6M8 11h6"/></svg></button><button class="wd-zoom-btn" type="button" data-zoom-action="reset" aria-label="Reset zoom"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg></button><button class="wd-zoom-btn" type="button" data-zoom-action="close" aria-label="Close image zoom"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div></div>
      </div>`;
    this.deckEl = this.shadow.querySelector('.wd-deck') as HTMLDivElement;
    this.screenEl = this.shadow.querySelector('.wd-screen') as HTMLDivElement;
    this.sectionEl = this.shadow.querySelector('.wd-section-label') as HTMLDivElement;
    this.titleEl = this.shadow.querySelector('.wd-title') as HTMLHeadingElement;
    this.panelsEl = this.shadow.querySelector('.wd-panels') as HTMLDivElement;
    this.progressBarEl = this.shadow.querySelector('.wd-progress-bar') as HTMLDivElement;
    this.progressTextEl = this.shadow.querySelector('.wd-progress-text') as HTMLButtonElement;
    this.progressCountEl = this.shadow.querySelector('.wd-progress-count') as HTMLSpanElement;
    this.progressCaretEl = this.shadow.querySelector('.wd-progress-caret') as unknown as HTMLElement;
    this.progressDescEl = this.shadow.querySelector('#wd-progress-desc') as HTMLSpanElement;
    this.prevBtn = this.shadow.querySelector('.wd-prev') as HTMLButtonElement;
    this.nextBtn = this.shadow.querySelector('.wd-next') as HTMLButtonElement;
    this.autoAdvanceBtn = this.shadow.querySelector('.wd-auto-advance') as HTMLButtonElement;
    this.navMenuEl = this.shadow.querySelector('.wd-nav-menu') as HTMLDivElement;
    this.scrollCueEl = this.shadow.querySelector('.wd-scroll-cue') as HTMLDivElement;
    this.controlsEl = this.shadow.querySelector('.wd-controls') as HTMLDivElement;
    this.jumpEl = this.shadow.querySelector('.wd-jump') as HTMLDivElement;
    this.endNoteEl = this.shadow.querySelector('.wd-end-note') as HTMLDivElement;
    this.restartBtn = this.shadow.querySelector('.wd-restart') as HTMLButtonElement;
    this.emptyEl = this.shadow.querySelector('.wd-empty') as HTMLDivElement;
    this.blankEl = this.shadow.querySelector('.wd-blank') as HTMLDivElement;
    this.overviewEl = this.shadow.querySelector('.wd-overview') as HTMLDivElement;
    this.helpEl = this.shadow.querySelector('.wd-help') as HTMLDivElement;
    this.markdownEl = this.shadow.querySelector('.wd-markdown') as HTMLDivElement;
    this.zoomEl = this.shadow.querySelector('.wd-zoom') as HTMLDivElement;
    this.markdownViewEl = this.shadow.querySelector('.wd-markdown-view') as HTMLDivElement;
    this.markdownEditorEl = this.shadow.querySelector('.wd-markdown-editor') as HTMLTextAreaElement;
    this.markdownExitBtn = this.shadow.querySelector('.wd-markdown-exit') as HTMLButtonElement;
    this.themeStyleEl = this.shadow.querySelector('#wd-theme') as HTMLStyleElement;
    this.externalStyleEl = this.shadow.querySelector('#wd-external') as HTMLStyleElement;
    this.inlineStyleEl = this.shadow.querySelector('#wd-inline') as HTMLStyleElement;
    // Theme defaults from construction: the layer is valid before
    // any deck loads, and _applyThemeVars refreshes it on load
    // and on a `theme` attribute change.
    this._applyThemeVars();
    this._layout = new LayoutController(this.deckEl, this.screenEl, this.controlsEl, this.scrollCueEl, this);
    this._navMenu = new NavMenu(this.navMenuEl, this.progressTextEl, this.deckEl, this, {
      onOpen: () => {
        // Opening the menu clears a pending jump number
        // (§6.11): the menu owns the keys while open, and a
        // jump must not start under it.
        this._clearPendingJump();
        this._armIdleTimer();
      },
      onClose: () => this._armIdleTimer(),
    });
    this._overview = new OverviewGrid(
      this.overviewEl,
      this.overviewEl.querySelector('.wd-overview-grid') as HTMLDivElement,
      this.deckEl,
      this.screenEl,
      {
        onOpen: () => this._armIdleTimer(),
        onClose: () => this._armIdleTimer(),
      },
    );
    // The help list is built once here, from the shortcut
    // table — it is deck-independent, like the menu and the
    // overview, and survives a deck load (§6.12).
    this._help = new ShortcutHelp(
      this.helpEl,
      this.helpEl.querySelector('.wd-help-list') as HTMLDListElement,
      this.deckEl,
      this.screenEl,
      {
        onOpen: () => this._armIdleTimer(),
        onClose: () => this._armIdleTimer(),
      },
    );
    this._imageZoom = new ImageZoom(
      this.zoomEl,
      this.zoomEl.querySelector('.wd-zoom-img') as HTMLImageElement,
      this.screenEl,
      {
        onOpen: () => {
          this._clearPendingJump();
          this._clearAutoAdvanceTimers();
          this._armIdleTimer();
        },
        onClose: () => {
          this._armIdleTimer();
          this._armAutoAdvance();
        },
        canOpen: () =>
          this._deck !== null &&
          this._blank === null &&
          !this._overview.isOpen &&
          !this._help.isOpen &&
          !this._markdownMode.isOpen &&
          !this._navMenu.isOpen,
      },
    );
    this._markdownMode = new MarkdownMode(
      this.markdownEl,
      this.markdownViewEl,
      this.markdownEditorEl,
      this.shadow.querySelector('.wd-markdown-mode') as HTMLButtonElement,
      this.shadow.querySelector('.wd-markdown-code') as HTMLButtonElement,
      this.shadow.querySelector('.wd-markdown-scheme') as HTMLButtonElement,
      this.deckEl,
      this.screenEl,
      {
        onOpen: () => this._armIdleTimer(),
        onClose: () => this._armIdleTimer(),
        // The preview is the static render of the current
        // resolved deck (§6.13 Preview) — null when there
        // is no deck, or the deck has no screens, so the
        // mode keeps its last good preview instead of
        // blanking. Entering View flushes any pending edit
        // first, so the preview shows the latest buffer.
        getPreviewHtml: () =>
          this._deck === null || isEmptyDeck(this._deck) ? null : renderStatic(this._deck),
        onEnterView: () => this._flushMarkdownEdit(),
      },
    );
  }

  // --- Public API -------------------------------------------------------

  /** The parsed deck model. Setting it renders the deck from its first step (or the deep link, §1.4). */
  get deck(): Deck | null {
    return this._deck;
  }
  set deck(deck: Deck | null) {
    this.loadDeck(deck);
  }

  /** Markdown text: compiled as a deck template against the current host variables (§12.8). */
  get markdown(): string {
    return this._markdownText;
  }
  set markdown(text: string) {
    this._markdownText = text;
    this._loadMarkdown(text, undefined);
  }
  private _markdownText = '';

  /** URL of a Markdown deck to fetch and render. Relative stylesheet URLs resolve against it. */
  get src(): string | null {
    return this.getAttribute('src');
  }
  set src(url: string | null) {
    if (url === null) {
      this.removeAttribute('src');
    } else {
      this.setAttribute('src', url);
    }
  }

  /** Effective theme: the element's `theme` attribute wins over the deck's frontmatter `theme:`. */
  get theme(): Theme {
    return this._themeOverride ?? this._deck?.theme ?? 'light';
  }

  // --- Deck variables (spec §12.8, issue #306) -------------------------

  /**
   * Host variable values: initial values with explicit updates
   * layered on top (§12.3). Setting replaces the host initial
   * layer; explicit updates (`setVariable`/`updateVariables`)
   * still win until `clearVariables`. The deck re-resolves
   * live, preserving the presentation (§12.8) — never a fresh
   * load. A non-record value is diagnosed, never thrown, and
   * the last good values stay.
   */
  get variables(): Record<string, DeckVariableValue> {
    return combinedVariables(this._hostVariables, this._variableUpdates);
  }
  set variables(values: Record<string, DeckVariableValue>) {
    if (!isVariableRecord(values)) {
      this._reportInputDiagnostic({
        code: 'invalid-variables',
        severity: 'error',
        message: 'Host variables must be a plain object of JSON-like values.',
      });
      return;
    }
    this._acceptVariableChange(() => {
      this._hostVariables = cloneVariables(values);
    });
  }

  /**
   * All supplied variable layers in §12.3 precedence order —
   * adapters, then host initial values, then explicit updates —
   * excluding declaration defaults. A clone for editor/offline
   * surfaces (issue #311) to display and snapshot last-good
   * values; events/diagnostics still never carry raw values.
   */
  get suppliedVariables(): Record<string, DeckVariableValue> {
    return this._suppliedVariables();
  }

  /** Frontmatter variable declarations of the current template ({} when none). */
  get variableDeclarations(): Record<string, VariableDeclaration> {
    if (this._template === null) return {};
    const out: Record<string, VariableDeclaration> = {};
    for (const [name, declaration] of Object.entries(this._template.declarations)) {
      out[name] = {
        ...declaration,
        ...(declaration.default !== undefined
          ? { default: cloneVariables({ v: declaration.default }).v }
          : {}),
        ...(declaration.values !== undefined ? { values: [...declaration.values] } : {}),
      };
    }
    return out;
  }

  /**
   * Current variable diagnostics (input + resolution). They name
   * paths and contexts, never raw values (§12.7/§12.11).
   */
  get variableDiagnostics(): VariableDiagnostic[] {
    return dedupeVariableDiagnostics([
      ...this._inputDiagnostics,
      ...[...this._adapterLayers.values()].flatMap((layer) => layer.diagnostics),
      ...this._resolveDiagnostics,
      ...this._stylesheetDiagnostics,
    ]);
  }

  /** Set one variable path, creating intermediate containers (§12.8). Invalid paths diagnose, never throw. */
  setVariable(path: string, value: DeckVariableValue): void {
    const parsed = parseVariablePath(path);
    if (parsed.diagnostics.length > 0 || parsed.segments.length === 0) {
      for (const d of parsed.diagnostics) this._reportInputDiagnostic(d);
      if (parsed.diagnostics.length === 0) {
        this._reportInputDiagnostic({
          code: 'invalid-variable-path',
          severity: 'error',
          path,
          message: `Variable path "${path}" is not a valid path.`,
        });
      }
      return;
    }
    this._acceptVariableChange(() => {
      this._variableUpdates = setVariablePath(this._variableUpdates, parsed.segments, value);
    });
  }

  /** Merge values into the explicit-updates layer: plain objects recursively, arrays/scalars replace (§12.8). */
  updateVariables(values: Record<string, DeckVariableValue>): void {
    if (!isVariableRecord(values)) {
      this._reportInputDiagnostic({
        code: 'invalid-variables',
        severity: 'error',
        message: 'Host variables must be a plain object of JSON-like values.',
      });
      return;
    }
    this._acceptVariableChange(() => {
      this._variableUpdates = mergeVariables(this._variableUpdates, values);
    });
  }

  /** Clear host values and explicit updates, back to declaration defaults (§12.8). */
  clearVariables(): void {
    if (Object.keys(combinedVariables(this._hostVariables, this._variableUpdates)).length > 0) {
      this._clearFragmentsOnNextResolve = true;
    }
    this._acceptVariableChange(() => {
      this._hostVariables = {};
      this._variableUpdates = {};
    });
  }

  /**
   * Adapter seam (§12.11, issue #309): set one adapter source's
   * values. Sources layer in first-registration order, below host
   * initial values and explicit updates, above declaration
   * defaults (§12.3). Updating an existing source keeps its
   * registration position. This is the path the URL-query and
   * JSON/polling adapters in `@walkdown/renderer/adapters` push
   * through; values still go through core validation and context
   * encoding, so an adapter cannot bypass either.
   */
  setAdapterVariables(
    source: object,
    values: Record<string, DeckVariableValue>,
    options: AdapterVariablesOptions = {},
  ): void {
    if (!isVariableRecord(values)) {
      this._reportInputDiagnostic({
        code: 'invalid-variables',
        severity: 'error',
        message: 'Adapter variables must be a plain object of JSON-like values.',
      });
      return;
    }
    const diagnostics = (options.diagnostics ?? []).map((d) => ({ ...d }));
    const prevDiagnostics = this.variableDiagnostics;
    this._acceptVariableChange(() => {
      const existing = this._adapterLayers.get(source);
      this._adapterLayers.set(source, {
        values: cloneVariables(values),
        diagnostics,
        onDeclarationsChange: options.onDeclarationsChange ?? existing?.onDeclarationsChange,
        onDisconnect: options.onDisconnect ?? existing?.onDisconnect,
      });
    });
    // A diagnostics-only change (e.g. a failed poll keeping
    // last-good values) still reports, without a variables-change.
    if (!variableDiagnosticsEqual(prevDiagnostics, this.variableDiagnostics)) {
      this._scheduleVariableFlush();
    }
  }

  /** Remove one adapter source's layer and diagnostics; lower layers/defaults show through again. */
  clearAdapterVariables(source: object): void {
    if (!this._adapterLayers.has(source)) return;
    const prevDiagnostics = this.variableDiagnostics;
    this._acceptVariableChange(() => {
      this._adapterLayers.delete(source);
    });
    if (!variableDiagnosticsEqual(prevDiagnostics, this.variableDiagnostics)) {
      this._scheduleVariableFlush();
    }
  }

  /** Adapter layers in registration order, for resolve calls. */
  private _adapterValues(): VariableValues[] {
    return [...this._adapterLayers.values()].map((layer) => layer.values);
  }

  /** Effective supplied values across adapter/host/update layers (defaults excluded: they are template-constant). */
  private _suppliedVariables(): VariableValues {
    return layeredVariables(this._adapterValues(), this._hostVariables, this._variableUpdates);
  }

  /** Notify adapters that declarations changed (new template or direct deck), so they can re-coerce. */
  private _notifyDeclarationsChange(): void {
    for (const layer of [...this._adapterLayers.values()]) {
      try {
        layer.onDeclarationsChange?.();
      } catch {
        // An adapter callback must never break deck loading.
      }
    }
  }

  /**
   * Whether this element owns `document.title` (§6.2, issue #86):
   * with the `document-title` attribute the tab title follows the
   * current screen; without it (the default) the element never
   * touches the page title, so an embedded deck cannot hijack its
   * host page's title. The demo page opts in.
   */
  get documentTitle(): boolean {
    return this.hasAttribute('document-title');
  }
  set documentTitle(value: boolean) {
    if (value) this.setAttribute('document-title', '');
    else this.removeAttribute('document-title');
  }

  /** Current walk state (screenIndex, stepIndex, zoom). */
  get state(): WalkState {
    return { ...this._state };
  }

  /** Blank state (§6.9, issue #170): 'black' | 'white' while blanked, null otherwise. */
  get blank(): 'black' | 'white' | null {
    return this._blank;
  }

  /** Pending jump number (§6.11, issue #172): the digits typed so far, null when no jump is pending. */
  get pendingJump(): string | null {
    return this._pendingJump;
  }

  /** Whether Markdown mode (§6.13, issue #329) is open — the editable raw-source surface. */
  get markdownMode(): boolean {
    return this._markdownMode.isOpen;
  }

  /** Markdown mode's View / Edit state (§6.13, issue #344) — `'view'` (read-only) or `'edit'`. */
  get markdownEditMode(): 'view' | 'edit' {
    return this._markdownMode.mode;
  }

  /** Whether Walkdown Code (plumbing) is shown in Markdown mode (§6.13, issue #344). */
  get markdownCodeVisible(): boolean {
    return this._markdownMode.codeVisible;
  }

  /** Markdown mode's neutral scheme (§6.13, issue #344) — `'light'` or `'dark'`. */
  get markdownScheme(): 'light' | 'dark' {
    return this._markdownMode.scheme;
  }

  /** Total steps in the deck (the progress indicator counts these, §1.3). */
  get stepsTotal(): number {
    return this._facts === null ? 0 : this._facts.totalSteps;
  }

  /** The deck's screens in flat order (§1.2). */
  get screens() {
    return this._facts === null ? [] : this._facts.screens;
  }

  /** Load a parsed deck, optionally with the URL it came from (for stylesheet resolution). A directly-loaded deck has no template: host variables are kept for the next Markdown load, but cannot re-resolve this deck. */
  loadDeck(deck: Deck | null, deckUrl?: string): void {
    this._template = null;
    this._variableDependencies = [];
    this._resolveDiagnostics = [];
    this._identity = null;
    this._lastGoodFragments = {};
    this._loadDeck(deck, deckUrl);
    this._notifyDeclarationsChange();
    this._reportDiagnosticsIfChanged();
  }

  /** Compile Markdown as a deck template against current host values and load it as a new presentation (§12.8: setting markdown/src keeps host values). */
  private _loadMarkdown(text: string, deckUrl: string | undefined): void {
    this._template = parseDeckTemplate(text);
    const resolved = resolveDeck(this._template, this._hostVariables, {
      adapterValues: this._adapterValues(),
      updates: this._variableUpdates,
    });
    this._variableDependencies = resolved.dependencies;
    this._resolveDiagnostics = resolved.diagnostics;
    this._identity = resolved.identity;
    this._lastGoodFragments = resolved.fragments;
    this._loadDeck(resolved.deck, deckUrl);
    this._notifyDeclarationsChange();
    this._reportDiagnosticsIfChanged();
  }

  private _loadDeck(deck: Deck | null, deckUrl?: string): void {
    // A host loading a new deck exits Markdown mode without
    // flushing pending edits (§6.13): the new source wins,
    // and the editor would otherwise show the old deck's
    // text over the new presentation. Edit applies never
    // come through here — they use _applyResolvedDeck — so
    // live editing is unaffected.
    this._discardPendingMarkdownEdit();
    if (this._markdownMode.isOpen) this._markdownMode.close(false);
    if (this._imageZoom.isOpen) this._imageZoom.close(false);
    this._deck = deck;
    this._facts = deck === null ? null : new DeckFacts(deck);
    this._deckUrl = deckUrl;
    this._stylesLoaded = false;
    // A new deck is a new presentation: last-good sheets from
    // the previous deck must not leak into it (§12.9). The URL
    // cache survives, so re-applying known sheets is instant.
    this._stylesheetManager.reset();
    this._stylesheetDiagnostics = [];
    this._appliedStylesKey = null;
    this.externalStyleEl.textContent = '';
    // Nav-bar mode comes from the deck (§6.5, issue #169):
    // a new deck is a new presentation, so its mode applies
    // at once, including the starting idle state below.
    this._controlsAlways = deck?.controls === 'always';
    // A new deck is a new presentation: the elapsed timer
    // (§6.7) counts from here, not from when the presenter
    // window happens to open.
    this._presentationStartedAt = Date.now();
    this._state = startState();
    if (deck !== null && !isEmptyDeck(deck)) {
      // Restore a deep link on load (§1.4); an out-of-range link clamps.
      this._state = stateFromHash(deck, this._currentHash(), this._state.zoom);
    }
    // A new deck is a new presentation: a latched pause from the
    // previous deck does not carry over (§6.8).
    this._autoAdvancePaused = false;
    // A new deck is a new presentation: a pending jump number
    // from the previous deck does not carry over (§6.11).
    this._clearPendingJump();
    // A new deck is a new presentation: a blank from the
    // previous deck does not carry over (§6.9).
    this._setBlank(null);
    this._applyThemeVars();
    this._applyDeckStyles();
    this._render({ animate: false });
    this._applyDocumentTitle();
    this._applyLayout();
    this._updateScrollCue();
    this._armAutoAdvance();
    this._applyInitialIdleState();
  }

  // --- Deck variables engine (§12.8) -----------------------------------
  //
  // A variables update is never a fresh loadDeck: the template
  // re-resolves and the resolved deck is applied over the live
  // presentation, preserving screen/step, zoom, focus, hash,
  // timer origin, blank, pause, and pending jump. Rapid updates
  // coalesce into one microtask flush; no-op changes are
  // skipped; a change touching no depended-on path does not
  // re-resolve at all.

  /** Record an input diagnostic (bad attribute JSON, bad path, bad values shape) and report it. */
  private _reportInputDiagnostic(diagnostic: VariableDiagnostic): void {
    this._inputDiagnostics = dedupeVariableDiagnostics([...this._inputDiagnostics, diagnostic]);
    this._scheduleVariableFlush();
  }

  /** Apply a host-layer mutation, diff the combined snapshot, and schedule one coalesced flush. */
  private _acceptVariableChange(mutate: () => void): void {
    const prev = this._suppliedVariables();
    mutate();
    const next = this._suppliedVariables();
    const changed = diffVariablePaths(prev, next);
    if (changed.length === 0) return; // no-op: no event, no re-resolve
    for (const path of changed) this._pendingChangedPaths.add(path);
    this._scheduleVariableFlush();
  }

  private _scheduleVariableFlush(): void {
    if (this._variableFlushScheduled) return;
    this._variableFlushScheduled = true;
    queueMicrotask(() => {
      this._variableFlushScheduled = false;
      this._flushVariables();
    });
  }

  private _flushVariables(): void {
    const changedPaths = [...this._pendingChangedPaths];
    this._pendingChangedPaths.clear();
    const clearFragments = this._clearFragmentsOnNextResolve;
    this._clearFragmentsOnNextResolve = false;
    if (changedPaths.length > 0 && this._template !== null && this._deck !== null) {
      const dependencies = [...new Set([...this._template.dependencies, ...this._variableDependencies])];
      if (pathsIntersectDependencies(changedPaths, dependencies)) {
        const resolved = resolveDeck(this._template, this._hostVariables, {
          adapterValues: this._adapterValues(),
          updates: this._variableUpdates,
          lastGoodFragments: clearFragments ? {} : this._lastGoodFragments,
        });
        this._variableDependencies = resolved.dependencies;
        this._resolveDiagnostics = resolved.diagnostics;
        this._applyResolvedDeck(resolved);
      } else {
        // Dependency-aware skip: the deck cannot change, but
        // invalid host values still diagnose (§12.6).
        this._resolveDiagnostics = validateDeckVariableValue(this._suppliedVariables());
      }
    }
    if (changedPaths.length > 0) {
      // Changed paths only — never raw values (§12.11), so a
      // secret-looking value cannot leak through the event.
      this.dispatchEvent(
        new CustomEvent('variables-change', {
          detail: { changedPaths },
          bubbles: true,
          composed: true,
        }),
      );
    }
    this._reportDiagnosticsIfChanged();
  }

  /** Emit `variables-diagnostics` when the diagnostic list actually changed. */
  private _reportDiagnosticsIfChanged(): void {
    const diagnostics = this.variableDiagnostics;
    if (variableDiagnosticsEqual(diagnostics, this._reportedDiagnostics)) return;
    this._reportedDiagnostics = diagnostics;
    this.dispatchEvent(
      new CustomEvent('variables-diagnostics', {
        detail: { diagnostics },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /**
   * Apply a freshly resolved deck over the live presentation
   * (§12.8): place is preserved by structural identity, with
   * nearest-previous-surviving fallback when the current
   * screen/panel is removed; zoom, blank, pause latch, pending
   * jump, presentation timer origin, and overlay open states
   * are untouched fields, so they survive by construction.
   * Focus follows identity too. The hash is rewritten (replace,
   * never navigation) only when identity mapping moved the
   * numeric position.
   */
  private _applyResolvedDeck(resolved: ResolvedDeck): void {
    const prevState = this._state;
    const prevScreen = this._facts?.screen(prevState.screenIndex);
    const prevIdentity = this._identity;
    const active = this.shadow.activeElement;
    const navItems = Array.from(this.navMenuEl.querySelectorAll('.wd-nav-menu-item')) as HTMLElement[];
    const navFocusIndex = active instanceof HTMLElement ? navItems.indexOf(active) : -1;
    const navFocusSection =
      navFocusIndex >= 0 ? navItems[navFocusIndex]?.dataset.section : undefined;
    const overviewTiles = Array.from(
      this.overviewEl.querySelectorAll('.wd-overview-tile'),
    ) as HTMLElement[];
    const overviewFocusIndex = active instanceof HTMLElement ? overviewTiles.indexOf(active) : -1;
    const savedPanelFocus = this._savePanelsFocus();

    const prevScreens = prevIdentity?.sections.flatMap((section) => section.screens) ?? [];
    const nextScreens = resolved.identity.sections.flatMap((section) => section.screens);
    const prevScreenIdentity = prevScreens[prevState.screenIndex];
    const nextIndexById = new Map(nextScreens.map((screen, i) => [screen.id, i]));

    // Place by identity (§12.8): the current screen keeps the
    // presenter even when structure inserted before it shifts
    // its index; a removed current screen falls back to the
    // nearest previous surviving screen, then clamps.
    let nextScreenIndex: number | undefined;
    let sameScreen = false;
    if (prevScreenIdentity !== undefined) {
      nextScreenIndex = nextIndexById.get(prevScreenIdentity.id);
      sameScreen = nextScreenIndex !== undefined;
      if (nextScreenIndex === undefined) {
        for (let i = prevState.screenIndex - 1; i >= 0; i--) {
          const candidate = prevScreens[i];
          if (candidate === undefined) continue;
          nextScreenIndex = nextIndexById.get(candidate.id);
          if (nextScreenIndex !== undefined) break;
        }
      }
    }
    const clamped = clampState(resolved.deck, prevState);
    const screenIndex = nextScreenIndex ?? clamped.screenIndex;
    const nextFacts = new DeckFacts(resolved.deck);
    const nextScreenModel = nextFacts.screen(screenIndex);
    let stepIndex = Math.min(
      prevState.stepIndex,
      Math.max(0, (nextScreenModel !== undefined ? stepsForScreen(nextScreenModel) : 1) - 1),
    );
    if (sameScreen && prevScreen !== undefined && nextScreenModel !== undefined && prevScreenIdentity !== undefined) {
      if (nextScreenModel.reveal.mode === 'all') {
        stepIndex = 0;
      } else {
        // Step by current-panel identity: the most recently
        // revealed panel keeps its place; if it was removed,
        // the nearest previous surviving revealed panel does.
        const nextPanelIds = nextScreens[screenIndex]?.panels ?? [];
        const prevVisible = visiblePanelIndexes(prevScreen, prevState.stepIndex);
        stepIndex = 0;
        for (let i = prevVisible.length - 1; i >= 0; i--) {
          const panelId = prevScreenIdentity.panels[prevVisible[i] ?? -1];
          if (panelId === undefined) continue;
          const panelIndex = nextPanelIds.indexOf(panelId);
          if (panelIndex === -1) continue;
          // The step that reveals this panel is its reveal
          // unit's index (§2.9) — a column unit's panels share
          // one step.
          const unitIndex = revealUnits(nextScreenModel).findIndex((unit) =>
            unit.panels.includes(panelIndex),
          );
          if (unitIndex !== -1) {
            stepIndex = unitIndex;
            break;
          }
        }
      }
    }

    this._cancelStackAnimation();
    this._deck = resolved.deck;
    this._facts = nextFacts;
    this._identity = resolved.identity;
    this._lastGoodFragments = resolved.fragments;
    this._controlsAlways = resolved.deck.controls === 'always';
    this._state = { screenIndex, stepIndex, zoom: prevState.zoom };
    const moved =
      this._state.screenIndex !== prevState.screenIndex || this._state.stepIndex !== prevState.stepIndex;
    if (moved) {
      try {
        history.replaceState(null, '', hashFor(this._state));
      } catch {
        // Non-browser or restricted context: the walk still works.
      }
    }
    this._applyThemeVars();
    this._applyDeckStyles();
    this._render({ animate: false, prev: prevState, sameScreen });
    if (this._facts.screens.length > 0) this._syncDeckBackground();

    // Focus by identity: panel focus follows its panel (or the
    // nearest previous surviving panel on the same screen),
    // nav focus follows its Section, overview focus follows
    // its screen — insertions before the focused item must not
    // shift focus onto a different item.
    if (savedPanelFocus !== null && sameScreen && prevScreenIdentity !== undefined) {
      const nextPanelIds = nextScreens[screenIndex]?.panels ?? [];
      let targetPanel = -1;
      const focusedId = prevScreenIdentity.panels[savedPanelFocus.panelIndex];
      if (focusedId !== undefined) targetPanel = nextPanelIds.indexOf(focusedId);
      if (targetPanel === -1) {
        for (let i = savedPanelFocus.panelIndex - 1; i >= 0; i--) {
          const candidate = prevScreenIdentity.panels[i];
          if (candidate === undefined) continue;
          targetPanel = nextPanelIds.indexOf(candidate);
          if (targetPanel !== -1) break;
        }
      }
      if (targetPanel !== -1) {
        this._restorePanelsFocus({ panelIndex: targetPanel, focusableIndex: savedPanelFocus.focusableIndex });
      } else {
        this.screenEl.focus();
      }
    } else if (overviewFocusIndex >= 0 && this._overview.isOpen) {
      const focusedScreen = prevScreens[overviewFocusIndex];
      let target = focusedScreen === undefined ? undefined : nextIndexById.get(focusedScreen.id);
      if (target === undefined) {
        for (let i = overviewFocusIndex - 1; i >= 0; i--) {
          const candidate = prevScreens[i];
          if (candidate === undefined) continue;
          target = nextIndexById.get(candidate.id);
          if (target !== undefined) break;
        }
      }
      this._overview.selectScreen(target ?? this._state.screenIndex);
    } else if (navFocusIndex >= 0 && this._navMenu.isOpen) {
      const items = Array.from(this.navMenuEl.querySelectorAll('.wd-nav-menu-item')) as HTMLElement[];
      let target: HTMLElement | undefined;
      if (navFocusSection !== undefined && prevIdentity !== null) {
        const sectionId = prevIdentity.sections[Number(navFocusSection)]?.id;
        const nextSectionIndex =
          sectionId === undefined
            ? -1
            : resolved.identity.sections.findIndex((section) => section.id === sectionId);
        if (nextSectionIndex !== -1) {
          target = items.find((item) => item.dataset.section === String(nextSectionIndex));
        }
      }
      if (target === undefined && navFocusIndex === navItems.length - 1) {
        target = items[items.length - 1];
      }
      (target ?? items[navFocusIndex] ?? items[0])?.focus();
    } else if (
      active instanceof HTMLElement &&
      active.isConnected &&
      this.shadow.activeElement === null
    ) {
      active.focus();
    }
    this._applyDocumentTitle();
    this._applyLayout();
    this._updateScrollCue();
    // Auto-advance: a metric update must not restart the
    // countdown. Re-arm only when the position was clamped or
    // the current screen's configured delay itself changed;
    // the latched pause is honoured by _armAutoAdvance.
    const nextScreen = this._facts.screen(this._state.screenIndex);
    if (moved || prevScreen?.autoAdvanceMs !== nextScreen?.autoAdvanceMs) this._armAutoAdvance();
    if (moved) this._broadcastState();
    // The Markdown-mode preview follows the applied deck
    // (§6.13 Preview): an edit or a variable change while
    // the mode sits in View re-renders it. In Edit, or
    // with the mode closed, refreshPreview is a no-op.
    this._markdownMode.refreshPreview();
  }
  /**
   * Override the measured container size (CSS px). Normally the
   * element measures itself; this exists for tests and embedded
   * contexts where the host has no layout yet. Pass null to go
   * back to measuring.
   */
  setContainerSize(width: number, height: number): void;
  setContainerSize(size: null): void;
  setContainerSize(widthOrNull: number | null, height?: number): void {
    this._layout.setContainerSize(widthOrNull === null ? null : { width: widthOrNull, height: height ?? 0 });
    this._applyLayout();
  }

  next(): void {
    this._applyState(this._deck === null ? this._state : nextState(this._deck, this._state), { animate: true });
  }

  prev(): void {
    this._applyState(this._deck === null ? this._state : prevState(this._deck, this._state), { animate: true });
  }

  goToStart(): void {
    this._applyState(startState(), { animate: false, jump: true });
  }

  goToEnd(): void {
    if (this._deck !== null) this._applyState(endState(this._deck), { animate: false, jump: true });
  }

  jumpTo(screenIndex: number, direction: 'forward' | 'backward' = 'forward'): void {
    if (this._deck === null) return;
    this._applyState(jumpToScreen(this._deck, screenIndex, direction, this._state.zoom), {
      animate: false,
      jump: true,
    });
  }

  zoomInStep(): void {
    this._setZoom(zoomIn(this._state.zoom));
  }

  zoomOutStep(): void {
    this._setZoom(zoomOut(this._state.zoom));
  }

  // --- Auto-advance (§6.8, issue #167) ---------------------------------

  /** Whether any screen in this deck configures auto-advance — the pause control exists only then. */
  private _autoAdvanceConfigured(): boolean {
    if (this._deck === null) return false;
    return this._deck.sections.some((s) => s.screens.some((screen) => (screen.autoAdvanceMs ?? 0) > 0));
  }

  /**
   * The delay (ms) to the next step from the current screen, or
   * undefined when auto-advance must not run here: no deck, no
   * value for this screen (absent or 0 = off), the last step
   * reached, `prefers-reduced-motion` (absolute off, §6.8 — no
   * author override), a hidden tab, or this element joined a
   * presenter channel as the non-owner (the presenter window
   * is a control surface, not a display). The latched pause is
   * NOT consulted here — it is `_armAutoAdvance`'s job — so
   * `_pauseAutoAdvance` can ask whether a resume is meaningful.
   */
  private _autoAdvanceDelayMs(): number | undefined {
    if (this._deck === null || this._facts === null) return undefined;
    if (this._presenterChannel !== null && !this._presenterOwnsDeck) return undefined;
    // Blanked (§6.9): the deck must not advance underneath a
    // blacked-out screen. The resume timer's re-arm goes
    // through _armAutoAdvance, so this one gate keeps both the
    // countdown and the resume from firing while blanked.
    if (this._blank !== null) return undefined;
    // Overview open (§6.10): the deck must not advance
    // underneath a presenter who is quietly picking a screen —
    // the same gate as the blank, for the same reason. The
    // interaction-pause's 2.5s resume would otherwise walk
    // the deck out from under the grid.
    if (this._overview.isOpen) return undefined;
    // Shortcut help open (§6.12): the presenter is reading
    // the shortcut list, and the deck must not advance
    // underneath them — the same gate as the overview, for
    // the same reason.
    if (this._help.isOpen) return undefined;
    // Markdown mode open (§6.13): the presenter is editing
    // the source, and the deck must not advance underneath
    // the editor — the same gate again.
    if (this._markdownMode.isOpen) return undefined;
    // Image zoom open (issue #360): the deck must not advance
    // underneath a presenter inspecting an image.
    if (this._imageZoom.isOpen) return undefined;
    if (prefersReducedMotion()) return undefined;
    try {
      if (document.hidden) return undefined;
    } catch {
      // No document: proceed — the walk still works.
    }
    if (this._facts.isAtEnd(this._state)) return undefined;
    const screen = this._facts.screen(this._state.screenIndex);
    const ms = screen?.autoAdvanceMs;
    if (ms === undefined || ms <= 0) return undefined;
    return ms;
  }

  /** Clear both auto-advance timers, if any. */
  private _clearAutoAdvanceTimers(): void {
    if (this._autoAdvanceTimer !== null) {
      clearTimeout(this._autoAdvanceTimer);
      this._autoAdvanceTimer = null;
    }
    if (this._autoAdvanceResumeTimer !== null) {
      clearTimeout(this._autoAdvanceResumeTimer);
      this._autoAdvanceResumeTimer = null;
    }
  }

  /**
   * (Re-)arm the countdown for the current screen: a fresh
   * delay from now. Called on deck load, on every navigation
   * (manual, presenter, or the timer's own firing — each step
   * restarts the countdown), and when the tab becomes visible
   * or the resume interval elapses. Does nothing when the
   * latched pause is on, or when `_autoAdvanceDelayMs` says
   * off — at the last step the deck simply stops, it never
   * loops (§6.8).
   */
  private _armAutoAdvance(): void {
    this._clearAutoAdvanceTimers();
    if (this._autoAdvancePaused) return;
    const delay = this._autoAdvanceDelayMs();
    if (delay === undefined) return;
    this._autoAdvanceTimer = setTimeout(() => {
      this._autoAdvanceTimer = null;
      this.next();
    }, delay);
  }

  /**
   * User activity pauses the countdown (§6.8): the timer is
   * cleared at once, and a resume timer re-arms it with a
   * fresh delay after the deck's idle interval (IDLE_HIDE_MS,
   * §6.5) with no further activity — a tap that only reads
   * pauses briefly, it does not stop the kiosk. The resume
   * uses its own timer, not the idle timer's: the idle timer
   * never runs on coarse pointers (touch never idles), but a
   * touched kiosk must still resume. A latched pause wins:
   * when the Pause control is on, activity neither re-arms
   * nor schedules a resume. A no-op on screens without
   * auto-advance (nothing to resume).
   */
  private _pauseAutoAdvance(): void {
    if (this._autoAdvanceTimer !== null) {
      clearTimeout(this._autoAdvanceTimer);
      this._autoAdvanceTimer = null;
    }
    if (this._autoAdvancePaused) return;
    if (this._autoAdvanceResumeTimer !== null) {
      clearTimeout(this._autoAdvanceResumeTimer);
      this._autoAdvanceResumeTimer = null;
    }
    if (this._autoAdvanceDelayMs() === undefined) return;
    this._autoAdvanceResumeTimer = setTimeout(() => {
      this._autoAdvanceResumeTimer = null;
      this._armAutoAdvance();
    }, IDLE_HIDE_MS);
  }

  /** The visible Pause / Resume control (§6.8, motion guide WCAG 2.2.2): a latched pause. */
  private _onAutoAdvanceToggle = (): void => {
    this._autoAdvancePaused = !this._autoAdvancePaused;
    this._updateAutoAdvanceButton();
    if (this._autoAdvancePaused) {
      this._clearAutoAdvanceTimers();
    } else {
      this._armAutoAdvance();
    }
  };

  /**
   * Keep the pause control honest: hidden unless the deck
   * configures auto-advance and this element may run it
   * (not reduced motion, not a joined presenter window);
   * disabled at the last step, where there is nothing to
   * advance to; label and icon follow the latch. No
   * `aria-pressed`: the label changes between Pause and
   * Play, and the motion guide forbids both at once.
   */
  private _updateAutoAdvanceButton(): void {
    const show =
      this._autoAdvanceConfigured() &&
      (this._presenterChannel === null || this._presenterOwnsDeck) &&
      !prefersReducedMotion();
    this.autoAdvanceBtn.hidden = !show;
    if (!show) return;
    const atEnd = this._facts !== null && this._facts.isAtEnd(this._state);
    this.autoAdvanceBtn.disabled = atEnd;
    this.autoAdvanceBtn.setAttribute(
      'aria-label',
      this._autoAdvancePaused ? 'Resume auto-advance' : 'Pause auto-advance',
    );
    this.autoAdvanceBtn.innerHTML = this._autoAdvancePaused ? AUTO_ADVANCE_PLAY_SVG : AUTO_ADVANCE_PAUSE_SVG;
  }

  // --- Blank screen (§6.9, issue #170) --------------------------------

  /**
   * Set the blank state. Blanking closes the menu (the overlay
   * covers everything, so an open menu underneath would be
   * invisible and unreachable), clears a pending jump number
   * (digits are swallowed while blanked, §6.11, so no jump
   * can start under the blank), and clears the auto-advance
   * countdown at once (the deck must not advance underneath a
   * blacked-out screen — the delay gate in
   * `_autoAdvanceDelayMs` also keeps the resume timer from
   * firing while blanked). Un-blanking re-arms auto-advance
   * with a fresh delay from the current screen. A no-op when
   * the state does not change.
   */
  private _setBlank(next: 'black' | 'white' | null): void {
    if (next === this._blank) return;
    this._blank = next;
    if (next !== null) {
      if (this._navMenu.isOpen) this._navMenu.close();
      // Blanking from an open overview (§6.10): the blank
      // covers everything, so an open grid underneath would
      // be invisible and unreachable — close it first, and
      // the blank owns the screen (the presenter wants the
      // deck hidden, not a grid hidden under a blank).
      if (this._overview.isOpen) this._overview.close(false);
      // Closing the help first (§6.12): a help list hidden
      // under the blank would be invisible and unreachable —
      // the same rule as the overview above. close(false):
      // the blank owns the screen now, and the help's focus
      // return is skipped the same way the overview's is.
      if (this._help.isOpen) this._help.close(false);
      this._clearPendingJump();
      this._clearAutoAdvanceTimers();
    }
    this._updateBlankOverlay();
    if (next === null) this._armAutoAdvance();
  }

  /** Show or hide the overlay for the current blank state. */
  private _updateBlankOverlay(): void {
    this.blankEl.hidden = this._blank === null;
    this.blankEl.classList.toggle('wd-blank--white', this._blank === 'white');
  }

  /**
   * A click on the overlay un-blanks — and does not navigate
   * (§6.9): the overlay covers the screen, so the
   * tap-to-navigate handler never sees it.
   */
  private _onBlankClick = (): void => {
    this._setBlank(null);
  };

  // --- Overview grid (§6.10, issue #171) --------------------------------

  /**
   * Open or close the overview grid. Opening closes the menu
   * first (the blanking precedent, §6.9 — one overlay at a
   * time), clears a pending jump number (digits are swallowed
   * while the grid is open, §6.11, so no jump can start under
   * it), and clears the auto-advance countdown at once (the
   * deck must not advance underneath a presenter picking a
   * screen — the gate in `_autoAdvanceDelayMs` also keeps the
   * resume timer from firing while open). Closing re-arms
   * auto-advance with a fresh delay from the current screen.
   * A no-op when the state does not change.
   */
  private _setOverview(open: boolean): void {
    if (open === this._overview.isOpen) return;
    if (open) {
      if (this._navMenu.isOpen) this._navMenu.close();
      // Opening the grid closes the help first (§6.12): one
      // overlay at a time — the same rule as the menu above.
      // close(false): the grid's open() moves focus to the
      // current tile, so the help's focus return is skipped.
      if (this._help.isOpen) this._help.close(false);
      this._clearPendingJump();
      this._clearAutoAdvanceTimers();
      this._overview.open();
    } else {
      this._overview.close();
      this._armAutoAdvance();
    }
  }

  /**
   * Any click inside the grid closes it (§6.10, issue #290).
   * The anchor's default action — the hash navigation — runs
   * regardless: hiding the grid cannot swallow a click that
   * was already generated (the old failure was the grid
   * hiding between the press and the click, so no click was
   * generated at all). A click on the backdrop, not on a
   * tile, just closes it. The dialog covers the deck, so
   * every click while it is open lands inside it — tile or
   * backdrop — and this one listener closes on either.
   */
  private _onOverviewClick = (): void => {
    this._overview.close();
  };

  /** Arrow/Home/End/PageUp/PageDown/Enter/Space inside the grid are the grid's own navigation (§6.10). */
  private _onOverviewKeyDown = (e: KeyboardEvent): void => {
    this._overview.handleKeyDown(e);
  };

  // --- Shortcut help (§6.12, issue #173) ------------------------------

  /**
   * Open or close the shortcut help overlay. Opening closes
   * the menu and the overview first (one overlay at a time —
   * the #171 precedent), clears a pending jump number
   * (digits are swallowed while the help is open, §6.11, so
   * no jump can start under it), and clears the auto-advance
   * countdown at once (the deck must not advance underneath
   * a presenter reading the list — the gate in
   * `_autoAdvanceDelayMs` also keeps the resume timer from
   * firing while open). Closing re-arms auto-advance with a
   * fresh delay from the current screen. A no-op when the
   * state does not change. The help survives a navigation:
   * its content is deck-independent (§6.12), so unlike the
   * overview (§6.10) there is no stale highlight to close
   * for.
   */
  private _setHelp(open: boolean): void {
    if (open === this._help.isOpen) return;
    if (open) {
      if (this._navMenu.isOpen) this._navMenu.close();
      if (this._overview.isOpen) this._overview.close(false);
      this._clearPendingJump();
      this._clearAutoAdvanceTimers();
      this._help.open();
    } else {
      this._help.close();
      this._armAutoAdvance();
    }
  }

  /**
   * A click anywhere on the help overlay closes it (§6.12):
   * the list is static text, so there is nothing to click
   * into — the overlay is its own backdrop.
   */
  private _onHelpClick = (): void => {
    this._setHelp(false);
  };

  // --- Markdown mode (§6.13, issue #329) --------------------------------

  /**
   * Enter or exit Markdown mode. Entering closes the menu
   * first (one surface at a time — the blanking precedent,
   * §6.9), clears a pending jump number (digits typed in
   * the editor are text, §6.11), and clears the
   * auto-advance countdown at once (the deck must not
   * advance underneath the editor — the gate in
   * `_autoAdvanceDelayMs` also keeps the resume timer from
   * firing while open). The editor shows the current
   * template source, placeholders intact. Exiting flushes
   * any pending debounced edit first, so the presentation
   * the user returns to already carries it, then re-arms
   * auto-advance with a fresh delay. A no-op when the state
   * does not change.
   */
  private _setMarkdownMode(open: boolean): void {
    if (open === this._markdownMode.isOpen) return;
    if (open) {
      if (this._navMenu.isOpen) this._navMenu.close();
      this._clearPendingJump();
      this._clearAutoAdvanceTimers();
      this._markdownMode.open(this._markdownText, THEME_SCHEMES[this.theme]);
    } else {
      this._flushMarkdownEdit();
      this._markdownMode.close();
      this._armAutoAdvance();
    }
  }

  /** The Walkdown button (§6.13): the always-visible way back to the presentation. */
  private _onMarkdownExitClick = (): void => {
    this._setMarkdownMode(false);
  };

  /**
   * An edit in the editor (§6.13): record the text and
   * debounce the apply, so a burst of typing coalesces
   * into one re-resolve. The pending text is flushed early
   * on exit, and discarded if the host loads a new deck.
   */
  private _onMarkdownInput = (): void => {
    this._pendingMarkdownText = this._markdownMode.text;
    if (this._markdownEditTimer !== null) clearTimeout(this._markdownEditTimer);
    this._markdownEditTimer = setTimeout(() => {
      this._markdownEditTimer = null;
      this._flushMarkdownEdit();
    }, MARKDOWN_EDIT_DEBOUNCE_MS);
  };

  /** Apply a pending edit now, if it actually changes the source. */
  private _flushMarkdownEdit(): void {
    if (this._markdownEditTimer !== null) {
      clearTimeout(this._markdownEditTimer);
      this._markdownEditTimer = null;
    }
    const text = this._pendingMarkdownText;
    this._pendingMarkdownText = null;
    if (text === null || text === this._markdownText) return;
    this._applyMarkdownEdit(text);
  }

  /** Drop a pending edit without applying it (host load, disconnect). */
  private _discardPendingMarkdownEdit(): void {
    if (this._markdownEditTimer !== null) {
      clearTimeout(this._markdownEditTimer);
      this._markdownEditTimer = null;
    }
    this._pendingMarkdownText = null;
  }

  /**
   * Apply edited source live (§6.13): recompile as a
   * template against the current host/adapter/update
   * values and apply the resolved deck over the live
   * presentation — the variables-update path (§12.8), so
   * place is preserved by identity where possible and
   * clamped otherwise, and the editor (never rebuilt)
   * keeps focus and caret. The `markdown` property then
   * reads the edited source, and `markdown-change` carries
   * it to the host, which owns persistence. Malformed
   * source parses tolerantly (§3.3) — even an edit down to
   * empty applies, showing the empty state on exit while
   * the editor stays open to repair it.
   */
  private _applyMarkdownEdit(text: string): void {
    this._markdownText = text;
    this._template = parseDeckTemplate(text);
    const resolved = resolveDeck(this._template, this._hostVariables, {
      adapterValues: this._adapterValues(),
      updates: this._variableUpdates,
      lastGoodFragments: this._lastGoodFragments,
    });
    this._variableDependencies = resolved.dependencies;
    this._resolveDiagnostics = resolved.diagnostics;
    this._applyResolvedDeck(resolved);
    this._notifyDeclarationsChange();
    this._reportDiagnosticsIfChanged();
    this.dispatchEvent(
      new CustomEvent<MarkdownChangeDetail>('markdown-change', {
        detail: { markdown: text },
        bubbles: true,
        composed: true,
      }),
    );
  }

  // --- Jump by number (§6.11, issue #172) ------------------------------

  /**
   * Update the jump indicator for the current pending number:
   * the typed digits, in a small pill of their own — visible
   * while a jump is pending, hidden otherwise. `role="status"`
   * is the polite live region (the accessibility guide's
   * standard urgency, §8): a screen reader announces the
   * digits as they are typed, at the next graceful break.
   */
  private _updateJumpIndicator(): void {
    this.jumpEl.hidden = this._pendingJump === null;
    this.jumpEl.textContent = this._pendingJump ?? '';
  }

  /** Clear a pending jump number (§6.11): the indicator hides with it. */
  private _clearPendingJump(): void {
    if (this._pendingJump === null) return;
    this._pendingJump = null;
    this._updateJumpIndicator();
  }

  /**
   * Jump to the pending number's screen (§6.11): the digits
   * are a 1-based screen number, like the pill; the jump goes
   * to that screen's FIRST step, like the overview jump
   * (§6.10). Bounds clamp, PowerPoint-like: past the last
   * screen lands on the last screen, and "0" lands on the
   * first — a leading zero is just a zero ("05" is 5). The
   * pending number clears first, so the jump itself cannot
   * re-trigger it. The jump reuses `jumpTo`, so auto-advance
   * re-arms from the new screen like any other navigation.
   */
  private _jumpToPending(): void {
    const digits = this._pendingJump;
    this._clearPendingJump();
    if (digits === null || this._deck === null) return;
    const count = this.screens.length;
    if (count === 0) return;
    const target = Math.min(Math.max(parseInt(digits, 10), 1), count) - 1;
    this.jumpTo(target, 'forward');
  }

  // --- Presenter view (§6.7, issue #162) --------------------------------

  /**
   * The presenter channel this element is on, or null when no
   * presenter is open or joined — the session id, for tests and
   * for a host page that wants to listen in.
   */
  get presenterChannelName(): string | null {
    return this._presenterChannelName;
  }

  /**
   * Open the presenter view in a second window (§6.7): the
   * current screen, the next screen, the current screen's
   * notes, and the timers. Returns the window, or null when
   * the popup was blocked — the deck is unaffected either way.
   * Reuses the open presenter window (focusing it) instead of
   * opening a second one. `pageUrl` overrides the presenter
   * page's URL (default: `presenter.html` beside the host page);
   * the channel id is appended as `?channel=`.
   */
  openPresenter(pageUrl?: string): Window | null {
    if (this._presenterWindow !== null && !this._presenterWindow.closed) {
      this._presenterWindow.focus();
      return this._presenterWindow;
    }
    const channelId = newPresenterChannelId();
    let url: string;
    try {
      const base = pageUrl ?? new URL('presenter.html', document.baseURI).href;
      url = presenterPageUrl(channelId, base);
    } catch {
      return null;
    }
    let win: Window | null = null;
    try {
      win = window.open(url, 'walkdown-presenter');
    } catch {
      win = null;
    }
    if (win === null) return null; // popup blocked
    this._presenterWindow = win;
    this._joinPresenterChannel(channelId, true);
    return win;
  }

  /** Close the presenter window (when still open) and leave the channel. */
  closePresenter(): void {
    this._leavePresenterChannel();
    if (this._presenterWindow !== null && !this._presenterWindow.closed) {
      this._presenterWindow.close();
    }
    this._presenterWindow = null;
  }

  /**
   * Join a presenter session opened elsewhere — the presenter
   * page's deck element calls this with the channel id from its
   * `?channel=`. A joined element applies remote state and
   * broadcasts its own navigation, but never answers `hello`:
   * only the element that opened the presenter owns the deck.
   * Joining also asks for the deck (`hello`), so the owner
   * replies with it at once.
   */
  joinPresenterChannel(channelId: string): void {
    this._joinPresenterChannel(channelId, false);
    this._presenterChannel?.post({ type: 'hello' });
  }

  /**
   * Apply a state received from the other window (§6.7): a jump
   * (no reveal animation, §6.2), and never re-broadcast — that
   * is what stops the two windows ping-ponging the same state.
   * The presenter page calls this when a `state` message
   * arrives; the element calls it for its own channel too.
   */
  applyRemoteState(state: WalkState): void {
    this._applyState(state, { animate: false, jump: true, remote: true });
  }

  /** Join a presenter channel as owner (opened it) or joiner (was opened by it). */
  private _joinPresenterChannel(channelId: string, ownsDeck: boolean): void {
    this._leavePresenterChannel();
    const name = `walkdown-presenter:${channelId}`;
    const channel = new PresenterChannel(name);
    this._presenterOwnsDeck = ownsDeck;
    channel.onMessage((msg: PresenterMessage) => {
      if (msg.type === 'hello') {
        // The presenter window just opened: send it the deck,
        // the state, and the presentation start time — but only
        // when this element owns the deck. A joined presenter
        // window never answers `hello` (it has no deck to give
        // until the owner sends it).
        if (this._presenterOwnsDeck && this._deck !== null) {
          channel.post({
            type: 'deck',
            deck: this._deck,
            deckUrl: this._deckUrl,
            state: this._state,
            startedAt: this._presentationStartedAt ?? Date.now(),
          });
        }
      } else if (msg.type === 'state') {
        this.applyRemoteState(msg.state);
      } else if (msg.type === 'deck') {
        // The owner answered this window's `hello`: hand the
        // deck to the host page (the presenter page loads it
        // into this element) as an event, so the page never
        // needs its own channel.
        this.dispatchEvent(
          new CustomEvent('presenter-deck', {
            detail: { deck: msg.deck, deckUrl: msg.deckUrl, state: msg.state, startedAt: msg.startedAt },
          }),
        );
      }
    });
    this._presenterChannel = channel;
    this._presenterChannelName = name;
    // A joined presenter window is a control surface, not a
    // display (§6.8): it never runs auto-advance, even when the
    // deck configures it — the owner window keeps the countdown.
    if (!ownsDeck) {
      this._clearAutoAdvanceTimers();
      this._updateAutoAdvanceButton();
    }
  }

  private _leavePresenterChannel(): void {
    this._presenterChannel?.close();
    this._presenterChannel = null;
    this._presenterChannelName = null;
    this._presenterOwnsDeck = false;
  }

  /** Broadcast the current state to the presenter channel, when one is open. */
  private _broadcastState(): void {
    this._presenterChannel?.post({ type: 'state', state: this._state });
  }

  // --- Lifecycle --------------------------------------------------------

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (name === 'src' && value !== null) void this._loadFromSrc(value);
    if (name === 'markdown' && value !== null) this.markdown = value;
    if (name === 'theme' && value !== null) {
      this._themeOverride = (THEMES as readonly string[]).includes(value) ? (value as Theme) : 'light';
      this._applyThemeVars();
      // A theme change can flip the hero rule (issue #237):
      // re-apply the current screen's background so a cover
      // painted under a light theme drops its image when the
      // theme goes dark — and regains it when the theme goes
      // light again. No re-render: only the background layers
      // repaint, so no animation restarts and no state moves.
      // Before a deck loads there is no screen to repaint; the
      // load path paints it with the override already in place.
      if (this._deck !== null) {
        const screen = this.screens[this._state.screenIndex];
        if (screen !== undefined) {
          this._applyScreenBackground(screen);
          this._syncDeckBackground();
        }
      }
      this._applyLayout();
    }
    if (name === 'document-title' && value !== null) {
      // Opting in owns the document title from now on (§6.2, issue
      // #86): apply the current screen's title at once, so the tab
      // does not wait for the next navigation.
      this._applyDocumentTitle();
    }
    if (name === 'variables') {
      // Declarative JSON form (§12.8): the property is preferred
      // for large or sensitive values. Invalid JSON diagnoses
      // and keeps the last good values — never blanks the deck.
      // Removing the attribute clears the host initial layer.
      if (value === null) {
        this._acceptVariableChange(() => {
          this._hostVariables = {};
        });
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(value) as unknown;
      } catch {
        this._reportInputDiagnostic({
          code: 'invalid-variables-attribute',
          severity: 'error',
          message: 'The variables attribute is not valid JSON; last good values kept.',
        });
        return;
      }
      if (!isVariableRecord(parsed)) {
        this._reportInputDiagnostic({
          code: 'invalid-variables-attribute',
          severity: 'error',
          message: 'The variables attribute must be a JSON object; last good values kept.',
        });
        return;
      }
      this._inputDiagnostics = this._inputDiagnostics.filter(
        (d) => d.code !== 'invalid-variables-attribute',
      );
      this._acceptVariableChange(() => {
        this._hostVariables = cloneVariables(parsed);
      });
    }
  }

  connectedCallback(): void {
    this.tabIndex = 0;
    this.addEventListener('keydown', this._onKeyDown);
    this.addEventListener('focusin', this._onFocusIn);
    this.screenEl.addEventListener('scroll', this._onScroll);
    this.screenEl.addEventListener('pointerdown', this._onPointerDown);
    this.screenEl.addEventListener('pointermove', this._onPointerMove);
    this.screenEl.addEventListener('pointerup', this._onPointerUp);
    this.screenEl.addEventListener('pointercancel', this._onPointerUp);
    this.addEventListener('pointermove', this._onHostPointerMove);
    this.prevBtn.addEventListener('click', this._onPrevClick);
    this.nextBtn.addEventListener('click', this._onNextClick);
    this.autoAdvanceBtn.addEventListener('click', this._onAutoAdvanceToggle);
    this.progressTextEl.addEventListener('click', this._onProgressClick);
    this.navMenuEl.addEventListener('click', this._onNavMenuClick);
    this.navMenuEl.addEventListener('keydown', this._onNavMenuKeyDown);
    this.overviewEl.addEventListener('click', this._onOverviewClick);
    this.overviewEl.addEventListener('keydown', this._onOverviewKeyDown);
    this.helpEl.addEventListener('click', this._onHelpClick);
    this.markdownEditorEl.addEventListener('input', this._onMarkdownInput);
    this.markdownExitBtn.addEventListener('click', this._onMarkdownExitClick);
    this.blankEl.addEventListener('click', this._onBlankClick);
    this.restartBtn.addEventListener('click', this._onRestartClick);
    document.addEventListener('pointerdown', this._onDocumentPointerDown);
    document.addEventListener('focusin', this._onDocumentFocusIn);
    // The shadow root's own focusout is the overlays' real exit
    // path (issue #268): the document-level `focusin` never
    // fires for focus moves inside the shadow DOM, and no
    // `focusin` fires at all when focus falls to `<body>`.
    this.shadow.addEventListener('focusout', this._onShadowFocusOut);
    // The shadow root's own pointerdown/pointerup arm the #278
    // suppression: a press inside an overlay means the
    // focusout that follows is the tap's, not a Tab-out.
    this.shadow.addEventListener('pointerdown', this._onShadowPointerDown);
    this.shadow.addEventListener('pointerup', this._onShadowPointerUp);
    this.shadow.addEventListener('pointercancel', this._onShadowPointerUp);
    this.shadow.addEventListener('click', this._onShadowClick);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    this.screenEl.addEventListener('wheel', this._onWheel, { passive: true });
    window.addEventListener('hashchange', this._onHashChange);
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this._applyLayout());
      this._resizeObserver.observe(this);
    }
    // Re-run the layout once the webfonts settle (issue #143):
    // the first layout can run before Inter (display=swap)
    // loads, so the fit and the measurement pass run against
    // the fallback font's metrics — and nothing re-checked
    // them once Inter arrived. `document.fonts.ready` resolves
    // when the initial font loads settle; the re-layout
    // re-fits from scratch (growing is the fit's job) and
    // re-measures, so a font swap that widens the text shrinks
    // the type instead of clipping it. One shot, no listener
    // to remove; the `isConnected` guard covers a disconnect
    // before the fonts settle. Absent in jsdom, so guarded.
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (this.isConnected) this._applyLayout();
      });
    }
    this._applyInitialIdleState();
    if (this._deck !== null) {
      this._render({ animate: false });
      this._applyLayout();
      // A deck loaded while disconnected (§6.8): its countdown
      // never started — arm it now that the element is live.
      this._armAutoAdvance();
    } else if (this.hasAttribute('src') && this._srcLoading === null) {
      void this._loadFromSrc(this.getAttribute('src') as string);
    }
  }

  disconnectedCallback(): void {
    this.removeEventListener('keydown', this._onKeyDown);
    this.removeEventListener('focusin', this._onFocusIn);
    this.screenEl.removeEventListener('scroll', this._onScroll);
    this.screenEl.removeEventListener('pointerdown', this._onPointerDown);
    this.screenEl.removeEventListener('pointermove', this._onPointerMove);
    this.screenEl.removeEventListener('pointerup', this._onPointerUp);
    this.screenEl.removeEventListener('pointercancel', this._onPointerUp);
    this.removeEventListener('pointermove', this._onHostPointerMove);
    this.prevBtn.removeEventListener('click', this._onPrevClick);
    this.nextBtn.removeEventListener('click', this._onNextClick);
    this.autoAdvanceBtn.removeEventListener('click', this._onAutoAdvanceToggle);
    this.progressTextEl.removeEventListener('click', this._onProgressClick);
    this.navMenuEl.removeEventListener('click', this._onNavMenuClick);
    this.navMenuEl.removeEventListener('keydown', this._onNavMenuKeyDown);
    this.overviewEl.removeEventListener('click', this._onOverviewClick);
    this.overviewEl.removeEventListener('keydown', this._onOverviewKeyDown);
    this.helpEl.removeEventListener('click', this._onHelpClick);
    this.markdownEditorEl.removeEventListener('input', this._onMarkdownInput);
    this.markdownExitBtn.removeEventListener('click', this._onMarkdownExitClick);
    this._markdownMode.destroy();
    this._discardPendingMarkdownEdit();
    this.blankEl.removeEventListener('click', this._onBlankClick);
    this.restartBtn.removeEventListener('click', this._onRestartClick);
    document.removeEventListener('pointerdown', this._onDocumentPointerDown);
    document.removeEventListener('focusin', this._onDocumentFocusIn);
    this.shadow.removeEventListener('focusout', this._onShadowFocusOut);
    this.shadow.removeEventListener('pointerdown', this._onShadowPointerDown);
    this.shadow.removeEventListener('pointerup', this._onShadowPointerUp);
    this.shadow.removeEventListener('pointercancel', this._onShadowPointerUp);
    this.shadow.removeEventListener('click', this._onShadowClick);
    this._clearPointerDownSuppression();
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    this.screenEl.removeEventListener('wheel', this._onWheel);
    window.removeEventListener('hashchange', this._onHashChange);
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    if (this._idleTimer !== null) clearTimeout(this._idleTimer);
    // A disconnected element must not advance anything (§6.8):
    // the timers die with the connection.
    this._clearAutoAdvanceTimers();
    // Adapters stop their timers/fetches with the connection
    // (§12.11): last-good adapter values stay layered, so a
    // reconnect shows the same deck until the host restarts them.
    for (const layer of [...this._adapterLayers.values()]) {
      try {
        layer.onDisconnect?.();
      } catch {
        // An adapter callback must never break disconnect.
      }
    }
    // Leaving the page leaves the presenter channel (§6.7):
    // the presenter window keeps its last state but stops
    // syncing — the window itself is the user's to close.
    this._leavePresenterChannel();
  }

  // --- Loading ----------------------------------------------------------

  private async _loadFromSrc(url: string): Promise<void> {
    if (this._srcLoading === url) return;
    this._srcLoading = url;
    let absolute: string;
    try {
      absolute = new URL(url, document.baseURI).href;
    } catch {
      this._srcLoading = null;
      this._showEmpty('Could not load this deck.');
      return;
    }
    let res: Response;
    try {
      res = await fetch(absolute);
    } catch {
      this._srcLoading = null;
      this._showEmpty('Could not load this deck.');
      return;
    }
    if (!res.ok) {
      this._srcLoading = null;
      this._showEmpty('Could not load this deck.');
      return;
    }
    this._markdownText = await res.text();
    this._srcLoading = null;
    this._loadMarkdown(this._markdownText, absolute);
  }

  private _showEmpty(message: string): void {
    this._discardPendingMarkdownEdit();
    if (this._markdownMode.isOpen) this._markdownMode.close(false);
    this._deck = null;
    this._facts = null;
    const p = this.emptyEl.querySelector('p');
    if (p !== null) p.textContent = message;
    this._render({ animate: false });
  }

  /**
   * Apply the deck's stylesheets (external, then inline) into
   * the Shadow DOM, in cascade order (§11.2). External sheets
   * go through the manager (§12.9, issue #307): cached
   * add/remove/reorder swaps apply synchronously, fetches swap
   * atomically when ready, and a failed live swap keeps the
   * last good sheets — the previous CSS is never cleared
   * first, so presenting never flashes unstyled. Unchanged
   * styles are not reloaded: a variables update that leaves
   * the CSS, stylesheet list, and deck classes alone must not
   * refetch or re-sanitise sheets.
   */
  private _applyDeckStyles(): void {
    if (this._deck === null) {
      this._appliedStylesKey = null;
      this._stylesheetManager.reset();
      this._stylesheetDiagnostics = [];
      this.externalStyleEl.textContent = '';
      this.inlineStyleEl.textContent = '';
      return;
    }
    const deck = this._deck;
    const deckClasses = deckClassesOf(deck);
    const key = JSON.stringify([this._deckUrl ?? '', deck.styles, deck.stylesheets, deckClasses]);
    if (key === this._appliedStylesKey) return;
    this._appliedStylesKey = key;
    this.inlineStyleEl.textContent =
      deck.styles === '' ? '' : sanitizeCss(deck.styles, { deckClasses });
    const applyResult = (result: StylesheetUpdateResult): void => {
      if (key !== this._appliedStylesKey) return; // superseded styles meanwhile
      this.externalStyleEl.textContent = result.css;
      this._stylesLoaded = true;
      this._stylesheetDiagnostics = result.diagnostics;
      this._reportDiagnosticsIfChanged();
      this._applyLayout();
    };
    const cached = this._stylesheetManager.tryApplyCached(deck.stylesheets, this._deckUrl, deckClasses);
    if (cached !== null) {
      applyResult(cached);
      return;
    }
    // Render first with the current styling; sheets swap in
    // atomically as they arrive (§11.4, §12.9).
    void this._stylesheetManager
      .update(deck.stylesheets, this._deckUrl, deckClasses)
      .then((result) => {
        if (result !== null) applyResult(result);
      });
  }

  // --- Rendering --------------------------------------------------------

  private _currentHash(): string {
    try {
      return window.location.hash;
    } catch {
      return '';
    }
  }

  /**
   * Apply the theme defaults (spec §11.2, layer 1): replace the
   * `#wd-theme` stylesheet layer with the current theme's
   * private aliases (`themeVarsCss`). Called on load and on a
   * `theme` attribute change — the only two ways the theme can
   * change — and from the constructor, so the layer is valid
   * before any deck loads. Theme vars are NOT inline style
   * (issue #75): deck stylesheets set the public vars and win
   * without `!important` because the aliases read them.
   * Layout passes never touch this layer; measured layout vars
   * still go inline on `.wd-deck` (§7.2).
   */
  private _applyThemeVars(): void {
    this.themeStyleEl.textContent = themeVarsCss(this.theme);
  }

  /** Re-run the layout engine for the current screen (spec §7.2). Debounced by ResizeObserver's own cadence. */
  private _applyLayout(): void {
    if (this._facts === null) return;
    // The fit's average glyph advance is the theme's (issue
    // #226): a monospace-body theme (terracotta) is fitted at
    // 0.6em, not the 0.5em proportional average — the theme
    // changes the font, so the fit must know the font, or it
    // counts ~20% more characters per line than exist and
    // picks a size that clips. The measurement pass
    // (_fitMeasuredFont) still shrinks any residual overflow
    // as the backstop; the estimator landing right first time
    // is what keeps it from having to. A screen pinning a
    // built-in theme class (issue #316) renders in that
    // theme's font, so its fit reads the pinned theme: a
    // terracotta screen in an ocean deck fits at mono metrics,
    // and an ocean screen in a terracotta deck is not
    // over-shrunk by them.
    const screen = this._facts.screen(this._state.screenIndex);
    const effectiveTheme =
      (screen === undefined ? undefined : screenThemeFromClasses(screen.classNames)) ?? this.theme;
    this._layout.applyLayout(this._facts, this._state, themeAvgCharWidthEm(effectiveTheme));
  }

  private _updateScrollCue(): void {
    this._layout.updateScrollCue();
  }

  private _applyState(next: WalkState, opts: { animate: boolean; jump?: boolean; remote?: boolean }): void {
    if (this._deck === null) return;
    const prev = this._state;
    const clamped = clampState(this._deck, next);
    const changed = clamped.screenIndex !== prev.screenIndex || clamped.stepIndex !== prev.stepIndex;
    this._state = clamped;
    if (changed) {
      try {
        history.replaceState(null, '', hashFor(clamped));
      } catch {
        // Non-browser or restricted context: the walk still works.
      }
      // The tab title follows the screen (§6.2, issue #86) — only
      // when this element owns it (the `document-title` attribute).
      this._applyDocumentTitle();
      // Any navigation dismisses the menu (§6.6) — it is a
      // transient overlay, and the walk has moved on.
      if (this._navMenu.isOpen) this._navMenu.close();
      // And the overview (§6.10): a navigation from anywhere
      // else (presenter, timer, deep link) moves the walk on,
      // and the grid's highlight would be stale.
      if (this._overview.isOpen) this._overview.close();
    }
    // A local navigation goes to the presenter window too (§6.7):
    // a remote state (applied from the other window) never
    // re-broadcasts, so the two windows cannot ping-pong it.
    // Either way the host page hears about it — the presenter
    // page listens for `presenter-state` to refresh its side
    // (the next preview, the notes, the per-screen timer),
    // which lives outside the element.
    if (changed) {
      if (!opts.remote) this._broadcastState();
      if (this._presenterChannel !== null) {
        this.dispatchEvent(new CustomEvent('presenter-state', { detail: { state: this._state } }));
      }
    }
    this._render({ animate: opts.animate, jump: opts.jump ?? false, prev });
    // The fit is fixed per screen from its total content (§7.2):
    // re-layout only when the screen itself changes. A step that
    // reveals another panel must not change the type size — that
    // size was already computed from the whole screen. The scroll
    // cue still needs updating on a step change: a newly revealed
    // panel can make the screen scrollable.
    if (clamped.screenIndex !== prev.screenIndex) this._applyLayout();
    else this._updateScrollCue();
    // Every state change — manual, presenter, or the timer's
    // own firing — restarts the auto-advance countdown for the
    // new screen (§6.8): a navigation is a fresh delay, and at
    // the last step there is nothing to arm.
    this._armAutoAdvance();
  }

  /**
   * Owns `document.title` when the `document-title` attribute is
   * present (§6.2, issue #86): the tab title follows the current
   * screen — "`<screen title>` — `<deck title>`", the screen title
   * alone when the deck has none — and is left alone when the
   * screen has no title. A step change within a screen does not
   * change the title: it is per screen, so a redundant write is
   * skipped. Guarded like the `replaceState` call: a missing or
   * restricted `document` must never break navigation. Removing
   * the attribute stops future updates; it does not restore the
   * title the element overwrote — that title is the host page's
   * to manage once it takes ownership back.
   */
  private _applyDocumentTitle(): void {
    if (!this.hasAttribute('document-title') || this._deck === null || this._facts === null) return;
    const screen = this._facts.screens[this._state.screenIndex];
    const screenTitle = screen?.title;
    if (screenTitle === undefined) return;
    const title = this._deck.title === undefined ? screenTitle : `${screenTitle} — ${this._deck.title}`;
    try {
      if (document.title !== title) document.title = title;
    } catch {
      // Non-browser or restricted context: the walk still works.
    }
  }

  private _setZoom(zoom: number): void {
    if (zoom === this._state.zoom) return;
    this._state = { ...this._state, zoom };
    // Zoom is part of the walk state (§1.2): the presenter
    // window follows it like any navigation (§6.7).
    this._broadcastState();
    this._render({ animate: false, prev: this._state });
    this._applyLayout();
  }

  /**
   * Records focus inside the panels before a rebuild (§5, issue
   * #79): the rebuild destroys the focused element, so without a
   * record it falls to `<body>`. Null when focus is not inside
   * the panels (controls, screen region, menu) — those elements
   * are not rebuilt, so there is nothing to restore.
   */
  private _savePanelsFocus(): SavedPanelsFocus | null {
    const active = this.shadow.activeElement;
    if (!(active instanceof HTMLElement)) return null;
    const panel = active.closest('[data-panel]');
    if (!(panel instanceof HTMLElement) || !this.panelsEl.contains(panel)) return null;
    const focusables = focusablesInPanel(panel);
    const focusableIndex = focusables.indexOf(active);
    if (focusableIndex < 0) return null;
    const panelIndex = Number(panel.getAttribute('data-panel'));
    if (!Number.isInteger(panelIndex)) return null;
    return { panelIndex, focusableIndex };
  }

  /**
   * Puts focus back after a rebuild: the same element when its
   * panel is still visible (same panel, same position among its
   * focusables), its panel's first focusable when that element
   * is gone, and the screen region when the panel itself is gone
   * or hidden — stepped back past it, its stack card dismissed,
   * or the screen changed. The screen region is the always-safe
   * place to land: it is focusable, labelled, and inside the deck.
   * `aria-hidden` is the uniform hidden signal for both layouts
   * (plain panels carry it with the `hidden` attribute; dismissed
   * stack cards carry it with `visibility: hidden`).
   */
  private _restorePanelsFocus(saved: SavedPanelsFocus | null): void {
    if (saved === null) return;
    const panel = this.panelsEl.querySelector(`[data-panel="${saved.panelIndex}"]`);
    if (panel instanceof HTMLElement && panel.getAttribute('aria-hidden') !== 'true') {
      const focusables = focusablesInPanel(panel);
      const target = focusables[saved.focusableIndex] ?? focusables[0];
      if (target !== undefined) {
        target.focus();
        return;
      }
    }
    this.screenEl.focus();
  }

  /**
   * Replaces the panels' HTML, preserving focus (§5, issue #79).
   * Used for the synchronous render and for the stack
   * choreography's deferred swap, which is the same rebuild a
   * beat later: record focus first, swap, restore.
   */
  private _setPanelsHtml(html: string): void {
    const saved = this._savePanelsFocus();
    this.panelsEl.innerHTML = html;
    this._imageZoom.decorate(this.panelsEl);
    this._restorePanelsFocus(saved);
  }

  private _render(opts: { animate: boolean; jump?: boolean; prev?: WalkState; sameScreen?: boolean }): void {
    const deck = this._deck;
    const empty = deck === null || isEmptyDeck(deck) || this.screens.length === 0;
    this.emptyEl.hidden = !empty;
    this.deckEl.classList.toggle('wd-deck--empty', empty);
    this.prevBtn.disabled = empty;
    this.nextBtn.disabled = empty;
    if (empty) {
      this.screenEl.style.display = 'none';
      // No screen is showing, so no screen colour to follow: clear
      // the deck background synced by _syncDeckBackground (issue
      // #159) and let the deck fall back to its theme background.
      this.deckEl.style.background = '';
      this.progressBarEl.style.width = '0%';
      this.progressCountEl.textContent = '';
      this.progressCaretEl.hidden = true;
      this.progressDescEl.textContent = '';
      this.endNoteEl.hidden = true;
      this._navMenu.close(false);
      this._navMenu.sync(null, null, -1);
      this._overview.close(false);
      this._overview.sync(null, null, -1);
      this.scrollCueEl.classList.remove('wd-scroll-cue--visible');
      return;
    }
    const facts = this._facts;
    if (facts === null) return;
    this.screenEl.style.display = '';
    const screens = facts.screens;
    const screen = facts.screen(this._state.screenIndex);
    if (screen === undefined) return;
    const prev = opts.prev;
    const screenChanged =
      prev !== undefined &&
      (opts.sameScreen !== undefined ? !opts.sameScreen : prev.screenIndex !== this._state.screenIndex);
    const prevVisible = prev !== undefined && !screenChanged ? visiblePanelIndexes(screen, prev.stepIndex) : [];
    // The current panel (§5) is the most recently revealed one:
    // the last visible panel in reveal order. It is a pure
    // function of (screen, stepIndex) — no state follows it.
    const visibleIndexes = visiblePanelIndexes(screen, this._state.stepIndex);
    const visible = new Set(visibleIndexes);
    const currentPanel = visibleIndexes[visibleIndexes.length - 1] ?? null;

    // Keep the reader's scroll position on step changes; a new
    // screen starts at the top (§5: re-entering forward restores
    // the screen fully revealed; scroll itself is per-screen).
    const scrollTop = this.screenEl.scrollTop;
    const section = facts.sectionOfScreen(this._state.screenIndex);
    this.sectionEl.textContent = section?.title ?? '';
    this.sectionEl.style.display = section?.title ? '' : 'none';
    this.titleEl.textContent = screen.title ?? '';
    this.titleEl.style.display = screen.title ? '' : 'none';
    this.screenEl.setAttribute(
      'aria-label',
      `Screen ${this._state.screenIndex + 1} of ${screens.length}${screen.title ? `: ${screen.title}` : ''}`,
    );
    // A lone panel inside an authored region is arranged by
    // its columns, not the hero treatment (§2.9).
    this.screenEl.classList.toggle(
      'wd-screen--hero',
      screen.panels.length === 1 && !screen.layout?.length,
    );
    this.screenEl.classList.remove('wd-screen-enter--forward', 'wd-screen-enter--backward');
    // Force a reflow so a re-added enter animation replays.
    void this.screenEl.offsetWidth;
    if (screenChanged && opts.animate && !opts.jump) {
      this.screenEl.classList.add(
        this._state.screenIndex > (prev?.screenIndex ?? 0) ? 'wd-screen-enter--forward' : 'wd-screen-enter--backward',
      );
    }
    // Stack pile (§4.2): a stack screen renders its panels as a
    // pile, not a grid. The container carries the pile class and
    // the dismiss direction; the panels HTML is the pile at the
    // current step. On a genuine step forward/back the pile
    // animates on the CURRENT DOM (which still shows the old
    // pile) and the panels swap to the new rest state when the
    // choreography finishes — so the swap is deferred, and this
    // render leaves the panels alone.
    const isStack = isStackScreen(screen);
    this.panelsEl.classList.toggle('wd-panels--stack', isStack);
    this.panelsEl.classList.toggle('wd-panels--authored', !isStack && !!screen.layout?.length);
    if (isStack) this.panelsEl.setAttribute('data-stack-direction', screen.reveal.direction);
    else this.panelsEl.removeAttribute('data-stack-direction');
    // A screen change abandons any in-flight stack
    // choreography: its elements are about to be replaced.
    if (screenChanged) this._cancelStackAnimation();
    let stackAnimating = false;
    if (isStack && opts.animate && !opts.jump && !screenChanged && prev !== undefined) {
      stackAnimating = this._startStackAnimation(screen, prev.stepIndex, this._state.stepIndex);
    }
    if (!stackAnimating) {
      this._setPanelsHtml(
        isStack
          ? stackPanelsHtml(screen, this._state.stepIndex)
          : screenPanelsHtml(screen, visible, currentPanel, this._layout.authoredStacked),
      );
    }
    // Screen-level class hooks (§11.3).
    this.screenEl.classList.remove(...this._lastScreenClasses);
    this._lastScreenClasses = screen.classNames;
    for (const c of screen.classNames) this.screenEl.classList.add(c);
    // Screen background (§2.5, issue #166): painted on the screen
    // element before the deck sync reads it — the sync's computed
    // style must see the incoming screen's background, not the
    // outgoing one.
    this._applyScreenBackground(screen);
    // Deck background follows the screen (issue #159): the screen's
    // enter animation fades it in from transparent over 200ms, so
    // the deck behind it shows through — and the deck's theme
    // background is light, which is the white flash on a dark
    // screen. Painting the deck the screen's own colour on every
    // screen change makes the bleed-through match the incoming
    // screen. Step changes keep the same screen (and its
    // background), so only a screen change re-syncs.
    if (screenChanged) this._syncDeckBackground();
    if (screenChanged) this.screenEl.scrollTop = 0;
    else this.screenEl.scrollTop = scrollTop;

    // Enter animation (§5, §8): only the newly revealed panel, only on a step (never on a jump).
    // Stack screens never take this path: the pile's
    // dismiss/promote choreography is the enter animation there,
    // and a stack screen entered fresh (or by jump) renders its
    // pile in its rest state with no animation — the pile is a
    // pure function of (screen, stepIndex) (§4.2). A stack
    // screen also never scrolls on a step: the pile does not
    // move vertically.
    if (!isStack && opts.animate && !opts.jump && !screenChanged) {
      // The arriving reveal unit (§2.9): one panel, or a whole
      // `reveal: all` column at once. Every newly visible panel
      // animates with its unit's column effect/duration; the
      // scroll follows the unit's first panel (§7.4).
      const newly = [...visible].filter((i) => !prevVisible.includes(i));
      const unit = revealUnits(screen)[this._state.stepIndex];
      const first = newly[0];
      if (first !== undefined) {
        const el = this.panelsEl.querySelector(`[data-panel="${first}"]`);
        if (el instanceof HTMLElement) {
          // Measure before the enter animation starts: the
          // animation moves the panel with a transform, which
          // would skew the rect. The scroll then follows the
          // minimal-scroll rule of scrollIntoView({
          // block: 'nearest' }) (§7.4).
          const rect = panelContentRect(this.screenEl, el);
          const forward = this._state.stepIndex > (prev?.stepIndex ?? -1);
          for (const i of newly) {
            const panelEl = this.panelsEl.querySelector(`[data-panel="${i}"]`);
            if (panelEl instanceof HTMLElement) {
              animatePanelIn(panelEl, screen.panels[i] as Panel, screen, forward, unit);
            }
          }
          scrollPanelIntoView(
            this.screenEl,
            rect,
            this._layout.controlsReservePx(this._layout.measureContainer().width),
          );
        }
      }
    } else if (!isStack && opts.animate && !opts.jump && screenChanged) {
      // First reveal unit of a newly entered screen reveals
      // with its own effect (§8) — a whole column when the
      // first unit is one (§2.9).
      const unit = revealUnits(screen)[this._state.stepIndex];
      const forward = this._state.screenIndex > (prev?.screenIndex ?? 0);
      for (const i of unit?.panels ?? []) {
        const el = this.panelsEl.querySelector(`[data-panel="${i}"]`);
        if (el instanceof HTMLElement) {
          animatePanelIn(el, screen.panels[i] as Panel, screen, forward, unit);
        }
      }
    }

    // The progress bar counts steps, not screens (§1.3); the pill
    // shows the screen count instead (issue #282).
    const { current, total } = facts.progress(this._state);
    this.progressBarEl.style.width = total > 0 ? `${(current / total) * 100}%` : '0%';
    const screenNumber = this._state.screenIndex + 1;
    const screenTotal = facts.screens.length;
    // The button's accessible name IS its visible text ("23 / 26",
    // §6.6, issue #82): no aria-label, so a voice-control user
    // saying "click 23 / 26" matches it (WCAG 2.5.3 Label in Name).
    // The extra context is an accessible description instead —
    // aria-describedby points at the visually-hidden span, so it
    // is announced after the name and can be skipped, never
    // packed into the label. The span sits outside the button,
    // so its text changes do not trigger the button's aria-live.
    // The count goes in its own span so the decorative caret
    // after it (issue #332) survives every render; the caret
    // is aria-hidden and text-free, so the name stays the count.
    this.progressCountEl.textContent = `${screenNumber} / ${screenTotal}`;
    this.progressCaretEl.hidden = false;
    this.progressDescEl.textContent = `Screen ${screenNumber} of ${screenTotal}. Activate to jump to a screen.`;
    this.prevBtn.disabled = facts.isAtStart(this._state);
    this.nextBtn.disabled = facts.isAtEnd(this._state);
    this.endNoteEl.hidden = !facts.isAtEnd(this._state);
    // The pause control follows the same render (§6.8): it
    // appears only on auto-advance decks, and disables at the
    // last step, where there is nothing to advance to.
    this._updateAutoAdvanceButton();
    this._navMenu.sync(deck, facts, facts.sectionIndexOfScreen(this._state.screenIndex));
    this._overview.sync(deck, facts, this._state.screenIndex);
    this._updateScrollCue();
  }

  /**
   * Paints a screen's `background:` (issue #166, §4.2) on the
   * screen element, behind the panels: a colour as
   * `background-color`, an image as a full-bleed cover, centred.
   * All five properties are set together and cleared together —
   * the element is reused across screens, so a leftover image or
   * colour would show on the next screen. The background is
   * behind the content, never part of the layout: the fit never
   * sees it (§7.2). The image URL is author-supplied, so it is
   * escaped for the quoted CSS `url()` string — a quote in the
   * value cannot break out of it.
   */
  private _applyScreenBackground(screen: Screen): void {
    const bg = screen.background;
    if (bg === undefined) {
      this.screenEl.style.backgroundColor = '';
      this.screenEl.style.backgroundImage = '';
      this.screenEl.style.backgroundSize = '';
      this.screenEl.style.backgroundPosition = '';
      this.screenEl.style.backgroundRepeat = '';
      return;
    }
    if (bg.kind === 'color') {
      this.screenEl.style.backgroundColor = bg.value;
      this.screenEl.style.backgroundImage = '';
      this.screenEl.style.backgroundSize = '';
      this.screenEl.style.backgroundPosition = '';
      this.screenEl.style.backgroundRepeat = '';
      return;
    }
    // A hero screen's image background is not painted under a
    // dark-scheme theme (issue #237, §4.2): the hero title and
    // section label sit directly on the screen background, and
    // the theme only guarantees the ink against the theme
    // background — not against an image. A light image under a
    // dark theme leaves the title unreadable: the demo cover's
    // pale title-bg.svg under terracotta put cream #FFF3E0 on
    // pale aqua, ≈ 1.0:1. The screen falls back to the theme
    // background instead (all five properties cleared, exactly
    // as for a screen with no background), so the title stays
    // legible — cream on the terracotta background is 13.3:1.
    // Colour backgrounds still paint: a colour is the author's
    // explicit choice. Image backgrounds on non-hero screens
    // still paint too: there the author owns the contrast, as
    // §4.2 says. A hero is a single-panel screen (§7.4) — the
    // same condition that toggles .wd-screen--hero in _render.
    if (bg.kind === 'image' && screen.panels.length === 1 && THEME_SCHEMES[this.theme] === 'dark') {
      this.screenEl.style.backgroundColor = '';
      this.screenEl.style.backgroundImage = '';
      this.screenEl.style.backgroundSize = '';
      this.screenEl.style.backgroundPosition = '';
      this.screenEl.style.backgroundRepeat = '';
      return;
    }
    const url = bg.value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    this.screenEl.style.backgroundImage = `url("${url}")`;
    this.screenEl.style.backgroundSize = 'cover';
    this.screenEl.style.backgroundPosition = 'center';
    this.screenEl.style.backgroundRepeat = 'no-repeat';
    this.screenEl.style.backgroundColor = '';
  }

  /**
   * Paints the deck background the current screen's colour
   * (issue #159). The screen's enter animation fades it in from
   * transparent over 200ms, and the deck behind it shows through
   * — the deck's light theme background, which is the white flash
   * on a dark screen. The screen's own background is painted by
   * the deck's CSS (the `.dark` rule, the showcase rule, any
   * custom screen class), so the computed background is the one
   * source of truth for what the screen actually looks like — the
   * renderer never guesses the colour from the class name. A
   * screen with no painted background (light screens) computes
   * to transparent: the inline background is cleared so the deck
   * falls back to its theme background.
   *
   * An image background (issue #166) has a transparent computed
   * background-colour, so the colour path would fall back to the
   * theme background and the flash would return on a dark image.
   * When the screen carries a computed background-image, the deck
   * is painted with the SAME image (cover, centred): during the
   * fade the deck behind the semi-transparent screen shows the
   * identical image, so the bleed-through matches the incoming
   * screen instead of flashing. The deck and the screen are the
   * same box and a screen change starts unscrolled, so the two
   * paintings align exactly while both are visible; once the fade
   * finishes the opaque screen hides the deck's copy, and leaving
   * the screen clears it again.
   */
  private _syncDeckBackground(): void {
    const cs = getComputedStyle(this.screenEl);
    // A stubbed computed style may carry no background-image at
    // all (the #159 tests stub only backgroundColor): treat a
    // missing value as no image, never as one.
    const image = cs.backgroundImage ?? '';
    if (image !== '' && image !== 'none') {
      this.deckEl.style.backgroundImage = image;
      // A gradient (a pinned ocean/rose/terracotta screen, issue
      // #394) already fills the box: cover would rescale its
      // stops and misalign deck and screen during the fade. Only
      // a raster image background takes cover.
      this.deckEl.style.backgroundSize = image.includes('gradient(') ? '' : 'cover';
      this.deckEl.style.backgroundPosition = 'center';
      this.deckEl.style.backgroundRepeat = 'no-repeat';
      this.deckEl.style.backgroundColor = '';
      return;
    }
    this.deckEl.style.backgroundImage = '';
    this.deckEl.style.backgroundSize = '';
    this.deckEl.style.backgroundPosition = '';
    this.deckEl.style.backgroundRepeat = '';
    const bg = cs.backgroundColor;
    this.deckEl.style.background = bg !== '' && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)' ? bg : '';
  }

  /** Generation counter for stack choreography: a newer step bumps it, making an older animation's completion a no-op. */
  private _stackGen = 0;
  /** The running stack animations, so a new step can cancel them. */
  private _stackAnimations: Animation[] = [];

  /** Cancels any in-flight stack choreography and retires its generation. */
  private _cancelStackAnimation(): void {
    this._stackGen += 1;
    for (const a of this._stackAnimations) a.cancel();
    this._stackAnimations = [];
  }

  /**
   * Starts the stack dismiss/promote choreography on the current
   * DOM — which still shows the pile at `fromStep` — and swaps
   * the panels to the new rest state when it finishes. Returns
   * true when an animation is running (the caller leaves the
   * panels alone); false when the caller should render the new
   * rest state synchronously. No animation under reduced motion,
   * at zero duration, without WAAPI, or when a step arrives
   * mid-flight (the pile then jumps to the new rest state: the
   * in-flight from-state is a stale pile, so animating from it
   * would visibly snap a card).
   */
  private _startStackAnimation(screen: Screen, fromStep: number, toStep: number): boolean {
    if (fromStep === toStep) return false;
    this._stackGen += 1;
    const gen = this._stackGen;
    if (this._stackAnimations.length > 0) {
      // A step mid-flight: cancel and jump to the new rest state.
      for (const a of this._stackAnimations) a.cancel();
      this._stackAnimations = [];
      return false;
    }
    if (prefersReducedMotion() || screen.reveal.durationMs <= 0) return false;
    const forward = toStep > fromStep;
    const result = animateStackStep(this.panelsEl, screen, fromStep, toStep, forward);
    if (result === null) return false;
    this._stackAnimations = result.animations;
    const screenIndex = this._state.screenIndex;
    result.finished.then(() => {
      if (this._stackGen !== gen) return; // superseded by a newer step
      if (this._state.screenIndex !== screenIndex || this._state.stepIndex !== toStep) return;
      this._stackAnimations = [];
      const current = this._facts?.screen(screenIndex);
      if (current === undefined || !isStackScreen(current)) return;
      this._setPanelsHtml(stackPanelsHtml(current, toStep));
      this._updateScrollCue();
    });
    return true;
  }

  private _lastScreenClasses: string[] = [];

  // --- Navigation menu (§6.6) -------------------------------------------

  private _onProgressClick = (): void => {
    this._navMenu.toggle();
  };

  /**
   * Any click inside the menu closes it (§6.6, issue #287).
   * The anchor's default action — the hash navigation — runs
   * regardless: hiding the menu cannot swallow a click that
   * was already generated (the old failure was the menu
   * hiding between the press and the click, so no click was
   * generated at all). A click on the menu background, not on
   * an item, just closes it. The exceptions are the two
   * buttons: "All screens (O)" (issue #328) opens the
   * overview grid instead — closing the menu and moving
   * focus to the current tile, exactly as `O` does — and
   * "View markdown (M)" (issue #329) enters Markdown mode,
   * closing the menu and moving focus into the editor,
   * exactly as `M` does. Neither opens while the deck is
   * blanked, where the blank owns the screen (§6.10,
   * §6.13).
   */
  private _onNavMenuClick = (e: MouseEvent): void => {
    const target = e.target as Element | null;
    if (this._blank === null && target?.closest('.wd-nav-menu-item--all-screens') !== null) {
      this._setOverview(true);
      return;
    }
    if (this._blank === null && target?.closest('.wd-nav-menu-item--view-markdown') !== null) {
      this._setMarkdownMode(true);
      return;
    }
    this._navMenu.close();
  };

  /** Arrow/Home/End/Tab keys inside the menu are the menu's own navigation (§6.6, issue #72) — Tab closes it (issue #287). */
  private _onNavMenuKeyDown = (e: KeyboardEvent): void => {
    this._navMenu.handleKeyDown(e);
  };

  /** A click/tap outside the deck closes the menu (§6.6). */
  private _onDocumentPointerDown = (e: PointerEvent): void => {
    this._navMenu.handleOutsidePointerDown(e);
  };

  /** Focus landing outside the help overlay closes it (§6.12). The menu is not here (issue #287) and neither is the grid (issue #290): neither has a focus-based close at all — their Tab-out closes are keydowns, not focus events. This is the backstop for focus landing on an element outside the deck — the shadow-root focusout handler below is the real exit path (issue #268). */
  private _onDocumentFocusIn = (e: FocusEvent): void => {
    this._help.handleFocusIn(e);
  };

  /**
   * Focus leaving the help overlay closes it (§6.12, issue #268).
   * The menu is not here (issue #287) and neither is the grid
   * (issue #290): neither has a focus-based close at all, so
   * a tap's focusout — null destination or otherwise — can
   * never hide them before the click.
   * The document-level `focusin` close never fires for focus moves inside
   * the deck's shadow DOM — Chromium only delivers those to listeners
   * inside the tree — and no `focusin` fires at all when focus falls to
   * `<body>`. So the exit is caught here, on the shadow root's `focusout`,
   * where the real destination is `relatedTarget` (null when focus leaves
   * the tab order for `<body>`). A null destination with the window
   * blurred (alt-tab) is not a Tab-out: `document.hasFocus()` is false
   * then, and the overlay stays up for the presenter's return. The close
   * yanks focus back to the trigger / screen region, which cancels the
   * Tab's pending destination — the close runs during the focusout
   * dispatch, before the new element is focused (probed in Chromium 141).
   * (`ShadowRoot.addEventListener` only types `slotchange`, so the
   * handler takes `Event` and narrows it here.)
   */
  private _onShadowFocusOut = (e: Event): void => {
    const focusEvent = e as FocusEvent;
    if (focusEvent.relatedTarget === null && !this._documentHasFocus()) return;
    // A tap inside an overlay is in progress (issue #278):
    // this focusout is the tap's own — Safari fires it with
    // a null destination because the tap never moved focus to
    // the button — not a Tab-out. Suppress the close and let
    // the click land; the click either navigates (closing the
    // overlay itself) or misses, and the overlay stays up.
    // On iOS the focusout arrives after pointerup, so the
    // suppression lasts until the click, not just while the
    // pointer is down.
    if (this._pointerDownInOverlay) return;
    this._help.handleFocusOut(focusEvent);
  };

  /** Clear the #278 suppression and cancel any pending disarm. */
  private _clearPointerDownSuppression(): void {
    this._pointerDownInOverlay = false;
    if (this._pointerDownInOverlayTimer !== null) {
      clearTimeout(this._pointerDownInOverlayTimer);
      this._pointerDownInOverlayTimer = null;
    }
  }

  /**
   * Schedule the #278 suppression to end on the next
   * macrotask — the fallback disarm for a press that
   * produces no click (a scroll attempt, a press dragged
   * off). The tap's own focusout and click are dispatched
   * synchronously in the same task as the pointerup, so the
   * timer cannot fire before them; a later user action (a
   * Tab) runs in a later task, after the timer.
   */
  private _schedulePointerDownSuppressionDisarm(): void {
    if (this._pointerDownInOverlayTimer !== null) return;
    this._pointerDownInOverlayTimer = setTimeout(() => {
      this._pointerDownInOverlayTimer = null;
      this._pointerDownInOverlay = false;
    }, 0);
  }

  /**
   * A pointer press inside the shadow tree arms the #278
   * suppression for the help: a press inside the help means
   * the focusout that follows is the tap's, not a Tab-out.
   * (The menu is not armed here — issue #287 — and neither
   * is the grid — issue #290: neither has a focusout close,
   * so there is nothing to suppress.) A press anywhere else
   * in the deck disarms it — a tap on the screen while the
   * help is open must still close it (it only closes). The
   * listener sits on the shadow root (inside the tree), so
   * `e.target` is the real element, not the retargeted
   * host the document-level listener sees. A new press
   * cancels any pending disarm first, or the timer would
   * clear the flag while this press is still down.
   */
  private _onShadowPointerDown = (e: Event): void => {
    this._clearPointerDownSuppression();
    const target = (e as PointerEvent).target as Node | null;
    this._pointerDownInOverlay = target !== null && this.helpEl.contains(target);
  };

  /**
   * The press is over — but the #278 suppression does NOT end
   * here: on iOS the tap's focusout arrives after pointerup,
   * so the suppression lasts until the click lands (the
   * shadow click listener clears it) or the next macrotask
   * (the fallback timer), whichever comes first.
   */
  private _onShadowPointerUp = (): void => {
    this._schedulePointerDownSuppressionDisarm();
  };

  /**
   * The tap's click landed: the #278 suppression has served
   * its purpose — clear it (and cancel the fallback timer)
   * so a later Tab-out is never swallowed.
   */
  private _onShadowClick = (): void => {
    this._clearPointerDownSuppression();
  };

  /**
   * `document.hasFocus()`, guarded: a missing document (or a throw) reads
   * as focused, so a Tab-out still closes the overlay.
   */
  private _documentHasFocus(): boolean {
    try {
      return typeof document !== 'undefined' && document.hasFocus();
    } catch {
      return true;
    }
  }

  // --- Input ------------------------------------------------------------

  /**
   * Whether the real target of a key event is a native interactive
   * element. `e.target` is retargeted to the host inside shadow DOM, so
   * the real target is resolved from `e.composedPath()[0]` (§6.1,
   * issue #73). Space must activate a focused control, not walk the deck.
   * This delegates to the shared selector in gestures.ts — the tap
   * guard and the key guard must agree (issue #181): a `<video>` is
   * interactive for both, so Space on a focused video toggles play.
   */
  private _isInteractiveTarget(target: EventTarget | null): boolean {
    return isInteractiveTarget(target);
  }

  /**
   * Whether the real target of a key event is a text-input
   * element: `input`, `textarea`, `select`, or a
   * contenteditable element. Only these need the keystroke
   * itself. `/` has no native behaviour on a button or a
   * link, so the menu opens from those — the `/` guard is
   * narrowed to this helper instead of the shared
   * interactive selector, which the tap guard still depends
   * on (gestures.ts must not change).
   */
  private _isTextInputTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return target.closest('input, textarea, select, [contenteditable]') !== null;
  }

  private _onKeyDown = (e: KeyboardEvent): void => {
    // A keypress ends any tap's suppression window (issue
    // #278): the keydown runs before the focusout it causes,
    // so clearing here makes a Tab-out deterministic — a Tab
    // pressed while a disarm is pending still closes the
    // overlay, instead of depending on timer ordering.
    this._clearPointerDownSuppression();
    // Only Tab re-arms the idle timer (§6.5, issue #169): a
    // keyboard user tabbing through an idle deck brings the
    // controls back (issue #77). Navigation keys (arrows,
    // Space, PageUp/Down, Home/End, +/-) walk the deck without
    // showing the bar — the deck stays clean while presenting —
    // and keys the switch ignores do not re-arm either. The
    // re-arm stays first so the controls are back before any
    // focus the key causes lands.
    if (e.key === 'Tab') this._armIdleTimer();
    // A key is user activity (§6.8): it pauses the countdown —
    // the navigation it performs (if any) re-arms it from the
    // new state, so this pause only matters for keys that do
    // not navigate (Tab, a scroll key, a dead key).
    this._pauseAutoAdvance();
    // While blanked (§6.9, issue #170) the deck is covered: the
    // only keys that do anything are the blank keys themselves,
    // Escape, the navigation keys and Tab — and none of them
    // navigates. A navigation key dismisses the blank and does
    // NOT move: the first press un-blanks only, a second press
    // walks. Tab un-blanks and moves focus normally.
    // Everything else (zoom, presenter, menu) is swallowed
    // while blanked: opening a menu under the overlay would be
    // invisible, and zooming an invisible deck is meaningless.
    // While the image zoom lightbox is open (issue #360), it
    // owns the keys: Escape closes, +/- zoom, arrows pan (or
    // close at fit), Tab cycles its controls, everything else
    // is swallowed — no deck shortcut fires underneath.
    if (this._imageZoom.isOpen) {
      this._imageZoom.handleKeyDown(e);
      return;
    }
    if (this._blank !== null) {
      if (e.key === 'b' || e.key === 'B' || e.key === 'w' || e.key === 'W') {
        // Same key dismisses, the other key switches colour —
        // B toggles black, W toggles white. Scoped to
        // non-interactive targets (issue #73): B/W must type in
        // an input, not blank or un-blank.
        if (!this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          const colour = e.key.toLowerCase() === 'b' ? 'black' : 'white';
          this._setBlank(this._blank === colour ? null : colour);
        }
        return;
      }
      if (
        e.key === 'Escape' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === ' ' ||
        e.key === 'PageDown' ||
        e.key === 'PageUp' ||
        e.key === 'Home' ||
        e.key === 'End'
      ) {
        // A resume keypress must not also navigate (§6.9):
        // preventDefault (Space would otherwise activate a
        // focused control on keyup) and un-blank only.
        e.preventDefault();
        this._setBlank(null);
        return;
      }
      if (e.key === 'Tab') {
        // Un-blank and let Tab move focus normally: the Tab
        // re-arm above already ran, and the switch below has
        // no Tab case, so returning here still lets the
        // default Tab action proceed.
        this._setBlank(null);
        return;
      }
      return;
    }
    // While the overview grid is open (§6.10, issue #171),
    // the deck's navigation keys belong to the grid (the
    // menu's pattern, §6.6): Escape and O close it; B/W close
    // it and blank; arrows, Home/End, PageUp/PageDown, Enter
    // and Space are the grid's own navigation — the grid's
    // keydown listener on the overview element handles them
    // when focus is on a tile and stops the event, but a key
    // pressed with focus outside the grid (e.g. on the screen
    // region) would otherwise reach this handler and walk
    // the deck. Route those keys to the grid here instead.
    // Tab inside the grid closes it on the keydown (issue
    // #290); Tab with focus outside the grid leaves it open
    // — the same trade-off as the menu (§6.6, issue #287):
    // no focus-based close exists to catch it. The resume
    // keys' default action is prevented here only when they
    // cannot navigate the grid (no candidate) — the grid's
    // handler prevents its own keys, so a prevented key never
    // walks twice.
    if (this._overview.isOpen) {
      if (e.key === 'Escape' || e.key === 'o' || e.key === 'O') {
        e.preventDefault();
        this._setOverview(false);
        return;
      }
      if (e.key === 'b' || e.key === 'B' || e.key === 'w' || e.key === 'W') {
        // Close the grid AND blank (§6.10): the presenter
        // wants the deck hidden, not a grid hidden under a
        // blank. Scoped to non-interactive targets (issue
        // #73), like B/W themselves. _setBlank closes the
        // grid first; the colour is the key's.
        if (!this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          this._setBlank(e.key.toLowerCase() === 'b' ? 'black' : 'white');
        }
        return;
      }
      if (
        e.key === 'ArrowRight' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'Home' ||
        e.key === 'End' ||
        e.key === 'PageUp' ||
        e.key === 'PageDown' ||
        e.key === ' ' ||
        e.key === 'Enter'
      ) {
        // The grid's handler decides: a move or a jump
        // consumes the key; no candidate leaves it alone
        // (the grid scrolls natively instead). The grid's
        // own listener already handled keys with focus on a
        // tile — this is the focus-outside path.
        this._overview.handleKeyDown(e);
        return;
      }
      if (e.key === 'Tab') {
        // Let Tab move focus normally. Tab pressed inside the
        // grid already closed it on the keydown (issue #290);
        // Tab with focus outside the grid leaves it open.
        return;
      }
      // Everything else is swallowed: zoom, presenter, menu,
      // `/` — opening a menu under the grid would be
      // invisible, and the grid owns the deck's keys while
      // it is open. `/` is prevented here so Firefox's
      // quick-find never opens under the grid.
      e.preventDefault();
      return;
    }
    // While the shortcut help is open (§6.12, issue #173),
    // the help owns the keys (the overview's pattern, §6.10):
    // Escape and `?` close it; B/W close it AND blank (the
    // #171 rule); Tab leaves and the focusout handler closes
    // it; everything else is swallowed, so no arrow walks
    // the deck while the presenter reads the list — and the
    // list itself is static text, so there is nothing else
    // to do in it. B/W are scoped to non-interactive
    // targets (issue #73), like B/W themselves.
    if (this._help.isOpen) {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault();
        this._setHelp(false);
        return;
      }
      if (e.key === 'b' || e.key === 'B' || e.key === 'w' || e.key === 'W') {
        // Close the help AND blank (§6.12): the presenter
        // wants the deck hidden, not a list hidden under a
        // blank — the same rule as the overview above.
        if (!this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          this._setBlank(e.key.toLowerCase() === 'b' ? 'black' : 'white');
        }
        return;
      }
      if (e.key === 'Tab') {
        // Let Tab move focus normally; the focusout handler
        // closes the help as focus leaves it.
        return;
      }
      e.preventDefault();
      return;
    }
    // While Markdown mode is open (§6.13, issue #329), the
    // editor owns the keys: typing never triggers a deck
    // shortcut — arrows move the caret, `/` and digits and
    // `M` type, Home/End are the line's. Only Escape (exit,
    // flushing the pending edit) and `M` outside the editor
    // (on the Walkdown button, say) leave the mode; Tab
    // moves focus natively. Everything else returns here
    // untouched — no preventDefault, so the textarea's
    // native behaviour runs exactly as typed.
    if (this._markdownMode.isOpen) {
      if (e.key === 'Escape') {
        e.preventDefault();
        this._setMarkdownMode(false);
        return;
      }
      if (
        (e.key === 'm' || e.key === 'M') &&
        !this._isTextInputTarget(e.composedPath()[0] ?? null)
      ) {
        e.preventDefault();
        this._setMarkdownMode(false);
        return;
      }
      return;
    }
    // While the navigation menu is open, ArrowUp/ArrowDown/Home/End belong
    // to the menu (§6.6, issue #72): the menu's own keydown handler moves
    // between items and stops the event, but a key pressed with focus
    // outside the menu element — e.g. on the indicator — would otherwise
    // reach this handler and scroll the screen or jump the deck. Route
    // the key to the menu instead: its handler already lands on the
    // first item (ArrowDown/Home) or the last (ArrowUp/End) when focus
    // is not on an item, so the keys work from any focus spot while
    // the menu is open instead of dying as dead keys.
    if (
      this._navMenu.isOpen &&
      (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Home' || e.key === 'End')
    ) {
      this._navMenu.handleKeyDown(e);
      return;
    }
    // Digits are swallowed while the menu is open (§6.11):
    // the menu owns the keys while open, and a jump must not
    // start under it. Opening the menu clears a pending
    // number (onOpen), so none can be live here either.
    if (this._navMenu.isOpen && /^[0-9]$/.test(e.key)) {
      return;
    }
    // Jump by number (§6.11, issue #172): digits accumulate a
    // screen number (1-based, like the pill); Enter jumps to
    // that screen's first step; Escape or any other key
    // cancels. A cancelling key behaves normally — an arrow
    // navigates, B blanks, O opens the overview — unlike the
    // blank screen (§6.9), where a resume key dismisses
    // WITHOUT navigating: the pending number is a prefix, not
    // a mode, so the key that cancels it is the key the
    // presenter meant. The blank and overview branches above
    // already swallowed digits while blanked or grid-open, so
    // a digit reaching here starts (or extends) a jump.
    if (this._pendingJump !== null) {
      if (e.key === 'Enter') {
        // Enter confirms on keydown (the accessibility
        // guide's rule for keyboard handlers, §5) — and the
        // deck's own pattern: every walk key is handled on
        // keydown. Scoped to non-interactive targets (issue
        // #73, like Space): on a control, Enter activates the
        // control instead — the pending number stays, and
        // Escape cancels it.
        if (!this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          e.preventDefault();
          this._jumpToPending();
        }
        return;
      }
      if (e.key === 'Escape') {
        // Cancel without jumping. The menu cannot be open
        // while a number is pending (opening it clears the
        // pending number), so the switch's Escape case loses
        // nothing by being skipped here.
        this._clearPendingJump();
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        // More digits extend the number — scoped to
        // non-interactive targets (issue #73): digits typed
        // on a control are the control's keystrokes, not a
        // jump, and leave the pending number alone. A digit
        // with a modifier (Ctrl+1 switches browser tabs) is
        // the browser's key, not the deck's: it neither
        // extends nor cancels the pending number.
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (!this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          this._pendingJump += e.key;
          this._updateJumpIndicator();
        }
        return;
      }
      this._clearPendingJump();
      // Fall through to the switch: the key behaves normally.
    } else if (/^[0-9]$/.test(e.key)) {
      // A digit with no pending number starts one — scoped to
      // non-interactive targets (issue #73, like Space):
      // digits typed in an input must not start a jump. A
      // digit with a modifier is the browser's key (Ctrl+1
      // switches tabs) and starts nothing. With no deck
      // there is nothing to jump to.
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (this._deck !== null && !this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
        this._pendingJump = e.key;
        this._updateJumpIndicator();
      }
      return;
    }
    switch (e.key) {
      case 'ArrowRight':
        e.preventDefault();
        this.next();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        this.prev();
        break;
      case 'ArrowDown':
        e.preventDefault();
        this.screenEl.scrollBy({ top: this.screenEl.clientHeight * SCROLL_STEP_FRACTION });
        break;
      case 'ArrowUp':
        e.preventDefault();
        this.screenEl.scrollBy({ top: -this.screenEl.clientHeight * SCROLL_STEP_FRACTION });
        break;
      case ' ':
        // Space activates a focused control (§6.1, issue #73): it only
        // walks the deck when the target is the screen region or the
        // host itself. `preventDefault()` on Space keydown would suppress
        // the control's native keyup activation, so an interactive target
        // is left alone — no preventDefault, no next().
        if (!this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          e.preventDefault();
          this.next();
        }
        break;
      case 'PageDown':
        e.preventDefault();
        this.next();
        break;
      case 'PageUp':
        e.preventDefault();
        this.prev();
        break;
      case 'Home':
        e.preventDefault();
        this.goToStart();
        break;
      case 'End':
        e.preventDefault();
        this.goToEnd();
        break;
      case 'Escape':
        // Escape closes the navigation menu (§6.6) and returns
        // focus to the indicator; otherwise it is not a walk key.
        if (this._navMenu.isOpen) {
          e.preventDefault();
          this._navMenu.close();
        }
        break;
      case '+':
      case '=':
      case 'Add':
        e.preventDefault();
        this.zoomInStep();
        break;
      case '-':
      case '_':
      case 'Subtract':
        e.preventDefault();
        this.zoomOutStep();
        break;
      case 'p':
      case 'P':
        // P pauses/resumes auto-advance (§6.8, issue #190):
        // the same latched pause the Pause/Resume button
        // toggles — the button's label and icon stay in sync
        // through `_onAutoAdvanceToggle`. Scoped to
        // non-interactive targets (issue #73), like Space and
        // `p` before it: `p` must type in an input, not pause.
        // A no-op when the deck does not configure
        // auto-advance, under reduced motion (auto-advance is
        // already off there), or on a joined presenter window
        // (it never runs auto-advance and its control is
        // hidden). While blanked, or with the overview or
        // help open, P never reaches here — those branches
        // swallow it — so the bar stays hidden and the blank
        // keeps owning the pause (§6.9).
        if (!this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          if (
            this._autoAdvanceConfigured() &&
            !prefersReducedMotion() &&
            (this._presenterChannel === null || this._presenterOwnsDeck)
          ) {
            this._onAutoAdvanceToggle();
          }
        }
        break;
      case '/':
        // `/` opens the section menu (§6.6, issue #169): only
        // a text-input target keeps the keystroke — `/` must
        // type in an input, not open the menu. On a button, a
        // link, or any other control `/` has no native
        // behaviour, so the menu opens from any focus spot
        // (issue #278 follow-up). preventDefault also stops
        // Firefox's quick-find, which `/` opens otherwise.
        // Opening from a hidden bar shows it (the menu-open
        // rule, §6.5); closing returns it to idle (onClose
        // re-arms).
        if (!this._isTextInputTarget(e.composedPath()[0] ?? null)) {
          e.preventDefault();
          this._navMenu.open();
        }
        break;
      case 'o':
      case 'O':
        // Overview grid (§6.10, issue #171): like Space and
        // `p`, only when the target is not interactive — `o`
        // must type in an input, not open the grid. With no
        // deck there is nothing to overview.
        if (this._deck !== null && !this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          this._setOverview(true);
        }
        break;
      case 'm':
      case 'M':
        // Markdown mode (§6.13, issue #329): like Space and
        // `o`, only when the target is not interactive — `m`
        // must type in an input, not enter the mode. With no
        // deck and no Markdown source there is nothing to
        // edit; a deck edited down to empty keeps its source,
        // so `M` still re-enters to repair it. `M` while
        // blanked, grid-open, or help-open is swallowed by
        // those branches above, and `M` inside the mode is
        // the markdown branch's exit — reaching here means
        // the deck itself has the keys.
        if (
          (this._deck !== null || this._markdownText !== '') &&
          !this._isInteractiveTarget(e.composedPath()[0] ?? null)
        ) {
          this._setMarkdownMode(true);
        }
        break;
      case '?':
        // Shortcut help (§6.12, issue #173): like Space and
        // `p`, only when the target is not interactive — `?`
        // must type in an input, not open the help. `e.key`
        // is `?` for Shift+/ on US layouts; `/` without
        // Shift opens the menu (the case above). With no
        // deck there is nothing to help with. Opening closes
        // the menu and the overview first (one overlay at a
        // time, §6.12); `?` while blanked or grid-open is
        // swallowed by those branches above, so reaching
        // here means no overlay owns the keys.
        if (this._deck !== null && !this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          this._setHelp(true);
        }
        break;
      case 'b':
      case 'B':
        // Blank to black (§6.9, issue #170): like Space and
        // `p`, only when the target is not interactive — `b`
        // must type in an input, not blank the screen. With
        // no deck there is nothing to blank.
        if (this._deck !== null && !this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          this._setBlank('black');
        }
        break;
      case 'w':
      case 'W':
        // Blank to white (§6.9): same rule as B.
        if (this._deck !== null && !this._isInteractiveTarget(e.composedPath()[0] ?? null)) {
          this._setBlank('white');
        }
        break;
      default:
        return;
    }
  };

  /** Focus entering the deck re-arms the idle timer (§6.5,
      issue #77): Tab, a click, or assistive tech moving focus
      into the deck brings the controls back. `focusin` bubbles
      and is composed, so focus landing on any shadow-DOM
      descendant — a control, a panel link, the screen region —
      reaches the host. */
  private _onFocusIn = (): void => {
    this._armIdleTimer();
    // Focus entering the deck is user activity (§6.8): pause
    // the countdown, resume after the idle interval.
    this._pauseAutoAdvance();
  };

  private _onScroll = (): void => {
    this._updateScrollCue();
  };

  /**
   * A wheel turn is user activity (§6.8) — a scroll inside the
   * screen pauses the countdown, resuming after the idle
   * interval. The listener is passive: the scroll itself must
   * never be blocked. Programmatic scrolls (a reveal, a jump)
   * do not fire this — only a real wheel turn pauses.
   */
  private _onWheel = (): void => {
    this._pauseAutoAdvance();
  };

  /**
   * A hidden tab pauses the countdown (§6.8): throttled
   * timers would fire late anyway, and a kiosk display that
   * is not visible must not walk on its own. Becoming visible
   * again re-arms with a fresh delay from the current screen.
   */
  private _onVisibilityChange = (): void => {
    try {
      if (document.hidden) {
        this._clearAutoAdvanceTimers();
        return;
      }
    } catch {
      // No document: proceed.
    }
    this._armAutoAdvance();
  };

  private _onPrevClick = (): void => {
    this.prev();
  };

  private _onNextClick = (): void => {
    this.next();
  };

  /** Start over: back to the first step of the first screen, same as Start (§6.2). */
  private _onRestartClick = (): void => {
    this.goToStart();
  };

  private _onHostPointerMove = (): void => {
    this._armIdleTimer();
    // Pointer movement is user activity (§6.8): pause the
    // countdown, resume after the idle interval. Moving the
    // mouse constantly keeps sliding the resume window — the
    // kiosk only advances once the reader has stopped.
    this._pauseAutoAdvance();
  };

  /**
   * The deck's starting idle state (§6.5, issue #169), from
   * the frontmatter mode: under `auto` (the default) the deck
   * starts idle — the bar is hidden from the first paint, on
   * desktop and touch. Under `controls: always` it starts
   * visible, today's behaviour. Called on connect and on every
   * deck load (a new deck is a new presentation). The deck
   * class carries the mode so the coarse-pointer exemption in
   * the stylesheet is mode-scoped, not global.
   */
  private _applyInitialIdleState(): void {
    this.deckEl.classList.toggle('wd-deck--controls-always', this._controlsAlways);
    if (this._controlsAlways) {
      this._armIdleTimer();
    } else {
      if (this._idleTimer !== null) {
        clearTimeout(this._idleTimer);
        this._idleTimer = null;
      }
      this.deckEl.classList.add('wd-deck--idle');
    }
  }

  /** Whether the primary pointer is coarse (touch) — guarded for environments without matchMedia. */
  private _isCoarsePointer(): boolean {
    try {
      return window.matchMedia('(pointer: coarse)').matches;
    } catch {
      return false;
    }
  }

  /** Controls auto-hide on idle (§6.5); under `auto` the timer runs on all pointers, touch included. */
  private _armIdleTimer(): void {
    if (this._idleTimer !== null) clearTimeout(this._idleTimer);
    // Showing or hiding the controls re-runs NO layout (issue
    // #203): auto-hide only changes opacity and visibility,
    // never height, so the bottom reserve (§7.2) — and with it
    // the fit — is identical either way. The old code re-checked
    // the fit on both transitions, and any input that differed
    // between passes moved the fitted size and the panels
    // jumped. The fit is re-checked where layout can actually
    // change: resize, webfont load, screen change, zoom change.
    // If the reserve ever becomes visibility-dependent, the
    // re-check comes back with it.
    this.deckEl.classList.remove('wd-deck--idle');
    // `controls: always` keeps today's behaviour: on touch the
    // bar never auto-hides — there is no hover to bring it
    // back. Under `auto` (the default) there is no touch
    // exemption either: the pill is the reveal path on touch
    // (issue #201), so the timer runs on all pointers.
    if (this._controlsAlways && this._isCoarsePointer()) return;
    this._idleTimer = setTimeout(() => {
      this._idleTimer = null;
      // The menu open is not idle (§6.6): the user is reading
      // the menu, and the cursor must stay visible over it — so
      // the deck never idles while the menu is open. Closing
      // the menu re-arms (onClose), so idle still arrives after
      // the interval.
      if (this._navMenu.isOpen) return;
      // The overview open is not idle either (§6.10): the user
      // is picking a screen, and the cursor must stay visible
      // over the grid. Closing the grid re-arms (onClose).
      if (this._overview.isOpen) return;
      // Markdown mode is not idle (§6.13): the user is
      // editing, and the cursor must stay visible over the
      // editor. Closing the mode re-arms (onClose).
      if (this._markdownMode.isOpen) return;
      // Image zoom open is not idle either (issue #360): the
      // cursor must stay visible over the lightbox.
      if (this._imageZoom.isOpen) return;
      // No layout re-check on hide either (issue #203): see above.
      this.deckEl.classList.add('wd-deck--idle');
    }, IDLE_HIDE_MS);
  }

  private _onPointerDown = (e: PointerEvent): void => {
    // A press does NOT show the bar (§6.5, issue #201): a tap
    // navigates, and the bar stays hidden while presenting —
    // the pill is the reveal path (tap it to open the menu and
    // bring the bar back). The tap still navigates (read in
    // `_onPointerUp`).
    // A press is user activity (§6.8): pause the countdown.
    // A tap that navigates re-arms it from the new state via
    // `_applyState`; a press that only drags or selects
    // resumes after the idle interval.
    this._pauseAutoAdvance();
    this._tracker.down(e.clientX, e.clientY, e.target);
    // A press inside a table starts a table drag (issue #338):
    // the wrapper scrolls under the pointer instead of the deck
    // advancing. A vertical drag still scrolls the screen
    // natively — the browser takes it over and fires
    // pointercancel, which clears this through _onPointerUp.
    const table =
      e.target instanceof Element ? (e.target.closest('.wd-table') as HTMLElement | null) : null;
    this._tableDrag =
      table === null ? null : { el: table, startX: e.clientX, startScrollLeft: table.scrollLeft };
  };

  private _onPointerMove = (e: PointerEvent): void => {
    if (this._tableDrag !== null) {
      this._tableDrag.el.scrollLeft = this._tableDrag.startScrollLeft - (e.clientX - this._tableDrag.startX);
      return;
    }
    const outcome = this._tracker.move(e.clientX, e.clientY, this._layout.measureContainer().width);
    if (outcome === 'next') this.next();
    else if (outcome === 'prev') this.prev();
  };

  private _onPointerUp = (e: PointerEvent): void => {
    this._tableDrag = null;
    const tap = this._tracker.up(e.clientX, e.clientY);
    if (!tap.hadStart) return;
    // A tap on the screen while the menu is open only dismisses
    // the menu (§6.6) — it must not also navigate.
    if (this._navMenu.isOpen) {
      this._navMenu.close();
      return;
    }
    if (tap.tapX === null) return;
    // A click that selects text does nothing (§6.3).
    try {
      if (window.getSelection()?.toString() !== '') return;
    } catch {
      // No selection API: proceed.
    }
    const rect = this.screenEl.getBoundingClientRect();
    const midX = rect.left + rect.width / 2;
    if (tap.tapX >= midX) this.next();
    else this.prev();
  };

  private _onHashChange = (): void => {
    if (this._deck === null) return;
    const next = stateFromHash(this._deck, this._currentHash(), this._state.zoom);
    if (next.screenIndex !== this._state.screenIndex || next.stepIndex !== this._state.stepIndex) {
      this._applyState(next, { animate: false, jump: true });
    }
  };
}
