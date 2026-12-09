/**
 * Shared editor surface for deck variables (spec §12.11–§12.12,
 * issue #311): the framework-free layer desktop/mobile/editor
 * shells consume. It is deliberately not an app shell — no
 * Electron, no Capacitor, no CodeMirror — just:
 *
 * - `<walkdown-variables-panel>`, an opt-in form generated from
 *   declarations that edits through the renderer API;
 * - named preview/sample data sets layered below live values;
 * - pure placeholder-autocomplete helpers for editors;
 * - connector wiring (URL query, JSON polling, local file, and
 *   the panel as the form source) reusing the #309 adapters;
 * - an offline last-good snapshot with secret exclusion and
 *   explicit stale state.
 *
 * Import from `@walkdown/renderer/editor` so presenting decks do
 * not carry editor code. Phone presenting is never blocked by
 * this module: the panel is a separate element the host adds
 * only where editing belongs. Credentials stay in the host/app:
 * connectors receive headers from the host, and snapshots and
 * diagnostics never carry secret values.
 */

import {
  parseVariablePath,
  resolveVariablePath,
  validateVariableValue,
  validateDeckVariableValue,
} from '@walkdown/core';
import type {
  DeckTemplate,
  DeckVariableValue,
  VariableDeclaration,
  VariableDiagnostic,
} from '@walkdown/core';
import {
  coerceAdapterValues,
  jsonPollingAdapter,
  urlQueryAdapter,
} from './adapters.js';
import type {
  DeckVariableAdapterTarget,
  JsonPollingAdapterOptions,
  UrlQueryAdapterOptions,
  VariableAdapterHandle,
} from './adapters.js';
import { cloneVariables, isVariableRecord, setVariablePath } from './variables.js';
import type { VariableValues } from './variables.js';

/** The deck surface the editor layer binds to (satisfied by `<walkdown-deck>`). */
export interface VariablesPanelTarget extends DeckVariableAdapterTarget {
  readonly variables: Record<string, DeckVariableValue>;
  /** Adapter + host + update layers (defaults excluded), when the element exposes it. */
  readonly suppliedVariables?: Record<string, DeckVariableValue>;
  readonly variableDiagnostics: VariableDiagnostic[];
  setVariable(path: string, value: DeckVariableValue): void;
  updateVariables(values: Record<string, DeckVariableValue>): void;
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}

/** A named sample/preview value set an author can switch to. */
export interface PreviewDataSet {
  name: string;
  values: Record<string, DeckVariableValue>;
}

function diagnostic(
  code: string,
  message: string,
  path?: string,
  severity: VariableDiagnostic['severity'] = 'error',
): VariableDiagnostic {
  return { code, severity, message, ...(path === undefined ? {} : { path }) };
}

const DECLARATION_PROBLEM_CODES = new Set([
  'unsafe-pattern',
  'invalid-pattern',
  'unknown-formatter',
  'malformed-formatter',
]);

function usableDiagnostics(diagnostics: readonly VariableDiagnostic[]): VariableDiagnostic[] {
  return diagnostics.filter((d) => !DECLARATION_PROBLEM_CODES.has(d.code));
}

function diagnosticsForPath(
  diagnostics: readonly VariableDiagnostic[],
  path: string,
): VariableDiagnostic[] {
  return diagnostics.filter(
    (d) =>
      d.path === path ||
      (d.path !== undefined && (d.path.startsWith(`${path}.`) || path.startsWith(`${d.path}.`))),
  );
}

function dedupeDiagnostics(diagnostics: readonly VariableDiagnostic[]): VariableDiagnostic[] {
  const seen = new Set<string>();
  const out: VariableDiagnostic[] = [];
  for (const d of diagnostics) {
    const key = `${d.code}\u0000${d.path ?? ''}\u0000${d.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...d });
  }
  return out;
}

// --- Secret exclusion -------------------------------------------------------

const SECRET_WORDS = [
  'token',
  'secret',
  'password',
  'passwd',
  'credential',
  'apikey',
  'privatekey',
  'session',
  'cookie',
];

/** Whether a variable path looks credential-bearing and must never be persisted. */
export function isSecretVariablePath(path: string): boolean {
  return path.split('.').some((segment) => {
    const normalized = segment.toLowerCase().replace(/[-_]/g, '');
    if (SECRET_WORDS.some((word) => normalized.includes(word))) return true;
    // `auth` alone or as a camel/snake prefix (`authToken` is
    // already caught above); `author` is not a credential.
    return segment === 'auth' || /^auth[-_A-Z]/.test(segment);
  });
}

export interface RedactedVariableValues {
  values: VariableValues;
  /** Paths removed because they look secret or were named by the host. Paths only, never values. */
  excludedPaths: string[];
}

/**
 * Clone values with credential-looking paths removed (any depth),
 * plus any host-named `secretPaths`. Getter/cycle-safe through the
 * renderer clone; the input is not mutated.
 */
export function redactSecretVariableValues(
  values: Record<string, DeckVariableValue>,
  options: { secretPaths?: readonly string[] } = {},
): RedactedVariableValues {
  const named = new Set(
    (options.secretPaths ?? []).map((p) => parseVariablePath(p).normalizedPath).filter(Boolean),
  );
  const excludedPaths: string[] = [];
  const walk = (value: DeckVariableValue, path: string): DeckVariableValue => {
    if (Array.isArray(value)) return value.map((item, i) => walk(item, `${path}.${i}`));
    if (isVariableRecord(value)) {
      const out: VariableValues = {};
      for (const [key, item] of Object.entries(value)) {
        const childPath = path === '' ? key : `${path}.${key}`;
        if (named.has(childPath) || isSecretVariablePath(childPath)) {
          excludedPaths.push(childPath);
          continue;
        }
        out[key] = walk(item, childPath);
      }
      return out;
    }
    return value;
  };
  const cloned = cloneVariables(isVariableRecord(values) ? values : {});
  return { values: walk(cloned, '') as VariableValues, excludedPaths };
}

// --- Field model ------------------------------------------------------------

/** One generated panel field, for shells that render their own form. */
export interface VariableFieldModel {
  path: string;
  label: string;
  description?: string;
  type: NonNullable<VariableDeclaration['type']> | 'any';
  required: boolean;
  default?: DeckVariableValue;
  /** Current supplied value at the path, when present. */
  value?: DeckVariableValue;
  diagnostics: VariableDiagnostic[];
  /** Credential-looking path: mask the input and never persist it. */
  secret: boolean;
}

/** Build the field model from declarations, current values, and diagnostics. */
export function variableFieldModels(
  declarations: Record<string, VariableDeclaration>,
  values: Record<string, DeckVariableValue> = {},
  diagnostics: readonly VariableDiagnostic[] = [],
): VariableFieldModel[] {
  return Object.entries(declarations).map(([path, declaration]) => {
    const resolved = resolveVariablePath(values, path);
    const fieldDiagnostics = diagnosticsForPath(diagnostics, path);
    if (
      declaration.required === true &&
      !resolved.found &&
      declaration.default === undefined &&
      !fieldDiagnostics.some((d) => d.code === 'missing-required-variable')
    ) {
      fieldDiagnostics.push(
        diagnostic('missing-required-variable', `Required variable "${path}" is missing.`, path),
      );
    }
    return {
      path,
      label: declaration.label ?? path,
      ...(declaration.description === undefined
        ? {}
        : { description: declaration.description }),
      type: declaration.type ?? 'any',
      required: declaration.required === true,
      ...(declaration.default === undefined
        ? {}
        : { default: cloneVariables({ v: declaration.default }).v }),
      ...(resolved.found ? { value: cloneVariables({ v: resolved.value as DeckVariableValue }).v } : {}),
      diagnostics: fieldDiagnostics,
      secret: isSecretVariablePath(path),
    };
  });
}

/** Format a value for its generated field (JSON for containers, lines for stylesheet lists). */
export function formatVariableFieldValue(
  value: DeckVariableValue | undefined,
  declaration: VariableDeclaration | undefined,
): string {
  if (value === undefined || value === null) return '';
  switch (declaration?.type) {
    case 'stylesheet-list':
      return Array.isArray(value) ? value.map(String).join('\n') : String(value);
    case 'class-list':
      return Array.isArray(value) ? value.map(String).join(' ') : String(value);
    case 'array':
    case 'object':
    case 'any':
      return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    case 'boolean':
      return value === true ? 'true' : 'false';
    default:
      return typeof value === 'string' ? value : JSON.stringify(value);
  }
}

export interface ParsedFieldValue {
  ok: boolean;
  value?: DeckVariableValue;
  diagnostics: VariableDiagnostic[];
}

/**
 * Parse and validate one field's raw input against its declaration.
 * Invalid input is diagnosed (never echoing the raw text) and must
 * not be pushed, so the last-good deck value stays.
 */
export function parseVariableFieldValue(
  raw: string | boolean,
  declaration: VariableDeclaration | undefined,
  path: string,
): ParsedFieldValue {
  const type = declaration?.type ?? 'any';
  let value: DeckVariableValue;
  if (type === 'boolean') {
    if (typeof raw === 'boolean') value = raw;
    else if (raw === 'true') value = true;
    else if (raw === 'false') value = false;
    else {
      return {
        ok: false,
        diagnostics: [diagnostic('invalid-variable-type', `Variable "${path}" must be a boolean.`, path)],
      };
    }
  } else {
    const text = typeof raw === 'string' ? raw : String(raw);
    if (type === 'number') {
      const trimmed = text.trim();
      const n = trimmed === '' ? Number.NaN : Number(trimmed);
      if (!Number.isFinite(n)) {
        return {
          ok: false,
          diagnostics: [
            diagnostic('invalid-variable-type', `Variable "${path}" must be a finite number.`, path),
          ],
        };
      }
      value = n;
    } else if (type === 'array' || type === 'object' || type === 'any') {
      const trimmed = text.trim();
      if (trimmed === '') {
        return {
          ok: false,
          diagnostics: [diagnostic('invalid-variable-value', `Variable "${path}" needs a JSON value.`, path)],
        };
      }
      try {
        value = JSON.parse(trimmed) as DeckVariableValue;
      } catch {
        return {
          ok: false,
          diagnostics: [diagnostic('invalid-variable-value', `Variable "${path}" is not valid JSON.`, path)],
        };
      }
    } else if (type === 'stylesheet-list') {
      const trimmed = text.trim();
      if (trimmed.startsWith('[')) {
        try {
          value = JSON.parse(trimmed) as DeckVariableValue;
        } catch {
          return {
            ok: false,
            diagnostics: [
              diagnostic('invalid-variable-value', `Variable "${path}" is not a valid stylesheet list.`, path),
            ],
          };
        }
      } else {
        value = text
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
      }
    } else {
      value = text;
    }
  }
  const diagnostics = usableDiagnostics(validateVariableValue(path, value, declaration)).filter(
    (d) => d.severity === 'error',
  );
  if (diagnostics.length > 0) return { ok: false, diagnostics };
  return { ok: true, value: cloneVariables({ v: value }).v, diagnostics: [] };
}

// --- Offline snapshot -------------------------------------------------------

/** Injectable snapshot storage (localStorage-shaped). */
export interface SnapshotStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface OfflineVariablesSnapshot {
  version: 1;
  savedAt: string;
  values: VariableValues;
}

export interface SnapshotOptions {
  /** Clock override for tests/hosts. */
  now?: () => Date;
  /** Extra paths to exclude as secrets, beyond credential-looking names. */
  secretPaths?: readonly string[];
  /** Serialised size cap in characters (default 1,000,000). */
  maxChars?: number;
}

export interface SaveSnapshotResult {
  snapshot: OfflineVariablesSnapshot | null;
  diagnostics: VariableDiagnostic[];
  excludedPaths: string[];
}

export interface LoadSnapshotResult {
  snapshot: OfflineVariablesSnapshot | null;
  diagnostics: VariableDiagnostic[];
  excludedPaths: string[];
  /** Restored snapshots are stale until a live source confirms them. */
  stale: boolean;
  ageMs: number | null;
}

const DEFAULT_SNAPSHOT_MAX_CHARS = 1_000_000;

function defaultStorage(): SnapshotStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Persist last-good values for offline reopening. Credential-
 * looking paths are excluded before serialising; oversized or
 * unwritable snapshots diagnose instead of throwing and leave any
 * previous snapshot untouched.
 */
export function saveOfflineVariablesSnapshot(
  storage: SnapshotStorage | null,
  key: string,
  values: Record<string, DeckVariableValue>,
  options: SnapshotOptions = {},
): SaveSnapshotResult {
  const store = storage ?? defaultStorage();
  const { values: redacted, excludedPaths } = redactSecretVariableValues(values, options);
  const diagnostics: VariableDiagnostic[] = excludedPaths.map((path) =>
    diagnostic(
      'snapshot-secret-excluded',
      `Variable "${path}" was excluded from the offline snapshot.`,
      path,
      'info',
    ),
  );
  if (store === null || key === '') {
    diagnostics.push(diagnostic('snapshot-unavailable', 'Offline snapshot storage is unavailable.'));
    return { snapshot: null, diagnostics, excludedPaths };
  }
  const snapshot: OfflineVariablesSnapshot = {
    version: 1,
    savedAt: (options.now?.() ?? new Date()).toISOString(),
    values: redacted,
  };
  const text = JSON.stringify(snapshot);
  if (text.length > (options.maxChars ?? DEFAULT_SNAPSHOT_MAX_CHARS)) {
    diagnostics.push(diagnostic('snapshot-too-large', 'Offline snapshot exceeds the size cap; previous snapshot kept.'));
    return { snapshot: null, diagnostics, excludedPaths };
  }
  try {
    store.setItem(key, text);
  } catch {
    diagnostics.push(diagnostic('snapshot-unavailable', 'Offline snapshot could not be written.'));
    return { snapshot: null, diagnostics, excludedPaths };
  }
  return { snapshot, diagnostics, excludedPaths };
}

/**
 * Load a snapshot, re-redacting on the way in (storage is
 * untrusted). Corrupt, oversized, or wrong-version snapshots
 * diagnose and return null; nothing throws.
 */
export function loadOfflineVariablesSnapshot(
  storage: SnapshotStorage | null,
  key: string,
  options: SnapshotOptions & { staleAfterMs?: number } = {},
): LoadSnapshotResult {
  const empty: LoadSnapshotResult = {
    snapshot: null,
    diagnostics: [],
    excludedPaths: [],
    stale: false,
    ageMs: null,
  };
  const store = storage ?? defaultStorage();
  if (store === null || key === '') {
    return {
      ...empty,
      diagnostics: [diagnostic('snapshot-unavailable', 'Offline snapshot storage is unavailable.')],
    };
  }
  let text: string | null;
  try {
    text = store.getItem(key);
  } catch {
    return {
      ...empty,
      diagnostics: [diagnostic('snapshot-unavailable', 'Offline snapshot could not be read.')],
    };
  }
  if (text === null) return empty;
  if (text.length > (options.maxChars ?? DEFAULT_SNAPSHOT_MAX_CHARS)) {
    return {
      ...empty,
      diagnostics: [diagnostic('snapshot-too-large', 'Offline snapshot exceeds the size cap and was ignored.')],
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return {
      ...empty,
      diagnostics: [diagnostic('snapshot-invalid', 'Offline snapshot is not valid JSON and was ignored.')],
    };
  }
  if (
    !isVariableRecord(parsed) ||
    parsed.version !== 1 ||
    typeof parsed.savedAt !== 'string' ||
    !isVariableRecord(parsed.values)
  ) {
    return {
      ...empty,
      diagnostics: [diagnostic('snapshot-invalid', 'Offline snapshot has an unsupported shape and was ignored.')],
    };
  }
  const savedAtMs = Date.parse(parsed.savedAt);
  if (!Number.isFinite(savedAtMs)) {
    return {
      ...empty,
      diagnostics: [diagnostic('snapshot-invalid', 'Offline snapshot has an invalid timestamp and was ignored.')],
    };
  }
  const valueProblems = validateDeckVariableValue(parsed.values).filter((d) => d.severity === 'error');
  const { values, excludedPaths } = redactSecretVariableValues(parsed.values, options);
  const nowMs = (options.now?.() ?? new Date()).getTime();
  const ageMs = nowMs - savedAtMs;
  const stale = ageMs < 0 || options.staleAfterMs === undefined || ageMs > options.staleAfterMs;
  const diagnostics: VariableDiagnostic[] = [
    ...valueProblems,
    ...excludedPaths.map((path) =>
      diagnostic(
        'snapshot-secret-excluded',
        `Variable "${path}" was excluded from the offline snapshot.`,
        path,
        'info',
      ),
    ),
  ];
  if (stale) {
    diagnostics.push(
      diagnostic(
        'snapshot-stale',
        'Showing last-good offline values; they may be stale until a live source updates them.',
        undefined,
        'info',
      ),
    );
  }
  return {
    snapshot: { version: 1, savedAt: parsed.savedAt, values },
    diagnostics,
    excludedPaths,
    stale,
    ageMs,
  };
}

export interface RestoreSnapshotResult extends LoadSnapshotResult {
  applied: boolean;
  /** Remove the restored layer from the deck. */
  dispose(): void;
}

/**
 * Restore a snapshot as an adapter layer: above declaration
 * defaults, below host values and explicit updates, so live
 * values win as soon as they arrive and reopening offline is
 * never blank. Values are coerced against declarations exactly
 * like any adapter source.
 */
export function restoreOfflineVariablesSnapshot(
  target: VariablesPanelTarget,
  storage: SnapshotStorage | null,
  key: string,
  options: SnapshotOptions & { staleAfterMs?: number; source?: object } = {},
): RestoreSnapshotResult {
  const source = options.source ?? {};
  const loaded = loadOfflineVariablesSnapshot(storage, key, options);
  if (loaded.snapshot === null) {
    return { ...loaded, applied: false, dispose: () => target.clearAdapterVariables(source) };
  }
  const snapshotValues = loaded.snapshot.values;
  const push = (): void => {
    const coerced = coerceAdapterValues(snapshotValues, target.variableDeclarations);
    target.setAdapterVariables(source, coerced.values, {
      diagnostics: [...loaded.diagnostics, ...coerced.diagnostics],
      onDeclarationsChange: push,
    });
  };
  push();
  return { ...loaded, applied: true, dispose: () => target.clearAdapterVariables(source) };
}

/** Remove a stored snapshot. Storage failures diagnose, never throw. */
export function clearOfflineVariablesSnapshot(
  storage: SnapshotStorage | null,
  key: string,
): VariableDiagnostic[] {
  const store = storage ?? defaultStorage();
  if (store === null || key === '') {
    return [diagnostic('snapshot-unavailable', 'Offline snapshot storage is unavailable.')];
  }
  try {
    store.removeItem(key);
    return [];
  } catch {
    return [diagnostic('snapshot-unavailable', 'Offline snapshot could not be removed.')];
  }
}

// --- Placeholder autocomplete ----------------------------------------------

export interface PlaceholderCompletion {
  label: string;
  path: string;
  kind: 'value' | 'markdown' | 'formatter';
  detail?: string;
  /** Text to insert over [replaceStart, replaceEnd). */
  insertText: string;
  replaceStart: number;
  replaceEnd: number;
}

export interface PlaceholderCompletionOptions {
  /** Auto-discovered paths beyond declarations. */
  paths?: readonly string[];
  /** Current values; their paths are offered too. */
  values?: Record<string, DeckVariableValue>;
  limit?: number;
}

const FORMATTER_NAMES = [
  'number',
  'currency:USD',
  'percent',
  'date',
  'time',
  'datetime',
  'upper',
  'lower',
  'title',
  'default:""',
  'join:", "',
  'json',
];

function valuePaths(values: Record<string, DeckVariableValue>): string[] {
  const out: string[] = [];
  const walk = (value: unknown, path: string, depth: number): void => {
    if (depth > 6 || out.length > 500) return;
    if (Array.isArray(value)) {
      value.forEach((item, i) => {
        const child = `${path}.${i}`;
        out.push(child);
        walk(item, child, depth + 1);
      });
      return;
    }
    if (typeof value === 'object' && value !== null) {
      for (const key of Object.keys(value)) {
        const desc = Object.getOwnPropertyDescriptor(value, key);
        if (desc === undefined || !('value' in desc)) continue;
        const child = path === '' ? key : `${path}.${key}`;
        if (parseVariablePath(child).diagnostics.length > 0) continue;
        out.push(child);
        walk(desc.value, child, depth + 1);
      }
    }
  };
  walk(values, '', 0);
  return out;
}

/** Whether the brace at `braceStart` sits in literal code (span or non-CSS fence). */
function inLiteralCode(source: string, braceStart: number): boolean {
  const before = source.slice(0, braceStart);
  const lines = before.split('\n');
  let fence: { marker: string; css: boolean } | null = null;
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i] ?? '';
    const m = /^\s*(```+|~~~+)\s*([^\s`~]*)/.exec(line);
    if (m === null) continue;
    const marker = m[1] ?? '';
    if (fence === null) {
      fence = { marker, css: (m[2] ?? '').toLowerCase() === 'css' };
    } else if (marker[0] === fence.marker[0] && marker.length >= fence.marker.length) {
      fence = null;
    }
  }
  if (fence !== null) return !fence.css;
  const lineStart = before.lastIndexOf('\n') + 1;
  const line = before.slice(lineStart);
  let codeRun = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') {
      i++;
      continue;
    }
    if (line[i] !== '`') continue;
    let run = 0;
    while (line[i + run] === '`') run++;
    if (codeRun === 0) codeRun = run;
    else if (run === codeRun) codeRun = 0;
    i += run - 1;
  }
  return codeRun !== 0;
}

/**
 * Declaration-driven placeholder completions for an editor at
 * `cursor`. Pure and dependency-free: shells map the result to
 * CodeMirror/Monaco/native lists. Escaped placeholders and code
 * spans/blocks are literal, so they complete nothing; the
 * trailing CSS fence still completes (it is a stylesheet
 * context, §12.2). After a `|`, formatter names complete instead.
 */
export function placeholderCompletions(
  source: string,
  cursor: number,
  declarationsOrTemplate: Record<string, VariableDeclaration> | DeckTemplate,
  options: PlaceholderCompletionOptions = {},
): PlaceholderCompletion[] {
  const at = Math.max(0, Math.min(cursor, source.length));
  const before = source.slice(0, at);
  let braceStart = before.lastIndexOf('{{');
  if (braceStart === -1) return [];
  // Triple braces: lastIndexOf finds the final pair, so step
  // back over the third opening brace when present.
  if (braceStart > 0 && source[braceStart - 1] === '{') braceStart -= 1;
  const between = before.slice(braceStart);
  if (between.includes('}}') || between.includes('\n')) return [];
  // Escaped placeholder: an odd run of backslashes before the braces.
  let slashes = 0;
  for (let i = braceStart - 1; i >= 0 && source[i] === '\\'; i--) slashes++;
  if (slashes % 2 === 1) return [];
  if (inLiteralCode(source, braceStart)) return [];

  const triple = source[braceStart + 2] === '{';
  const innerStart = braceStart + (triple ? 3 : 2);
  const inner = source.slice(innerStart, at);
  const closing = triple ? '}}}' : '}}';
  const hasClosingAhead = source.slice(at).startsWith(closing) ||
    /^[A-Za-z0-9_$.\[\] ]*(\}\}\}?)/.test(source.slice(at));
  const forwardPath = /^[A-Za-z0-9_$.\[\]]*/.exec(source.slice(at))?.[0] ?? '';
  const replaceEnd = at + forwardPath.length;
  const afterPath = source.slice(replaceEnd);
  if (afterPath !== '' && !afterPath.startsWith('}') && !/^[\s|]/.test(afterPath)) return [];

  const pipeIndex = inner.lastIndexOf('|');
  if (pipeIndex !== -1) {
    const partial = inner.slice(pipeIndex + 1).trim();
    if (!/^[A-Za-z]*$/.test(partial)) return [];
    const replaceStart = innerStart + pipeIndex + 1 + (inner.slice(pipeIndex + 1).length - inner.slice(pipeIndex + 1).trimStart().length);
    return FORMATTER_NAMES.filter((name) => name.startsWith(partial.toLowerCase()))
      .slice(0, options.limit ?? 50)
      .map((name) => ({
        label: name,
        path: inner.slice(0, pipeIndex).trim(),
        kind: 'formatter' as const,
        detail: 'formatter',
        insertText: name,
        replaceStart,
        replaceEnd: at,
      }));
  }

  const partial = inner.trim();
  if (partial !== '' && parseVariablePath(partial).diagnostics.length > 0 && !partial.endsWith('.')) {
    // A partial path may be a prefix of a valid path; reject only
    // characters that can never appear in one.
    if (!/^[A-Za-z_$][A-Za-z0-9_$.[\]]*$/.test(partial)) return [];
  }
  if (/[^A-Za-z0-9_$.\[\] ]/.test(inner)) return [];

  const isTemplate =
    typeof declarationsOrTemplate === 'object' &&
    declarationsOrTemplate !== null &&
    'declarations' in declarationsOrTemplate;
  const declarations = isTemplate
    ? (declarationsOrTemplate as DeckTemplate).declarations
    : (declarationsOrTemplate as Record<string, VariableDeclaration>);
  const discovered = isTemplate
    ? [
        ...(declarationsOrTemplate as DeckTemplate).dependencies,
        ...(declarationsOrTemplate as DeckTemplate).placeholders
          .filter((p) => !p.literal && !p.malformed)
          .map((p) => p.normalizedPath),
      ]
    : [];
  const candidates = new Map<string, VariableDeclaration | undefined>();
  for (const [path, declaration] of Object.entries(declarations)) candidates.set(path, declaration);
  for (const path of [...discovered, ...(options.paths ?? [])]) {
    if (!candidates.has(path)) candidates.set(path, undefined);
  }
  if (options.values !== undefined) {
    for (const path of valuePaths(options.values)) {
      if (!candidates.has(path)) candidates.set(path, undefined);
    }
  }

  const replaceStart = innerStart + (inner.length - inner.trimStart().length);
  const out: PlaceholderCompletion[] = [];
  for (const [path, declaration] of candidates) {
    if (parseVariablePath(path).diagnostics.length > 0) continue;
    if (!path.toLowerCase().startsWith(partial.toLowerCase())) continue;
    const detailParts = [
      declaration?.label,
      declaration?.type,
      declaration?.required === true ? 'required' : undefined,
    ].filter(Boolean);
    out.push({
      label: path,
      path,
      kind: triple ? 'markdown' : 'value',
      ...(detailParts.length > 0 ? { detail: detailParts.join(' · ') } : {}),
      insertText: hasClosingAhead ? path : `${path}${closing}`,
      replaceStart,
      replaceEnd,
    });
    if (out.length >= (options.limit ?? 50)) break;
  }
  return out;
}

// --- Local-file connector ---------------------------------------------------

/** A host-supplied local file (browser `File` satisfies this). */
export interface FileVariableSource {
  text(): Promise<string>;
  name?: string;
  size?: number;
}

export interface FileVariablesAdapterOptions {
  file?: FileVariableSource;
  /**
   * Map the whole file text to one variable path (Markdown/CSS
   * fragment files). Without it, the file must be a JSON object
   * of values.
   */
  path?: string;
  declaredOnly?: boolean;
  maxChars?: number;
}

export interface FileVariablesAdapterHandle extends VariableAdapterHandle {
  /** Load (or replace) the file now. Explicit load starts the adapter. */
  load(file?: FileVariableSource): Promise<void>;
}

/**
 * Local-file connector: JSON values, or raw Markdown/CSS text
 * bound to one declared path. Read/parse failures keep last-good
 * values with a diagnostic; file contents and paths never appear
 * in diagnostics.
 */
export function fileVariablesAdapter(
  target: VariablesPanelTarget,
  options: FileVariablesAdapterOptions = {},
): FileVariablesAdapterHandle {
  const source = {};
  const maxChars = options.maxChars ?? DEFAULT_SNAPSHOT_MAX_CHARS;
  let running = false;
  let generation = 0;
  let file = options.file;
  let lastValues: VariableValues = {};
  let lastDiagnostics: VariableDiagnostic[] = [];

  const push = (values: VariableValues, diagnostics: VariableDiagnostic[]): void => {
    target.setAdapterVariables(source, values, {
      diagnostics,
      onDeclarationsChange: () => {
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

  const fail = (diag: VariableDiagnostic): void => {
    lastDiagnostics = [diag];
    push(lastValues, lastDiagnostics);
  };

  const load = async (next?: FileVariableSource): Promise<void> => {
    if (next !== undefined) file = next;
    if (!running) {
      running = true;
      push(lastValues, lastDiagnostics);
    }
    const gen = ++generation;
    if (file === undefined) {
      fail(diagnostic('adapter-file-missing', 'No local file has been chosen; last-good values kept.'));
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      if (gen === generation && running) {
        fail(diagnostic('adapter-file-unreadable', 'Local file could not be read; last-good values kept.'));
      }
      return;
    }
    if (gen !== generation || !running) return;
    if (text.length > maxChars) {
      fail(diagnostic('adapter-file-too-large', 'Local file exceeds the size cap; last-good values kept.'));
      return;
    }
    let raw: VariableValues;
    if (options.path !== undefined) {
      const parsed = parseVariablePath(options.path);
      if (parsed.diagnostics.length > 0 || parsed.segments.length === 0) {
        fail(diagnostic('invalid-adapter-path', 'Local file target is not a valid variable path.'));
        return;
      }
      raw = setVariablePath({}, parsed.segments, text);
    } else {
      let payload: unknown;
      try {
        payload = JSON.parse(text) as unknown;
      } catch {
        fail(diagnostic('adapter-invalid-json', 'Local file is not valid JSON; last-good values kept.'));
        return;
      }
      if (!isVariableRecord(payload)) {
        fail(diagnostic('adapter-invalid-payload', 'Local file JSON is not a values object; last-good values kept.'));
        return;
      }
      raw = payload;
    }
    const coerced = coerceAdapterValues(raw, target.variableDeclarations, {
      declaredOnly: options.declaredOnly,
    });
    lastValues = coerced.values;
    lastDiagnostics = coerced.diagnostics;
    push(lastValues, lastDiagnostics);
  };

  const handle: FileVariablesAdapterHandle = {
    get running() {
      return running;
    },
    start() {
      if (running) return;
      running = true;
      push(lastValues, lastDiagnostics);
      if (file !== undefined) void load();
    },
    stop() {
      running = false;
      generation += 1;
    },
    dispose() {
      handle.stop();
      lastValues = {};
      lastDiagnostics = [];
      target.clearAdapterVariables(source);
    },
    refresh() {
      if (!running) return Promise.resolve();
      return load();
    },
    load,
  };
  return handle;
}

// --- Connector wiring -------------------------------------------------------

export interface VariableConnectorConfig {
  /** URL-query connector (`true` for page query defaults). Never put secrets in URLs. */
  url?: UrlQueryAdapterOptions | true;
  /** JSON fetch/polling connector. Host supplies URL/headers/auth. */
  json?: JsonPollingAdapterOptions;
  /** Local-file connector. */
  file?: FileVariablesAdapterOptions | true;
  /** Form connector: the variables panel bound to this deck. */
  form?: WalkdownVariablesPanelElement;
}

export interface VariableConnectorsHandle extends VariableAdapterHandle {
  handles: {
    url?: VariableAdapterHandle;
    json?: VariableAdapterHandle;
    file?: FileVariablesAdapterHandle;
    form?: VariableAdapterHandle;
  };
}

/**
 * Wire the connectors a surface supports through one lifecycle.
 * Start order is registration order (URL, JSON, file), so §12.3
 * precedence is predictable; form edits are explicit updates and
 * win over every connector. Stop freezes last-good values;
 * dispose removes every layer and unbinds the form.
 */
export function wireVariableConnectors(
  target: VariablesPanelTarget,
  config: VariableConnectorConfig,
): VariableConnectorsHandle {
  const handles: VariableConnectorsHandle['handles'] = {};
  if (config.url !== undefined) {
    handles.url = urlQueryAdapter(target, config.url === true ? {} : config.url);
  }
  if (config.json !== undefined) handles.json = jsonPollingAdapter(target, config.json);
  if (config.file !== undefined) {
    handles.file = fileVariablesAdapter(target, config.file === true ? {} : config.file);
  }
  if (config.form !== undefined) {
    const panel = config.form;
    let formRunning = false;
    handles.form = {
      get running() {
        return formRunning;
      },
      start() {
        formRunning = true;
        panel.deck = target;
      },
      stop() {
        formRunning = false;
        panel.setPreview(null);
      },
      dispose() {
        formRunning = false;
        panel.dispose();
      },
      refresh() {
        panel.refresh();
      },
    };
  }
  const all = Object.values(handles) as VariableAdapterHandle[];
  let running = false;
  return {
    handles,
    get running() {
      return running;
    },
    start() {
      if (running) return;
      running = true;
      for (const handle of all) handle.start();
    },
    stop() {
      if (!running) return;
      running = false;
      for (const handle of all) handle.stop();
    },
    dispose() {
      running = false;
      for (const handle of all) handle.dispose();
    },
    async refresh() {
      if (!running) return;
      await Promise.all(all.map((handle) => handle.refresh()));
    },
  };
}

// --- Variables panel element ------------------------------------------------

const PANEL_CSS = `
:host { display: block; color: var(--wd-color-ink, #1c2430); font-family: var(--wd-font-family-body, system-ui, sans-serif); }
.wd-vars { background: var(--wd-color-panel, #ffffff); border: 1px solid var(--wd-color-border, #c9d2dc); border-radius: var(--wd-radius-panel, 12px); padding: 1rem; }
h2 { font-size: 1rem; margin: 0 0 0.25rem; }
.wd-vars-status { color: var(--wd-color-muted, #5a6a7a); font-size: 0.85rem; margin: 0 0 0.75rem; }
.wd-vars-row { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: end; margin-bottom: 0.75rem; }
.wd-vars-field { margin-bottom: 0.9rem; }
label { display: block; font-weight: 600; margin-bottom: 0.2rem; }
.wd-vars-meta, .wd-vars-desc { color: var(--wd-color-muted, #5a6a7a); font-size: 0.8rem; margin: 0.15rem 0; }
input, select, textarea { box-sizing: border-box; width: 100%; padding: 0.45rem 0.55rem; border: 1px solid var(--wd-color-border, #c9d2dc); border-radius: 8px; background: var(--wd-color-bg, #ffffff); color: inherit; font: inherit; }
input[type="checkbox"] { width: auto; }
textarea { min-height: 5rem; }
[aria-invalid="true"] { border-color: var(--wd-color-danger, #b3261e); }
button { padding: 0.45rem 0.8rem; border: 1px solid var(--wd-color-border, #c9d2dc); border-radius: 8px; background: var(--wd-color-bg, #ffffff); color: inherit; font: inherit; cursor: pointer; }
button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--wd-color-accent, #2e7d6b); outline-offset: 2px; }
.wd-vars-diagnostics { color: var(--wd-color-danger, #b3261e); font-size: 0.85rem; margin: 0.25rem 0 0; padding-left: 1.1rem; }
.wd-vars-summary { margin-top: 0.75rem; }
`;

interface FieldRefs {
  model: VariableFieldModel;
  input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  diagnosticsEl: HTMLUListElement;
  metaEl: HTMLElement;
}

const PanelBase = (typeof HTMLElement !== 'undefined'
  ? HTMLElement
  : class {}) as typeof HTMLElement;

let panelCounter = 0;

/**
 * `<walkdown-variables-panel>`: opt-in editor form generated from
 * the deck's declarations. Bind with the `deck` property or a
 * `for="<deck-id>"` attribute. Edits push through `setVariable`,
 * preserving presenter place; invalid input diagnoses inline and
 * never overwrites the last-good value. Preview sets and the
 * offline snapshot layer below live values.
 */
export class WalkdownVariablesPanelElement extends PanelBase {
  static observedAttributes = ['for', 'snapshot-key', 'restore-snapshot'];

  private shadow: ShadowRoot;
  private rootEl: HTMLElement;
  private statusEl: HTMLElement;
  private previewRowEl: HTMLElement;
  private previewSelectEl: HTMLSelectElement;
  private snapshotRowEl: HTMLElement;
  private fieldsEl: HTMLElement;
  private summaryEl: HTMLUListElement;
  private instanceId = ++panelCounter;

  private _deck: VariablesPanelTarget | null = null;
  private _previewSets: PreviewDataSet[] = [];
  private _previewName: string | null = null;
  private _previewSource = {};
  private _previewDiagnostics: VariableDiagnostic[] = [];
  private _snapshotSource = {};
  private _snapshotDiagnostics: VariableDiagnostic[] = [];
  private _snapshotStatus = '';
  private _snapshotKey: string | null = null;
  private _snapshotStorage: SnapshotStorage | null = null;
  private _restoreOnConnect = false;
  private _restoreAttemptedFor = '';
  private _localDiagnostics = new Map<string, VariableDiagnostic[]>();
  private _fields = new Map<string, FieldRefs>();
  private _fieldsSignature = '';
  private _onDeckEvent: EventListener = () => this.refresh();

  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = PANEL_CSS;
    this.rootEl = document.createElement('section');
    this.rootEl.className = 'wd-vars';
    this.rootEl.setAttribute('aria-label', 'Deck variables');
    const heading = document.createElement('h2');
    heading.textContent = 'Variables';
    this.statusEl = document.createElement('p');
    this.statusEl.className = 'wd-vars-status';
    this.statusEl.setAttribute('role', 'status');
    this.statusEl.setAttribute('aria-live', 'polite');

    this.previewRowEl = document.createElement('div');
    this.previewRowEl.className = 'wd-vars-row';
    const previewLabel = document.createElement('label');
    previewLabel.textContent = 'Preview data';
    previewLabel.htmlFor = `wd-vars-preview-${this.instanceId}`;
    this.previewSelectEl = document.createElement('select');
    this.previewSelectEl.id = previewLabel.htmlFor;
    this.previewSelectEl.addEventListener('change', () => {
      this.setPreview(this.previewSelectEl.value === '' ? null : this.previewSelectEl.value);
    });
    this.previewRowEl.append(previewLabel, this.previewSelectEl);

    this.snapshotRowEl = document.createElement('div');
    this.snapshotRowEl.className = 'wd-vars-row';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.textContent = 'Save offline snapshot';
    saveBtn.addEventListener('click', () => this.saveSnapshot());
    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.textContent = 'Restore snapshot';
    restoreBtn.addEventListener('click', () => this.restoreSnapshot());
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.textContent = 'Clear snapshot';
    clearBtn.addEventListener('click', () => this.clearSnapshot());
    this.snapshotRowEl.append(saveBtn, restoreBtn, clearBtn);

    const form = document.createElement('form');
    form.noValidate = true;
    form.addEventListener('submit', (event) => event.preventDefault());
    this.fieldsEl = document.createElement('div');
    form.appendChild(this.fieldsEl);
    this.summaryEl = document.createElement('ul');
    this.summaryEl.className = 'wd-vars-diagnostics wd-vars-summary';
    this.rootEl.append(
      heading,
      this.statusEl,
      this.previewRowEl,
      this.snapshotRowEl,
      form,
      this.summaryEl,
    );
    this.shadow.append(style, this.rootEl);
    this.refresh();
  }

  connectedCallback(): void {
    if (this._deck === null) {
      const forId = this.getAttribute('for');
      if (forId !== null && forId !== '') {
        const root = this.getRootNode() as Document | ShadowRoot;
        const found = root.getElementById?.(forId) ?? document.getElementById(forId);
        if (found !== null) this.deck = found as unknown as VariablesPanelTarget;
      }
    }
    this.refresh();
    this.maybeAutoRestore();
  }

  disconnectedCallback(): void {
    this.unbindDeck();
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (name === 'snapshot-key') this._snapshotKey = value;
    if (name === 'restore-snapshot') this._restoreOnConnect = value !== null;
    if (name === 'for' && this.isConnected) this.connectedCallback();
    this.refresh();
    this.maybeAutoRestore();
  }

  /** The bound deck element (or any target with the renderer variables API). */
  get deck(): VariablesPanelTarget | null {
    return this._deck;
  }
  set deck(target: VariablesPanelTarget | null) {
    if (target === this._deck) {
      this.refresh();
      return;
    }
    if (this._deck !== null) {
      this.unbindDeck();
      this._deck.clearAdapterVariables(this._previewSource);
      this._deck.clearAdapterVariables(this._snapshotSource);
    }
    this._deck = target;
    this._previewName = null;
    this._previewDiagnostics = [];
    this._snapshotDiagnostics = [];
    this._snapshotStatus = '';
    this._localDiagnostics.clear();
    this._fieldsSignature = '';
    if (target !== null) {
      target.addEventListener('variables-change', this._onDeckEvent);
      target.addEventListener('variables-diagnostics', this._onDeckEvent);
    }
    this.refresh();
    this.maybeAutoRestore();
  }

  /** Named sample/preview sets. Switching layers below live values; it never overwrites them. */
  get previewSets(): PreviewDataSet[] {
    return this._previewSets.map((set) => ({ name: set.name, values: cloneVariables(set.values) }));
  }
  set previewSets(sets: PreviewDataSet[]) {
    const seen = new Set<string>();
    this._previewSets = (Array.isArray(sets) ? sets : [])
      .filter((set) => typeof set?.name === 'string' && set.name.trim() !== '' && isVariableRecord(set.values))
      .filter((set) => {
        if (seen.has(set.name)) return false;
        seen.add(set.name);
        return true;
      })
      .map((set) => ({ name: set.name, values: cloneVariables(set.values) }));
    if (this._previewName !== null && !seen.has(this._previewName)) this.setPreview(null);
    this.refresh();
  }

  get previewName(): string | null {
    return this._previewName;
  }

  /** Storage key for the offline snapshot; setting it shows snapshot controls. */
  get snapshotKey(): string | null {
    return this._snapshotKey;
  }
  set snapshotKey(key: string | null) {
    this._snapshotKey = key;
    this.refresh();
    this.maybeAutoRestore();
  }

  /** Injectable snapshot storage (defaults to localStorage). */
  get snapshotStorage(): SnapshotStorage | null {
    return this._snapshotStorage;
  }
  set snapshotStorage(storage: SnapshotStorage | null) {
    this._snapshotStorage = storage;
    this.refresh();
    this.maybeAutoRestore();
  }

  /** Restore the offline snapshot automatically when a deck binds. */
  get restoreOnConnect(): boolean {
    return this._restoreOnConnect;
  }
  set restoreOnConnect(value: boolean) {
    this._restoreOnConnect = value;
    this.maybeAutoRestore();
  }

  private unbindDeck(): void {
    if (this._deck === null) return;
    this._deck.removeEventListener('variables-change', this._onDeckEvent);
    this._deck.removeEventListener('variables-diagnostics', this._onDeckEvent);
  }

  private maybeAutoRestore(): void {
    if (!this._restoreOnConnect || this._deck === null || this._snapshotKey === null) return;
    const stamp = `${this._snapshotKey}`;
    if (this._restoreAttemptedFor === stamp) return;
    this._restoreAttemptedFor = stamp;
    this.restoreSnapshot();
  }

  /**
   * Switch the preview/sample set (`null` for live values only).
   * Preview values layer below host values and explicit edits, so
   * switching can never clobber live data.
   */
  setPreview(name: string | null): boolean {
    if (this._deck === null) {
      this._previewName = name;
      this.refresh();
      return name === null;
    }
    if (name === null) {
      this._previewName = null;
      this._previewDiagnostics = [];
      this._deck.clearAdapterVariables(this._previewSource);
      this.refresh();
      this.dispatchEvent(
        new CustomEvent('preview-change', { detail: { name: null }, bubbles: true, composed: true }),
      );
      return true;
    }
    const set = this._previewSets.find((candidate) => candidate.name === name);
    if (set === undefined) {
      this._previewDiagnostics = [
        diagnostic('preview-set-unknown', 'That preview data set does not exist.'),
      ];
      this.refresh();
      return false;
    }
    const coerced = coerceAdapterValues(set.values, this._deck.variableDeclarations);
    this._previewName = name;
    this._previewDiagnostics = coerced.diagnostics;
    // Clear first so the preview layer re-registers after any
    // snapshot layer and wins over it (live values still win).
    this._deck.clearAdapterVariables(this._previewSource);
    this._deck.setAdapterVariables(this._previewSource, coerced.values, {
      diagnostics: coerced.diagnostics,
      onDeclarationsChange: () => {
        if (this._previewName === name) this.setPreview(name);
        this.refresh();
      },
    });
    this.refresh();
    this.dispatchEvent(
      new CustomEvent('preview-change', { detail: { name }, bubbles: true, composed: true }),
    );
    return true;
  }

  /** Save current supplied values as the offline snapshot (secrets excluded). */
  saveSnapshot(values?: Record<string, DeckVariableValue>): SaveSnapshotResult {
    const supplied = values ?? this._deck?.suppliedVariables ?? this._deck?.variables ?? {};
    const result = saveOfflineVariablesSnapshot(
      this._snapshotStorage,
      this._snapshotKey ?? '',
      supplied,
    );
    this._snapshotDiagnostics = result.diagnostics;
    this._snapshotStatus =
      result.snapshot === null
        ? 'Offline snapshot was not saved.'
        : `Offline snapshot saved ${result.snapshot.savedAt}. Secret values excluded.`;
    this.refresh();
    if (result.snapshot !== null) {
      this.dispatchEvent(
        new CustomEvent('snapshot-saved', {
          detail: { savedAt: result.snapshot.savedAt, excludedPaths: result.excludedPaths },
          bubbles: true,
          composed: true,
        }),
      );
    }
    return result;
  }

  /** Restore the offline snapshot below live values, with stale state shown. */
  restoreSnapshot(): RestoreSnapshotResult | null {
    if (this._deck === null) return null;
    this._deck.clearAdapterVariables(this._snapshotSource);
    const result = restoreOfflineVariablesSnapshot(
      this._deck,
      this._snapshotStorage,
      this._snapshotKey ?? '',
      { source: this._snapshotSource },
    );
    this._snapshotDiagnostics = result.diagnostics;
    this._snapshotStatus =
      result.snapshot === null
        ? 'No offline snapshot to restore.'
        : `Offline snapshot from ${result.snapshot.savedAt} — stale; live values win when they arrive.`;
    this.refresh();
    if (result.applied) {
      this.dispatchEvent(
        new CustomEvent('snapshot-restored', {
          detail: {
            savedAt: result.snapshot?.savedAt,
            stale: result.stale,
            excludedPaths: result.excludedPaths,
          },
          bubbles: true,
          composed: true,
        }),
      );
    }
    return result;
  }

  /** Remove the stored snapshot and its layer. */
  clearSnapshot(): void {
    this._snapshotDiagnostics = clearOfflineVariablesSnapshot(
      this._snapshotStorage,
      this._snapshotKey ?? '',
    );
    this._deck?.clearAdapterVariables(this._snapshotSource);
    this._snapshotStatus = 'Offline snapshot cleared.';
    this.refresh();
  }

  /** Clear preview/snapshot layers and unbind from the deck. Explicit edits stay. */
  dispose(): void {
    if (this._deck !== null) {
      this._deck.clearAdapterVariables(this._previewSource);
      this._deck.clearAdapterVariables(this._snapshotSource);
    }
    this._previewName = null;
    this.deck = null;
  }

  /** Re-read declarations, values, and diagnostics from the deck. Call after `deck.markdown` changes. */
  refresh(): void {
    const deck = this._deck;
    this.previewRowEl.hidden = this._previewSets.length === 0;
    this.snapshotRowEl.hidden = this._snapshotKey === null;
    const previewValue = this._previewName ?? '';
    const previewSignature = this._previewSets.map((set) => set.name).join('\u0000');
    if (this.previewSelectEl.dataset.signature !== previewSignature) {
      this.previewSelectEl.dataset.signature = previewSignature;
      this.previewSelectEl.replaceChildren();
      const liveOption = document.createElement('option');
      liveOption.value = '';
      liveOption.textContent = 'Live values';
      this.previewSelectEl.appendChild(liveOption);
      for (const set of this._previewSets) {
        const option = document.createElement('option');
        option.value = set.name;
        option.textContent = set.name;
        this.previewSelectEl.appendChild(option);
      }
    }
    if (this.shadow.activeElement !== this.previewSelectEl) {
      this.previewSelectEl.value = previewValue;
    }

    if (deck === null) {
      this.statusEl.textContent = 'Connect a deck to edit its variables.';
      this.fieldsEl.replaceChildren();
      this._fields.clear();
      this._fieldsSignature = '';
      this.summaryEl.replaceChildren();
      return;
    }

    const declarations = deck.variableDeclarations;
    const supplied = deck.suppliedVariables ?? deck.variables;
    const diagnostics = dedupeDiagnostics([
      ...deck.variableDiagnostics,
      ...this._previewDiagnostics,
      ...this._snapshotDiagnostics,
    ]);
    const models = variableFieldModels(declarations, supplied, diagnostics);
    const signature = JSON.stringify(declarations);
    if (signature !== this._fieldsSignature) {
      this._fieldsSignature = signature;
      this.buildFields(models);
    }
    this.updateFields(models, declarations);

    const fieldPaths = new Set(models.map((m) => m.path));
    const summary = diagnostics.filter(
      (d) => d.path === undefined || ![...fieldPaths].some((p) => diagnosticsForPath([d], p).length > 0),
    );
    this.summaryEl.replaceChildren(
      ...summary.map((d) => {
        const li = document.createElement('li');
        li.textContent = d.message;
        return li;
      }),
    );
    const previewNote =
      this._previewName === null
        ? ''
        : ` Previewing "${this._previewName}" below live values.`;
    this.statusEl.textContent =
      models.length === 0
        ? `This deck declares no variables.${previewNote} ${this._snapshotStatus}`.trim()
        : `${models.length} declared variable${models.length === 1 ? '' : 's'}.${previewNote} ${this._snapshotStatus}`.trim();
  }

  private buildFields(models: VariableFieldModel[]): void {
    this.fieldsEl.replaceChildren();
    this._fields.clear();
    models.forEach((model, index) => {
      const wrap = document.createElement('div');
      wrap.className = 'wd-vars-field';
      wrap.dataset.path = model.path;
      const id = `wd-vars-${this.instanceId}-${index}`;
      const label = document.createElement('label');
      label.htmlFor = id;
      label.textContent = model.required ? `${model.label} *` : model.label;
      const meta = document.createElement('p');
      meta.className = 'wd-vars-meta';
      meta.id = `${id}-meta`;
      const desc = document.createElement('p');
      desc.className = 'wd-vars-desc';
      desc.id = `${id}-desc`;
      desc.textContent = model.description ?? '';
      desc.hidden = model.description === undefined;
      const diagnosticsEl = document.createElement('ul');
      diagnosticsEl.className = 'wd-vars-diagnostics';
      diagnosticsEl.id = `${id}-diagnostics`;

      let input: FieldRefs['input'];
      if (model.type === 'boolean') {
        input = document.createElement('input');
        input.type = 'checkbox';
      } else if (model.type === 'enum') {
        input = document.createElement('select');
      } else if (
        model.type === 'markdown' ||
        model.type === 'css' ||
        model.type === 'array' ||
        model.type === 'object' ||
        model.type === 'any' ||
        model.type === 'stylesheet-list'
      ) {
        input = document.createElement('textarea');
        input.rows = model.type === 'markdown' || model.type === 'css' ? 6 : 4;
        input.spellcheck = false;
      } else {
        input = document.createElement('input');
        input.type = model.secret
          ? 'password'
          : model.type === 'number'
            ? 'number'
            : model.type === 'date'
              ? 'date'
              : model.type === 'url'
                ? 'url'
                : 'text';
        if (model.type === 'number') input.step = 'any';
        if (model.secret) input.autocomplete = 'off';
      }
      input.id = id;
      input.dataset.path = model.path;
      input.setAttribute('aria-describedby', `${meta.id} ${desc.id} ${diagnosticsEl.id}`);
      if (model.required) input.required = true;

      const apply = (): void => this.applyField(model.path);
      if (input instanceof HTMLTextAreaElement) {
        input.addEventListener('change', apply);
      } else {
        input.addEventListener('input', apply);
        input.addEventListener('change', apply);
      }
      input.addEventListener('keydown', ((event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          this._localDiagnostics.delete(model.path);
          const deck = this._deck;
          if (deck !== null) {
            const declaration = deck.variableDeclarations[model.path];
            const supplied = deck.suppliedVariables ?? deck.variables;
            const resolved = resolveVariablePath(supplied, model.path);
            const current = resolved.found ? resolved.value : declaration?.default;
            if (input instanceof HTMLInputElement && input.type === 'checkbox') {
              input.checked = current === true;
            } else {
              input.value = formatVariableFieldValue(current, declaration);
            }
          }
          this.refresh();
        }
      }) as EventListener);

      wrap.append(label, input, meta, desc, diagnosticsEl);
      if (model.default !== undefined) {
        const reset = document.createElement('button');
        reset.type = 'button';
        reset.textContent = 'Reset to default';
        reset.dataset.resetFor = model.path;
        reset.addEventListener('click', () => {
          this._localDiagnostics.delete(model.path);
          this._deck?.setVariable(model.path, cloneVariables({ v: model.default as DeckVariableValue }).v as DeckVariableValue);
          this.refresh();
        });
        wrap.appendChild(reset);
      }
      this.fieldsEl.appendChild(wrap);
      this._fields.set(model.path, { model, input, diagnosticsEl, metaEl: meta });
    });
  }

  private updateFields(
    models: VariableFieldModel[],
    declarations: Record<string, VariableDeclaration>,
  ): void {
    const active = this.shadow.activeElement;
    for (const model of models) {
      const refs = this._fields.get(model.path);
      if (refs === undefined) continue;
      refs.model = model;
      const declaration = declarations[model.path];
      const defaultText =
        model.default === undefined
          ? 'no default'
          : model.secret
            ? 'default set'
            : `default ${formatVariableFieldValue(model.default, declaration)}`;
      refs.metaEl.textContent = `${model.path} · ${model.type} · ${model.required ? 'required' : 'optional'} · ${defaultText}`;
      const input = refs.input;
      if (input instanceof HTMLSelectElement) {
        const current = formatVariableFieldValue(model.value ?? model.default, declaration);
        const optionsSignature = `${model.required}:${(declaration?.values ?? []).join('\u0000')}:${current === ''}`;
        if (input.dataset.signature !== optionsSignature) {
          input.dataset.signature = optionsSignature;
          input.replaceChildren();
          if (!model.required || current === '') {
            const empty = document.createElement('option');
            empty.value = '';
            empty.textContent = model.required ? 'Choose…' : '(none)';
            input.appendChild(empty);
          }
          for (const value of declaration?.values ?? []) {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = value;
            input.appendChild(option);
          }
        }
        if (active !== input) input.value = current;
      } else if (input instanceof HTMLInputElement && input.type === 'checkbox') {
        if (active !== input) input.checked = (model.value ?? model.default) === true;
      } else if (active !== input) {
        input.value = formatVariableFieldValue(model.value ?? model.default, declaration);
      }
      if (input instanceof HTMLInputElement && model.type === 'number') {
        if (declaration?.min !== undefined) input.min = String(declaration.min);
        if (declaration?.max !== undefined) input.max = String(declaration.max);
      }
      const fieldDiagnostics = dedupeDiagnostics([
        ...model.diagnostics,
        ...(this._localDiagnostics.get(model.path) ?? []),
      ]);
      input.setAttribute(
        'aria-invalid',
        fieldDiagnostics.some((d) => d.severity === 'error') ? 'true' : 'false',
      );
      refs.diagnosticsEl.replaceChildren(
        ...fieldDiagnostics.map((d) => {
          const li = document.createElement('li');
          li.textContent = d.message;
          return li;
        }),
      );
    }
  }

  private applyField(path: string): void {
    const deck = this._deck;
    const refs = this._fields.get(path);
    if (deck === null || refs === undefined) return;
    const declaration = deck.variableDeclarations[path];
    const raw =
      refs.input instanceof HTMLInputElement && refs.input.type === 'checkbox'
        ? refs.input.checked
        : refs.input.value;
    // An untouched empty optional field is not an edit.
    if (raw === '' && declaration?.required !== true && refs.model.value === undefined) {
      this._localDiagnostics.delete(path);
      this.refresh();
      return;
    }
    const parsed = parseVariableFieldValue(raw, declaration, path);
    if (!parsed.ok || parsed.value === undefined) {
      this._localDiagnostics.set(path, parsed.diagnostics);
      this.refresh();
      return;
    }
    this._localDiagnostics.delete(path);
    deck.setVariable(path, parsed.value);
    this.dispatchEvent(
      new CustomEvent('variables-panel-change', {
        detail: { path },
        bubbles: true,
        composed: true,
      }),
    );
    this.refresh();
  }
}

/** Register `<walkdown-variables-panel>` if not already defined. Safe to call twice. */
export function defineWalkdownVariablesPanel(): void {
  if (
    typeof customElements !== 'undefined' &&
    customElements.get('walkdown-variables-panel') === undefined
  ) {
    customElements.define('walkdown-variables-panel', WalkdownVariablesPanelElement);
  }
}

defineWalkdownVariablesPanel();
