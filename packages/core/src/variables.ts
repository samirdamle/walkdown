/**
 * Deck variables foundations (spec §12, issue #304): types,
 * declaration parsing, placeholder scanning, path resolution,
 * safe formatters, validation, diagnostics, and dependency
 * extraction.
 *
 * This module deliberately stops before context-aware compilation
 * into a resolved Deck (#305) and before any renderer/live-update
 * behaviour (#306). It is pure and zero-dependency: no DOM, no
 * network, no fetching, and no evaluation of host code.
 */

import { isSafeLinkUrl } from './markdown.js';

export type DeckVariableValue =
  | string
  | number
  | boolean
  | null
  | DeckVariableValue[]
  | { [key: string]: DeckVariableValue };

export type VariableType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'date'
  | 'enum'
  | 'object'
  | 'array'
  | 'any'
  | 'url'
  | 'color'
  | 'class-list'
  | 'stylesheet-list'
  | 'markdown'
  | 'css';

export interface VariableDeclaration {
  type?: VariableType;
  label?: string;
  description?: string;
  default?: DeckVariableValue;
  required?: boolean;
  format?: string;
  values?: string[];
  min?: number;
  max?: number;
  pattern?: string;
}

export type VariableDiagnosticSeverity = 'error' | 'warning' | 'info';

export interface VariableSourceRange {
  /** 0-based offset of the first character. */
  start: number;
  /** 0-based offset just after the last character. */
  end: number;
  /** 1-based line of `start`. */
  line: number;
  /** 1-based column of `start`. */
  column: number;
}

export type PlaceholderContext =
  | 'frontmatter'
  | 'frontmatter-list'
  | 'marker'
  | 'background'
  | 'video-url'
  | 'text'
  | 'heading'
  | 'notes'
  | 'link-destination'
  | 'image-destination'
  | 'alt-text'
  | 'link-title'
  | 'image-title'
  | 'css-value'
  | 'css-selector'
  | 'css-fragment'
  | 'markdown-fragment'
  | 'code';

export interface VariableDiagnostic {
  code: string;
  severity: VariableDiagnosticSeverity;
  path?: string;
  message: string;
  source?: VariableSourceRange;
  context?: PlaceholderContext | string;
}

export type VariablePathSegment = string | number;

export interface ParsedVariablePath {
  /** The path as authored, trimmed. */
  path: string;
  /** Normalised dot form (`items[0].title` -> `items.0.title`). */
  normalizedPath: string;
  segments: VariablePathSegment[];
  diagnostics: VariableDiagnostic[];
}

export interface VariableFormatter {
  name: string;
  args: string[];
  raw: string;
}

export type PlaceholderKind = 'value' | 'markdown';

export interface PlaceholderRef {
  kind: PlaceholderKind;
  /** The full placeholder text, including braces and any escape backslash. */
  raw: string;
  /** The path as authored, trimmed; '' when no path could be read. */
  path: string;
  normalizedPath: string;
  segments: VariablePathSegment[];
  formatters: VariableFormatter[];
  context: PlaceholderContext;
  source: VariableSourceRange;
  /** Escaped or code-literal placeholders are reported but never resolved. */
  literal: boolean;
  /** Malformed/reserved placeholders are reported and never resolved. */
  malformed: boolean;
}

export interface DeckTemplate {
  source: string;
  declarations: Record<string, VariableDeclaration>;
  placeholders: PlaceholderRef[];
  diagnostics: VariableDiagnostic[];
  /** Normalised paths of active, well-formed placeholders, first-use order. */
  dependencies: string[];
}

export interface VariableResolveOptions {
  /** BCP-47 locale for number/date formatters. Default `en-US` (deterministic). */
  locale?: string;
  /** IANA time zone for date/time formatters. Default `UTC` (deterministic). */
  timeZone?: string;
}

export interface VariablePathResolution {
  found: boolean;
  value?: DeckVariableValue;
  diagnostics: VariableDiagnostic[];
}

export interface VariableFormatResult {
  text: string;
  diagnostics: VariableDiagnostic[];
}

export interface EffectiveVariableValues {
  values: Record<string, DeckVariableValue>;
  diagnostics: VariableDiagnostic[];
}

/** Documented caps (spec §12.6). Exceeding one is a diagnostic, never a throw. */
export const VARIABLE_MAX_DEPTH = 20;
export const VARIABLE_MAX_NODES = 10_000;
export const VARIABLE_MAX_STRING_LENGTH = 100_000;
export const VARIABLE_MAX_ARRAY_LENGTH = 1_000;
export const VARIABLE_MAX_OBJECT_KEYS = 1_000;
export const VARIABLE_MAX_PATTERN_LENGTH = 200;

const VARIABLE_TYPES: readonly VariableType[] = [
  'string',
  'number',
  'boolean',
  'date',
  'enum',
  'object',
  'array',
  'any',
  'url',
  'color',
  'class-list',
  'stylesheet-list',
  'markdown',
  'css',
];

const DECLARATION_FIELDS: readonly string[] = [
  'type',
  'label',
  'description',
  'default',
  'required',
  'format',
  'values',
  'min',
  'max',
  'pattern',
];

const FORMATTER_NAMES: readonly string[] = [
  'number',
  'currency',
  'percent',
  'date',
  'time',
  'datetime',
  'upper',
  'lower',
  'title',
  'default',
  'join',
  'json',
];

const REJECTED_SEGMENTS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const CLASS_TOKEN = /^-?[_a-zA-Z][_a-zA-Z0-9-]*$/;

function diagnostic(
  code: string,
  severity: VariableDiagnosticSeverity,
  message: string,
  extra: Partial<VariableDiagnostic> = {},
): VariableDiagnostic {
  return { code, severity, message, ...extra };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function sourceRange(source: string, start: number, end: number): VariableSourceRange {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < start && i < source.length; i++) {
    if (source[i] === '\n') {
      line++;
      lineStart = i + 1;
    }
  }
  return { start, end, line, column: start - lineStart + 1 };
}

/**
 * Parse a variable path (`customer.name`, `items[0].title`,
 * `items.0.title`). Rejected prototype segments and malformed
 * paths produce diagnostics; this never throws.
 */
export function parseVariablePath(path: string): ParsedVariablePath {
  const authored = path.trim();
  const diagnostics: VariableDiagnostic[] = [];
  const segments: VariablePathSegment[] = [];
  if (authored === '') {
    diagnostics.push(diagnostic('malformed-path', 'error', 'Variable path is empty.'));
    return { path: authored, normalizedPath: '', segments, diagnostics };
  }
  let i = 0;
  let expectSegment = true;
  while (i < authored.length) {
    const ch = authored[i] ?? '';
    if (expectSegment) {
      if (/[0-9]/.test(ch)) {
        const m = /^\d+/.exec(authored.slice(i));
        const text = m?.[0] ?? '';
        segments.push(Number(text));
        i += text.length;
      } else {
        const m = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(authored.slice(i));
        if (m === null) {
          diagnostics.push(
            diagnostic('malformed-path', 'error', `Malformed variable path "${authored}".`, { path: authored }),
          );
          break;
        }
        segments.push(m[0]);
        i += m[0].length;
      }
      expectSegment = false;
      continue;
    }
    if (ch === '.') {
      i++;
      expectSegment = true;
      continue;
    }
    if (ch === '[') {
      const close = authored.indexOf(']', i + 1);
      const inside = close === -1 ? '' : authored.slice(i + 1, close).trim();
      if (close === -1 || !/^\d+$/.test(inside)) {
        diagnostics.push(
          diagnostic('malformed-path', 'error', `Malformed array index in variable path "${authored}".`, {
            path: authored,
          }),
        );
        break;
      }
      segments.push(Number(inside));
      i = close + 1;
      continue;
    }
    diagnostics.push(
      diagnostic('malformed-path', 'error', `Malformed variable path "${authored}".`, { path: authored }),
    );
    break;
  }
  if (expectSegment && diagnostics.length === 0) {
    diagnostics.push(
      diagnostic('malformed-path', 'error', `Malformed variable path "${authored}".`, { path: authored }),
    );
  }
  if (segments.length > 0 && typeof segments[0] === 'number') {
    diagnostics.push(
      diagnostic('malformed-path', 'error', `Variable path "${authored}" must start with a name.`, {
        path: authored,
      }),
    );
  }
  for (const segment of segments) {
    if (typeof segment === 'string' && REJECTED_SEGMENTS.has(segment)) {
      diagnostics.push(
        diagnostic('rejected-path-segment', 'error', `Variable path segment "${segment}" is rejected.`, {
          path: authored,
        }),
      );
    }
  }
  return {
    path: authored,
    normalizedPath: segments.map(String).join('.'),
    segments,
    diagnostics,
  };
}

/**
 * Resolve a path against a value tree, reading only own data
 * properties. Getters are never invoked; prototype chains are
 * never traversed; rejected segments never resolve.
 */
export function resolveVariablePath(
  values: Record<string, DeckVariableValue> | DeckVariableValue,
  path: string | ParsedVariablePath,
): VariablePathResolution {
  const parsed = typeof path === 'string' ? parseVariablePath(path) : path;
  if (parsed.diagnostics.length > 0) return { found: false, diagnostics: [...parsed.diagnostics] };
  let current: unknown = values;
  for (const segment of parsed.segments) {
    if (Array.isArray(current)) {
      const index = typeof segment === 'number' ? segment : /^\d+$/.test(segment) ? Number(segment) : -1;
      if (index < 0 || index >= current.length) {
        return {
          found: false,
          diagnostics: [
            diagnostic('missing-variable', 'warning', `Variable "${parsed.normalizedPath}" was not found.`, {
              path: parsed.normalizedPath,
            }),
          ],
        };
      }
      const desc = Object.getOwnPropertyDescriptor(current, String(index));
      if (desc === undefined || !('value' in desc)) {
        return {
          found: false,
          diagnostics: [
            diagnostic('missing-variable', 'warning', `Variable "${parsed.normalizedPath}" was not found.`, {
              path: parsed.normalizedPath,
            }),
          ],
        };
      }
      current = desc.value;
      continue;
    }
    if (typeof current !== 'object' || current === null) {
      return {
        found: false,
        diagnostics: [
          diagnostic('missing-variable', 'warning', `Variable "${parsed.normalizedPath}" was not found.`, {
            path: parsed.normalizedPath,
          }),
        ],
      };
    }
    const key = String(segment);
    const desc = Object.getOwnPropertyDescriptor(current, key);
    if (desc === undefined) {
      return {
        found: false,
        diagnostics: [
          diagnostic('missing-variable', 'warning', `Variable "${parsed.normalizedPath}" was not found.`, {
            path: parsed.normalizedPath,
          }),
        ],
      };
    }
    if (!('value' in desc)) {
      return {
        found: false,
        diagnostics: [
          diagnostic(
            'getter-not-allowed',
            'error',
            `Variable "${parsed.normalizedPath}" uses a getter, which is never invoked.`,
            { path: parsed.normalizedPath },
          ),
        ],
      };
    }
    current = desc.value;
  }
  return { found: true, value: current as DeckVariableValue, diagnostics: [] };
}

interface ValueTreeState {
  nodes: number;
  seen: WeakSet<object>;
}

/** Validate that a value is bounded JSON-like data (spec §12.6). */
export function validateDeckVariableValue(value: unknown, path = ''): VariableDiagnostic[] {
  const state: ValueTreeState = { nodes: 0, seen: new WeakSet() };
  const diagnostics: VariableDiagnostic[] = [];
  const visit = (current: unknown, currentPath: string, depth: number): void => {
    state.nodes++;
    if (state.nodes > VARIABLE_MAX_NODES) {
      diagnostics.push(
        diagnostic('value-too-large', 'error', 'Variable value exceeds the maximum node count.', {
          path: currentPath || undefined,
        }),
      );
      return;
    }
    if (depth > VARIABLE_MAX_DEPTH) {
      diagnostics.push(
        diagnostic('value-too-deep', 'error', 'Variable value exceeds the maximum depth.', {
          path: currentPath || undefined,
        }),
      );
      return;
    }
    if (current === null || typeof current === 'boolean') return;
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) {
        diagnostics.push(
          diagnostic('invalid-value', 'error', 'Variable numbers must be finite.', {
            path: currentPath || undefined,
          }),
        );
      }
      return;
    }
    if (typeof current === 'string') {
      if (current.length > VARIABLE_MAX_STRING_LENGTH) {
        diagnostics.push(
          diagnostic('value-too-large', 'error', 'Variable string exceeds the maximum length.', {
            path: currentPath || undefined,
          }),
        );
      }
      return;
    }
    if (Array.isArray(current)) {
      if (state.seen.has(current)) {
        diagnostics.push(
          diagnostic('cyclic-value', 'error', 'Variable values must not be cyclic.', {
            path: currentPath || undefined,
          }),
        );
        return;
      }
      if (current.length > VARIABLE_MAX_ARRAY_LENGTH) {
        diagnostics.push(
          diagnostic('value-too-large', 'error', 'Variable array exceeds the maximum length.', {
            path: currentPath || undefined,
          }),
        );
      }
      state.seen.add(current);
      current.forEach((item, index) => visit(item, currentPath ? `${currentPath}.${index}` : String(index), depth + 1));
      state.seen.delete(current);
      return;
    }
    if (isPlainObject(current)) {
      if (state.seen.has(current)) {
        diagnostics.push(
          diagnostic('cyclic-value', 'error', 'Variable values must not be cyclic.', {
            path: currentPath || undefined,
          }),
        );
        return;
      }
      const keys = Object.keys(current);
      if (keys.length > VARIABLE_MAX_OBJECT_KEYS) {
        diagnostics.push(
          diagnostic('value-too-large', 'error', 'Variable object exceeds the maximum key count.', {
            path: currentPath || undefined,
          }),
        );
      }
      state.seen.add(current);
      for (const key of keys) {
        const childPath = currentPath ? `${currentPath}.${key}` : key;
        if (REJECTED_SEGMENTS.has(key)) {
          diagnostics.push(
            diagnostic('rejected-path-segment', 'error', `Variable key "${key}" is rejected.`, { path: childPath }),
          );
          continue;
        }
        const desc = Object.getOwnPropertyDescriptor(current, key);
        if (desc === undefined || !('value' in desc)) {
          diagnostics.push(
            diagnostic('getter-not-allowed', 'error', 'Variable getters are never invoked.', { path: childPath }),
          );
          continue;
        }
        visit(desc.value, childPath, depth + 1);
      }
      state.seen.delete(current);
      return;
    }
    diagnostics.push(
      diagnostic('invalid-value', 'error', 'Variable values must be JSON-like data.', {
        path: currentPath || undefined,
      }),
    );
  };
  visit(value, path, 0);
  return diagnostics;
}

function cloneValue(
  value: DeckVariableValue,
  stack: WeakSet<object> = new WeakSet(),
): DeckVariableValue {
  // Cycle- and getter-safe: hostile host trees are diagnosed by
  // validateDeckVariableValue, and cloning must neither recurse
  // forever nor invoke a getter (spec §12.6). A cycle clones to
  // an empty container rather than a cyclic result.
  if (Array.isArray(value)) {
    if (stack.has(value)) return [];
    const out: DeckVariableValue[] = [];
    stack.add(value);
    for (let i = 0; i < value.length; i++) {
      const desc = Object.getOwnPropertyDescriptor(value, String(i));
      out.push(desc !== undefined && 'value' in desc ? cloneValue(desc.value as DeckVariableValue, stack) : null);
    }
    stack.delete(value);
    return out;
  }
  if (isPlainObject(value)) {
    if (stack.has(value)) return {};
    const out: Record<string, DeckVariableValue> = {};
    stack.add(value);
    for (const key of Object.keys(value)) {
      if (REJECTED_SEGMENTS.has(key)) continue;
      const desc = Object.getOwnPropertyDescriptor(value, key);
      if (desc === undefined || !('value' in desc)) continue;
      out[key] = cloneValue(desc.value as DeckVariableValue, stack);
    }
    stack.delete(value);
    return out;
  }
  return value;
}

function mergeInto(
  target: Record<string, DeckVariableValue>,
  source: Record<string, DeckVariableValue>,
  diagnostics: VariableDiagnostic[],
  prefix: string,
  stack: WeakSet<object> = new WeakSet(),
): void {
  if (stack.has(source)) return;
  stack.add(source);
  for (const key of Object.keys(source)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (REJECTED_SEGMENTS.has(key)) {
      diagnostics.push(
        diagnostic('rejected-path-segment', 'error', `Variable key "${key}" is rejected.`, { path }),
      );
      continue;
    }
    const desc = Object.getOwnPropertyDescriptor(source, key);
    if (desc === undefined || !('value' in desc)) {
      diagnostics.push(
        diagnostic('getter-not-allowed', 'error', 'Variable getters are never invoked.', { path }),
      );
      continue;
    }
    const value = desc.value as DeckVariableValue;
    const existing = target[key];
    if (isPlainObject(existing) && isPlainObject(value)) {
      mergeInto(
        existing as Record<string, DeckVariableValue>,
        value as Record<string, DeckVariableValue>,
        diagnostics,
        path,
        stack,
      );
    } else {
      target[key] = cloneValue(value);
    }
  }
  stack.delete(source);
}

/**
 * Merge value sources by spec §12.3 precedence inputs: declaration
 * defaults, then adapter values in registration order, then host
 * initial values, then explicit host updates. Plain objects merge
 * recursively; arrays and scalars replace. Inputs are not mutated.
 */
export function effectiveDeckVariableValues(input: {
  declarations?: Record<string, VariableDeclaration>;
  adapterValues?: Array<Record<string, DeckVariableValue>>;
  hostValues?: Record<string, DeckVariableValue>;
  updates?: Record<string, DeckVariableValue>;
}): EffectiveVariableValues {
  const diagnostics: VariableDiagnostic[] = [];
  const values: Record<string, DeckVariableValue> = {};
  const defaults: Record<string, DeckVariableValue> = {};
  for (const [name, declaration] of Object.entries(input.declarations ?? {})) {
    if ('default' in declaration && declaration.default !== undefined) defaults[name] = declaration.default;
  }
  const layers = [defaults, ...(input.adapterValues ?? []), input.hostValues ?? {}, input.updates ?? {}];
  for (const layer of layers) {
    diagnostics.push(...validateDeckVariableValue(layer));
    mergeInto(values, layer, diagnostics, '');
  }
  return { values, diagnostics };
}

function splitRespectingQuotes(text: string, separator: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    if (quote !== null) {
      current += ch;
      if (ch === '\\' && i + 1 < text.length) {
        current += text[++i] ?? '';
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === separator) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

function unquote(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      return typeof parsed === 'string' ? parsed : trimmed.slice(1, -1);
    } catch {
      return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

/** Parse a formatter chain (`currency:USD`, `default:"Guest"`, `join:", "`). */
export function parseVariableFormatters(chain: string): {
  formatters: VariableFormatter[];
  diagnostics: VariableDiagnostic[];
} {
  const diagnostics: VariableDiagnostic[] = [];
  const formatters: VariableFormatter[] = [];
  const trimmed = chain.trim();
  if (trimmed === '') return { formatters, diagnostics };
  for (const part of splitRespectingQuotes(trimmed, '|')) {
    const raw = part.trim();
    if (raw === '') {
      diagnostics.push(diagnostic('malformed-formatter', 'error', 'Empty formatter in chain.'));
      continue;
    }
    const colon = raw.indexOf(':');
    const name = (colon === -1 ? raw : raw.slice(0, colon)).trim().toLowerCase();
    const argText = colon === -1 ? '' : raw.slice(colon + 1);
    const args = argText.trim() === '' ? [] : splitRespectingQuotes(argText, ',').map(unquote);
    if (!IDENTIFIER.test(name)) {
      diagnostics.push(diagnostic('malformed-formatter', 'error', `Malformed formatter "${raw}".`));
      continue;
    }
    if (!FORMATTER_NAMES.includes(name)) {
      diagnostics.push(diagnostic('unknown-formatter', 'error', `Unknown formatter "${name}".`));
    }
    formatters.push({ name, args, raw });
  }
  return { formatters, diagnostics };
}

function scalarText(value: DeckVariableValue | undefined): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

function formatterError(name: string, message: string, path?: string): VariableDiagnostic {
  return diagnostic('invalid-formatter-input', 'error', `Formatter "${name}": ${message}`, { path });
}

/**
 * Apply safe formatters left to right. Missing values render empty
 * unless a `default:` formatter supplies a fallback. Invalid input
 * produces diagnostics and empty text; this never throws.
 */
export function formatVariableValue(
  value: DeckVariableValue | undefined,
  formatters: VariableFormatter[] | string,
  options: VariableResolveOptions & { path?: string } = {},
): VariableFormatResult {
  const parsed = typeof formatters === 'string' ? parseVariableFormatters(formatters) : null;
  const chain = parsed?.formatters ?? (formatters as VariableFormatter[]);
  const diagnostics: VariableDiagnostic[] = (parsed?.diagnostics ?? []).map((d) => ({
    ...d,
    path: d.path ?? options.path,
  }));
  const locale = options.locale ?? 'en-US';
  const timeZone = options.timeZone ?? 'UTC';
  let current: DeckVariableValue | undefined = value;
  let text: string | undefined;

  if (chain.length === 0) {
    if (current === undefined || current === null) return { text: '', diagnostics };
    const scalar = scalarText(current);
    if (scalar === undefined) {
      diagnostics.push(
        diagnostic('non-scalar-value', 'error', 'Object/array values need a join or json formatter.', {
          path: options.path,
        }),
      );
      return { text: '', diagnostics };
    }
    return { text: scalar, diagnostics };
  }

  for (const formatter of chain) {
    const name = formatter.name;
    if (!FORMATTER_NAMES.includes(name)) {
      if (!diagnostics.some((d) => d.code === 'unknown-formatter' && d.message.includes(`"${name}"`))) {
        diagnostics.push(diagnostic('unknown-formatter', 'error', `Unknown formatter "${name}".`, { path: options.path }));
      }
      return { text: '', diagnostics };
    }
    if (name === 'default') {
      if (current === undefined || current === null || current === '') {
        current = formatter.args[0] ?? '';
        text = current;
      }
      continue;
    }
    if (current === undefined || current === null) {
      text = '';
      continue;
    }
    try {
      if (name === 'number' || name === 'currency' || name === 'percent') {
        if (typeof current !== 'number' || !Number.isFinite(current)) {
          diagnostics.push(formatterError(name, 'expected a finite number.', options.path));
          return { text: '', diagnostics };
        }
        if (name === 'number') {
          const digits = formatter.args[0] === undefined ? undefined : Number(formatter.args[0]);
          if (digits !== undefined && (!Number.isInteger(digits) || digits < 0 || digits > 20)) {
            diagnostics.push(formatterError(name, 'fraction digits must be an integer from 0 to 20.', options.path));
            return { text: '', diagnostics };
          }
          text = new Intl.NumberFormat(locale, {
            minimumFractionDigits: digits,
            maximumFractionDigits: digits,
          }).format(current);
        } else if (name === 'currency') {
          const code = (formatter.args[0] ?? '').toUpperCase();
          if (!/^[A-Z]{3}$/.test(code)) {
            diagnostics.push(formatterError(name, 'expected a three-letter currency code.', options.path));
            return { text: '', diagnostics };
          }
          text = new Intl.NumberFormat(locale, { style: 'currency', currency: code }).format(current);
        } else {
          const digits = formatter.args[0] === undefined ? undefined : Number(formatter.args[0]);
          if (digits !== undefined && (!Number.isInteger(digits) || digits < 0 || digits > 20)) {
            diagnostics.push(formatterError(name, 'fraction digits must be an integer from 0 to 20.', options.path));
            return { text: '', diagnostics };
          }
          text = new Intl.NumberFormat(locale, {
            style: 'percent',
            minimumFractionDigits: digits,
            maximumFractionDigits: digits,
          }).format(current);
        }
        current = text;
        continue;
      }
      if (name === 'date' || name === 'time' || name === 'datetime') {
        if (typeof current !== 'string' && typeof current !== 'number') {
          diagnostics.push(formatterError(name, 'expected an ISO date/time string.', options.path));
          return { text: '', diagnostics };
        }
        const date = new Date(current);
        if (Number.isNaN(date.getTime())) {
          diagnostics.push(formatterError(name, 'expected a valid date/time.', options.path));
          return { text: '', diagnostics };
        }
        const formatOptions: Intl.DateTimeFormatOptions =
          name === 'date'
            ? { dateStyle: 'medium', timeZone }
            : name === 'time'
              ? { timeStyle: 'medium', timeZone }
              : { dateStyle: 'medium', timeStyle: 'medium', timeZone };
        text = new Intl.DateTimeFormat(locale, formatOptions).format(date);
        current = text;
        continue;
      }
      if (name === 'upper' || name === 'lower' || name === 'title') {
        const scalar = scalarText(current);
        if (scalar === undefined) {
          diagnostics.push(formatterError(name, 'expected a scalar value.', options.path));
          return { text: '', diagnostics };
        }
        text =
          name === 'upper'
            ? scalar.toLocaleUpperCase(locale)
            : name === 'lower'
              ? scalar.toLocaleLowerCase(locale)
              : scalar
                  .toLocaleLowerCase(locale)
                  .replace(/(^|[\s\-_/])(\p{L})/gu, (_m, prefix: string, letter: string) =>
                    prefix + letter.toLocaleUpperCase(locale),
                  );
        current = text;
        continue;
      }
      if (name === 'join') {
        if (!Array.isArray(current)) {
          diagnostics.push(formatterError(name, 'expected an array.', options.path));
          return { text: '', diagnostics };
        }
        const parts: string[] = [];
        for (const item of current) {
          const scalar = scalarText(item);
          if (scalar === undefined) {
            diagnostics.push(formatterError(name, 'array items must be scalars.', options.path));
            return { text: '', diagnostics };
          }
          parts.push(scalar);
        }
        text = parts.join(formatter.args[0] ?? ', ');
        current = text;
        continue;
      }
      if (name === 'json') {
        const treeDiagnostics = validateDeckVariableValue(current, options.path ?? '');
        if (treeDiagnostics.length > 0) {
          diagnostics.push(...treeDiagnostics);
          return { text: '', diagnostics };
        }
        text = JSON.stringify(current);
        current = text;
        continue;
      }
    } catch {
      diagnostics.push(formatterError(name, 'could not format the value.', options.path));
      return { text: '', diagnostics };
    }
  }
  if (text !== undefined) return { text, diagnostics };
  const scalar = scalarText(current);
  if (scalar === undefined) {
    if (current !== undefined && current !== null) {
      diagnostics.push(
        diagnostic('non-scalar-value', 'error', 'Object/array values need a join or json formatter.', {
          path: options.path,
        }),
      );
    }
    return { text: '', diagnostics };
  }
  return { text: scalar, diagnostics };
}

function isValidDateValue(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  // Date-only or ISO-like date-time. Reject loose strings Date.parse
  // would otherwise accept ("next Friday", "2026-13-40").
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(value);
  if (m === null) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  // Date normalises impossible dates in some engines; verify the
  // calendar fields survive for date-only values.
  if (m[4] === undefined) {
    return (
      date.getUTCFullYear() === Number(m[1]) &&
      date.getUTCMonth() + 1 === Number(m[2]) &&
      date.getUTCDate() === Number(m[3])
    );
  }
  return true;
}

function isValidUrlValue(value: unknown): boolean {
  if (typeof value !== 'string' || value.trim() === '' || /\s/.test(value)) return false;
  if (/^(javascript|data|vbscript|file):/i.test(value)) return false;
  if (value.startsWith('//')) return false;
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(value);
  if (scheme !== null) {
    const name = (scheme[1] ?? '').toLowerCase();
    if (!['https', 'http', 'mailto', 'tel'].includes(name)) return false;
    if ((name === 'https' || name === 'http') && !isSafeLinkUrl(value)) return false;
    return true;
  }
  return true; // relative path, fragment, or query
}

function isValidStylesheetUrl(value: unknown): boolean {
  if (typeof value !== 'string' || value.trim() === '' || /\s/.test(value)) return false;
  if (value.startsWith('//')) return false;
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(value);
  if (scheme !== null) return (scheme[1] ?? '').toLowerCase() === 'https';
  return true;
}

function isValidColorValue(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const v = value.trim();
  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v)) return true;
  if (/^(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix)\([^;{}<>]*\)$/i.test(v)) return true;
  return /^[a-zA-Z][a-zA-Z0-9-]*$/.test(v);
}

function classTokens(value: unknown): string[] | undefined {
  if (typeof value === 'string') return value.split(/\s+/).filter(Boolean);
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return value.flatMap((item) => item.split(/\s+/).filter(Boolean));
  }
  return undefined;
}

function patternDiagnostics(pattern: string, path: string): VariableDiagnostic[] {
  if (pattern.length > VARIABLE_MAX_PATTERN_LENGTH) {
    return [
      diagnostic('unsafe-pattern', 'error', 'Declaration pattern exceeds the maximum length.', { path }),
    ];
  }
  // Bounded matching (spec §12.6): reject constructs that make
  // backtracking hard to bound in a zero-dependency core.
  if (/\\[1-9]|\(\?<?[=!]|\(\?P|\(\?:[^)]*[+*][^)]*\)[+*]|\([^)]*[+*][^)]*\)[+*]/.test(pattern)) {
    return [
      diagnostic('unsafe-pattern', 'error', 'Declaration pattern uses an unbounded construct.', { path }),
    ];
  }
  try {
    new RegExp(pattern);
  } catch {
    return [diagnostic('invalid-pattern', 'error', 'Declaration pattern is not a valid regular expression.', { path })];
  }
  return [];
}

/** Validate one value against its declaration (spec §12.6). */
export function validateVariableValue(
  path: string,
  value: DeckVariableValue | undefined,
  declaration: VariableDeclaration | undefined,
): VariableDiagnostic[] {
  const diagnostics: VariableDiagnostic[] = [];
  if (declaration === undefined) {
    if (value !== undefined) diagnostics.push(...validateDeckVariableValue(value, path));
    return diagnostics;
  }
  if (value === undefined || value === null) {
    if (declaration.required === true) {
      diagnostics.push(
        diagnostic('missing-required-variable', 'error', `Required variable "${path}" is missing.`, { path }),
      );
    }
    return diagnostics;
  }
  diagnostics.push(...validateDeckVariableValue(value, path));
  const type = declaration.type;
  const typeError = (expected: string): void => {
    diagnostics.push(
      diagnostic('invalid-variable-type', 'error', `Variable "${path}" must be ${expected}.`, { path }),
    );
  };
  switch (type) {
    case undefined:
    case 'any':
      break;
    case 'string':
    case 'markdown':
    case 'css':
      if (typeof value !== 'string') typeError(`a ${type} string`);
      break;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) typeError('a finite number');
      break;
    case 'boolean':
      if (typeof value !== 'boolean') typeError('a boolean');
      break;
    case 'date':
      if (!isValidDateValue(value)) typeError('an ISO date/time string');
      break;
    case 'enum':
      if (typeof value !== 'string' || !(declaration.values ?? []).includes(value)) {
        diagnostics.push(
          diagnostic('invalid-enum-value', 'error', `Variable "${path}" is not one of its declared values.`, {
            path,
          }),
        );
      }
      break;
    case 'object':
      if (!isPlainObject(value)) typeError('a plain object');
      break;
    case 'array':
      if (!Array.isArray(value)) typeError('an array');
      break;
    case 'url':
      if (!isValidUrlValue(value)) {
        diagnostics.push(diagnostic('invalid-url-value', 'error', `Variable "${path}" is not a safe URL.`, { path }));
      }
      break;
    case 'color':
      if (!isValidColorValue(value)) {
        diagnostics.push(
          diagnostic('invalid-color-value', 'error', `Variable "${path}" is not a valid colour.`, { path }),
        );
      }
      break;
    case 'class-list': {
      const tokens = classTokens(value);
      if (tokens === undefined || tokens.some((token) => !CLASS_TOKEN.test(token))) {
        diagnostics.push(
          diagnostic('invalid-class-list-value', 'error', `Variable "${path}" is not a valid class list.`, { path }),
        );
      }
      break;
    }
    case 'stylesheet-list': {
      const items = typeof value === 'string' ? [value] : value;
      if (!Array.isArray(items) || items.some((item) => !isValidStylesheetUrl(item))) {
        diagnostics.push(
          diagnostic(
            'invalid-stylesheet-list-value',
            'error',
            `Variable "${path}" is not a valid stylesheet list.`,
            { path },
          ),
        );
      }
      break;
    }
  }
  if (typeof value === 'number') {
    if (declaration.min !== undefined && value < declaration.min) {
      diagnostics.push(
        diagnostic('variable-below-min', 'error', `Variable "${path}" is below its declared minimum.`, { path }),
      );
    }
    if (declaration.max !== undefined && value > declaration.max) {
      diagnostics.push(
        diagnostic('variable-above-max', 'error', `Variable "${path}" is above its declared maximum.`, { path }),
      );
    }
  }
  if (declaration.pattern !== undefined) {
    const patternDiags = patternDiagnostics(declaration.pattern, path);
    diagnostics.push(...patternDiags);
    if (patternDiags.length === 0) {
      if (typeof value !== 'string' || !new RegExp(declaration.pattern).test(value)) {
        diagnostics.push(
          diagnostic('variable-pattern-mismatch', 'error', `Variable "${path}" does not match its pattern.`, {
            path,
          }),
        );
      }
    }
  }
  if (declaration.format !== undefined) {
    diagnostics.push(
      ...parseVariableFormatters(declaration.format).diagnostics.map((d) => ({ ...d, path })),
    );
  }
  return diagnostics;
}

/** Validate every declared variable against an effective value tree. */
export function validateVariableValues(
  declarations: Record<string, VariableDeclaration>,
  values: Record<string, DeckVariableValue>,
): VariableDiagnostic[] {
  const diagnostics: VariableDiagnostic[] = [];
  for (const [name, declaration] of Object.entries(declarations)) {
    const resolved = resolveVariablePath(values, name);
    diagnostics.push(...validateVariableValue(name, resolved.found ? resolved.value : undefined, declaration));
  }
  return diagnostics;
}

interface SourceLine {
  text: string;
  start: number;
  end: number;
  indent: number;
  content: string;
}

function splitLines(source: string): SourceLine[] {
  const lines: SourceLine[] = [];
  let start = 0;
  while (start <= source.length) {
    const newline = source.indexOf('\n', start);
    const end = newline === -1 ? source.length : newline;
    const text = source.slice(start, end).replace(/\r$/, '');
    const indentMatch = /^[ ]*/.exec(text);
    const indent = indentMatch?.[0].length ?? 0;
    lines.push({ text, start, end, indent, content: text.slice(indent) });
    if (newline === -1) break;
    start = newline + 1;
    if (start === source.length) {
      lines.push({ text: '', start, end: start, indent: 0, content: '' });
      break;
    }
  }
  return lines;
}

interface FrontmatterRegion {
  start: number;
  end: number;
  bodyLines: SourceLine[];
  bodyStartLine: number;
  closeLine: number;
}

function frontmatterRegion(lines: SourceLine[]): FrontmatterRegion | undefined {
  // Delimiters sit at column 0: an indented --- inside a
  // declaration block scalar is Markdown fragment content
  // (embedded-markdown fixture), not the frontmatter close.
  if (!/^---[ \t]*$/.test(lines[0]?.text ?? '')) return undefined;
  for (let i = 1; i < lines.length; i++) {
    if (/^---[ \t]*$/.test(lines[i]?.text ?? '')) {
      return {
        start: lines[0]?.start ?? 0,
        end: lines[i]?.end ?? 0,
        bodyLines: lines.slice(1, i),
        bodyStartLine: 1,
        closeLine: i,
      };
    }
  }
  return undefined;
}

function stripYamlComment(text: string): string {
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    if (quote !== null) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '#' && (i === 0 || /\s/.test(text[i - 1] ?? ''))) return text.slice(0, i).trimEnd();
  }
  return text;
}

function parseYamlScalar(raw: string, diagnostics: VariableDiagnostic[], source: string, offset: number): unknown {
  const text = stripYamlComment(raw.trim());
  if (text === '' || text === 'null' || text === '~') return null;
  if (/^[&*!]/.test(text)) {
    diagnostics.push(
      diagnostic('unsupported-yaml', 'warning', 'YAML anchors, aliases, and tags are not supported in declarations.', {
        source: sourceRange(source, offset, offset + raw.length),
      }),
    );
    return text;
  }
  if (text.startsWith('[') && text.endsWith(']')) {
    const inside = text.slice(1, -1).trim();
    if (inside === '') return [];
    return splitRespectingQuotes(inside, ',').map((item) => parseYamlScalar(item, diagnostics, source, offset));
  }
  if (text.startsWith('{') && text.endsWith('}')) {
    const inside = text.slice(1, -1).trim();
    const out: Record<string, unknown> = {};
    if (inside === '') return out;
    for (const part of splitRespectingQuotes(inside, ',')) {
      const colon = part.indexOf(':');
      if (colon === -1) {
        diagnostics.push(
          diagnostic('invalid-declaration', 'warning', 'Malformed inline map in variable declaration.', {
            source: sourceRange(source, offset, offset + raw.length),
          }),
        );
        continue;
      }
      const key = unquote(part.slice(0, colon));
      out[key] = parseYamlScalar(part.slice(colon + 1), diagnostics, source, offset);
    }
    return out;
  }
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    return unquote(text);
  }
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return Number(text);
  return text;
}

interface YamlLine extends SourceLine {
  blank: boolean;
}

function yamlKey(content: string): { key: string; value: string } | undefined {
  const m = /^([^:\s][^:]*):(?:[ \t]+(.*))?$/.exec(content);
  if (m === null) return undefined;
  return { key: unquote((m[1] ?? '').trim()), value: m[2] ?? '' };
}

class DeclarationYamlParser {
  private readonly lines: YamlLine[];
  private readonly diagnostics: VariableDiagnostic[] = [];

  constructor(
    lines: SourceLine[],
    private readonly source: string,
  ) {
    this.lines = lines.map((line) => ({ ...line, blank: line.text.trim() === '' || line.text.trim().startsWith('#') }));
    for (const line of this.lines) {
      if (/^\t|^[ ]*\t/.test(line.text)) {
        this.diagnostics.push(
          diagnostic('invalid-declaration', 'warning', 'Tabs are not supported for declaration indentation.', {
            source: sourceRange(source, line.start, line.end),
          }),
        );
      }
    }
  }

  get allDiagnostics(): VariableDiagnostic[] {
    return this.diagnostics;
  }

  private nextNonBlank(index: number): number {
    let i = index;
    while (i < this.lines.length && this.lines[i]?.blank) i++;
    return i;
  }

  parseBlock(index: number, indent: number): { value: unknown; next: number } {
    const first = this.nextNonBlank(index);
    const line = this.lines[first];
    if (line === undefined || line.indent < indent) return { value: null, next: first };
    if (line.content === '-' || line.content.startsWith('- ')) return this.parseList(first, line.indent);
    if (yamlKey(line.content) !== undefined) return this.parseMap(first, line.indent);
    return {
      value: parseYamlScalar(line.content, this.diagnostics, this.source, line.start + line.indent),
      next: first + 1,
    };
  }

  private parseMap(index: number, indent: number): { value: Record<string, unknown>; next: number } {
    const out: Record<string, unknown> = {};
    let i = index;
    for (;;) {
      i = this.nextNonBlank(i);
      const line = this.lines[i];
      if (line === undefined || line.indent !== indent) break;
      const pair = yamlKey(line.content);
      if (pair === undefined) break;
      if (Object.prototype.hasOwnProperty.call(out, pair.key)) {
        this.diagnostics.push(
          diagnostic('duplicate-declaration-key', 'warning', `Duplicate declaration key "${pair.key}".`, {
            source: sourceRange(this.source, line.start, line.end),
          }),
        );
      }
      const parsed = this.parseValue(i, indent, pair.value);
      out[pair.key] = parsed.value;
      i = parsed.next;
    }
    return { value: out, next: i };
  }

  private parseList(index: number, indent: number): { value: unknown[]; next: number } {
    const out: unknown[] = [];
    let i = index;
    for (;;) {
      i = this.nextNonBlank(i);
      const line = this.lines[i];
      if (line === undefined || line.indent !== indent || !(line.content === '-' || line.content.startsWith('- '))) {
        break;
      }
      const itemText = line.content === '-' ? '' : line.content.slice(2);
      const itemIndent = indent + 2;
      if (itemText.trim() === '') {
        const nested = this.parseBlock(i + 1, indent + 1);
        out.push(nested.value);
        i = nested.next;
        continue;
      }
      const pair = yamlKey(itemText);
      if (pair === undefined) {
        out.push(parseYamlScalar(itemText, this.diagnostics, this.source, line.start + itemIndent));
        i++;
        continue;
      }
      const item: Record<string, unknown> = {};
      const first = this.parseValue(i, itemIndent, pair.value);
      item[pair.key] = first.value;
      i = first.next;
      for (;;) {
        const next = this.nextNonBlank(i);
        const nextLine = this.lines[next];
        if (nextLine === undefined || nextLine.indent !== itemIndent || yamlKey(nextLine.content) === undefined) {
          i = next;
          break;
        }
        const rest = this.parseMap(next, itemIndent);
        Object.assign(item, rest.value);
        i = rest.next;
        break;
      }
      out.push(item);
    }
    return { value: out, next: i };
  }

  private parseValue(
    lineIndex: number,
    keyIndent: number,
    inline: string,
  ): { value: unknown; next: number } {
    const line = this.lines[lineIndex];
    const trimmed = inline.trim();
    if (/^[|>][+-]?$/.test(trimmed)) {
      return this.parseBlockScalar(lineIndex + 1, keyIndent, trimmed);
    }
    if (trimmed !== '') {
      return {
        value: parseYamlScalar(trimmed, this.diagnostics, this.source, (line?.start ?? 0) + keyIndent),
        next: lineIndex + 1,
      };
    }
    const next = this.nextNonBlank(lineIndex + 1);
    const nextLine = this.lines[next];
    if (nextLine === undefined) return { value: null, next };
    if (nextLine.indent > keyIndent) return this.parseBlock(next, nextLine.indent);
    if (nextLine.indent === keyIndent && (nextLine.content === '-' || nextLine.content.startsWith('- '))) {
      return this.parseList(next, nextLine.indent);
    }
    return { value: null, next: lineIndex + 1 };
  }

  private parseBlockScalar(
    index: number,
    keyIndent: number,
    indicator: string,
  ): { value: string; next: number } {
    const collected: SourceLine[] = [];
    let i = index;
    let blockIndent: number | undefined;
    while (i < this.lines.length) {
      const line = this.lines[i];
      if (line === undefined) break;
      if (line.text.trim() === '') {
        collected.push(line);
        i++;
        continue;
      }
      if (line.indent <= keyIndent) break;
      blockIndent ??= line.indent;
      collected.push(line);
      i++;
    }
    while (collected.length > 0 && collected[collected.length - 1]?.text.trim() === '') collected.pop();
    const indent = blockIndent ?? keyIndent + 2;
    const textLines = collected.map((line) =>
      line.text.trim() === '' ? '' : line.text.slice(Math.min(indent, line.text.length)),
    );
    let value = indicator.startsWith('>') ? textLines.join(' ').replace(/\s+/g, ' ').trim() : textLines.join('\n');
    if (!indicator.includes('-') && value !== '') value += '\n';
    return { value, next: i };
  }
}

function declarationFromRaw(
  name: string,
  raw: unknown,
  diagnostics: VariableDiagnostic[],
  source?: VariableSourceRange,
): VariableDeclaration | undefined {
  const diagnosticStart = diagnostics.length;
  const finish = (declaration: VariableDeclaration | undefined): VariableDeclaration | undefined => {
    if (source !== undefined) {
      for (let i = diagnosticStart; i < diagnostics.length; i++) {
        const current = diagnostics[i];
        if (current !== undefined && current.source === undefined) diagnostics[i] = { ...current, source };
      }
    }
    return declaration;
  };
  if (!IDENTIFIER.test(name) || REJECTED_SEGMENTS.has(name)) {
    diagnostics.push(
      diagnostic('invalid-declaration', 'warning', `Invalid variable declaration name "${name}".`, { path: name }),
    );
    return finish(undefined);
  }
  if (!isPlainObject(raw)) {
    diagnostics.push(
      diagnostic('invalid-declaration', 'warning', `Declaration for "${name}" must be a map.`, { path: name }),
    );
    return finish(undefined);
  }
  const declaration: VariableDeclaration = {};
  for (const [field, value] of Object.entries(raw)) {
    if (!DECLARATION_FIELDS.includes(field)) {
      diagnostics.push(
        diagnostic('unknown-declaration-field', 'warning', `Unknown declaration field "${field}" for "${name}".`, {
          path: name,
        }),
      );
      continue;
    }
    switch (field) {
      case 'type':
        if (typeof value === 'string' && (VARIABLE_TYPES as readonly string[]).includes(value)) {
          declaration.type = value as VariableType;
        } else {
          diagnostics.push(
            diagnostic('invalid-declaration', 'warning', `Invalid declaration type for "${name}".`, { path: name }),
          );
        }
        break;
      case 'label':
      case 'description':
      case 'format':
      case 'pattern':
        if (typeof value === 'string') declaration[field] = value;
        else {
          diagnostics.push(
            diagnostic('invalid-declaration', 'warning', `Declaration field "${field}" for "${name}" must be a string.`, {
              path: name,
            }),
          );
        }
        break;
      case 'required':
        if (typeof value === 'boolean') declaration.required = value;
        else {
          diagnostics.push(
            diagnostic('invalid-declaration', 'warning', `Declaration field "required" for "${name}" must be boolean.`, {
              path: name,
            }),
          );
        }
        break;
      case 'values':
        if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
          declaration.values = [...value];
        } else {
          diagnostics.push(
            diagnostic('invalid-declaration', 'warning', `Declaration field "values" for "${name}" must be strings.`, {
              path: name,
            }),
          );
        }
        break;
      case 'min':
      case 'max':
        if (typeof value === 'number' && Number.isFinite(value)) declaration[field] = value;
        else {
          diagnostics.push(
            diagnostic('invalid-declaration', 'warning', `Declaration field "${field}" for "${name}" must be a number.`, {
              path: name,
            }),
          );
        }
        break;
      case 'default': {
        const treeDiagnostics = validateDeckVariableValue(value, name);
        diagnostics.push(...treeDiagnostics);
        declaration.default = value as DeckVariableValue;
        break;
      }
    }
  }
  if (declaration.type === 'enum' && (declaration.values === undefined || declaration.values.length === 0)) {
    diagnostics.push(
      diagnostic('invalid-declaration', 'warning', `Enum declaration "${name}" needs values.`, { path: name }),
    );
  }
  if (declaration.min !== undefined && declaration.max !== undefined && declaration.min > declaration.max) {
    diagnostics.push(
      diagnostic('invalid-declaration', 'warning', `Declaration "${name}" has min greater than max.`, { path: name }),
    );
  }
  if (declaration.format !== undefined) {
    diagnostics.push(...parseVariableFormatters(declaration.format).diagnostics.map((d) => ({ ...d, path: name })));
  }
  if (declaration.pattern !== undefined) diagnostics.push(...patternDiagnostics(declaration.pattern, name));
  return finish(declaration);
}

interface DeclarationParseResult {
  declarations: Record<string, VariableDeclaration>;
  diagnostics: VariableDiagnostic[];
  range?: { start: number; end: number };
}

function parseDeclarations(
  source: string,
  frontmatter: FrontmatterRegion | undefined,
): DeclarationParseResult {
  const diagnostics: VariableDiagnostic[] = [];
  const declarations: Record<string, VariableDeclaration> = {};
  if (frontmatter === undefined) return { declarations, diagnostics };
  const body = frontmatter.bodyLines;
  const startIndex = body.findIndex((line) => line.indent === 0 && yamlKey(line.content)?.key === 'variables');
  if (startIndex === -1) return { declarations, diagnostics };
  const startLine = body[startIndex];
  if (startLine === undefined) return { declarations, diagnostics };
  const inline = yamlKey(startLine.content)?.value.trim() ?? '';
  let endIndex = startIndex + 1;
  while (endIndex < body.length) {
    const line = body[endIndex];
    if (line !== undefined && line.text.trim() !== '' && line.indent === 0) break;
    endIndex++;
  }
  const range = {
    start: startLine.start,
    end: endIndex < body.length ? (body[endIndex]?.start ?? frontmatter.end) : frontmatter.end,
  };
  if (inline !== '' && inline !== '{}') {
    diagnostics.push(
      diagnostic('invalid-declaration', 'warning', 'Frontmatter variables must be a map.', {
        source: sourceRange(source, startLine.start, startLine.end),
        context: 'frontmatter',
      }),
    );
    return { declarations, diagnostics, range };
  }
  if (inline === '{}') return { declarations, diagnostics, range };
  const parser = new DeclarationYamlParser(body.slice(startIndex + 1, endIndex), source);
  const firstIndent = body.slice(startIndex + 1, endIndex).find((line) => line.text.trim() !== '')?.indent ?? 2;
  const parsed = parser.parseBlock(0, firstIndent);
  diagnostics.push(...parser.allDiagnostics);
  if (!isPlainObject(parsed.value)) {
    diagnostics.push(
      diagnostic('invalid-declaration', 'warning', 'Frontmatter variables must be a map.', {
        source: sourceRange(source, startLine.start, startLine.end),
        context: 'frontmatter',
      }),
    );
    return { declarations, diagnostics, range };
  }
  for (const [name, raw] of Object.entries(parsed.value)) {
    const nameLine = body
      .slice(startIndex + 1, endIndex)
      .find((line) => line.indent === firstIndent && yamlKey(line.content)?.key === name);
    const declaration = declarationFromRaw(
      name,
      raw,
      diagnostics,
      nameLine === undefined ? undefined : sourceRange(source, nameLine.start, nameLine.end),
    );
    if (declaration !== undefined) declarations[name] = declaration;
  }
  return { declarations, diagnostics, range };
}

interface ContextSpan {
  start: number;
  end: number;
  context: PlaceholderContext;
  priority: number;
}

function spanContaining(spans: ContextSpan[], offset: number): ContextSpan | undefined {
  let best: ContextSpan | undefined;
  for (const span of spans) {
    if (offset >= span.start && offset < span.end && (best === undefined || span.priority > best.priority)) {
      best = span;
    }
  }
  return best;
}

interface CssRegion {
  start: number;
  end: number;
  contentStart: number;
  contentEnd: number;
}

function trailingCssRegion(lines: SourceLine[], bodyStartLine: number): CssRegion | undefined {
  let lastFenceStart = -1;
  let lastFenceEnd = -1;
  let lastLang = '';
  let i = bodyStartLine;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line?.text.trim() ?? '';
    const open = /^```(\w*)\s*$/.exec(trimmed);
    if (open !== null) {
      let j = i + 1;
      while (j < lines.length && (lines[j]?.text.trim() ?? '') !== '```') j++;
      if (j < lines.length) {
        lastFenceStart = i;
        lastFenceEnd = j;
        lastLang = (open[1] ?? '').toLowerCase();
        i = j + 1;
        continue;
      }
    }
    i++;
  }
  if (lastFenceStart === -1 || lastLang !== 'css') return undefined;
  if (lines.slice(lastFenceEnd + 1).some((line) => line.text.trim() !== '')) return undefined;
  const openLine = lines[lastFenceStart];
  const closeLine = lines[lastFenceEnd];
  if (openLine === undefined || closeLine === undefined) return undefined;
  return {
    start: openLine.start,
    end: closeLine.end,
    contentStart: openLine.end + 1,
    contentEnd: closeLine.start,
  };
}

function frontmatterSpans(
  frontmatter: FrontmatterRegion | undefined,
  declarationRange: { start: number; end: number } | undefined,
): ContextSpan[] {
  if (frontmatter === undefined) return [];
  const spans: ContextSpan[] = [];
  let section = '';
  for (const line of frontmatter.bodyLines) {
    if (declarationRange !== undefined && line.start >= declarationRange.start && line.start < declarationRange.end) {
      continue;
    }
    if (line.indent === 0) {
      const key = yamlKey(line.content)?.key.toLowerCase() ?? '';
      section = key;
    }
    const isStylesheetItem = section === 'stylesheets' && (line.content.startsWith('- ') || line.indent > 0);
    const isStylesheetKey = section === 'stylesheets' && line.indent === 0;
    spans.push({
      start: line.start,
      end: line.end,
      context: isStylesheetItem || isStylesheetKey ? 'frontmatter-list' : 'frontmatter',
      priority: 50,
    });
  }
  return spans;
}

function bodyContextSpans(
  source: string,
  lines: SourceLine[],
  bodyStartLine: number,
  css: CssRegion | undefined,
): ContextSpan[] {
  const spans: ContextSpan[] = [];
  const bodyEnd = css?.start ?? source.length;
  let inFence = false;
  for (let i = bodyStartLine; i < lines.length; i++) {
    const line = lines[i];
    if (line === undefined || line.start >= bodyEnd) break;
    const trimmed = line.text.trim();
    if (trimmed.startsWith('```')) {
      spans.push({ start: line.start, end: line.end, context: 'code', priority: 100 });
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      spans.push({ start: line.start, end: line.end, context: 'code', priority: 100 });
      continue;
    }
    if (/^#{1,6}\s+/.test(trimmed)) {
      spans.push({ start: line.start, end: line.end, context: 'heading', priority: 10 });
    }
  }

  const bodyStart = lines[bodyStartLine]?.start ?? source.length;
  const body = source.slice(bodyStart, bodyEnd);
  const inCodeOrFence = (offset: number): boolean =>
    spans.some((span) => span.context === 'code' && offset >= span.start && offset < span.end);

  // Inline code spans: matching backtick runs on the same logical text.
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== '`') continue;
    const absolute = bodyStart + i;
    if (inCodeOrFence(absolute)) continue;
    let run = 1;
    while (body[i + run] === '`') run++;
    if (run >= 3) {
      i += run - 1;
      continue;
    }
    const delimiter = '`'.repeat(run);
    const close = body.indexOf(delimiter, i + run);
    if (close === -1) break;
    spans.push({
      start: absolute,
      end: bodyStart + close + run,
      context: 'code',
      priority: 100,
    });
    i = close + run - 1;
  }

  const inCode = (offset: number): boolean =>
    spans.some((span) => span.context === 'code' && offset >= span.start && offset < span.end);

  // HTML comment markers, with per-parameter contexts.
  const commentPattern = /<!--[\s\S]*?-->/g;
  let commentMatch: RegExpExecArray | null;
  while ((commentMatch = commentPattern.exec(body)) !== null) {
    const start = bodyStart + commentMatch.index;
    const end = start + commentMatch[0].length;
    if (inCode(start)) continue;
    const insideStart = start + 4;
    const inside = source.slice(insideStart, end - 3);
    spans.push({ start, end, context: 'marker', priority: 90 });
    let segmentOffset = 0;
    const segments = inside.split(';');
    segments.forEach((segment, segmentIndex) => {
      const segmentStart = insideStart + segmentOffset;
      segmentOffset += segment.length + 1;
      const colon = segment.indexOf(':');
      if (colon === -1) {
        spans.push({ start: segmentStart, end: segmentStart + segment.length, context: 'text', priority: 95 });
        return;
      }
      const key = segment.slice(0, colon).trim().toLowerCase();
      const valueStart = segmentStart + colon + 1;
      const valueEnd = segmentStart + segment.length;
      let context: PlaceholderContext = 'marker';
      if (key === 'notes') context = 'notes';
      else if (key === 'video') context = 'video-url';
      else if (key === 'background') context = 'background';
      else if (key === 'section' && segmentIndex === 0) context = 'text';
      spans.push({ start: valueStart, end: valueEnd, context, priority: 95 });
    });
  }

  const inComment = (offset: number): boolean =>
    spans.some((span) => span.priority >= 90 && offset >= span.start && offset < span.end);

  // Links and images: alt/text, destination, and title spans.
  for (let i = 0; i < body.length; i++) {
    const isImage = body.startsWith('![', i);
    const isLink = body[i] === '[';
    if (!isImage && !isLink) continue;
    const start = bodyStart + i;
    if (inCode(start) || inComment(start)) continue;
    const labelStart = i + (isImage ? 2 : 1);
    let depth = 1;
    let labelEnd = -1;
    for (let j = labelStart; j < body.length; j++) {
      const ch = body[j] ?? '';
      if (ch === '\\') j++;
      else if (ch === '[') depth++;
      else if (ch === ']') {
        depth--;
        if (depth === 0) {
          labelEnd = j;
          break;
        }
      } else if (ch === '\n' && body[j + 1] === '\n') break;
    }
    if (labelEnd === -1 || body[labelEnd + 1] !== '(') continue;
    let parenDepth = 1;
    let parenEnd = -1;
    let quote: string | null = null;
    for (let j = labelEnd + 2; j < body.length; j++) {
      const ch = body[j] ?? '';
      if (quote !== null) {
        if (ch === '\\') j++;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"') quote = ch;
      else if (ch === '(') parenDepth++;
      else if (ch === ')') {
        parenDepth--;
        if (parenDepth === 0) {
          parenEnd = j;
          break;
        }
      }
    }
    if (parenEnd === -1) continue;
    spans.push({
      start: bodyStart + labelStart,
      end: bodyStart + labelEnd,
      context: isImage ? 'alt-text' : 'text',
      priority: 80,
    });
    const insideStart = labelEnd + 2;
    const inside = body.slice(insideStart, parenEnd);
    const leading = inside.length - inside.trimStart().length;
    const trimmedInside = inside.trim();
    let destinationLength = 0;
    if (trimmedInside.startsWith('{{{')) {
      const close = trimmedInside.indexOf('}}}');
      destinationLength = close === -1 ? trimmedInside.length : close + 3;
    } else if (trimmedInside.startsWith('{{')) {
      const close = trimmedInside.indexOf('}}');
      destinationLength = close === -1 ? trimmedInside.length : close + 2;
    } else {
      destinationLength = trimmedInside.split(/\s+/)[0]?.length ?? 0;
    }
    const destinationStart = bodyStart + insideStart + leading;
    spans.push({
      start: destinationStart,
      end: destinationStart + destinationLength,
      context: isImage ? 'image-destination' : 'link-destination',
      priority: 85,
    });
    const rest = trimmedInside.slice(destinationLength).trim();
    if (rest.startsWith('"') && rest.endsWith('"') && rest.length >= 2) {
      const titleStart = bodyStart + insideStart + leading + trimmedInside.indexOf(rest) + 1;
      spans.push({
        start: titleStart,
        end: titleStart + rest.length - 2,
        context: isImage ? 'image-title' : 'link-title',
        priority: 85,
      });
    }
    i = parenEnd;
  }
  return spans;
}

function cssContext(source: string, css: CssRegion, offset: number, kind: PlaceholderKind): PlaceholderContext {
  if (kind === 'markdown') return 'css-fragment';
  const before = source.slice(css.contentStart, offset);
  let depth = 0;
  let quote: string | null = null;
  let segmentStart = 0;
  for (let i = 0; i < before.length; i++) {
    const ch = before[i] ?? '';
    const next = before[i + 1] ?? '';
    if (quote !== null) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && next === '*') {
      const close = before.indexOf('*/', i + 2);
      i = close === -1 ? before.length : close + 1;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '{') {
      depth++;
      segmentStart = i + 1;
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
      segmentStart = i + 1;
    } else if (ch === ';' && depth > 0) segmentStart = i + 1;
  }
  if (depth === 0) return 'css-selector';
  return before.slice(segmentStart).includes(':') ? 'css-value' : 'css-selector';
}

function contextTypeDiagnostic(
  placeholder: PlaceholderRef,
  declarations: Record<string, VariableDeclaration>,
): VariableDiagnostic | undefined {
  const declaration = declarations[placeholder.normalizedPath];
  const type = declaration?.type;
  if (type === undefined || type === 'any') return undefined;
  const allowed: Partial<Record<PlaceholderContext, VariableType[]>> = {
    'markdown-fragment': ['markdown', 'string'],
    'css-fragment': ['css', 'string'],
    'frontmatter-list': ['stylesheet-list', 'array', 'string'],
    'css-selector': ['class-list', 'string', 'enum'],
    background: ['color', 'url', 'string', 'enum'],
    'link-destination': ['url', 'string', 'enum'],
    'image-destination': ['url', 'string', 'enum'],
    'video-url': ['url', 'string', 'enum'],
  };
  const types = allowed[placeholder.context];
  if (types !== undefined && !types.includes(type)) {
    return diagnostic(
      'context-type-mismatch',
      'warning',
      `Variable "${placeholder.normalizedPath}" is declared ${type} but used in a ${placeholder.context} context.`,
      { path: placeholder.normalizedPath, source: placeholder.source, context: placeholder.context },
    );
  }
  return undefined;
}

function parsePlaceholderContent(
  content: string,
  kind: PlaceholderKind,
  context: PlaceholderContext,
  range: VariableSourceRange,
): { path: string; parsed: ParsedVariablePath; formatters: VariableFormatter[]; diagnostics: VariableDiagnostic[]; malformed: boolean } {
  const diagnostics: VariableDiagnostic[] = [];
  const trimmed = content.trim();
  let malformed = false;
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) {
    diagnostics.push(
      diagnostic('reserved-logic', 'error', 'Conditional/repeat logic blocks are reserved for a later phase.', {
        source: range,
        context,
      }),
    );
    malformed = true;
  }
  if (content.includes('{{') || content.includes('}}')) {
    diagnostics.push(
      diagnostic('malformed-placeholder', 'error', 'Nested placeholders are not allowed.', {
        source: range,
        context,
      }),
    );
    malformed = true;
  }
  const pipeParts = splitRespectingQuotes(content, '|');
  const path = (pipeParts[0] ?? '').trim();
  const parsed = parseVariablePath(path);
  diagnostics.push(
    ...parsed.diagnostics.map((d) => ({ ...d, source: range, context, path: d.path ?? parsed.normalizedPath })),
  );
  if (parsed.diagnostics.length > 0) malformed = true;
  const formatterChain = pipeParts.slice(1).join('|');
  const formatterResult = parseVariableFormatters(formatterChain);
  if (pipeParts.length > 1 && formatterChain.trim() === '') {
    diagnostics.push(
      diagnostic('malformed-formatter', 'error', 'Empty formatter in chain.', {
        source: range,
        context,
        path: parsed.normalizedPath,
      }),
    );
    malformed = true;
  }
  diagnostics.push(
    ...formatterResult.diagnostics.map((d) => ({ ...d, source: range, context, path: parsed.normalizedPath })),
  );
  if (formatterResult.diagnostics.length > 0) malformed = true;
  if (kind === 'markdown' && context !== 'css-fragment' && context !== 'markdown-fragment' && context !== 'code') {
    // Triple braces in ordinary body text are still Markdown
    // fragments; the context classifier decides placement later.
  }
  return { path, parsed, formatters: formatterResult.formatters, diagnostics, malformed };
}

/**
 * Scan a deck template once (spec §12.5): declarations,
 * placeholders with contexts/source ranges, diagnostics, and
 * dependency paths. This does not resolve values into a Deck;
 * that is #305.
 */
export function parseDeckTemplate(markdown: string): DeckTemplate {
  const lines = splitLines(markdown);
  const frontmatter = frontmatterRegion(lines);
  const bodyStartLine = frontmatter === undefined ? 0 : frontmatter.closeLine + 1;
  const declarationResult = parseDeclarations(markdown, frontmatter);
  const diagnostics: VariableDiagnostic[] = [...declarationResult.diagnostics];
  const css = trailingCssRegion(lines, bodyStartLine);
  const spans = [
    ...frontmatterSpans(frontmatter, declarationResult.range),
    ...bodyContextSpans(markdown, lines, bodyStartLine, css),
  ];
  const placeholders: PlaceholderRef[] = [];

  const contextAt = (offset: number, kind: PlaceholderKind): PlaceholderContext => {
    if (css !== undefined && offset >= css.contentStart && offset < css.contentEnd) {
      return cssContext(markdown, css, offset, kind);
    }
    const span = spanContaining(spans, offset);
    if (span !== undefined) {
      if (kind === 'markdown' && span.context === 'text') return 'markdown-fragment';
      if (kind === 'markdown' && span.context === 'heading') return 'markdown-fragment';
      return span.context;
    }
    return kind === 'markdown' ? 'markdown-fragment' : 'text';
  };

  let i = 0;
  while (i < markdown.length) {
    if (
      declarationResult.range !== undefined &&
      i >= declarationResult.range.start &&
      i < declarationResult.range.end
    ) {
      i = declarationResult.range.end;
      continue;
    }
    const escapedTriple = markdown.startsWith('\\{{{', i);
    const escapedDouble = !escapedTriple && markdown.startsWith('\\{{', i);
    const triple = !escapedTriple && markdown.startsWith('{{{', i);
    const double = !escapedDouble && !triple && markdown.startsWith('{{', i);
    if (!escapedTriple && !escapedDouble && !triple && !double) {
      i++;
      continue;
    }
    const kind: PlaceholderKind = escapedTriple || triple ? 'markdown' : 'value';
    const openLength = escapedTriple ? 4 : escapedDouble ? 3 : triple ? 3 : 2;
    const closeToken = kind === 'markdown' ? '}}}' : '}}';
    const contentStart = i + openLength;
    const close = markdown.indexOf(closeToken, contentStart);
    const context = contextAt(i, kind);
    if (close === -1) {
      const range = sourceRange(markdown, i, markdown.length);
      const literal = escapedTriple || escapedDouble || context === 'code';
      if (!literal) {
        diagnostics.push(
          diagnostic('malformed-placeholder', 'error', 'Unclosed deck-variable placeholder.', {
            source: range,
            context,
          }),
        );
      }
      placeholders.push({
        kind,
        raw: markdown.slice(i),
        path: '',
        normalizedPath: '',
        segments: [],
        formatters: [],
        context,
        source: range,
        literal: escapedTriple || escapedDouble || context === 'code',
        malformed: true,
      });
      break;
    }
    const end = close + closeToken.length;
    const range = sourceRange(markdown, i, end);
    const content = markdown.slice(contentStart, close);
    const parsedContent = parsePlaceholderContent(content, kind, context, range);
    const literal = escapedTriple || escapedDouble || context === 'code';
    const placeholder: PlaceholderRef = {
      kind,
      raw: markdown.slice(i, end),
      path: parsedContent.path,
      normalizedPath: parsedContent.parsed.normalizedPath,
      segments: parsedContent.parsed.segments,
      formatters: parsedContent.formatters,
      context,
      source: range,
      literal,
      malformed: parsedContent.malformed,
    };
    placeholders.push(placeholder);
    if (!literal) diagnostics.push(...parsedContent.diagnostics);
    const mismatch = literal || placeholder.malformed ? undefined : contextTypeDiagnostic(placeholder, declarationResult.declarations);
    if (mismatch !== undefined) diagnostics.push(mismatch);
    i = end;
  }

  const dependencies: string[] = [];
  for (const placeholder of placeholders) {
    if (
      !placeholder.literal &&
      !placeholder.malformed &&
      placeholder.normalizedPath !== '' &&
      !dependencies.includes(placeholder.normalizedPath)
    ) {
      dependencies.push(placeholder.normalizedPath);
    }
  }

  return {
    source: markdown,
    declarations: declarationResult.declarations,
    placeholders,
    diagnostics,
    dependencies,
  };
}
