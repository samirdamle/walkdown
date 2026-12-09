/**
 * External stylesheet loading (spec §11.4, §12.9). Fetching is
 * the renderer's job, not the parser's (§3.1). Rules:
 *
 * - Relative paths resolve against the deck's URL.
 * - Remote URLs MUST be `https`; an `http:` URL is ignored
 *   (the deck still renders).
 * - Failure degrades, never fails the deck: a stylesheet that
 *   cannot be fetched (404, offline, blocked) is skipped, the
 *   deck renders with the default theme plus whatever did load,
 *   and a console warning is logged. A missing stylesheet MUST
 *   NOT produce a blank deck or an error screen.
 * - Loading never blocks first paint: the caller renders with
 *   the default theme first and applies fetched styles as they
 *   arrive (each stylesheet is applied in listed order as it
 *   resolves; see element.ts).
 *
 * `StylesheetManager` (issue #307) is the live-update path:
 * the resolved list may change while presenting, so it diffs
 * lists, caches by resolved URL, aborts superseded fetches,
 * ignores stale completions, preserves listed cascade order
 * regardless of fetch completion order, sanitises external CSS
 * with the same presentation-only rules as inline CSS, and
 * keeps the last good sheets applied when a live swap fails —
 * the swap is atomic, never a flash of partial styling.
 */
import { sanitizeCss } from './sanitize.js';

export interface LoadedStylesheet {
  /** The URL as listed in frontmatter. */
  url: string;
  /** The resolved absolute URL that was fetched. */
  resolved: string;
  css: string;
}

/** True for absolute URLs (scheme present). */
function isAbsolute(url: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(url);
}

/**
 * Resolve a stylesheet URL against the deck's URL.
 * Returns null when the URL must be ignored (an `http:` remote).
 */
export function resolveStylesheetUrl(url: string, deckUrl: string | undefined): string | null {
  const trimmed = url.trim();
  if (trimmed === '') return null;
  // Control characters (browsers strip tabs/newlines before
  // scheme parsing, so "java\tscript:" must not slip through as
  // a relative path), protocol-relative URLs, backslash hosts,
  // and fragment-only references are never stylesheets (§12.9).
  if (/[\u0000-\u001f\u007f]/.test(trimmed) || /^[/\\]{2}/.test(trimmed) || trimmed.startsWith('#')) {
    console.warn('[walkdown] ignoring a stylesheet URL that is not allowed');
    return null;
  }
  if (isAbsolute(trimmed)) {
    // Remote URLs MUST be https (§11.4). protocol-relative and
    // http: are ignored; other schemes (data:, blob:) are ignored too.
    if (/^https:/i.test(trimmed)) return trimmed;
    console.warn('[walkdown] ignoring a stylesheet (remote stylesheets must be https)');
    return null;
  }
  if (deckUrl === undefined) return trimmed;
  try {
    return new URL(trimmed, deckUrl).href;
  } catch {
    console.warn('[walkdown] ignoring a stylesheet (cannot resolve against the deck URL)');
    return null;
  }
}

/**
 * Fetch one stylesheet. Returns null (with a warning) on any
 * failure — the caller renders without it.
 */
export async function fetchStylesheet(
  url: string,
  deckUrl: string | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<LoadedStylesheet | null> {
  const resolved = resolveStylesheetUrl(url, deckUrl);
  if (resolved === null) return null;
  let res: Response;
  try {
    res = await fetchFn(resolved);
  } catch {
    console.warn('[walkdown] a stylesheet could not be fetched; rendering without it');
    return null;
  }
  if (!res.ok) {
    console.warn(`[walkdown] a stylesheet returned ${res.status}; rendering without it`);
    return null;
  }
  return { url, resolved, css: await res.text() };
}

/**
 * Fetch all stylesheets in listed order, skipping failures.
 * The returned array keeps listed order among the ones that
 * loaded. Never throws.
 */
export async function loadStylesheets(
  urls: string[],
  deckUrl: string | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<LoadedStylesheet[]> {
  const loaded: LoadedStylesheet[] = [];
  for (const url of urls) {
    const sheet = await fetchStylesheet(url, deckUrl, fetchFn);
    if (sheet !== null) loaded.push(sheet);
  }
  return loaded;
}

/** A stylesheet diagnostic: names the failure, never a raw URL or value (§12.11). */
export interface StylesheetDiagnostic {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  context: string;
}

/** The outcome of one manager update: CSS to apply, plus diagnostics. */
export interface StylesheetUpdateResult {
  /** Sanitised external CSS in listed cascade order (last-good CSS when `applied` is false). */
  css: string;
  diagnostics: StylesheetDiagnostic[];
  /** False when a live swap failed and the last good sheets stay applied. */
  applied: boolean;
}

const MAX_CACHED_SHEETS = 32;

interface InflightFetch {
  controller: AbortController;
  promise: Promise<string | null>;
}

/**
 * Dynamic stylesheet manager (spec §12.9, issue #307).
 *
 * One manager per deck element. `update` diffs the resolved
 * list against the cache: unchanged sheets are never refetched,
 * new sheets fetch in parallel, superseded fetches abort, and
 * the swap is atomic — the caller keeps the previous CSS
 * applied until the whole new list is ready, so presenting
 * never flashes partial styling. A failed live swap keeps the
 * last good sheets; a failed first load applies whatever did
 * load (§11.4). External CSS is sanitised with the same
 * presentation-only rules as inline CSS before it is returned.
 */
export class StylesheetManager {
  /** Raw CSS by resolved URL (sanitised per apply: deck classes change). */
  private cache = new Map<string, string>();
  private inflight = new Map<string, InflightFetch>();
  /** Bumped by every update/reset: stale completions check it and drop out. */
  private generation = 0;
  /** Last successfully applied CSS/URLs — the last-good fallback. */
  private appliedCss: string | null = null;
  private appliedUrls: string[] = [];

  constructor(
    private fetchFn: typeof fetch = (input, init) => globalThis.fetch(input, init),
  ) {}

  /** New deck: forget last-good and abort in-flight fetches; the URL cache survives. */
  reset(): void {
    this.generation++;
    for (const fetch of this.inflight.values()) fetch.controller.abort();
    this.inflight.clear();
    this.appliedCss = null;
    this.appliedUrls = [];
  }

  /**
   * Apply synchronously when every desired sheet is already
   * cached (add-cached/remove/reorder/class-change): no fetch,
   * no flash. Returns null when a fetch is needed.
   */
  tryApplyCached(
    urls: string[],
    deckUrl: string | undefined,
    deckClasses: string[],
  ): StylesheetUpdateResult | null {
    const { desired, diagnostics } = this.resolveList(urls, deckUrl);
    return this.applyIfCached(desired, deckClasses, diagnostics);
  }

  private applyIfCached(
    desired: string[],
    deckClasses: string[],
    diagnostics: StylesheetDiagnostic[],
  ): StylesheetUpdateResult | null {
    if (desired.some((resolved) => !this.cache.has(resolved))) return null;
    this.generation++;
    this.abortUndesired(new Set(desired));
    return this.apply(desired, deckClasses, diagnostics);
  }

  /**
   * Resolve the list, fetching what is missing. Resolves to
   * null when superseded by a newer update/reset — the caller
   * must not apply a stale result.
   */
  async update(
    urls: string[],
    deckUrl: string | undefined,
    deckClasses: string[],
  ): Promise<StylesheetUpdateResult | null> {
    const { desired, diagnostics } = this.resolveList(urls, deckUrl);
    const cached = this.applyIfCached(desired, deckClasses, diagnostics);
    if (cached !== null) return cached;
    const generation = ++this.generation;
    this.abortUndesired(new Set(desired));
    const missing = [...new Set(desired.filter((resolved) => !this.cache.has(resolved)))];
    const outcomes = await Promise.all(missing.map((resolved) => this.fetchOne(resolved)));
    if (generation !== this.generation) return null; // superseded meanwhile
    let failures = 0;
    for (const outcome of outcomes) {
      if (outcome === null) failures++;
    }
    if (failures > 0) {
      diagnostics.push({
        code: 'stylesheet-load-failed',
        severity: 'warning',
        message:
          this.appliedUrls.length > 0
            ? 'A stylesheet could not be loaded; keeping the last good stylesheets.'
            : 'A stylesheet could not be loaded; rendering without it.',
        context: 'stylesheets',
      });
      if (this.appliedCss !== null && this.appliedUrls.length > 0) {
        // Atomic last-good: a failed live swap changes nothing.
        return { css: this.appliedCss, diagnostics, applied: false };
      }
      // First load degrades per §11.4: apply whatever did load.
      const loaded = desired.filter((resolved) => this.cache.has(resolved));
      return this.apply(loaded, deckClasses, diagnostics);
    }
    return this.apply(desired, deckClasses, diagnostics);
  }

  /** Resolve listed URLs, dropping (with a diagnostic) any that are not allowed. */
  private resolveList(
    urls: string[],
    deckUrl: string | undefined,
  ): { desired: string[]; diagnostics: StylesheetDiagnostic[] } {
    const desired: string[] = [];
    const diagnostics: StylesheetDiagnostic[] = [];
    for (const url of urls) {
      const resolved = resolveStylesheetUrl(url, deckUrl);
      if (resolved === null) {
        diagnostics.push({
          code: 'invalid-stylesheet-url',
          severity: 'warning',
          message: 'A stylesheet URL is not allowed and was ignored.',
          context: 'stylesheets',
        });
      } else {
        desired.push(resolved);
      }
    }
    return { desired, diagnostics };
  }

  /** Abort in-flight fetches the new list no longer wants. */
  private abortUndesired(desired: Set<string>): void {
    for (const [resolved, fetch] of this.inflight) {
      if (!desired.has(resolved)) {
        fetch.controller.abort();
        this.inflight.delete(resolved);
      }
    }
  }

  /** Fetch one sheet into the cache; null on failure/abort. Never throws, never logs raw URLs. */
  private fetchOne(resolved: string): Promise<string | null> {
    const existing = this.inflight.get(resolved);
    if (existing !== undefined) return existing.promise;
    const controller = new AbortController();
    const promise = (async (): Promise<string | null> => {
      try {
        const res = await this.fetchFn(resolved, { signal: controller.signal });
        if (!res.ok) return null;
        const css = await res.text();
        this.cacheSet(resolved, css);
        return css;
      } catch {
        return null;
      } finally {
        if (this.inflight.get(resolved)?.controller === controller) {
          this.inflight.delete(resolved);
        }
      }
    })();
    this.inflight.set(resolved, { controller, promise });
    return promise;
  }

  private cacheSet(resolved: string, css: string): void {
    this.cache.delete(resolved);
    this.cache.set(resolved, css);
    while (this.cache.size > MAX_CACHED_SHEETS) {
      const oldest = this.cache.keys().next().value as string;
      if (this.appliedUrls.includes(oldest)) break;
      this.cache.delete(oldest);
    }
  }

  /** Sanitise and assemble the desired sheets in listed order; record as last-good. */
  private apply(
    desired: string[],
    deckClasses: string[],
    diagnostics: StylesheetDiagnostic[],
  ): StylesheetUpdateResult {
    let drops = 0;
    const parts = desired.map((resolved) =>
      sanitizeCss(this.cache.get(resolved) ?? '', {
        deckClasses,
        warn: false,
        onDrop: () => drops++,
      }),
    );
    if (drops > 0) {
      diagnostics.push({
        code: 'stylesheet-css-sanitised',
        severity: 'warning',
        message: 'Some external stylesheet CSS was removed by sanitisation.',
        context: 'stylesheets',
      });
    }
    const css = parts.join('\n');
    this.appliedCss = css;
    this.appliedUrls = [...desired];
    return { css, diagnostics, applied: true };
  }
}
