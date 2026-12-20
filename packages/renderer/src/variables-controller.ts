/**
 * Variables controller (issue #407 step 4): template compile,
 * host/update/adapter value layers, the coalesced live-update
 * flush, diagnostics reporting, and the dynamic stylesheet
 * manager (spec §12.8/§12.9/§12.11). Extracted verbatim from
 * `element.ts`; the element is the composition root and this
 * controller reaches deck state and effects only through
 * `VariablesHost`. Events carry changed paths and diagnostics
 * only — never raw values (§12.11), so secret redaction is
 * unchanged. See `docs/element-decomposition.md`.
 */
import { parseDeckTemplate, resolveDeck } from '@walkdown/core';
import { parseVariablePath, validateDeckVariableValue } from '@walkdown/core/variables';
import type {
  Deck,
  DeckIdentity,
  DeckTemplate,
  DeckVariableValue,
  ResolvedDeck,
  VariableDeclaration,
  VariableDiagnostic,
} from '@walkdown/core';
import { StylesheetManager } from './loader.js';
import type { StylesheetDiagnostic, StylesheetUpdateResult } from './loader.js';
import { deckClassesOf, sanitizeCss } from './sanitize.js';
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

/** `variables-change` detail (§12.8): changed paths only, never raw values (§12.11). */
export interface VariablesChangeDetail {
  changedPaths: string[];
}

/** `variables-diagnostics` detail (§12.8): the full current diagnostic list. */
export interface VariablesDiagnosticsDetail {
  diagnostics: VariableDiagnostic[];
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

/** Live state and effects the variables controller needs from the element. */
export interface VariablesHost {
  /** Whether a deck is currently loaded (a flush re-resolves only then). */
  hasDeck(): boolean;
  /**
   * Apply a freshly resolved deck over the live presentation
   * (§12.8). Stays on the element until DeckSession (step 5).
   */
  applyResolvedDeck(resolved: ResolvedDeck): void;
  /** Dispatch an event from the element (bubbles/composed set by the controller). */
  dispatchEvent(event: Event): boolean;
  /** Mark external styles as loaded after a stylesheet swap applies. */
  markStylesLoaded(): void;
  /** Re-run layout after a stylesheet swap. */
  applyLayout(): void;
}

export class VariablesController {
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

  constructor(
    private readonly externalStyleEl: HTMLStyleElement,
    private readonly inlineStyleEl: HTMLStyleElement,
    private readonly host: VariablesHost,
  ) {}

  /** Structural identity of the current resolved deck, for place preservation. */
  get identity(): DeckIdentity | null {
    return this._identity;
  }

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
  notifyDeclarationsChange(): void {
    for (const layer of [...this._adapterLayers.values()]) {
      try {
        layer.onDeclarationsChange?.();
      } catch {
        // An adapter callback must never break deck loading.
      }
    }
  }

  /**
   * Adapters stop their timers/fetches with the connection
   * (§12.11): last-good adapter values stay layered, so a
   * reconnect shows the same deck until the host restarts them.
   */
  disconnectAdapters(): void {
    for (const layer of [...this._adapterLayers.values()]) {
      try {
        layer.onDisconnect?.();
      } catch {
        // An adapter callback must never break disconnect.
      }
    }
  }

  /**
   * A directly-loaded deck has no template: host variables are
   * kept for the next Markdown load, but cannot re-resolve
   * this deck.
   */
  resetForDirectDeck(): void {
    this._template = null;
    this._variableDependencies = [];
    this._resolveDiagnostics = [];
    this._identity = null;
    this._lastGoodFragments = {};
  }

  /**
   * Compile Markdown as a deck template against current host
   * values (§12.8: setting markdown/src keeps host values).
   * Records the resolution as current; the caller loads the
   * resolved deck as a new presentation.
   */
  compileMarkdown(text: string): ResolvedDeck {
    this._template = parseDeckTemplate(text);
    const resolved = resolveDeck(this._template, this._hostVariables, {
      adapterValues: this._adapterValues(),
      updates: this._variableUpdates,
    });
    this._variableDependencies = resolved.dependencies;
    this._resolveDiagnostics = resolved.diagnostics;
    this._identity = resolved.identity;
    this._lastGoodFragments = resolved.fragments;
    return resolved;
  }

  /**
   * Recompile edited source as a template against the current
   * host/adapter/update values (§6.13), retaining last-good
   * fragments. Identity/fragments record when the caller
   * applies the resolved deck (`noteAppliedResolved`).
   */
  compileMarkdownEdit(text: string): ResolvedDeck {
    this._template = parseDeckTemplate(text);
    const resolved = resolveDeck(this._template, this._hostVariables, {
      adapterValues: this._adapterValues(),
      updates: this._variableUpdates,
      lastGoodFragments: this._lastGoodFragments,
    });
    this._variableDependencies = resolved.dependencies;
    this._resolveDiagnostics = resolved.diagnostics;
    return resolved;
  }

  /** Record a resolved deck the element applied over the live presentation. */
  noteAppliedResolved(resolved: ResolvedDeck): void {
    this._identity = resolved.identity;
    this._lastGoodFragments = resolved.fragments;
  }

  /**
   * The `variables` attribute's declarative JSON form (§12.8):
   * the property is preferred for large or sensitive values.
   * Invalid JSON diagnoses and keeps the last good values —
   * never blanks the deck. Removing the attribute clears the
   * host initial layer.
   */
  handleVariablesAttribute(value: string | null): void {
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
    if (changedPaths.length > 0 && this._template !== null && this.host.hasDeck()) {
      const dependencies = [...new Set([...this._template.dependencies, ...this._variableDependencies])];
      if (pathsIntersectDependencies(changedPaths, dependencies)) {
        const resolved = resolveDeck(this._template, this._hostVariables, {
          adapterValues: this._adapterValues(),
          updates: this._variableUpdates,
          lastGoodFragments: clearFragments ? {} : this._lastGoodFragments,
        });
        this._variableDependencies = resolved.dependencies;
        this._resolveDiagnostics = resolved.diagnostics;
        this.host.applyResolvedDeck(resolved);
      } else {
        // Dependency-aware skip: the deck cannot change, but
        // invalid host values still diagnose (§12.6).
        this._resolveDiagnostics = validateDeckVariableValue(this._suppliedVariables());
      }
    }
    if (changedPaths.length > 0) {
      // Changed paths only — never raw values (§12.11), so a
      // secret-looking value cannot leak through the event.
      this.host.dispatchEvent(
        new CustomEvent<VariablesChangeDetail>('variables-change', {
          detail: { changedPaths },
          bubbles: true,
          composed: true,
        }),
      );
    }
    this.reportDiagnosticsIfChanged();
  }

  /** Emit `variables-diagnostics` when the diagnostic list actually changed. */
  reportDiagnosticsIfChanged(): void {
    const diagnostics = this.variableDiagnostics;
    if (variableDiagnosticsEqual(diagnostics, this._reportedDiagnostics)) return;
    this._reportedDiagnostics = diagnostics;
    this.host.dispatchEvent(
      new CustomEvent<VariablesDiagnosticsDetail>('variables-diagnostics', {
        detail: { diagnostics },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /**
   * A new deck is a new presentation: last-good sheets from
   * the previous deck must not leak into it (§12.9). The URL
   * cache survives, so re-applying known sheets is instant.
   */
  resetStylesForLoad(): void {
    this._stylesheetManager.reset();
    this._stylesheetDiagnostics = [];
    this._appliedStylesKey = null;
    this.externalStyleEl.textContent = '';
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
  applyDeckStyles(deck: Deck | null, deckUrl: string | undefined): void {
    if (deck === null) {
      this._appliedStylesKey = null;
      this._stylesheetManager.reset();
      this._stylesheetDiagnostics = [];
      this.externalStyleEl.textContent = '';
      this.inlineStyleEl.textContent = '';
      return;
    }
    const deckClasses = deckClassesOf(deck);
    const key = JSON.stringify([deckUrl ?? '', deck.styles, deck.stylesheets, deckClasses]);
    if (key === this._appliedStylesKey) return;
    this._appliedStylesKey = key;
    this.inlineStyleEl.textContent =
      deck.styles === '' ? '' : sanitizeCss(deck.styles, { deckClasses });
    const applyResult = (result: StylesheetUpdateResult): void => {
      if (key !== this._appliedStylesKey) return; // superseded styles meanwhile
      this.externalStyleEl.textContent = result.css;
      this.host.markStylesLoaded();
      this._stylesheetDiagnostics = result.diagnostics;
      this.reportDiagnosticsIfChanged();
      this.host.applyLayout();
    };
    const cached = this._stylesheetManager.tryApplyCached(deck.stylesheets, deckUrl, deckClasses);
    if (cached !== null) {
      applyResult(cached);
      return;
    }
    // Render first with the current styling; sheets swap in
    // atomically as they arrive (§11.4, §12.9).
    void this._stylesheetManager.update(deck.stylesheets, deckUrl, deckClasses).then((result) => {
      if (result !== null) applyResult(result);
    });
  }
}
