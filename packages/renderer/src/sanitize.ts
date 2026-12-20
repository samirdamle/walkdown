/**
 * Deck CSS sanitising (spec §2.8, §11.2–§11.3, §12.9).
 *
 * Deck CSS is presentation only — the inline block and every
 * external stylesheet alike, because stylesheet attachment can
 * be variable-driven and must not become a sanitisation bypass
 * (issue #307). The renderer MUST ignore
 * `@import` rules and `url()` references to external resources
 * inside the inline CSS block, and deck CSS MUST NOT hide panels
 * or change the step count. This module enforces that where it
 * can, statically, before the CSS is injected into the deck's
 * Shadow DOM:
 *
 * - `@import` rules are dropped (the external stylesheet is the
 *   way to load outside CSS, §11.4).
 * - Any declaration whose value references `url(...)` is dropped,
 *   except `data:` URLs (which are self-contained, not external).
 * - A declaration that would hide an element (`display: none`,
 *   `visibility: hidden|collapse`, `opacity: 0`, zero width or
 *   height) is dropped when the rule's selector could match a
 *   screen or a panel — a `.wd-screen` / `.wd-panel` selector,
 *   or any class the deck itself puts on a screen or panel.
 *   Anything else keeps its hiding declaration: deck CSS may
 *   hide its own decorative elements, it just may not hide a
 *   panel or a screen.
 * - An `animation` / `animation-name` declaration is dropped on
 *   the same selectors: it could bind `@keyframes` whose end
 *   state hides the panel without ever writing a hiding
 *   declaration. `@keyframes` blocks themselves pass through —
 *   they cannot hide a panel without the binding — so deck CSS
 *   may still animate anything that is not a screen or a panel.
 *
 * Everything else passes through untouched. A dropped rule is
 * logged (console.warn) so the author can see what was removed.
 * Sanitising never throws: on unparseable input it returns ''.
 */

export interface SanitizeOptions {
  /** Class names the deck puts on screens/panels (style scope by position, #416). */
  deckClasses?: string[];
  /** Called once per dropped rule/declaration (content-free: counts only). */
  onDrop?: () => void;
  /**
   * Log dropped rules to the console (default true). The
   * stylesheet manager turns this off: external CSS can carry
   * variable-supplied values, and logs must not expose raw
   * values (§12.11) — it reports a generic diagnostic instead.
   */
  warn?: boolean;
}

/** Declarations that hide an element, dropped on screen/panel selectors. */
const HIDING_DECLS: Array<{ prop: RegExp; value: RegExp }> = [
  { prop: /^display$/i, value: /^none$/i },
  { prop: /^visibility$/i, value: /^(hidden|collapse)$/i },
  { prop: /^content-visibility$/i, value: /^hidden$/i },
  { prop: /^opacity$/i, value: /^0(\.0*)?%?$/ },
  { prop: /^(width|height|max-width|max-height)$/i, value: /^0(px|em|rem|%|vh|vw)?$/i },
  { prop: /^font-size$/i, value: /^0(px|em|rem|%)?$/i },
  { prop: /^transform$/i, value: /^scale[xy]?\(\s*0(\.0*)?\s*\)$/i },
  { prop: /^clip-path$/i, value: /^inset\(\s*100%\s*\)$/i },
];

/**
 * Normalise a property/value for guard checks only (the kept
 * output is untouched): strip comments, decode CSS escapes
 * (`n\6f ne` is `none`), and drop a trailing `!important`, so
 * none of those spellings can smuggle a hiding declaration,
 * an external url(), or an animation binding past the guard.
 */
function normalizeForCheck(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/\\(.)/g, '$1')
    .replace(/\s*!\s*important\s*$/i, '')
    .trim();
}

/** True when the declaration's value contains an external url() reference. */
function hasExternalUrl(value: string): boolean {
  // url(data:...) is self-contained; anything else with url( is external.
  return /url\(\s*(?!['"]?data:)/i.test(normalizeForCheck(value));
}

/** True for legacy script-bearing values (expression(), javascript:, -moz-binding). */
function hasScriptValue(prop: string, value: string): boolean {
  const p = normalizeForCheck(prop);
  const v = normalizeForCheck(value);
  return /^(behavior|-moz-binding)$/i.test(p) || /expression\s*\(/i.test(v) || /javascript\s*:/i.test(v);
}

/** Split a declaration block into `prop: value` pairs, keeping order. */
function parseDeclarations(body: string): Array<{ prop: string; value: string }> {
  // Split on ';' only at paren depth 0 and outside quotes: a ';' inside
  // url(data:...;base64,...) is part of the value, not a separator.
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i] as string;
    if (quote !== null) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
    } else if (ch === ';' && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  const out: Array<{ prop: string; value: string }> = [];
  for (const part of parts) {
    const i = part.indexOf(':');
    if (i <= 0) continue;
    out.push({ prop: part.slice(0, i).trim(), value: part.slice(i + 1).trim() });
  }
  return out;
}

/** Split CSS text into top-level rules: `{ selector, body }`, braces matched. */
function splitRules(css: string, warnings: string[]): Array<{ selector: string; body: string }> {
  const rules: Array<{ selector: string; body: string }> = [];
  let i = 0;
  const n = css.length;
  while (i < n) {
    // Skip whitespace and comments.
    while (i < n && /\s/.test(css[i] ?? '')) i++;
    if (css.startsWith('/*', i)) {
      const end = css.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }
    if (i >= n) break;
    // A ';'-terminated at-rule (@import, @charset) ends before any
    // '{': it is a statement, not a rule — drop it and move on.
    const semi = css.indexOf(';', i);
    const open = css.indexOf('{', i);
    if (open === -1) break;
    if (semi !== -1 && semi < open) {
      const statement = css.slice(i, semi).trim();
      if (statement.startsWith('@')) {
        warnings.push(`dropped "${statement}" (@import is not allowed in deck CSS)`);
        i = semi + 1;
        continue;
      }
    }
    const selector = css.slice(i, open).trim();
    let depth = 1;
    let j = open + 1;
    while (j < n && depth > 0) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}') depth--;
      j++;
    }
    rules.push({ selector, body: css.slice(open + 1, j - 1) });
    i = j;
  }
  return rules;
}

/**
 * True when the selector could match a screen or a panel of
 * this deck. Only the subject (last compound) of each complex
 * selector decides what a hiding declaration would hide:
 * `.wd-panel .note` hides a decorative note, not the panel.
 * The subject is guarded when it names a screen/panel/deck
 * class, a deck author class, or is broad enough to match the
 * screen/panel elements themselves (`*`, `div`, `h1`, `:host`,
 * a bare attribute selector, `:is(...)` wrapping any of those).
 */
function matchesScreenOrPanel(selector: string, deckClasses: string[]): boolean {
  const subjects = selectorSubjects(selector);
  const guardedClass = (cls: string): boolean => {
    const safe = cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\.${safe}(?![\\w-])`);
    return subjects.some((s) => re.test(s));
  };
  if (['wd-screen', 'wd-panel', 'wd-deck', 'wd-panels', 'wd-title', 'wd-layout-region', 'wd-layout-column', 'wd-static-layout-region', 'wd-static-layout-column', ...deckClasses].some(guardedClass)) {
    return true;
  }
  return subjects.some((subject) => {
    if (/:host\b/i.test(subject) || /\[data-panel\b/i.test(subject)) return true;
    // A broad subject with no class/id qualifier can match the
    // screen/panel elements themselves: `*`, `div`, `h1`,
    // `div:first-child`, `[role="region"]`. A qualified subject
    // (`div.note`, `*.note`) names the author's own element.
    if (/[.#][\w-]/.test(subject)) return false;
    return /^(\*|div|h1)(?![\w-])/i.test(subject) || /^\[[^\]]+\]/.test(subject) || /^:(is|where|not|has)\(/i.test(subject);
  });
}

/** The subject compound of each complex selector in a selector list. */
function selectorSubjects(selector: string): string[] {
  // Split the list on top-level commas, then take the last
  // compound of each complex selector (after the last combinator
  // outside parentheses/brackets).
  const subjects: string[] = [];
  let depth = 0;
  let start = 0;
  const parts: string[] = [];
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i] as string;
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(selector.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(selector.slice(start));
  for (const part of parts) {
    let d = 0;
    let cut = 0;
    for (let i = 0; i < part.length; i++) {
      const ch = part[i] as string;
      if (ch === '(' || ch === '[') d++;
      else if (ch === ')' || ch === ']') d = Math.max(0, d - 1);
      else if (d === 0 && (ch === '>' || ch === '+' || ch === '~' || /\s/.test(ch))) cut = i + 1;
    }
    subjects.push(part.slice(cut).trim());
  }
  return subjects;
}

/**
 * Sanitize one rule's declarations. Returns the cleaned body,
 * or null when the whole rule should be dropped.
 */
function sanitizeDeclarations(
  selector: string,
  body: string,
  deckClasses: string[],
  warnings: string[],
): string | null {
  const guardHiding = matchesScreenOrPanel(selector, deckClasses);
  const kept: string[] = [];
  for (const { prop, value } of parseDeclarations(body)) {
    const checkProp = normalizeForCheck(prop);
    const checkValue = normalizeForCheck(value);
    if (hasExternalUrl(value)) {
      warnings.push(`dropped "${prop}: ${value}" in "${selector}" (external url() is not allowed in deck CSS)`);
      continue;
    }
    if (hasScriptValue(prop, value)) {
      warnings.push(`dropped "${prop}: ${value}" in "${selector}" (script-bearing values are not allowed in deck CSS)`);
      continue;
    }
    if (guardHiding && HIDING_DECLS.some((h) => h.prop.test(checkProp) && h.value.test(checkValue))) {
      warnings.push(`dropped "${prop}: ${value}" in "${selector}" (deck CSS must not hide a screen or panel)`);
      continue;
    }
    if (guardHiding && /^animation(-name)?$/i.test(checkProp)) {
      // The binding is what lets @keyframes hide a panel: a keyframe end
      // state (opacity: 0, display: none, zero size) applied with
      // `forwards` hides the panel without any hiding declaration on the
      // rule itself. The other animation longhands are harmless without
      // a name, so only the binding is dropped.
      warnings.push(`dropped "${prop}: ${value}" in "${selector}" (animation on a screen or panel could hide it via @keyframes)`);
      continue;
    }
    kept.push(`${prop}: ${value}`);
  }
  return kept.length > 0 ? kept.join('; ') : null;
}

/** Sanitize a whole stylesheet. At-rules handled: @media, @font-face, @keyframes pass through (sanitised inside); @import and anything else unknown is dropped. */
export function sanitizeCss(css: string, options: SanitizeOptions = {}): string {
  const deckClasses = options.deckClasses ?? [];
  const warnings: string[] = [];
  const out: string[] = [];
  try {
    for (const { selector, body } of splitRules(css, warnings)) {
      const head = selector.trim();
      if (/^@import\b/i.test(head)) {
        warnings.push(`dropped "${head}" (@import is not allowed in deck CSS)`);
        continue;
      }
      if (/^@(media|supports|layer)\b/i.test(head)) {
        // Recurse into the block, keeping the wrapper.
        const inner = sanitizeCss(body, options);
        if (inner.trim() !== '') out.push(`${head} { ${inner} }`);
        continue;
      }
      if (/^@font-face\b/i.test(head)) {
        const cleaned = sanitizeDeclarations(head, body, deckClasses, warnings);
        if (cleaned !== null) out.push(`${head} { ${cleaned}; }`);
        continue;
      }
      if (/^@keyframes\b/i.test(head)) {
        // Keyframes are animation only; they cannot hide a panel by themselves.
        // The binding is what applies them, and `animation` / `animation-name`
        // are dropped on screen/panel selectors (see sanitizeDeclarations),
        // so a hiding end-state can never reach a panel or a screen.
        out.push(`${head} { ${body.trim()} }`);
        continue;
      }
      if (head.startsWith('@')) {
        warnings.push(`dropped "${head}" (unsupported at-rule in deck CSS)`);
        continue;
      }
      const cleaned = sanitizeDeclarations(head, body, deckClasses, warnings);
      if (cleaned !== null) out.push(`${head} { ${cleaned}; }`);
    }
  } catch {
    return '';
  }
  for (const w of warnings) {
    options.onDrop?.();
    if (options.warn !== false) console.warn(`[walkdown] ${w}`);
  }
  return out.join('\n');
}

/** All class names a deck puts on its screens and panels (for the hiding guard). */
export function deckClassesOf(deck: { classNames?: string[]; sections: Array<{ classNames: string[]; screens: Array<{ classNames: string[]; layout?: Array<{ classNames: string[]; columns: Array<{ classNames: string[] }> }>; panels: Array<{ classNames: string[] }> }> }> }): string[] {
  const classes = new Set<string>(deck.classNames ?? []);
  for (const section of deck.sections) {
    for (const c of section.classNames) classes.add(c);
    for (const screen of section.screens) {
      for (const c of screen.classNames) classes.add(c);
      for (const region of screen.layout ?? []) {
        for (const c of region.classNames) classes.add(c);
        for (const column of region.columns) for (const c of column.classNames) classes.add(c);
      }
      for (const panel of screen.panels) {
        for (const c of panel.classNames) classes.add(c);
      }
    }
  }
  return [...classes];
}
