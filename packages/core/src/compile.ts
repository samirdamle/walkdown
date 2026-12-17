/**
 * Deck-variables compiler (spec §12.5, issue #305): resolve a
 * scanned template against a value snapshot into an ordinary
 * resolved Deck.
 *
 * The semantic model is context-aware, never naive string
 * substitution. Each placeholder is validated and encoded for
 * its context before any resolved Markdown is produced:
 *
 * - text / heading / notes / alt / title values become opaque
 *   sentinels in the resolved Markdown and are substituted into
 *   the parsed model afterwards (HTML-escaped in `html` fields),
 *   so a value can never create Markdown structure, links, or
 *   markup, and its exact text survives;
 * - URLs, classes, marker/frontmatter parameters, backgrounds,
 *   stylesheet lists, and CSS selector/value/fragment contexts
 *   are validated (and dropped or replaced with a safe fallback
 *   plus a diagnostic when invalid) before splicing;
 * - triple-brace Markdown fragments splice as content (block or
 *   inline per §12.10) with recursion/cycle/size caps, source
 *   identity mapping (§12.8), and last-good fragment retention
 *   on update failure (issue #308);
 * - code spans/blocks stay literal and escapes are honoured.
 *
 * The resolved Markdown then goes through the ordinary parser,
 * so reveal cascade, panels, sections, and static rendering keep
 * one implementation. Pure and zero-dependency: no DOM, no
 * network, no fetching, no evaluation of host code.
 */

import { parseBackground } from './background.js';
import { escapeHtml } from './markdown.js';
import {
  DIRECTIONS,
  EFFECTS,
  parseAutoAdvance,
  parseColumns,
  parseDeckWithIdentity,
  parseDuration,
  parseTheme,
  validSourceId,
} from './parser.js';
import type { Deck, DeckIdentity } from './types.js';
import { classifyVideoUrl } from './video.js';
import {
  effectiveDeckVariableValues,
  formatVariableValue,
  parseDeckTemplate,
  parseVariableFormatters,
  resolveVariablePath,
  validateVariableValues,
  VARIABLE_MAX_STRING_LENGTH,
  type DeckTemplate,
  type DeckVariableValue,
  type PlaceholderRef,
  type VariableDeclaration,
  type VariableDiagnostic,
  type VariableFormatter,
  type VariableResolveOptions,
} from './variables.js';

export interface ResolveDeckOptions extends VariableResolveOptions {
  /** Adapter values in registration order (§12.3 precedence). */
  adapterValues?: Array<Record<string, DeckVariableValue>>;
  /** Explicit host updates, highest precedence (§12.3). */
  updates?: Record<string, DeckVariableValue>;
  /**
   * Effective fragments from the previous resolve, keyed as in
   * `ResolvedDeck.fragments`. On an update failure (invalid
   * value, cycle, cap) the last-good fragment renders instead
   * of blanking (§12.10). A missing/intentionally emptied
   * fragment never resurrects one.
   */
  lastGoodFragments?: Readonly<Record<string, string>>;
}

export interface ResolvedDeck {
  deck: Deck;
  /** Structural source identity parallel to the deck (§12.8). */
  identity: DeckIdentity;
  /**
   * Effective fragment text actually rendered per fragment
   * occurrence key — pass back as `lastGoodFragments` on the
   * next resolve to retain last-good content on failure.
   */
  fragments: Record<string, string>;
  /** Effective values after precedence merging (§12.3). */
  values: Record<string, DeckVariableValue>;
  diagnostics: VariableDiagnostic[];
  /** Normalised dependency paths, first-use order (nested fragments included). */
  dependencies: string[];
}

/** Documented fragment caps (spec §12.10). Exceeding one is a diagnostic, never a throw. */
export const VARIABLE_MAX_FRAGMENT_DEPTH = 8;
export const VARIABLE_MAX_EXPANDED_FRAGMENT_LENGTH = 200_000;

const CLASS_TOKEN = /^-?[_a-zA-Z][_a-zA-Z0-9-]*$/;
const SENTINEL_PATTERN = /\uE000wdvar\d+\uE001/g;

interface CompileState {
  values: Record<string, DeckVariableValue>;
  declarations: Record<string, VariableDeclaration>;
  invalidPaths: ReadonlySet<string>;
  options: ResolveDeckOptions;
  diagnostics: VariableDiagnostic[];
  dependencies: string[];
  sentinels: Map<string, string>;
  sentinelSeq: number;
  fragmentStack: string[];
  expandedFragmentLength: number;
  lastGoodFragments: Readonly<Record<string, string>>;
  fragments: Record<string, string>;
}

interface Edit {
  start: number;
  end: number;
  replacement: string;
  /** Per-line source origins for a block fragment splice (§12.8). */
  lineOrigins?: string[];
}

function diag(
  code: string,
  severity: VariableDiagnostic['severity'],
  message: string,
  ph?: PlaceholderRef,
): VariableDiagnostic {
  return {
    code,
    severity,
    message,
    ...(ph !== undefined
      ? { path: ph.normalizedPath || undefined, source: ph.source, context: ph.context }
      : {}),
  };
}

function addDependency(state: CompileState, path: string): void {
  if (path !== '' && !state.dependencies.includes(path)) state.dependencies.push(path);
}

function sentinelFor(state: CompileState, source: string, value: string): string {
  let token = '';
  do {
    token = `\uE000wdvar${state.sentinelSeq++}\uE001`;
  } while (source.includes(token));
  state.sentinels.set(token, value);
  return token;
}

/** Formatters that apply at a placeholder site: its own chain wins over the declaration format. */
function formattersFor(state: CompileState, ph: PlaceholderRef): VariableFormatter[] {
  if (ph.formatters.length > 0) return ph.formatters;
  const format = state.declarations[ph.normalizedPath]?.format;
  if (format === undefined) return [];
  const parsed = parseVariableFormatters(format);
  return parsed.diagnostics.length === 0 ? parsed.formatters : [];
}

type ValueStatus = 'ok' | 'missing' | 'invalid';

interface PlaceholderValue {
  status: ValueStatus;
  value?: DeckVariableValue;
  formatters: VariableFormatter[];
}

/**
 * Resolve one placeholder's raw value, recording diagnostics.
 * Missing/invalid values are reported once here; callers degrade
 * per context (empty, fallback, dropped rule/item).
 */
function placeholderValue(state: CompileState, ph: PlaceholderRef): PlaceholderValue {
  const formatters = formattersFor(state, ph);
  const hasDefault = formatters.some((f) => f.name === 'default');
  const resolved = resolveVariablePath(state.values, ph.normalizedPath);
  if (!resolved.found) {
    if (!hasDefault) {
      for (const d of resolved.diagnostics) {
        state.diagnostics.push({ ...d, source: ph.source, context: ph.context });
      }
    }
    return { status: 'missing', formatters };
  }
  const value = resolved.value as DeckVariableValue;
  if (state.invalidPaths.has(ph.normalizedPath)) return { status: 'invalid', value, formatters };
  if (typeof value === 'string' && value.length > VARIABLE_MAX_STRING_LENGTH) {
    state.diagnostics.push(diag('value-too-large', 'error', 'Variable string exceeds the maximum length.', ph));
    return { status: 'invalid', value, formatters };
  }
  return { status: 'ok', value, formatters };
}

/** Formatted scalar text for a placeholder ('' when missing/invalid without a default). */
function formattedText(state: CompileState, ph: PlaceholderRef, pv: PlaceholderValue): string {
  const result = formatVariableValue(pv.status === 'ok' ? pv.value : undefined, pv.formatters, {
    locale: state.options.locale,
    timeZone: state.options.timeZone,
    path: ph.normalizedPath,
  });
  for (const d of result.diagnostics) {
    state.diagnostics.push({ ...d, source: ph.source, context: ph.context });
  }
  return result.text;
}

/**
 * Scalar text for contexts that splice into resolved Markdown.
 * With formatters this is the formatted text; without, the raw
 * scalar. Objects/arrays are a diagnostic, never a splice.
 */
function scalarText(state: CompileState, ph: PlaceholderRef, pv: PlaceholderValue): string {
  if (pv.formatters.length > 0) return formattedText(state, ph, pv);
  if (pv.status !== 'ok') return '';
  const value = pv.value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  state.diagnostics.push(
    diag('non-scalar-value', 'error', 'Object/array values need a join or json formatter.', ph),
  );
  return '';
}

/** Raw value, or formatted text when the placeholder carries formatters. */
function rawOrFormatted(
  state: CompileState,
  ph: PlaceholderRef,
  pv: PlaceholderValue,
): DeckVariableValue | undefined {
  if (pv.formatters.length > 0) return formattedText(state, ph, pv);
  return pv.status === 'ok' ? pv.value : undefined;
}

interface SourceLine {
  text: string;
  start: number;
  end: number;
  indent: number;
}

function splitLines(source: string): SourceLine[] {
  const lines: SourceLine[] = [];
  let start = 0;
  for (;;) {
    const newline = source.indexOf('\n', start);
    const end = newline === -1 ? source.length : newline;
    const text = source.slice(start, end).replace(/\r$/, '');
    lines.push({ text, start, end, indent: /^[ ]*/.exec(text)?.[0].length ?? 0 });
    if (newline === -1) break;
    start = newline + 1;
    if (start > source.length) break;
    if (start === source.length) {
      lines.push({ text: '', start, end: start, indent: 0 });
      break;
    }
  }
  return lines;
}

function lineAt(lines: SourceLine[], offset: number): SourceLine | undefined {
  return lines.find((line) => offset >= line.start && offset <= line.end);
}

/**
 * Apply edits, tracking each output line's source origin
 * (§12.8): authored lines keep their template position,
 * replacement lines inherit the edited line's origin, and a
 * block fragment splice carries its fragment-local origins.
 */
function applyEdits(
  source: string,
  edits: Edit[],
  originPrefix: string,
): { text: string; lineOrigins: string[] } {
  const sourceLines = splitLines(source);
  const lineIndexAt = (offset: number): number => {
    let index = 0;
    for (let i = 0; i < sourceLines.length; i++) {
      if ((sourceLines[i]?.start ?? 0) <= offset) index = i;
      else break;
    }
    return index;
  };
  const out: Array<{ text: string; origin: string }> = [
    { text: '', origin: `${originPrefix}@0` },
  ];
  const appendChunk = (chunk: string, origins: string[]): void => {
    const parts = chunk.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) out.push({ text: '', origin: origins[i] ?? origins[origins.length - 1] ?? `${originPrefix}@0` });
      const current = out[out.length - 1];
      if (current === undefined) break;
      const part = parts[i] ?? '';
      if (i === 0 && current.text.trim() === '' && part.trim() !== '' && origins[0] !== undefined) {
        current.origin = origins[0];
      }
      current.text += part;
    }
  };
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  let cursor = 0;
  const appendUnchanged = (end: number): void => {
    if (end <= cursor) return;
    const chunk = source.slice(cursor, end);
    const startLine = lineIndexAt(cursor);
    appendChunk(
      chunk,
      chunk.split('\n').map((_, i) => `${originPrefix}@${startLine + i}`),
    );
  };
  for (const edit of sorted) {
    if (edit.start < cursor) continue; // overlapped by an earlier, larger edit
    appendUnchanged(edit.start);
    const editOrigin = `${originPrefix}@${lineIndexAt(edit.start)}`;
    appendChunk(
      edit.replacement,
      edit.lineOrigins ?? edit.replacement.split('\n').map(() => editOrigin),
    );
    cursor = edit.end;
  }
  appendUnchanged(source.length);
  return { text: out.map((line) => line.text).join('\n'), lineOrigins: out.map((line) => line.origin) };
}

function isConsumed(edits: Edit[], ph: PlaceholderRef): boolean {
  return edits.some((e) => ph.source.start >= e.start && ph.source.end <= e.end);
}

/* ------------------------------------------------------------------ */
/* URL / stylesheet / background / class validation                    */
/* ------------------------------------------------------------------ */

function encodeUrlChars(url: string): string {
  return url.replace(/[\u0000-\u0020"<>\\^`{}|()]/g, (ch) => {
    const code = ch.charCodeAt(0);
    return `%${code.toString(16).toUpperCase().padStart(2, '0')}`;
  });
}

function encodeUrlSegment(text: string): string {
  return encodeURIComponent(text).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * Validate a whole variable-supplied URL for a link/image/video
 * destination. Returns the encoded URL, or undefined when the
 * scheme/shape is not allowed for that destination kind.
 */
function validateWholeUrl(text: string, kind: 'link' | 'image' | 'video'): string | undefined {
  const url = text.trim();
  if (url === '' || /[\u0000-\u0020\\<>]/.test(url)) return undefined;
  if (url.startsWith('//')) return undefined;
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(url);
  if (scheme !== null) {
    const name = (scheme[1] ?? '').toLowerCase();
    const allowed = kind === 'link' ? ['http', 'https', 'mailto'] : ['http', 'https'];
    // Video destinations keep the parser's degradation (a
    // non-allowlisted URL becomes a link/plain text, §12.4), so
    // any scheme is passed through encoded except the ones that
    // must never become a live link.
    if (kind !== 'video' && !allowed.includes(name)) return undefined;
    if (kind === 'video' && ['javascript', 'data', 'vbscript', 'file'].includes(name)) {
      return encodeUrlChars(url);
    }
  }
  return encodeUrlChars(url);
}

function isValidStylesheetUrl(text: string): boolean {
  const url = text.trim();
  if (url === '' || /[\s"'<>\\;]/.test(url) || url.startsWith('//')) return false;
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(url);
  if (scheme !== null) return (scheme[1] ?? '').toLowerCase() === 'https';
  return true;
}

function classTokensFrom(
  state: CompileState,
  ph: PlaceholderRef,
  pv: PlaceholderValue,
): string[] {
  const raw = rawOrFormatted(state, ph, pv);
  if (raw === undefined || raw === null) return [];
  const parts =
    typeof raw === 'string'
      ? [raw]
      : Array.isArray(raw) && raw.every((item) => typeof item === 'string')
        ? (raw as string[])
        : undefined;
  if (parts === undefined) {
    state.diagnostics.push(
      diag('invalid-class-list-value', 'error', 'Class value must be a string or string array.', ph),
    );
    return [];
  }
  const tokens: string[] = [];
  for (const token of parts.flatMap((part) => part.split(/\s+/).filter(Boolean))) {
    if (CLASS_TOKEN.test(token)) tokens.push(token);
    else {
      state.diagnostics.push(
        diag('invalid-class-token', 'error', 'Invalid class token dropped.', ph),
      );
    }
  }
  return tokens;
}

/* ------------------------------------------------------------------ */
/* CSS validation                                                      */
/* ------------------------------------------------------------------ */

function balancedCss(text: string): boolean {
  let braces = 0;
  let parens = 0;
  let brackets = 0;
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    const next = text[i + 1] ?? '';
    if (quote !== null) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      else if (ch === '\n') return false;
      continue;
    }
    if (ch === '/' && next === '*') {
      const close = text.indexOf('*/', i + 2);
      if (close === -1) return false;
      i = close + 1;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '{') braces++;
    else if (ch === '}') braces--;
    else if (ch === '(') parens++;
    else if (ch === ')') parens--;
    else if (ch === '[') brackets++;
    else if (ch === ']') brackets--;
    if (braces < 0 || parens < 0 || brackets < 0) return false;
  }
  return braces === 0 && parens === 0 && brackets === 0 && quote === null;
}

function hasDangerousCss(text: string): boolean {
  if (/```/.test(text) || /<\/style/i.test(text)) return true;
  if (/@import\b/i.test(text)) return true;
  if (/expression\s*\(/i.test(text) || /javascript\s*:/i.test(text)) return true;
  if (/behavior\s*:/i.test(text) || /-moz-binding/i.test(text)) return true;
  const urlPattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\)/gi;
  let m: RegExpExecArray | null;
  while ((m = urlPattern.exec(text)) !== null) {
    const target = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (!/^data:/i.test(target)) return true;
  }
  return false;
}

function isValidCssValue(text: string): boolean {
  const value = text.trim();
  if (value === '') return true;
  if (/[;{}<>\n\r]/.test(value)) return false;
  if (/@/.test(value)) return false;
  if (hasDangerousCss(value)) return false;
  return balancedCss(value);
}

function isValidCssFragment(text: string): boolean {
  if (hasDangerousCss(text)) return false;
  return balancedCss(text);
}

function encodeCssString(text: string, quote: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .split(quote)
    .join(`\\${quote}`)
    .replace(/\n/g, '\\A ')
    .replace(/\r/g, '')
    .replace(/</g, '\\3C ');
}

interface CssRegion {
  contentStart: number;
  contentEnd: number;
}

function trailingCssRegion(source: string, lines: SourceLine[]): CssRegion | undefined {
  let bodyStart = 0;
  if (/^---[ \t]*$/.test(lines[0]?.text ?? '')) {
    const close = lines.findIndex((line, i) => i > 0 && /^---[ \t]*$/.test(line.text));
    if (close !== -1) bodyStart = close + 1;
  }
  let lastStart = -1;
  let lastEnd = -1;
  let lastLang = '';
  let i = bodyStart;
  while (i < lines.length) {
    const trimmed = lines[i]?.text.trim() ?? '';
    const open = /^```(\w*)\s*$/.exec(trimmed);
    if (open !== null) {
      let j = i + 1;
      while (j < lines.length && (lines[j]?.text.trim() ?? '') !== '```') j++;
      if (j < lines.length) {
        lastStart = i;
        lastEnd = j;
        lastLang = (open[1] ?? '').toLowerCase();
        i = j + 1;
        continue;
      }
    }
    i++;
  }
  if (lastStart === -1 || lastLang !== 'css') return undefined;
  if (lines.slice(lastEnd + 1).some((line) => line.text.trim() !== '')) return undefined;
  const openLine = lines[lastStart];
  const closeLine = lines[lastEnd];
  if (openLine === undefined || closeLine === undefined) return undefined;
  return { contentStart: openLine.end + 1, contentEnd: closeLine.start };
}

/** Whether a CSS placeholder sits inside a comment or a string, and which quote. */
function cssLexicalState(
  source: string,
  region: CssRegion,
  offset: number,
): { inComment: boolean; quote: string | null } {
  let quote: string | null = null;
  let i = region.contentStart;
  while (i < offset) {
    const ch = source[i] ?? '';
    const next = source[i + 1] ?? '';
    if (quote !== null) {
      if (ch === '\\') i += 2;
      else {
        if (ch === quote) quote = null;
        i++;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      const close = source.indexOf('*/', i + 2);
      if (close === -1 || close + 2 > offset) return { inComment: true, quote: null };
      i = close + 2;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    i++;
  }
  return { inComment: false, quote };
}

/** The rule span enclosing a selector placeholder, for dropping an invalid rule. */
function cssRuleSpan(
  source: string,
  region: CssRegion,
  offset: number,
  searchFrom: number,
): Edit | undefined {
  let start = region.contentStart;
  for (let i = offset - 1; i >= region.contentStart; i--) {
    const ch = source[i] ?? '';
    if (ch === '}' || ch === '{') {
      start = i + 1;
      break;
    }
  }
  const open = source.indexOf('{', searchFrom);
  if (open === -1 || open >= region.contentEnd) return undefined;
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < region.contentEnd; i++) {
    const ch = source[i] ?? '';
    const next = source[i + 1] ?? '';
    if (quote !== null) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && next === '*') {
      const close = source.indexOf('*/', i + 2);
      if (close === -1) return undefined;
      i = close + 1;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return { start, end: i + 1, replacement: '' };
    }
  }
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Frontmatter                                                         */
/* ------------------------------------------------------------------ */

interface FrontmatterInfo {
  closeLine: number;
  lines: SourceLine[];
}

function frontmatterInfo(lines: SourceLine[]): FrontmatterInfo | undefined {
  if (!/^---[ \t]*$/.test(lines[0]?.text ?? '')) return undefined;
  for (let i = 1; i < lines.length; i++) {
    if (/^---[ \t]*$/.test(lines[i]?.text ?? '')) return { closeLine: i, lines: lines.slice(1, i) };
  }
  return undefined;
}

function yamlKeyOf(line: SourceLine): { key: string; valueStart: number } | undefined {
  const content = line.text.slice(line.indent);
  const m = /^([^:\s][^:]*):(?:[ \t]+(.*))?$/.exec(content);
  if (m === null) return undefined;
  const colon = content.indexOf(':');
  let valueStart = line.start + line.indent + colon + 1;
  while (valueStart < line.end && /[ \t]/.test(line.text[valueStart - line.start] ?? '')) valueStart++;
  return { key: (m[1] ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').toLowerCase(), valueStart };
}

function stripOuterQuotes(text: string): string {
  const trimmed = text.trim();
  const m = /^(['"])([\s\S]*)\1$/.exec(trimmed);
  return m ? (m[2] ?? '') : trimmed;
}

function placeholdersIn(
  template: DeckTemplate,
  start: number,
  end: number,
): PlaceholderRef[] {
  return template.placeholders.filter(
    (ph) => !ph.literal && !ph.malformed && ph.source.start >= start && ph.source.end <= end,
  );
}

/** Compose authored text + placeholder scalar contributions over a span. */
function composeSpan(
  state: CompileState,
  source: string,
  start: number,
  end: number,
  placeholders: PlaceholderRef[],
): string {
  let out = '';
  let cursor = start;
  for (const ph of placeholders) {
    out += source.slice(cursor, ph.source.start);
    out += scalarText(state, ph, placeholderValue(state, ph));
    cursor = ph.source.end;
  }
  out += source.slice(cursor, end);
  return out;
}

function stylesheetItemsFromExpression(
  state: CompileState,
  source: string,
  start: number,
  end: number,
  template: DeckTemplate,
): string[] {
  const placeholders = placeholdersIn(template, start, end);
  const expression = source.slice(start, end).trim();
  const items: string[] = [];
  const pushValidated = (candidate: string, ph?: PlaceholderRef): void => {
    const url = candidate.trim();
    if (isValidStylesheetUrl(url)) items.push(url);
    else if (ph !== undefined) {
      state.diagnostics.push(
        diag('invalid-stylesheet-url', 'error', 'Stylesheet URL is not allowed and was dropped.', ph),
      );
    }
  };
  const only = placeholders.length === 1 ? placeholders[0] : undefined;
  if (
    only !== undefined &&
    stripOuterQuotes(expression) === only.raw
  ) {
    const raw = rawOrFormatted(state, only, placeholderValue(state, only));
    if (typeof raw === 'string') pushValidated(raw, only);
    else if (Array.isArray(raw)) {
      for (const item of raw) {
        if (typeof item === 'string') pushValidated(item, only);
        else {
          state.diagnostics.push(
            diag('invalid-stylesheet-url', 'error', 'Stylesheet list items must be strings.', only),
          );
        }
      }
    } else if (raw !== undefined && raw !== null) {
      state.diagnostics.push(
        diag('invalid-stylesheet-list-value', 'error', 'Stylesheets must be a string or string array.', only),
      );
    }
    return items;
  }
  if (placeholders.length === 0) {
    // Authored item: keep verbatim (the renderer loader applies
    // its own https rule); the compiler validates variable input.
    const authored = stripOuterQuotes(expression);
    if (authored !== '') items.push(authored);
    return items;
  }
  const composed = composeSpan(state, source, start, end, placeholders);
  pushValidated(stripOuterQuotes(composed), placeholders[0]);
  return items;
}

function splitInlineList(source: string, start: number, end: number): Array<{ start: number; end: number }> {
  const parts: Array<{ start: number; end: number }> = [];
  let partStart = start;
  let quote: string | null = null;
  let braceDepth = 0;
  for (let i = start; i < end; i++) {
    const ch = source[i] ?? '';
    if (quote !== null) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (source.startsWith('{{', i)) {
      braceDepth++;
      i++;
    } else if (source.startsWith('}}', i)) {
      braceDepth = Math.max(0, braceDepth - 1);
      i++;
    } else if (ch === ',' && braceDepth === 0) {
      parts.push({ start: partStart, end: i });
      partStart = i + 1;
    }
  }
  parts.push({ start: partStart, end });
  return parts.filter((part) => source.slice(part.start, part.end).trim() !== '');
}

const FRONTMATTER_VALIDATED: ReadonlySet<string> = new Set([
  'theme',
  'controls',
  'columns',
  'auto-advance',
]);
const DEFAULTS_VALIDATED: ReadonlySet<string> = new Set(['reveal', 'effect', 'duration', 'direction']);

function canonicalFrontmatterValue(
  state: CompileState,
  section: string,
  key: string,
  composed: string,
  ph: PlaceholderRef | undefined,
): string {
  const value = stripOuterQuotes(composed).trim();
  const invalid = (code: string, message: string, fallback: string): string => {
    if (ph !== undefined) state.diagnostics.push(diag(code, 'error', message, ph));
    return fallback;
  };
  if (section === 'root' && key === 'theme') {
    return parseTheme(value) ?? invalid('invalid-theme-value', 'Resolved theme is not a built-in theme.', 'light');
  }
  if (section === 'root' && key === 'controls') {
    return value === 'auto' || value === 'always'
      ? value
      : invalid('invalid-controls-value', 'Resolved controls value is not auto/always.', 'auto');
  }
  if (section === 'root' && key === 'columns') {
    const parsed = parseColumns(value);
    return parsed === undefined
      ? invalid('invalid-columns-value', 'Resolved columns value is not an integer.', '')
      : String(parsed);
  }
  if (section === 'root' && key === 'auto-advance') {
    const parsed = parseAutoAdvance(value);
    return parsed === undefined
      ? invalid('invalid-auto-advance-value', 'Resolved auto-advance value is malformed.', '')
      : parsed === 0
        ? 'off'
        : String(parsed / 1000);
  }
  if (section === 'defaults' && key === 'reveal') {
    return value === 'step' || value === 'all'
      ? value
      : invalid('invalid-reveal-value', 'Resolved reveal mode is not step/all.', '');
  }
  if (section === 'defaults' && key === 'effect') {
    return (EFFECTS as readonly string[]).includes(value)
      ? value
      : invalid('invalid-effect-value', 'Resolved effect is not a built-in effect.', '');
  }
  if (section === 'defaults' && key === 'direction') {
    return (DIRECTIONS as readonly string[]).includes(value)
      ? value
      : invalid('invalid-direction-value', 'Resolved direction is not a compass direction.', '');
  }
  if (section === 'defaults' && key === 'duration') {
    const parsed = parseDuration(/^\d+(?:\.\d+)?$/.test(value) ? `${value}ms` : value);
    return parsed === undefined
      ? invalid('invalid-duration-value', 'Resolved duration is malformed.', '')
      : `${parsed}ms`;
  }
  return value;
}

function frontmatterEdits(
  state: CompileState,
  source: string,
  lines: SourceLine[],
  template: DeckTemplate,
): Edit[] {
  const edits: Edit[] = [];
  const fm = frontmatterInfo(lines);
  if (fm === undefined) return edits;
  const closeLine = lines[fm.closeLine];
  let section = 'root';
  let i = 0;
  while (i < fm.lines.length) {
    const line = fm.lines[i];
    if (line === undefined) break;
    const pair = yamlKeyOf(line);
    if (line.indent === 0 && pair !== undefined) {
      const key = pair.key;
      if (key === 'variables') {
        // Declarations are compiler metadata: remove the block so
        // the ordinary parser never sees it.
        let j = i + 1;
        while (j < fm.lines.length) {
          const next = fm.lines[j];
          if (next !== undefined && next.text.trim() !== '' && next.indent === 0) break;
          j++;
        }
        const end = j < fm.lines.length ? (fm.lines[j]?.start ?? line.end) : (closeLine?.start ?? line.end);
        edits.push({ start: line.start, end, replacement: '' });
        section = 'root';
        i = j;
        continue;
      }
      if (key === 'stylesheets') {
        const valueText = source.slice(pair.valueStart, line.end).trim();
        if (valueText !== '') {
          const items: string[] = [];
          if (valueText.startsWith('[') && valueText.endsWith(']')) {
            const innerStart = source.indexOf('[', pair.valueStart) + 1;
            const innerEnd = line.start + line.text.lastIndexOf(']');
            for (const part of splitInlineList(source, innerStart, innerEnd)) {
              items.push(...stylesheetItemsFromExpression(state, source, part.start, part.end, template));
            }
          } else {
            items.push(
              ...stylesheetItemsFromExpression(state, source, pair.valueStart, line.end, template),
            );
          }
          edits.push({
            start: line.start,
            end: line.end,
            replacement:
              items.length === 0
                ? 'stylesheets: []'
                : `stylesheets:\n${items.map((item) => `  - ${item}`).join('\n')}`,
          });
          section = 'root';
          i++;
          continue;
        }
        section = 'stylesheets';
        i++;
        continue;
      }
      section = key === 'defaults' ? 'defaults' : 'root';
      const placeholders = placeholdersIn(template, line.start, line.end);
      if (placeholders.length > 0 && FRONTMATTER_VALIDATED.has(key)) {
        const composed = composeSpan(state, source, pair.valueStart, line.end, placeholders);
        const canonical = canonicalFrontmatterValue(state, 'root', key, composed, placeholders[0]);
        edits.push({
          start: pair.valueStart,
          end: line.end,
          replacement: canonical,
        });
      }
      i++;
      continue;
    }
    if (section === 'stylesheets' && /^\s*-\s+/.test(line.text)) {
      const itemStart = line.start + line.text.indexOf('-') + 1;
      let valueStart = itemStart;
      while (valueStart < line.end && /[ \t]/.test(source[valueStart] ?? '')) valueStart++;
      const placeholders = placeholdersIn(template, line.start, line.end);
      if (placeholders.length > 0) {
        const items = stylesheetItemsFromExpression(state, source, valueStart, line.end, template);
        edits.push({
          start: line.start,
          end: line.end,
          replacement: items.map((item) => `  - ${item}`).join('\n'),
        });
      }
      i++;
      continue;
    }
    if (section === 'defaults' && pair !== undefined && line.indent > 0) {
      const placeholders = placeholdersIn(template, line.start, line.end);
      if (placeholders.length > 0 && DEFAULTS_VALIDATED.has(pair.key)) {
        const composed = composeSpan(state, source, pair.valueStart, line.end, placeholders);
        const canonical = canonicalFrontmatterValue(state, 'defaults', pair.key, composed, placeholders[0]);
        edits.push({ start: pair.valueStart, end: line.end, replacement: canonical });
      }
      i++;
      continue;
    }
    i++;
  }
  return edits;
}

/* ------------------------------------------------------------------ */
/* Markers                                                             */
/* ------------------------------------------------------------------ */

interface MarkerSegment {
  commentStart: number;
  segmentStart: number;
  segmentEnd: number;
  key: string;
  valueStart: number;
  index: number;
}

function markerSegment(source: string, ph: PlaceholderRef): MarkerSegment | undefined {
  const commentStart = source.lastIndexOf('<!--', ph.source.start);
  if (commentStart === -1) return undefined;
  const commentEnd = source.indexOf('-->', ph.source.end);
  if (commentEnd === -1) return undefined;
  const insideStart = commentStart + 4;
  const inside = source.slice(insideStart, commentEnd);
  let offset = 0;
  const segments = inside.split(';');
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index] ?? '';
    const segmentStart = insideStart + offset;
    const segmentEnd = segmentStart + segment.length;
    offset += segment.length + 1;
    if (ph.source.start >= segmentStart && ph.source.end <= segmentEnd) {
      const colon = segment.indexOf(':');
      const key = colon === -1 ? '' : segment.slice(0, colon).trim().toLowerCase();
      let valueStart = colon === -1 ? segmentStart : segmentStart + colon + 1;
      while (valueStart < segmentEnd && /[ \t]/.test(source[valueStart] ?? '')) valueStart++;
      return { commentStart, segmentStart, segmentEnd, key, valueStart, index };
    }
  }
  return undefined;
}

const MARKER_VALIDATED: ReadonlySet<string> = new Set([
  'effect',
  'duration',
  'direction',
  'columns',
  'auto-advance',
  'sequence',
  'reveal',
  'background',
  'video',
  'id',
]);

function canonicalMarkerValue(
  state: CompileState,
  key: string,
  composed: string,
  ph: PlaceholderRef,
  placeholders: PlaceholderRef[],
): string {
  const value = composed.trim();
  const invalid = (code: string, message: string): string => {
    state.diagnostics.push(diag(code, 'error', message, ph));
    return '';
  };
  switch (key) {
    case 'reveal':
      return value === 'step' || value === 'all'
        ? value
        : invalid('invalid-reveal-value', 'Resolved reveal mode is not step/all.');
    case 'effect':
      return (EFFECTS as readonly string[]).includes(value)
        ? value
        : invalid('invalid-effect-value', 'Resolved effect is not a built-in effect.');
    case 'direction':
      return (DIRECTIONS as readonly string[]).includes(value)
        ? value
        : invalid('invalid-direction-value', 'Resolved direction is not a compass direction.');
    case 'duration': {
      const parsed = parseDuration(/^\d+(?:\.\d+)?$/.test(value) ? `${value}ms` : value);
      return parsed === undefined
        ? invalid('invalid-duration-value', 'Resolved duration is malformed.')
        : `${parsed}ms`;
    }
    case 'columns': {
      const parsed = parseColumns(value);
      return parsed === undefined
        ? invalid('invalid-columns-value', 'Resolved columns value is not an integer.')
        : String(parsed);
    }
    case 'auto-advance': {
      const parsed = parseAutoAdvance(value);
      return parsed === undefined
        ? invalid('invalid-auto-advance-value', 'Resolved auto-advance value is malformed.')
        : parsed === 0
          ? 'off'
          : String(parsed / 1000);
    }
    case 'sequence': {
      const nums = value
        .split(',')
        .map((part) => Number(part.trim()))
        .filter((n) => Number.isInteger(n));
      const parts = value.split(',').filter((part) => part.trim() !== '');
      return parts.length > 0 && nums.length === parts.length && nums.every((n) => n >= 1)
        ? nums.join(', ')
        : invalid('invalid-sequence-value', 'Resolved sequence is not a list of panel indexes.');
    }
    case 'background': {
      if (/;|-->|[\n\r]/.test(value)) {
        return invalid('invalid-background-value', 'Resolved background contains marker break-out text.');
      }
      const parsed = parseBackground(value);
      if (parsed === null) {
        return invalid('invalid-background-value', 'Resolved background is not a colour or image.');
      }
      return parsed.kind === 'image' ? value.replace(/\s+/g, '%20') : value;
    }
    case 'id': {
      const id = validSourceId(value);
      return id ?? invalid('invalid-source-id', 'Resolved source id is not a valid identity token.');
    }
    case 'video': {
      const encoded = validateWholeUrl(value, 'video');
      if (encoded === undefined) {
        return invalid('invalid-video-url', 'Resolved video URL is malformed.');
      }
      if (classifyVideoUrl(encoded) === null) {
        state.diagnostics.push(
          diag('video-url-not-embeddable', 'warning', 'Resolved video URL is not embeddable; it renders as a link.', ph),
        );
      }
      return encoded;
    }
    default:
      return value;
  }
}

function markerEdits(
  state: CompileState,
  source: string,
  template: DeckTemplate,
  existing: Edit[],
): Edit[] {
  const edits: Edit[] = [];
  const groups = new Map<string, { segment: MarkerSegment; placeholders: PlaceholderRef[] }>();
  for (const ph of template.placeholders) {
    if (ph.literal || ph.malformed || isConsumed(existing, ph)) continue;
    if (!['marker', 'background', 'video-url'].includes(ph.context)) continue;
    const segment = markerSegment(source, ph);
    if (segment === undefined || !MARKER_VALIDATED.has(segment.key)) continue;
    const groupKey = `${segment.commentStart}:${segment.segmentStart}`;
    const group = groups.get(groupKey) ?? { segment, placeholders: [] };
    group.placeholders.push(ph);
    groups.set(groupKey, group);
  }
  for (const { segment, placeholders } of groups.values()) {
    const first = placeholders[0];
    if (first === undefined) continue;
    // A whole-placeholder sequence may be an array value.
    if (
      segment.key === 'sequence' &&
      placeholders.length === 1 &&
      source.slice(segment.valueStart, segment.segmentEnd).trim() === first.raw
    ) {
      const raw = rawOrFormatted(state, first, placeholderValue(state, first));
      const nums = Array.isArray(raw)
        ? raw.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1)
        : undefined;
      const valid =
        nums !== undefined && Array.isArray(raw) && nums.length === raw.length && nums.length > 0;
      if (!valid && typeof raw !== 'string') {
        state.diagnostics.push(
          diag('invalid-sequence-value', 'error', 'Resolved sequence is not a list of panel indexes.', first),
        );
        edits.push({ start: segment.valueStart, end: segment.segmentEnd, replacement: '' });
        continue;
      }
      if (valid) {
        edits.push({
          start: segment.valueStart,
          end: segment.segmentEnd,
          replacement: (nums ?? []).join(', '),
        });
        continue;
      }
    }
    const composed = composeSpan(state, source, segment.valueStart, segment.segmentEnd, placeholders);
    const canonical = canonicalMarkerValue(state, segment.key, composed, first, placeholders);
    edits.push({ start: segment.valueStart, end: segment.segmentEnd, replacement: canonical });
  }
  return edits;
}

/* ------------------------------------------------------------------ */
/* Markdown fragments                                                  */
/* ------------------------------------------------------------------ */

function inlineFragmentText(fragment: string): string {
  return fragment
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s*#{1,6}\s+/, '')
        .replace(/^\s*[-*+]\s+/, '')
        .replace(/^\s*\d+[.)]\s+/, '')
        .replace(/^\s*>\s?/, '')
        .replace(/^\s*(?:\*{2,4}|---)\s*$/, ''),
    )
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isBlockSplice(source: string, lines: SourceLine[], ph: PlaceholderRef): boolean {
  const line = lineAt(lines, ph.source.start);
  if (line === undefined || line.text.trim() !== ph.raw) return false;
  const index = lines.indexOf(line);
  const prev = lines[index - 1]?.text.trim() ?? '';
  const next = lines[index + 1]?.text.trim() ?? '';
  const boundary = (text: string): boolean =>
    text === '' ||
    text === '**' ||
    text === '***' ||
    /^\*\*\*\*(\s+.*)?$/.test(text) ||
    (text.startsWith('<!--') && text.endsWith('-->'));
  return boundary(prev) && boundary(next);
}

interface ResolvedFragment {
  text: string;
  /** Fragment-local line origins for a block splice (§12.8). */
  lineOrigins?: string[];
}

function resolveFragment(
  state: CompileState,
  source: string,
  lines: SourceLine[],
  ph: PlaceholderRef,
  originPrefix: string,
  occurrence: number,
  forcedRaw?: string,
): ResolvedFragment {
  const line = lineAt(lines, ph.source.start);
  const lineIndex = line === undefined ? 0 : lines.indexOf(line);
  // Identity chain (§12.8): placeholder path plus its occurrence
  // in the containing source, so the same fragment path spliced
  // twice stays two distinguishable subtrees.
  const key = `${originPrefix}>${ph.normalizedPath}@${lineIndex}#${occurrence}`;
  const pv = forcedRaw === undefined ? placeholderValue(state, ph) : undefined;
  let raw: DeckVariableValue | undefined =
    forcedRaw ?? (pv === undefined ? undefined : rawOrFormatted(state, ph, pv));
  // A missing value (or an intentional null/empty) renders empty
  // or the declaration default — never the last-good fragment.
  // Only an update *failure* retains last-good content (§12.10).
  if (pv?.status === 'missing' && (raw === undefined || raw === null)) return { text: '' };
  if (raw === null) return { text: '' };
  let failed = false;
  if (raw === undefined || typeof raw !== 'string') {
    state.diagnostics.push(
      diag('invalid-fragment-value', 'error', 'Markdown fragment value must be a string.', ph),
    );
    failed = true;
  } else if (state.fragmentStack.includes(ph.normalizedPath)) {
    state.diagnostics.push(diag('fragment-cycle', 'error', 'Markdown fragment cycle detected.', ph));
    failed = true;
  } else if (state.fragmentStack.length >= VARIABLE_MAX_FRAGMENT_DEPTH) {
    state.diagnostics.push(diag('fragment-too-deep', 'error', 'Markdown fragment nesting exceeds the cap.', ph));
    failed = true;
  } else if (state.expandedFragmentLength + raw.length > VARIABLE_MAX_EXPANDED_FRAGMENT_LENGTH) {
    state.diagnostics.push(
      diag('fragment-too-large', 'error', 'Expanded Markdown fragments exceed the size cap.', ph),
    );
    failed = true;
  }
  if (failed) {
    const lastGood = state.lastGoodFragments[key];
    if (
      typeof lastGood !== 'string' ||
      state.expandedFragmentLength + lastGood.length > VARIABLE_MAX_EXPANDED_FRAGMENT_LENGTH
    ) {
      return { text: '' };
    }
    state.diagnostics.push(
      diag('fragment-last-good', 'warning', 'Last-good Markdown fragment kept after an update failure.', ph),
    );
    raw = lastGood;
  }
  const fragmentRaw = raw as string;
  state.expandedFragmentLength += fragmentRaw.length;
  state.fragments[key] = fragmentRaw;
  // Scan/resolve nested placeholders against the same values.
  // The leading newline keeps a fragment-leading *** a screen
  // delimiter (not frontmatter); the trailing comment keeps a
  // fragment css fence displayed code (not the deck stylesheet).
  const nestedSource = `\n${fragmentRaw}\n\n<!-- wd-fragment-end -->\n`;
  const nestedTemplate = parseDeckTemplate(nestedSource);
  for (const dependency of nestedTemplate.dependencies) addDependency(state, dependency);
  const diagnosticStart = state.diagnostics.length;
  for (const d of nestedTemplate.diagnostics) {
    state.diagnostics.push({ ...d, source: ph.source, context: 'markdown-fragment' });
  }
  state.fragmentStack.push(ph.normalizedPath);
  const resolved = resolveSource(state, nestedSource, nestedTemplate, true, key);
  state.fragmentStack.pop();
  for (let i = diagnosticStart; i < state.diagnostics.length; i++) {
    const d = state.diagnostics[i];
    if (d !== undefined && d.source !== ph.source) {
      state.diagnostics[i] = { ...d, source: ph.source };
    }
  }
  // A failure *inside* the fragment (a nested cycle, cap, or
  // invalid nested fragment) is still an update failure of
  // this fragment: keep the last-good whole fragment rather
  // than rendering the new one with a hole (§12.10).
  if (forcedRaw === undefined) {
    const failureCodes = new Set([
      'fragment-cycle',
      'fragment-too-deep',
      'fragment-too-large',
      'invalid-fragment-value',
    ]);
    const failedInside = state.diagnostics
      .slice(diagnosticStart)
      .some((d) => failureCodes.has(d.code));
    const lastGood = state.lastGoodFragments[key];
    if (failedInside && typeof lastGood === 'string' && lastGood !== fragmentRaw) {
      state.diagnostics.push(
        diag('fragment-last-good', 'warning', 'Last-good Markdown fragment kept after an update failure.', ph),
      );
      return resolveFragment(state, source, lines, ph, originPrefix, occurrence, lastGood);
    }
  }
  let fragment = resolved.text.startsWith('\n') ? resolved.text.slice(1) : resolved.text;
  fragment = fragment.replace(/\n\n<!-- wd-fragment-end -->\n$/, '');
  if (!isBlockSplice(source, lines, ph)) return { text: inlineFragmentText(fragment) };
  // Drop the guard lines' origins and renumber fragment-local
  // positions from 0 (the leading guard newline shifted them).
  const lineOrigins = resolved.lineOrigins
    .slice(1, fragment.split('\n').length + 1)
    .map((origin) => origin.replace(/@(\d+)$/, (_m, n: string) => `@${Math.max(0, Number(n) - 1)}`));
  return { text: fragment, lineOrigins };
}

/* ------------------------------------------------------------------ */
/* Source resolution                                                   */
/* ------------------------------------------------------------------ */

function resolveSource(
  state: CompileState,
  source: string,
  template: DeckTemplate,
  isFragment: boolean,
  originPrefix: string,
): { text: string; lineOrigins: string[] } {
  const lines = splitLines(source);
  const edits: Edit[] = [];
  if (!isFragment) edits.push(...frontmatterEdits(state, source, lines, template));
  edits.push(...markerEdits(state, source, template, edits));
  const css = trailingCssRegion(source, lines);

  for (const ph of template.placeholders) {
    if (isConsumed(edits, ph)) continue;
    if (ph.literal) {
      // Escaped placeholders render literal braces; code stays as authored.
      if (ph.raw.startsWith('\\') && ph.context !== 'code') {
        edits.push({ start: ph.source.start, end: ph.source.start + 1, replacement: '' });
      }
      continue;
    }
    if (ph.malformed) {
      const closeToken = ph.kind === 'markdown' ? '}}}' : '}}';
      if (!ph.raw.endsWith(closeToken)) {
        // Unclosed: drop only the opening braces so the rest of
        // the deck still renders.
        const openLength = ph.kind === 'markdown' ? 3 : 2;
        edits.push({ start: ph.source.start, end: ph.source.start + openLength, replacement: '' });
      } else {
        edits.push({ start: ph.source.start, end: ph.source.end, replacement: '' });
      }
      continue;
    }

    const segment = markerSegment(source, ph);
    const inMarker = segment !== undefined && ph.context !== 'code';

    switch (ph.context) {
      case 'code':
        break;
      case 'markdown-fragment': {
        const occurrence = template.placeholders
          .slice(0, template.placeholders.indexOf(ph))
          .filter(
            (other) =>
              other.context === 'markdown-fragment' &&
              other.normalizedPath === ph.normalizedPath &&
              lineAt(lines, other.source.start) === lineAt(lines, ph.source.start),
          ).length;
        const fragment = resolveFragment(state, source, lines, ph, originPrefix, occurrence);
        edits.push({
          start: ph.source.start,
          end: ph.source.end,
          replacement: fragment.text,
          ...(fragment.lineOrigins !== undefined ? { lineOrigins: fragment.lineOrigins } : {}),
        });
        break;
      }
      case 'css-fragment': {
        const pv = placeholderValue(state, ph);
        const raw = rawOrFormatted(state, ph, pv);
        let replacement = '';
        if (typeof raw === 'string' && raw !== '') {
          if (isValidCssFragment(raw)) replacement = raw;
          else {
            state.diagnostics.push(
              diag('invalid-css-fragment', 'error', 'CSS fragment is unsafe or malformed and was dropped.', ph),
            );
          }
        } else if (raw !== undefined && raw !== null && raw !== '') {
          state.diagnostics.push(
            diag('invalid-css-fragment', 'error', 'CSS fragment value must be a string.', ph),
          );
        }
        edits.push({ start: ph.source.start, end: ph.source.end, replacement });
        break;
      }
      case 'css-selector':
      case 'css-value': {
        const pv = placeholderValue(state, ph);
        const text = scalarText(state, ph, pv);
        let replacement = '';
        const lexical =
          css !== undefined && ph.source.start >= css.contentStart && ph.source.start < css.contentEnd
            ? cssLexicalState(source, css, ph.source.start)
            : { inComment: false, quote: null };
        if (lexical.inComment) {
          replacement = text.replace(/\*\//g, '* /').replace(/[\n\r]+/g, ' ').replace(/</g, '');
        } else if (lexical.quote !== null) {
          replacement = encodeCssString(text, lexical.quote);
        } else if (ph.context === 'css-selector') {
          // An @media/@supports prelude placeholder is a value
          // (e.g. a breakpoint dimension), not a selector
          // identifier, even though the scanner tags the prelude
          // as selector context.
          const preludeStart =
            css === undefined
              ? ph.source.start
              : Math.max(
                  css.contentStart,
                  source.lastIndexOf('{', ph.source.start - 1) + 1,
                  source.lastIndexOf('}', ph.source.start - 1) + 1,
                );
          const prelude = source.slice(preludeStart, ph.source.start);
          const inAtRulePrelude =
            /@(media|supports)\b/.test(prelude) &&
            (prelude.match(/\(/g) ?? []).length > (prelude.match(/\)/g) ?? []).length;
          if (inAtRulePrelude && isValidCssValue(text)) replacement = text.trim();
          else if (!inAtRulePrelude && CLASS_TOKEN.test(text.trim())) replacement = text.trim();
          else {
            state.diagnostics.push(
              diag('invalid-css-selector', 'error', 'CSS selector fragment is not an identifier; rule dropped.', ph),
            );
            const rule =
              css === undefined ? undefined : cssRuleSpan(source, css, ph.source.start, ph.source.end);
            edits.push(rule ?? { start: ph.source.start, end: ph.source.end, replacement: '' });
            continue;
          }
        } else if (isValidCssValue(text)) {
          replacement = text.trim();
        } else {
          state.diagnostics.push(
            diag('invalid-css-value', 'error', 'CSS value is unsafe or malformed and was dropped.', ph),
          );
        }
        edits.push({ start: ph.source.start, end: ph.source.end, replacement });
        break;
      }
      case 'link-destination':
      case 'image-destination': {
        const pv = placeholderValue(state, ph);
        const text = scalarText(state, ph, pv);
        const before = source.slice(0, ph.source.start).trimEnd();
        const after = source.slice(ph.source.end).trimStart();
        const whole = before.endsWith('(') && (after.startsWith(')') || after.startsWith('"'));
        let replacement: string;
        if (!whole) {
          replacement = encodeUrlSegment(text);
        } else {
          const validated = validateWholeUrl(text, ph.context === 'link-destination' ? 'link' : 'image');
          if (validated === undefined) {
            if (text.trim() !== '') {
              state.diagnostics.push(
                diag('invalid-url-value', 'error', 'Resolved URL is not allowed for this destination.', ph),
              );
            }
            replacement = '#';
          } else replacement = validated;
        }
        edits.push({ start: ph.source.start, end: ph.source.end, replacement });
        break;
      }
      case 'marker': {
        if (segment !== undefined && (segment.key === 'class' || segment.key === 'panel-class')) {
          const tokens = classTokensFrom(state, ph, placeholderValue(state, ph));
          edits.push({ start: ph.source.start, end: ph.source.end, replacement: tokens.join(' ') });
        } else {
          const text = scalarText(state, ph, placeholderValue(state, ph));
          edits.push({
            start: ph.source.start,
            end: ph.source.end,
            replacement: sentinelFor(state, source, text),
          });
        }
        break;
      }
      case 'frontmatter':
      case 'frontmatter-list':
      case 'text':
      case 'heading':
      case 'notes':
      case 'alt-text':
      case 'link-title':
      case 'image-title':
      case 'background':
      case 'video-url':
      default: {
        // Background/video/frontmatter-list placeholders that
        // reach here were not grouped (e.g. partial forms the
        // group pass already handled are consumed above); the
        // sentinel keeps any remaining value from breaking out
        // of its authored context, and model substitution puts
        // the exact text back where the parser carried it.
        void inMarker;
        const pv = placeholderValue(state, ph);
        let text: string;
        if (ph.kind === 'markdown') {
          const raw = rawOrFormatted(state, ph, pv);
          text = inlineFragmentText(typeof raw === 'string' ? raw : '');
        } else {
          text = scalarText(state, ph, pv);
        }
        edits.push({
          start: ph.source.start,
          end: ph.source.end,
          replacement: sentinelFor(state, source, text),
        });
        break;
      }
    }
  }
  return applyEdits(source, edits, originPrefix);
}

function substituteSentinels(state: CompileState, deck: Deck): void {
  if (state.sentinels.size === 0) return;
  const raw = (text: string): string =>
    text.replace(SENTINEL_PATTERN, (token) => state.sentinels.get(token) ?? token);
  const html = (text: string): string =>
    text.replace(SENTINEL_PATTERN, (token) => {
      const value = state.sentinels.get(token);
      return value === undefined ? token : escapeHtml(value);
    });
  if (deck.title !== undefined) deck.title = raw(deck.title);
  if (deck.author !== undefined) deck.author = raw(deck.author);
  for (const section of deck.sections) {
    if (section.title !== undefined) section.title = raw(section.title);
    for (const screen of section.screens) {
      if (screen.title !== undefined) screen.title = raw(screen.title);
      if (screen.notes !== undefined) screen.notes = raw(screen.notes);
      for (const panel of screen.panels) {
        for (const block of panel.blocks) {
          block.markdown = raw(block.markdown);
          block.html = html(block.html);
          block.text = raw(block.text);
        }
        panel.text = panel.blocks
          .map((block) => block.text)
          .filter((text) => text !== '')
          .join('\n');
      }
    }
  }
}

function dedupeDiagnostics(diagnostics: VariableDiagnostic[]): VariableDiagnostic[] {
  const seen = new Set<string>();
  const out: VariableDiagnostic[] = [];
  for (const d of diagnostics) {
    const key = [
      d.code,
      d.path ?? '',
      d.context ?? '',
      d.source?.start ?? '',
      d.source?.end ?? '',
      d.message,
    ].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  // A required-variable error already says everything the generic
  // missing-variable warning would for that path.
  const requiredPaths = new Set(
    out.filter((d) => d.code === 'missing-required-variable').map((d) => d.path),
  );
  return out.filter((d) => !(d.code === 'missing-variable' && requiredPaths.has(d.path)));
}

/**
 * Duplicate identities (two units claiming one explicit `id:`,
 * §12.8) degrade deterministically: every claimant gets an
 * occurrence suffix and a diagnostic names the ambiguity —
 * place preservation then follows occurrence order, never a
 * silent guess. Implicit source identities are unique by
 * construction; this guards explicit ids.
 */
function dedupeIdentity(state: CompileState, identity: DeckIdentity): void {
  const dedupe = (ids: string[], kind: string): string[] => {
    const counts = new Map<string, number>();
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
    const seen = new Map<string, number>();
    return ids.map((id) => {
      if ((counts.get(id) ?? 0) < 2) return id;
      const occurrence = (seen.get(id) ?? 0) + 1;
      seen.set(id, occurrence);
      if (occurrence === 1) {
        state.diagnostics.push({
          code: 'duplicate-source-id',
          severity: 'warning',
          message: `Duplicate ${kind} source identity; occurrence order decides place preservation.`,
        });
      }
      return `${id}~${occurrence}`;
    });
  };
  const sectionIds = dedupe(
    identity.sections.map((section) => section.id),
    'section',
  );
  identity.sections.forEach((section, i) => {
    section.id = sectionIds[i] ?? section.id;
  });
  const screens = identity.sections.flatMap((section) => section.screens);
  const screenIds = dedupe(
    screens.map((screen) => screen.id),
    'screen',
  );
  screens.forEach((screen, i) => {
    screen.id = screenIds[i] ?? screen.id;
  });
  const panelIds = dedupe(
    screens.flatMap((screen) => screen.panels),
    'panel',
  );
  let panelIndex = 0;
  for (const screen of screens) {
    screen.panels = screen.panels.map(() => panelIds[panelIndex++] ?? '');
  }
}

/**
 * Resolve a scanned template against a value snapshot (spec
 * §12.5). `values` are host initial values; adapter values and
 * explicit updates layer by §12.3 precedence via options.
 * Never throws for missing/invalid values: diagnostics carry
 * the degradation.
 */
export function resolveDeck(
  template: DeckTemplate,
  values?: Record<string, DeckVariableValue>,
  options: ResolveDeckOptions = {},
): ResolvedDeck {
  const effective = effectiveDeckVariableValues({
    declarations: template.declarations,
    adapterValues: options.adapterValues,
    hostValues: values ?? {},
    updates: options.updates,
  });
  const validation = validateVariableValues(template.declarations, effective.values);
  const declarationProblemCodes = new Set([
    'unsafe-pattern',
    'invalid-pattern',
    'unknown-formatter',
    'malformed-formatter',
  ]);
  const invalidPaths = new Set(
    validation
      .filter((d) => d.severity === 'error' && d.path !== undefined && !declarationProblemCodes.has(d.code))
      .map((d) => d.path as string),
  );
  const state: CompileState = {
    values: effective.values,
    declarations: template.declarations,
    invalidPaths,
    options,
    diagnostics: [...template.diagnostics, ...effective.diagnostics, ...validation],
    dependencies: [],
    sentinels: new Map(),
    sentinelSeq: 0,
    fragmentStack: [],
    expandedFragmentLength: 0,
    lastGoodFragments: options.lastGoodFragments ?? {},
    fragments: {},
  };
  for (const dependency of template.dependencies) addDependency(state, dependency);

  const hasDeclarations = Object.keys(template.declarations).length > 0;
  const hasActive = template.placeholders.some((ph) => !ph.literal || ph.raw.startsWith('\\'));
  let deck: Deck;
  let identity: DeckIdentity;
  if (!hasActive && !hasDeclarations) {
    ({ deck, identity } = parseDeckWithIdentity(template.source));
  } else {
    const resolved = resolveSource(state, template.source, template, false, 'authored');
    ({ deck, identity } = parseDeckWithIdentity(resolved.text, resolved.lineOrigins));
    substituteSentinels(state, deck);
  }
  dedupeIdentity(state, identity);
  return {
    deck,
    identity,
    fragments: state.fragments,
    values: effective.values,
    diagnostics: dedupeDiagnostics(state.diagnostics),
    dependencies: state.dependencies,
  };
}

/** One-call convenience path: scan + resolve (spec §12.5). */
export function compileDeck(
  markdown: string,
  values?: Record<string, DeckVariableValue>,
  options: ResolveDeckOptions = {},
): ResolvedDeck {
  return resolveDeck(parseDeckTemplate(markdown), values, options);
}

export { parseDeckTemplate };
export type { DeckTemplate };
