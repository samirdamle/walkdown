/**
 * Deck-variable adapters (spec §12.11, issue #309): thin host-side
 * helpers outside core that supply values from URL query parameters
 * and JSON endpoints, pushing them through the renderer's adapter
 * seam (`setAdapterVariables`) so precedence (§12.3), validation,
 * diagnostics, and context encoding all apply exactly as for host
 * values. Adapters never bypass validation and never store secrets
 * in decks: hosts supply URLs/headers/auth, and diagnostics/events
 * never carry raw values or auth headers.
 *
 * Import from `@walkdown/renderer/adapters` so decks that do not
 * use adapters do not carry the fetch/polling code.
 */

import {
  parseVariablePath,
  resolveVariablePath,
  validateDeckVariableValue,
  validateVariableValue,
} from '@walkdown/core/variables';
import type {
  DeckVariableValue,
  VariableDeclaration,
  VariableDiagnostic,
} from '@walkdown/core';
import { cloneVariables, isVariableRecord, setVariablePath } from './variables.js';
import type { VariableValues } from './variables.js';

/** The renderer surface adapters push through (satisfied by `<walkdown-deck>`). */
export interface DeckVariableAdapterTarget {
  readonly variableDeclarations: Record<string, VariableDeclaration>;
  setAdapterVariables(
    source: object,
    values: Record<string, DeckVariableValue>,
    options?: {
      diagnostics?: readonly VariableDiagnostic[];
      onDeclarationsChange?: () => void;
      onDisconnect?: () => void;
    },
  ): void;
  clearAdapterVariables(source: object): void;
}

/** Lifecycle handle returned by every adapter. */
export interface VariableAdapterHandle {
  /** Begin supplying values. Idempotent. */
  start(): void;
  /** Stop timers/fetches; last-good values stay layered. Idempotent. */
  stop(): void;
  /** Stop and remove this adapter's values/diagnostics entirely. Idempotent. */
  dispose(): void;
  /** Re-read the source now (query string / one JSON fetch). No-op while stopped. */
  refresh(): void | Promise<void>;
  readonly running: boolean;
}

export interface CoercedAdapterValues {
  values: VariableValues;
  diagnostics: VariableDiagnostic[];
}

function diagnostic(
  code: string,
  message: string,
  path?: string,
): VariableDiagnostic {
  return { code, severity: 'error', message, ...(path === undefined ? {} : { path }) };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const NUMBER_TEXT = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function parseJsonContainer(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return undefined;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return undefined;
  }
}

/** Coerce one adapter value toward its declared type; `ok: false` means omit + diagnose. */
function coerceValue(
  value: unknown,
  declaration: VariableDeclaration | undefined,
): { ok: boolean; value?: DeckVariableValue } {
  const type = declaration?.type;
  switch (type) {
    case undefined:
    case 'any': {
      if (typeof value === 'string') {
        const parsed = parseJsonContainer(value);
        if (parsed !== undefined) return { ok: true, value: parsed as DeckVariableValue };
      }
      return { ok: true, value: value as DeckVariableValue };
    }
    case 'string':
    case 'markdown':
    case 'css':
    case 'url':
    case 'color':
    case 'enum':
    case 'date': {
      if (typeof value === 'string') return { ok: true, value };
      if (typeof value === 'number' && Number.isFinite(value)) return { ok: true, value: String(value) };
      if (typeof value === 'boolean') return { ok: true, value: String(value) };
      return { ok: false };
    }
    case 'number': {
      if (typeof value === 'number' && Number.isFinite(value)) return { ok: true, value };
      if (typeof value === 'string' && NUMBER_TEXT.test(value.trim())) {
        const n = Number(value.trim());
        if (Number.isFinite(n)) return { ok: true, value: n };
      }
      return { ok: false };
    }
    case 'boolean': {
      if (typeof value === 'boolean') return { ok: true, value };
      if (value === 1 || value === 0) return { ok: true, value: value === 1 };
      if (typeof value === 'string') {
        const text = value.trim().toLowerCase();
        if (['true', '1', 'yes', 'on'].includes(text)) return { ok: true, value: true };
        if (['false', '0', 'no', 'off'].includes(text)) return { ok: true, value: false };
      }
      return { ok: false };
    }
    case 'array':
    case 'stylesheet-list': {
      if (Array.isArray(value)) return { ok: true, value: value as DeckVariableValue };
      if (typeof value === 'string') {
        const parsed = parseJsonContainer(value);
        if (Array.isArray(parsed)) return { ok: true, value: parsed as DeckVariableValue };
        return { ok: true, value: [value] };
      }
      return { ok: false };
    }
    case 'class-list': {
      if (typeof value === 'string' || Array.isArray(value)) {
        return { ok: true, value: value as DeckVariableValue };
      }
      return { ok: false };
    }
    case 'object': {
      if (isPlainRecord(value)) return { ok: true, value: value as DeckVariableValue };
      if (typeof value === 'string') {
        const parsed = parseJsonContainer(value);
        if (isPlainRecord(parsed)) return { ok: true, value: parsed as DeckVariableValue };
      }
      return { ok: false };
    }
  }
}

const DECLARATION_PROBLEM_CODES = new Set([
  'unsafe-pattern',
  'invalid-pattern',
  'unknown-formatter',
  'malformed-formatter',
]);

/**
 * Coerce raw adapter input (query strings, JSON payload values)
 * using the deck's declarations. Declared values are coerced to
 * their declared type and validated with the core validator;
 * invalid values are omitted with a diagnostic so lower precedence
 * layers/defaults show through. Undeclared values pass through as
 * JSON-like data unless `declaredOnly` is set. Diagnostics name
 * paths and codes, never raw values.
 */
export function coerceAdapterValues(
  input: Record<string, unknown>,
  declarations: Record<string, VariableDeclaration>,
  options: { declaredOnly?: boolean } = {},
): CoercedAdapterValues {
  const diagnostics: VariableDiagnostic[] = [];
  let values: VariableValues = {};
  const declaredRoots = new Set<string>();

  for (const [name, declaration] of Object.entries(declarations)) {
    const parsed = parseVariablePath(name);
    if (parsed.diagnostics.length > 0 || parsed.segments.length === 0) continue;
    declaredRoots.add(String(parsed.segments[0]));
    const resolved = resolveVariablePath(input as VariableValues, parsed);
    if (!resolved.found) continue;
    const coerced = coerceValue(resolved.value, declaration);
    if (!coerced.ok || coerced.value === undefined) {
      diagnostics.push(
        diagnostic('invalid-adapter-value', `Adapter value for "${name}" cannot be used as declared.`, name),
      );
      continue;
    }
    const problems = validateVariableValue(name, coerced.value, declaration).filter(
      (d) => d.severity === 'error' && !DECLARATION_PROBLEM_CODES.has(d.code),
    );
    if (problems.length > 0) {
      diagnostics.push(...problems);
      continue;
    }
    values = setVariablePath(values, parsed.segments, coerced.value);
  }

  if (options.declaredOnly !== true) {
    for (const [key, value] of Object.entries(input)) {
      if (declaredRoots.has(key)) continue;
      const parsed = parseVariablePath(key);
      if (parsed.diagnostics.length > 0 || parsed.segments.length !== 1) {
        diagnostics.push(diagnostic('invalid-adapter-path', 'Adapter value path is not a valid variable path.'));
        continue;
      }
      const problems = validateDeckVariableValue(value, key).filter((d) => d.severity === 'error');
      if (problems.length > 0) {
        diagnostics.push(...problems);
        continue;
      }
      values = setVariablePath(values, parsed.segments, value as DeckVariableValue);
    }
  }

  return { values: cloneVariables(values), diagnostics };
}

export interface UrlQueryAdapterOptions {
  /**
   * Query source: a search string (`?a=1` or `a=1`), a full URL, or
   * `URLSearchParams`. Defaults to the page's `location.search`,
   * re-read on every refresh.
   */
  search?: string | URL | URLSearchParams;
  /** Map query parameter names to variable paths. When set, only mapped parameters are read. */
  params?: Record<string, string>;
  /** Only supply declared variables (default: undeclared parameters pass through as strings). */
  declaredOnly?: boolean;
}

function toSearchParams(search: string | URL | URLSearchParams | undefined): URLSearchParams {
  if (search instanceof URLSearchParams) return search;
  if (search instanceof URL) return search.searchParams;
  if (typeof search === 'string') {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(search)) {
      try {
        return new URL(search).searchParams;
      } catch {
        return new URLSearchParams();
      }
    }
    return new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  }
  return new URLSearchParams(globalThis.location?.search ?? '');
}

/**
 * URL query adapter (§12.11): `?customer.name=Acme&revenue=1250000`
 * coerced using declarations. Query keys are variable paths (dot /
 * bracket form); repeated parameters become arrays. Values are
 * untrusted audience input — they still pass through core
 * validation and per-context encoding, so a query value cannot
 * inject structure, CSS, or HTML. Never put secrets in URLs.
 */
export function urlQueryAdapter(
  target: DeckVariableAdapterTarget,
  options: UrlQueryAdapterOptions = {},
): VariableAdapterHandle {
  const source = {};
  let running = false;

  const apply = (): void => {
    if (!running) return;
    const params = toSearchParams(options.search);
    const diagnostics: VariableDiagnostic[] = [];
    let raw: VariableValues = {};
    const entries: Array<[string, string[]]> = [];
    if (options.params !== undefined) {
      for (const [param, path] of Object.entries(options.params)) {
        const all = params.getAll(param);
        if (all.length > 0) entries.push([path, all]);
      }
    } else {
      const byKey = new Map<string, string[]>();
      params.forEach((value, key) => {
        const list = byKey.get(key) ?? [];
        list.push(value);
        byKey.set(key, list);
      });
      entries.push(...byKey.entries());
    }
    for (const [path, all] of entries) {
      const parsed = parseVariablePath(path);
      if (parsed.diagnostics.length > 0 || parsed.segments.length === 0) {
        diagnostics.push(diagnostic('invalid-adapter-path', 'Query parameter is not a valid variable path.'));
        continue;
      }
      const value: DeckVariableValue = all.length === 1 ? (all[0] as string) : [...all];
      raw = setVariablePath(raw, parsed.segments, value);
    }
    const coerced = coerceAdapterValues(raw, target.variableDeclarations, {
      declaredOnly: options.declaredOnly,
    });
    target.setAdapterVariables(source, coerced.values, {
      diagnostics: [...diagnostics, ...coerced.diagnostics],
      onDeclarationsChange: apply,
      onDisconnect: () => handle.stop(),
    });
  };

  const handle: VariableAdapterHandle = {
    get running() {
      return running;
    },
    start() {
      if (running) return;
      running = true;
      apply();
    },
    stop() {
      running = false;
    },
    dispose() {
      running = false;
      target.clearAdapterVariables(source);
    },
    refresh() {
      apply();
    },
  };
  return handle;
}

export interface JsonPollingAdapterOptions {
  /** Endpoint URL. The host owns auth: supply headers below, never secrets in the deck or URL. */
  url: string | URL;
  /** Poll interval in ms. Omit or 0 for a single fetch on start/refresh. */
  intervalMs?: number;
  /** First failure retry delay in ms (default: the poll interval, or 1000). */
  initialBackoffMs?: number;
  /** Backoff ceiling in ms (default 30000). */
  maxBackoffMs?: number;
  /** Headers, or a factory re-run per request (token refresh). Never logged or diagnosed. */
  headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
  /** Extra fetch init (credentials, cache, …). Method is always GET; signal is adapter-owned. */
  requestInit?: Omit<RequestInit, 'method' | 'body' | 'signal' | 'headers'>;
  /** Fetch implementation (tests, non-browser hosts). Defaults to global fetch. */
  fetch?: typeof fetch;
  /** Map the parsed JSON payload to the values record (default: the payload itself). */
  select?: (payload: unknown) => unknown;
  /** Only supply declared variables (default: undeclared payload keys pass through). */
  declaredOnly?: boolean;
  /** Response size cap in characters (default 1,000,000). */
  maxResponseChars?: number;
}

const DEFAULT_MAX_RESPONSE_CHARS = 1_000_000;

/**
 * JSON endpoint fetch/polling adapter (§12.11): fetches a JSON
 * object, coerces it using declarations, and pushes it through the
 * renderer API. Failures (network, HTTP status, malformed JSON,
 * non-object payload) keep last-good values and surface a
 * diagnostic without blanking the deck; polling backs off
 * exponentially. Superseded fetches are aborted and stale
 * completions ignored.
 */
export function jsonPollingAdapter(
  target: DeckVariableAdapterTarget,
  options: JsonPollingAdapterOptions,
): VariableAdapterHandle {
  const source = {};
  const intervalMs = Math.max(0, options.intervalMs ?? 0);
  const initialBackoffMs = Math.max(0, options.initialBackoffMs ?? (intervalMs || 1000));
  const maxBackoffMs = Math.max(initialBackoffMs, options.maxBackoffMs ?? 30_000);
  const maxResponseChars = options.maxResponseChars ?? DEFAULT_MAX_RESPONSE_CHARS;
  const fetchImpl = options.fetch ?? globalThis.fetch?.bind(globalThis);

  let running = false;
  let generation = 0;
  let controller: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  let lastValues: VariableValues = {};
  let lastDiagnostics: VariableDiagnostic[] = [];

  const push = (values: VariableValues, diagnostics: VariableDiagnostic[]): void => {
    target.setAdapterVariables(source, values, {
      diagnostics,
      onDeclarationsChange: () => {
        // Re-coerce last-good raw values against new declarations
        // without refetching: the stored values are already coerced,
        // so this only drops newly-invalid ones.
        if (!running) return;
        const coerced = coerceAdapterValues(lastValues, target.variableDeclarations, {
          declaredOnly: options.declaredOnly,
        });
        lastValues = coerced.values;
        push(lastValues, [...lastDiagnostics, ...coerced.diagnostics]);
      },
      onDisconnect: () => handle.stop(),
    });
  };

  const schedule = (delay: number): void => {
    if (!running || intervalMs === 0) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void run();
    }, delay);
  };

  const fail = (diag: VariableDiagnostic): void => {
    failures += 1;
    push(lastValues, [diag, ...lastDiagnostics]);
    const backoff = Math.min(maxBackoffMs, initialBackoffMs * 2 ** (failures - 1));
    schedule(Math.max(intervalMs, backoff));
  };

  const run = async (): Promise<void> => {
    if (!running) return;
    const gen = ++generation;
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    let payload: unknown;
    try {
      if (fetchImpl === undefined) throw new Error('no fetch');
      const headers =
        typeof options.headers === 'function' ? await options.headers() : options.headers;
      if (!running || gen !== generation) return;
      const response = await fetchImpl(options.url, {
        ...options.requestInit,
        method: 'GET',
        headers,
        signal,
      });
      if (!running || gen !== generation) return;
      if (!response.ok) {
        fail(
          diagnostic(
            'adapter-fetch-failed',
            `JSON adapter request failed with status ${response.status}; last-good values kept.`,
          ),
        );
        return;
      }
      const text = await response.text();
      if (!running || gen !== generation) return;
      if (text.length > maxResponseChars) {
        fail(diagnostic('adapter-response-too-large', 'JSON adapter response exceeds the size cap; last-good values kept.'));
        return;
      }
      try {
        payload = JSON.parse(text) as unknown;
      } catch {
        fail(diagnostic('adapter-invalid-json', 'JSON adapter response is not valid JSON; last-good values kept.'));
        return;
      }
    } catch {
      if (!running || gen !== generation || signal.aborted) return;
      fail(diagnostic('adapter-fetch-failed', 'JSON adapter request failed; last-good values kept.'));
      return;
    }
    let selected: unknown;
    try {
      selected = options.select === undefined ? payload : options.select(payload);
    } catch {
      fail(diagnostic('adapter-invalid-payload', 'JSON adapter payload could not be mapped to values; last-good values kept.'));
      return;
    }
    if (!isVariableRecord(selected)) {
      fail(diagnostic('adapter-invalid-payload', 'JSON adapter payload is not a values object; last-good values kept.'));
      return;
    }
    const coerced = coerceAdapterValues(selected, target.variableDeclarations, {
      declaredOnly: options.declaredOnly,
    });
    failures = 0;
    lastValues = coerced.values;
    lastDiagnostics = coerced.diagnostics;
    push(lastValues, lastDiagnostics);
    schedule(intervalMs);
  };

  const handle: VariableAdapterHandle = {
    get running() {
      return running;
    },
    start() {
      if (running) return;
      running = true;
      // Register the layer now (registration order = start order),
      // keeping last-good values across a stop/start cycle.
      push(lastValues, lastDiagnostics);
      void run();
    },
    stop() {
      if (!running) return;
      running = false;
      generation += 1;
      controller?.abort();
      controller = null;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
    dispose() {
      handle.stop();
      lastValues = {};
      lastDiagnostics = [];
      failures = 0;
      target.clearAdapterVariables(source);
    },
    refresh() {
      if (!running) return Promise.resolve();
      return run();
    },
  };
  return handle;
}
