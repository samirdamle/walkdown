/**
 * Markdown → Deck parser (spec §2–§4).
 *
 * Pure function of the Markdown text (§3.1): no DOM, no
 * viewport, no network. Stylesheet *fetching* is the
 * renderer's job — the parser only records the `stylesheets`
 * list from frontmatter (§11.4).
 *
 * Pipeline (§3.1):
 *   frontmatter extraction (§2.1)
 *   → inline CSS block extraction (§2.8)
 *   → screen splitting on `***` / `****` (§2.2, §2.4)
 *   → per-screen: section marker, title, reveal marker, blocks
 *   → blocks → panels (§2.5, §2.6)
 *   → defaults resolution (§4.3) — each Screen.reveal fully computed
 *   → steps derived (§1.3, see model.ts)
 *   → Deck model (§1.1)
 */
import { parseBackground } from './background.js';
import { escapeHtml, isSafeLinkUrl, plainText, renderBlocks, renderDirectImage } from './markdown.js';
import { parseMarkerParams, parseMarkerSegment, splitMarkerSegments } from './marker.js';
import { scanBlocks, type ScannedBlock } from './scan.js';
import { THEMES } from './tokens.js';
import { classifyVideoUrl, videoEmbedHtml } from './video.js';
import type {
  Block,
  ControlsMode,
  Deck,
  DeckIdentity,
  LayoutColumn,
  LayoutRegion,
  Panel,
  PanelKind,
  Reveal,
  RevealDirection,
  RevealEffect,
  RevealMode,
  Screen,
  ScreenBackground,
  ScreenIdentity,
  Section,
  SectionIdentity,
  Theme,
} from './types.js';

export const DURATION_DEFAULT_MS = 300;
export const DURATION_MIN_MS = 0;
export const DURATION_MAX_MS = 2000;
export const EFFECTS: readonly RevealEffect[] = ['fade-in', 'slide-in', 'zoom-in', 'stack', 'none'];
export const DIRECTIONS: readonly RevealDirection[] = ['left', 'right', 'up', 'down'];
export const DIRECTION_DEFAULT: RevealDirection = 'left';

interface DeckDefaults {
  mode?: RevealMode;
  effect?: RevealEffect;
  durationMs?: number;
  direction?: RevealDirection;
}

interface SectionParams extends DeckDefaults {
  classNames: string[];
  /** Explicit structural identity from the Section marker's `id:` (§12.8). */
  id?: string;
  /** Author column maximum for the Section's screens (issue #154), 1–4. */
  columns?: number;
}

interface Frontmatter {
  title?: string;
  author?: string;
  theme: Theme;
  /** Nav-bar behaviour for the whole deck (issue #169, §6.5): `auto` (the default) or `always`; top-level key, NOT part of `defaults:`. */
  controls: ControlsMode;
  defaults: DeckDefaults;
  /** Author column maximum for the whole deck (issue #154), 1–4; top-level key, NOT part of `defaults:`. */
  columns?: number;
  /** Auto-advance delay for the whole deck in ms (issue #167, §6.8), 0 = off; top-level key, NOT part of `defaults:`. */
  autoAdvanceMs?: number;
  stylesheets: string[];
}

const EMPTY_FRONTMATTER: Frontmatter = {
  theme: 'light',
  controls: 'auto',
  defaults: {},
  stylesheets: [],
};

function stripQuotes(value: string): string {
  const m = /^(['"])(.*)\1$/.exec(value.trim());
  return m ? (m[2] ?? '') : value.trim();
}

/** Parse a CSS time (`1s`, `250ms`) to milliseconds; undefined when malformed (§4.2). */
export function parseDuration(value: string): number | undefined {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(ms|s)\s*$/i.exec(value);
  if (!m) return undefined;
  const n = Number(m[1]);
  const ms = (m[2] ?? '').toLowerCase() === 's' ? n * 1000 : n;
  return Math.min(DURATION_MAX_MS, Math.max(DURATION_MIN_MS, ms));
}

function parseMode(value: string): RevealMode | undefined {
  const v = value.trim().toLowerCase();
  return v === 'step' || v === 'all' ? v : undefined;
}

function parseEffect(value: string): RevealEffect | undefined {
  const v = value.trim().toLowerCase();
  return (EFFECTS as readonly string[]).includes(v) ? (v as RevealEffect) : undefined;
}

/** A `direction` value is one of the four compass directions (§4.2); anything else is ignored. */
function parseDirection(value: string): RevealDirection | undefined {
  const v = value.trim().toLowerCase();
  return (DIRECTIONS as readonly string[]).includes(v) ? (v as RevealDirection) : undefined;
}

/** A `theme:` value is one of the built-in themes (issue #164); anything else is ignored, never an error (§3.3). */
export function parseTheme(value: string): Theme | undefined {
  const t = stripQuotes(value).toLowerCase();
  return (THEMES as readonly string[]).includes(t) ? (t as Theme) : undefined;
}

/** A `controls:` value is `auto` or `always` (issue #169, §6.5); anything else is ignored, never an error (§3.3). Quoted values and case are forgiven, like `theme:`. */
export function parseControls(value: string): ControlsMode | undefined {
  const c = stripQuotes(value).toLowerCase();
  return c === 'auto' || c === 'always' ? c : undefined;
}

/**
 * Auto-advance ceiling (issue #167): a delay longer than an
 * hour is not a kiosk cadence, and `setTimeout` overflows past
 * 2^31-1 ms (~24.8 days) and fires at once — so the parsed
 * value clamps into 0–1h instead of ever overflowing.
 */
export const AUTO_ADVANCE_MAX_MS = 3_600_000;

/**
 * Parse an `auto-advance:` value (§6.8, issue #167) to
 * milliseconds: a plain number of seconds, optionally with an
 * `s` suffix (`10`, `10s`, `2.5`); `off` (or `0`) means
 * explicitly off for this screen. Undefined when malformed —
 * a non-number, a negative, or anything with another unit —
 * never an error (§3.3). Out-of-range seconds clamp into
 * 0–3600s, like durations clamp into 0–2000ms.
 */
export function parseAutoAdvance(value: string): number | undefined {
  const v = value.trim().toLowerCase();
  if (v === 'off') return 0;
  const m = /^(\d+(?:\.\d+)?)\s*s?$/.exec(v);
  if (!m) return undefined;
  const ms = Number(m[1]) * 1000;
  return Math.min(AUTO_ADVANCE_MAX_MS, Math.max(0, ms));
}

/** Author column range (issue #154): a deck may ask for 1–4 columns as a maximum; the default cap is 3 (§7.2). */
export const AUTHOR_COLUMNS_MIN = 1;
export const AUTHOR_COLUMNS_MAX = 4;

/**
 * Parse a `columns:` value: an integer, clamped into 1–4;
 * undefined when malformed (§3.3) — a non-integer, an empty
 * value, or anything that is not a number is ignored, never an
 * error. Out-of-range integers clamp to the bound (`0` → 1,
 * `9` → 4), like durations clamp into 0–2000ms.
 */
export function parseColumns(value: string): number | undefined {
  if (!/^-?\d+$/.test(value.trim())) return undefined;
  const n = Number(value.trim());
  return Math.min(AUTHOR_COLUMNS_MAX, Math.max(AUTHOR_COLUMNS_MIN, n));
}

/** Minimal YAML-subset reader for frontmatter (§2.1): scalar keys, a `defaults:` map, a `stylesheets:` list. Unknown keys are ignored, never an error. */
function parseFrontmatter(lines: string[]): { frontmatter: Frontmatter; rest: string[] } {
  if (lines[0]?.trim() !== '---') return { frontmatter: { ...EMPTY_FRONTMATTER }, rest: lines };
  let close = -1;
  for (let i = 1; i < lines.length; i++) {
    if ((lines[i] ?? '').trim() === '---') {
      close = i;
      break;
    }
  }
  if (close === -1) return { frontmatter: { ...EMPTY_FRONTMATTER }, rest: lines };
  const fm: Frontmatter = { theme: 'light', controls: 'auto', defaults: {}, stylesheets: [] };
  const body = lines.slice(1, close);
  let section: 'root' | 'defaults' | 'stylesheets' = 'root';
  for (const raw of body) {
    const line = raw ?? '';
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    const listItem = /^(\s*)-\s+(.*)$/.exec(line);
    if (listItem && section === 'stylesheets') {
      fm.stylesheets.push(stripQuotes(listItem[2] ?? ''));
      continue;
    }
    const kv = /^(\s*)([^:\s][^:]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const indent = kv[1]?.length ?? 0;
    const key = (kv[2] ?? '').trim().toLowerCase();
    const value = kv[3] ?? '';
    if (indent === 0) {
      if (key === 'title') fm.title = stripQuotes(value) || undefined;
      else if (key === 'author') fm.author = stripQuotes(value) || undefined;
      else if (key === 'theme') {
        const t = parseTheme(value);
        if (t !== undefined) fm.theme = t;
      } else if (key === 'controls') {
        const c = parseControls(value);
        if (c !== undefined) fm.controls = c;
      } else if (key === 'columns') fm.columns = parseColumns(value);
      else if (key === 'auto-advance') fm.autoAdvanceMs = parseAutoAdvance(value);
      else if (key === 'defaults' && value.trim() === '') section = 'defaults';
      else if (key === 'stylesheets' && value.trim() === '') section = 'stylesheets';
      else section = 'root';
    } else if (section === 'defaults') {
      // A malformed `defaults:` map is ignored for the bad key only (§3.3).
      if (key === 'reveal') fm.defaults.mode = parseMode(value);
      else if (key === 'effect') fm.defaults.effect = parseEffect(value);
      else if (key === 'duration') fm.defaults.durationMs = parseDuration(value);
      else if (key === 'direction') fm.defaults.direction = parseDirection(value);
      // `sequence` is never a deck default (§4.3) — ignored here, as is any unknown key.
    }
  }
  return { frontmatter: fm, rest: lines.slice(close + 1) };
}

interface FenceBlock {
  start: number;
  end: number; // line index of the closing fence
  lang: string;
  text: string;
}

function findFences(lines: string[]): FenceBlock[] {
  // Strict fences only (M3): a line matching FENCE opens, the
  // first ```-only line closes; an unclosed fence is not recorded.
  const blocks = scanBlocks(lines);
  const fences: FenceBlock[] = [];
  let i = 0;
  while (i < blocks.length) {
    const block = blocks[i];
    if (block === undefined || block.type !== 'fence' || !block.strictOpen) {
      i++;
      continue;
    }
    const start = block.start;
    const lang = (block.lang ?? '').toLowerCase();
    const content: string[] = [];
    let j = i + 1;
    let end = -1;
    while (j < blocks.length) {
      const next = blocks[j];
      if (next === undefined) break;
      if (next.type === 'fence' && next.close) {
        end = next.start;
        break;
      }
      content.push(...next.lines);
      j++;
    }
    if (end !== -1) fences.push({ start, end, lang, text: content.join('\n') });
    i = end !== -1 ? j + 1 : blocks.length;
  }
  return fences;
}

/**
 * A fenced ```css block as the LAST block in the file is the
 * deck's inline stylesheet (§2.8). Anything after it but blank
 * lines means it is not last, and it renders as an ordinary
 * code block instead.
 */
function extractInlineCss(
  lines: string[],
  origins: string[],
): { styles: string; lines: string[]; origins: string[] } {
  const fences = findFences(lines);
  const last = fences[fences.length - 1];
  if (last === undefined || last.lang !== 'css') return { styles: '', lines, origins };
  const after = lines.slice(last.end + 1);
  if (after.some((l) => l.trim() !== '')) return { styles: '', lines, origins };
  const kept = [...lines.slice(0, last.start), ...lines.slice(last.end + 1)];
  const keptOrigins = [...origins.slice(0, last.start), ...origins.slice(last.end + 1)];
  return { styles: last.text, lines: kept, origins: keptOrigins };
}

/**
 * Split into screens on `***` lines outside fenced code blocks
 * (§2.2, Approach F). A separator splits only at column 0 and
 * outside a loose fence (M1). A Section rule (`****`, §2.4) at
 * column 0 also implies a screen break; its line rides into the
 * new screen group so the marker scan can read its title and
 * parameters. An indented symbol is content (a list item's
 * line), never structure. `---` is a horizontal rule only and
 * never splits. Line origins ride along for structural
 * identity (§12.8).
 */
function splitScreens(
  lines: string[],
  origins: string[],
): Array<{ lines: string[]; origins: string[] }> {
  const screens: Array<{ lines: string[]; origins: string[] }> = [];
  let current: { lines: string[]; origins: string[] } = { lines: [], origins: [] };
  let lineIndex = 0;
  for (const block of scanBlocks(lines)) {
    const isSectionRule =
      block.type === 'section-rule' && (block.indent ?? 0) === 0 && !block.inLooseFence;
    const isScreenSeparator =
      block.type === 'screen-separator' && (block.indent ?? 0) === 0 && !block.inLooseFence;
    if (isScreenSeparator || isSectionRule) {
      screens.push(current);
      current = { lines: [], origins: [] };
      if (isSectionRule) {
        current.lines.push(...block.lines);
        current.origins.push(...origins.slice(lineIndex, lineIndex + block.lines.length));
      }
    } else {
      current.lines.push(...block.lines);
      current.origins.push(...origins.slice(lineIndex, lineIndex + block.lines.length));
    }
    lineIndex += block.lines.length;
  }
  screens.push(current);
  return screens;
}

function validClassNames(value: string | undefined): string[] {
  if (!value) return [];
  // Space-separated; a token that is not a valid CSS class name is ignored (§4.2).
  return value.split(/\s+/).filter((t) => /^-?[_a-zA-Z][_a-zA-Z0-9-]*$/.test(t));
}

/**
 * An explicit structural identity token (§12.8): marker `id:`
 * values are single tokens so they can never break out of the
 * marker grammar. Invalid values are ignored, never an error.
 */
export function validSourceId(value: string | undefined): string | undefined {
  const id = value?.trim() ?? '';
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) ? id : undefined;
}

/**
 * A per-panel class marker (§4.2, issue #165): the inside text
 * of a `<!-- class: ... -->` comment, read through the shared
 * marker grammar — `class:` is the only key honoured, any other
 * key is ignored, and a later `class:` wins over an earlier one.
 * The value is space-separated class names, validated the same
 * way as the screen marker's `class:` / `panel-class:`.
 */
function parsePanelClassMarker(inside: string): string[] {
  const params = parseMarkerParams(inside);
  return validClassNames(params.values.get('class'));
}

/** A per-panel marker's classes plus its explicit `id:` (§12.8), if any. */
function parsePanelMarker(inside: string): { classNames: string[]; id?: string } {
  const params = parseMarkerParams(inside);
  const id = validSourceId(params.values.get('id'));
  return {
    classNames: validClassNames(params.values.get('class')),
    ...(id !== undefined ? { id } : {}),
  };
}

/**
 * Pull `<!-- class: ... -->` comments off a panel's own lines
 * (§4.2, issue #165) — the inline form, e.g. a bullet ending
 * in `<!-- class: highlight -->`. Returns the lines with those
 * comments removed (so the marker never reaches the rendered
 * text or the layout estimate) and the classes they carried, in
 * order. A comment inside a backtick code span is NOT a marker:
 * it is displayed text, so it stays — the guard counts the
 * backticks before the comment, and an odd count means the
 * comment sits inside a code span (the same single-backtick
 * code-span model `plainText` uses).
 */
function extractInlineClassComments(lines: string[]): {
  lines: string[];
  classNames: string[];
  id?: string;
} {
  const classNames: string[] = [];
  let id: string | undefined;
  const cleaned = lines.map((line) => {
    let out = '';
    let rest = line;
    for (;;) {
      const open = rest.indexOf('<!--');
      if (open === -1) return out + rest;
      const close = rest.indexOf('-->', open + 4);
      if (close === -1) return out + rest;
      const before = rest.slice(0, open);
      const inside = rest.slice(open + 4, close).trim();
      // Odd backticks anywhere before the comment = inside a
      // code span (count over the whole line so far, not just
      // this segment — an earlier segment may hold the opening
      // backtick).
      const backticks = ((out + before).match(/`/g) ?? []).length;
      if (backticks % 2 === 1 || !/^(class|id)\s*:/i.test(inside)) {
        out += rest.slice(0, close + 3);
      } else {
        const marker = parsePanelMarker(inside);
        classNames.push(...marker.classNames);
        if (marker.id !== undefined) id = marker.id;
        out += before;
      }
      rest = rest.slice(close + 3);
    }
  });
  return {
    lines: cleaned.map((l) => l.trimEnd()),
    classNames,
    ...(id !== undefined ? { id } : {}),
  };
}

interface ScreenMarker {
  mode?: RevealMode;
  /** Explicit structural identity from `id:` (§12.8); never a reveal parameter. */
  id?: string;
  /** True when the marker sets any reveal parameter (mode/effect/duration/direction/sequence) — then the mode is 'step' unless a bare value says otherwise (§4.1). */
  hasRevealParams: boolean;
  sequence?: number[];
  effect?: RevealEffect;
  durationMs?: number;
  direction?: RevealDirection;
  classNames: string[];
  panelClassNames: string[];
  /** Author column maximum for this screen (issue #154), 1–4. */
  columns?: number;
  /** Screen background (issue #166, §4.2): a colour or an image. */
  background?: ScreenBackground;
  /** Auto-advance delay for this screen in ms (issue #167, §6.8): 0 = off for this screen, overriding a deck default. */
  autoAdvanceMs?: number;
}

function parseRevealMarker(inside: string): ScreenMarker | undefined {
  // inside starts with `reveal:` (checked by the caller).
  const after = inside.slice('reveal'.length).replace(/^:\s*/, '');
  const params = parseMarkerParams(after);
  const marker: ScreenMarker = { hasRevealParams: false, classNames: [], panelClassNames: [] };
  if (params.bare !== undefined) {
    const mode = parseMode(params.bare);
    if (mode === undefined) return undefined; // malformed marker: ignored (§3.3)
    marker.mode = mode;
    marker.hasRevealParams = true;
  }
  for (const [key, value] of params.values) {
    if (key === 'sequence') {
      const nums = value
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n));
      if (nums.length > 0 && nums.every((n) => n >= 1)) marker.sequence = nums;
      marker.hasRevealParams = true;
    } else if (key === 'effect') {
      marker.effect = parseEffect(value);
      marker.hasRevealParams = true;
    } else if (key === 'duration') {
      marker.durationMs = parseDuration(value);
      marker.hasRevealParams = true;
    } else if (key === 'direction') {
      marker.direction = parseDirection(value);
      marker.hasRevealParams = true;
    } else if (key === 'columns') {
      // A layout setting, not a reveal parameter (§4.2): it
      // does not make the marker a reveal marker, so a marker
      // with only `columns:` leaves the mode at its default.
      marker.columns = parseColumns(value);
    } else if (key === 'class') {
      marker.classNames = validClassNames(value);
    } else if (key === 'panel-class') {
      marker.panelClassNames = validClassNames(value);
    } else if (key === 'background') {
      // A styling setting, not a reveal parameter (§4.2): like
      // `class:`, it never changes the mode. A value that cannot
      // be a background is ignored (§3.3), never an error.
      const bg = parseBackground(value);
      if (bg !== null) marker.background = bg;
    } else if (key === 'id') {
      // Identity only (§12.8): like `class:`, it never changes
      // the reveal mode. Invalid tokens are ignored (§3.3).
      marker.id = validSourceId(value);
    } else if (key === 'auto-advance') {
      // A behaviour setting, not a reveal parameter (§6.8):
      // like `columns:`, it never changes the mode. A malformed
      // value is ignored (§3.3), never an error.
      marker.autoAdvanceMs = parseAutoAdvance(value);
    }
    // Unknown keys are ignored, never an error (§4.2).
  }
  return marker;
}

interface SectionMarker {
  /** Absent only for a bare `****` rule — an unnamed Section (§2.4). */
  title?: string;
  params: SectionParams;
}

/**
 * The Section parameter table (§2.4), shared by the legacy
 * comment marker and the `****` rule: the segments after the
 * title, read through the shared `key: value` parser. Unknown
 * keys and `sequence` are ignored, never an error (§3.3).
 */
function parseSectionParams(segments: string[]): SectionParams {
  const params: SectionParams = { classNames: [] };
  for (const segment of segments) {
    const parsed = parseMarkerSegment(segment);
    if (parsed === undefined) continue;
    const { key, value } = parsed;
    if (key === 'reveal') params.mode = parseMode(value);
    else if (key === 'effect') params.effect = parseEffect(value);
    else if (key === 'duration') params.durationMs = parseDuration(value);
    else if (key === 'direction') params.direction = parseDirection(value);
    else if (key === 'columns') params.columns = parseColumns(value);
    else if (key === 'class') params.classNames = validClassNames(value);
    else if (key === 'id') params.id = validSourceId(value);
    // `sequence` is NOT a section parameter (§4.2) — ignored.
  }
  return params;
}

function parseSectionMarker(inside: string): SectionMarker | undefined {
  // inside starts with `section:` — the first segment is the title (it may contain ':'),
  // so it is read raw from the shared splitter; only the later segments go through
  // the shared `key: value` parser. An empty first segment is an empty title (§2.4).
  const after = inside.slice('section'.length).replace(/^:\s*/, '');
  const segments = splitMarkerSegments(after);
  const title = segments[0] ?? '';
  if (title === '') return undefined; // a legacy Section title MUST be non-empty (§2.4)
  return { title, params: parseSectionParams(segments.slice(1)) };
}

/**
 * A Section rule line (§2.4): `**** Title; class: dark`. The
 * first segment is the title (it may contain ':'); parameters
 * ride after `;` in the same grammar as the legacy marker. A
 * bare `****` — or parameters with no title — opens an
 * unnamed Section. There is no bare mode value, exactly as on
 * the legacy marker: the mode is set with the `reveal:` key.
 */
function parseSectionRule(line: string): SectionMarker {
  const after = line.trim().slice('****'.length).trim();
  const segments = splitMarkerSegments(after);
  const title = segments[0] ?? '';
  return {
    ...(title !== '' ? { title } : {}),
    params: parseSectionParams(segments.slice(1)),
  };
}

function indentOf(line: string): number {
  return (line.match(/^ */)?.[0].length ?? 0) + (line.match(/^\t+/)?.[0].length ?? 0) * 2;
}

function makeBlock(type: Block['type'], markdown: string, tableCaption?: string): Block {
  // An 'image' block is only made for a screen-level image
  // (issue #361) — a bullet image rides inside its list block —
  // so it renders as the direct figure, caption and all.
  const html = type === 'image' ? renderDirectImage(markdown) : renderBlocks(markdown, tableCaption);
  return { type, markdown, html, text: plainText(markdown) };
}

function panelKindFor(lines: string[], blockType: Block['type']): PanelKind {
  if (blockType === 'video') return 'video';
  if (blockType === 'code') return 'code';
  if (blockType === 'quote') return 'quote';
  if (blockType === 'image') return 'image';
  if (blockType === 'table') return 'table';
  if (blockType === 'list') {
    const joined = lines.join('\n');
    if (/^\s*```/m.test(joined)) return 'code';
    const nonBlank = lines.filter((l) => l.trim() !== '');
    if (nonBlank.length > 0 && nonBlank.every((l) => l.trimStart().startsWith('>'))) return 'quote';
    if (nonBlank.length === 1 && /^!\[.*\]\(.*\)\s*$/.test(nonBlank[0]?.trim() ?? '')) return 'image';
  }
  return 'text';
}

/**
 * Parse one screen's lines into panels. Markers and the title
 * are consumed by the caller; this walks the remaining blocks
 * in document order (§2.5). Nested lists stay inside their
 * parent panel (§2.6).
 *
 * The walk is over scanner blocks, not lines: the scanner owns
 * what counts as a fence, a heading, a list marker, and so on.
 * List items and paragraphs are still assembled here — their
 * boundary rules legitimately differ from the renderer's — but
 * they assemble from blocks, and a block is taken whole only
 * when its lines share one indent (the scanner guarantees that),
 * so a per-line indent check and a per-block check agree.
 */
/**
 * A `video:` marker line (issue #163): an allowlisted URL becomes
 * a video panel (one `video` block, no text — its height is fixed
 * by the fit, not by text); any other URL becomes a text panel
 * with the URL as a link — never an embed — and the link
 * allowlist still applies, so a `javascript:` URL renders as
 * plain text, not a live link (§3.2, issue #83). An empty URL is
 * a malformed marker: null, ignored (§3.3). The URL is the first
 * whitespace-separated token after `video:`; anything after it
 * is ignored (the marker's contract is "URL only").
 */
function videoMarkerBlocks(line: string, url: string): Block[] | null {
  if (url === '') return null;
  const embed = classifyVideoUrl(url);
  if (embed !== null) {
    return [{ type: 'video', markdown: line, html: videoEmbedHtml(embed), text: '' }];
  }
  const shown = escapeHtml(url);
  return [
    {
      type: 'paragraph',
      markdown: url,
      html: isSafeLinkUrl(url) ? `<p><a href="${shown}">${shown}</a></p>` : `<p>${shown}</p>`,
      text: url,
    },
  ];
}

/**
 * One panel-sized unit as the walk finds it, before `**`
 * grouping (§2.5): a bullet, a plain list, a screen-level
 * block, a heading+paragraph pair, a video with its
 * attachments. Units in one `**` segment merge into a single
 * multi-block panel; with no separator each unit is its own
 * panel (a plain list its own no-card unit).
 */
interface PanelUnit {
  blocks: Block[];
  kindLines: string[];
  directImage: boolean;
  /** A plain `-`/`+`/ordered list (§2.5): no card, one step. */
  plainList: boolean;
  /** A horizontal rule standing between screen blocks (§2.2). */
  hr: boolean;
  /** A top-level `*` list item — bullet panels stay separate before the first `**`. */
  isBullet: boolean;
  /** Bullet units only: the item as list Markdown (marker kept), so merged bullets render as one list. */
  listMarkdown?: string;
  classNames: string[];
  effect?: RevealEffect;
  durationMs?: number;
  id?: string;
  identity: string;
}

function parsePanelRun(
  lines: string[],
  origins: string[],
  tableCaption?: string,
): { panels: Panel[]; identities: string[] } {
  const blocks = scanBlocks(lines);
  const blockStarts: number[] = [];
  {
    let lineIndex = 0;
    for (const block of blocks) {
      blockStarts.push(lineIndex);
      lineIndex += block.lines.length;
    }
  }
  // `**` segments (§2.5): units before the first separator,
  // then one segment per separator. A stray separator with no
  // unit before it is ignored and does not start grouping.
  const segments: PanelUnit[][] = [[]];
  let sawSeparator = false;
  let b = 0;
  /**
   * Per-panel reveal settings (§4.1): a `reveal:` comment line
   * immediately before a panel sets that panel's `effect` /
   * `duration` only — mode, sequence, class, and panel-class are
   * screen-level and are ignored here. Consumed by the next
   * panel pushed, then cleared.
   */
  let pendingEffect: RevealEffect | undefined;
  let pendingDurationMs: number | undefined;
  /**
   * Per-panel classes (§4.2, issue #165): a `class:` comment —
   * on its own line immediately before a panel, or inline on
   * the panel's own lines (a bullet's lines) — sets that
   * panel's own classes. Consumed by the next panel pushed,
   * then cleared; the screen-level `panel-class:` is merged in
   * front of them afterwards, in parseDeck.
   */
  let pendingClassNames: string[] = [];
  let pendingId: string | undefined;
  const push = (
    blocks: Block[],
    kindLines: string[],
    startBlock: number,
    directImage = false,
    bullet?: { listMarkdown: string },
    flags?: { plainList?: boolean; hr?: boolean; listMarkdown?: string },
  ) => {
    segments[segments.length - 1]?.push({
      blocks,
      kindLines,
      directImage,
      plainList: flags?.plainList ?? false,
      hr: flags?.hr ?? false,
      isBullet: bullet !== undefined,
      ...(bullet !== undefined
        ? { listMarkdown: bullet.listMarkdown }
        : flags?.listMarkdown !== undefined
          ? { listMarkdown: flags.listMarkdown }
          : {}),
      classNames: [...new Set(pendingClassNames)],
      ...(pendingEffect !== undefined ? { effect: pendingEffect } : {}),
      ...(pendingDurationMs !== undefined ? { durationMs: pendingDurationMs } : {}),
      ...(pendingId !== undefined ? { id: pendingId } : {}),
      identity:
        pendingId !== undefined
          ? `id:${pendingId}`
          : `${origins[blockStarts[startBlock] ?? 0] ?? 'authored@0'}:panel`,
    });
    pendingEffect = undefined;
    pendingDurationMs = undefined;
    pendingClassNames = [];
    pendingId = undefined;
  };

  /**
   * Collect a paragraph starting at block `from`: its lines plus
   * the continuation blocks a paragraph accepts (further text
   * blocks, indented list-marker lines, thematic breaks).
   * Returns the lines and the index of the first block past it.
   */
  const readParagraph = (from: number): { lines: string[]; next: number } => {
    const para: string[] = [...(blocks[from]?.lines ?? [])];
    let k = from + 1;
    while (k < blocks.length) {
      const after = blocks[k];
      if (after === undefined) break;
      if (after.type === 'text') {
        para.push(...after.lines);
        k++;
        continue;
      }
      if (after.type === 'list-marker' && indentOf(after.lines[0] ?? '') > 0) {
        para.push(...after.lines);
        k++;
        continue;
      }
      if (after.type === 'thematic-break') {
        para.push(...after.lines);
        k++;
        continue;
      }
      // An indented `**` is content, not a separator (§2.5):
      // only a column-0 separator outside a loose fence (M1)
      // starts the next panel. Section/screen symbols reaching
      // here are likewise literal text — the column-0 forms
      // split the screen before this walk.
      if (
        (after.type === 'panel-separator' && ((after.indent ?? 0) > 0 || after.inLooseFence)) ||
        after.type === 'section-rule' ||
        after.type === 'screen-separator' ||
        // Layout symbols reaching a run are literal text (§2.9):
        // structural fences/separators were consumed by the
        // region split, so what remains is a stray `:::` (§3.3),
        // an indented form, or one inside a loose fence.
        after.type === 'layout-fence' ||
        after.type === 'column-separator'
      ) {
        para.push(...after.lines);
        k++;
        continue;
      }
      break;
    }
    return { lines: para, next: k };
  };

  while (b < blocks.length) {
    const block = blocks[b];
    if (block === undefined) break;
    if (block.type === 'blank') {
      b++;
      continue;
    }
    if (block.type === 'panel-separator' && (block.indent ?? 0) === 0 && !block.inLooseFence) {
      // `**` starts the next panel (§2.5), outside a loose
      // fence (M1) — inside one it is literal text, mirroring
      // `***` and `****` in splitScreens. Wrapper-style use is
      // tolerated: a separator with no unit before it on the
      // screen creates no blank panel and does not switch the
      // screen into grouping mode; consecutive/trailing
      // separators drop at materialise time. Pending per-panel
      // markers carry across it: a marker before the separator
      // describes the panel after it.
      if (segments.some((s) => s.length > 0)) {
        sawSeparator = true;
        segments.push([]);
      }
      b++;
      continue;
    }
    if (block.type === 'comment') {
      // A `reveal:` comment here is a per-panel marker (§4.1);
      // a `video:` comment here is a video panel (§2.5, issue
      // #163) — it goes through `push`, so a per-panel reveal
      // marker immediately before it still applies; a `class:`
      // comment here is a per-panel class marker (§4.2, issue
      // #165) — it goes through `push` the same way, so it can
      // sit before any panel kind, including a video panel.
      // Any other HTML comment is ignored.
      const inside = (block.inside ?? '').trim();
      if (/^video\s*:/i.test(inside)) {
        const url = inside.slice('video'.length).replace(/^:\s*/, '').trim();
        const vBlocks = videoMarkerBlocks((block.lines[0] ?? '').trim(), url);
        if (vBlocks !== null && vBlocks[0]?.type === 'video') {
          // Attached content (§2.5, issue #234): the paragraph
          // and fenced code block that follow the marker with
          // no blank line between join the video's panel — a
          // caption and its snippet sit in the same card as the
          // player, so the reader sees each video together with
          // the line that explains it. A blank line ends the
          // panel, like it ends a paragraph; any other block
          // (another video, a heading, a list, a comment) ends
          // it too.
          const panelBlocks = [...vBlocks];
          let j = b + 1;
          while (j < blocks.length) {
            const next = blocks[j];
            if (next === undefined || next.type === 'blank') break;
            if (next.type === 'text') {
              const { lines: paraLines, next: after } = readParagraph(j);
              panelBlocks.push(makeBlock('paragraph', paraLines.join('\n')));
              j = after;
              continue;
            }
            if (next.type === 'fence') {
              // M2 fence, like the fence branch below: any
              // ```-starting line opens, the first ```-only
              // line closes; an unclosed fence runs to the end
              // of the screen (§3.3).
              const fenceLines = [...next.lines];
              j++;
              while (j < blocks.length) {
                const f = blocks[j];
                if (f === undefined) break;
                fenceLines.push(...f.lines);
                j++;
                if (f.type === 'fence' && f.close) break;
              }
              panelBlocks.push(makeBlock('code', fenceLines.join('\n')));
              continue;
            }
            break;
          }
          push(panelBlocks, block.lines, b);
          b = j;
          continue;
        }
        // A non-allowlisted URL is a text panel, not a video
        // panel, so it never opens one for attached content —
        // its blocks go through `push` on their own, as before.
        if (vBlocks !== null) push(vBlocks, block.lines, b);
        b++;
        continue;
      }
      if (/^(class|id)\s*:/i.test(inside)) {
        // Classes are additive: two class comments before one
        // panel combine (deduped in `push`); a later comment
        // does not erase an earlier one. An `id:` here is the
        // panel's explicit structural identity (§12.8).
        const marker = parsePanelMarker(inside);
        pendingClassNames = [...pendingClassNames, ...marker.classNames];
        if (marker.id !== undefined) pendingId = marker.id;
      }
      if (/^reveal\s*:/i.test(inside)) {
        const marker = parseRevealMarker(inside);
        if (marker !== undefined) {
          // `stack` is screen-level only (§4.2): a per-panel
          // marker naming it falls back to the screen's effect
          // — the panel inherits, as if the marker had no
          // effect. Its duration, if present, still applies.
          pendingEffect = marker.effect === 'stack' ? undefined : marker.effect;
          pendingDurationMs = marker.durationMs;
          if (marker.id !== undefined) pendingId = marker.id;
        }
      }
      b++;
      continue;
    }
    if (block.type === 'fence') {
      // M2 fence: any ```-starting line opens, the first
      // ```-only line closes; an unclosed fence still becomes a
      // code panel, running to the end of the screen (§3.3).
      const startBlock = b;
      const fenceLines = [...block.lines];
      b++;
      while (b < blocks.length) {
        const next = blocks[b];
        if (next === undefined) break;
        fenceLines.push(...next.lines);
        b++;
        if (next.type === 'fence' && next.close) break;
      }
      push([makeBlock('code', fenceLines.join('\n'))], fenceLines, startBlock);
      continue;
    }
    if (block.type === 'quote') {
      // Consecutive quote blocks are one quote panel; the
      // scanner split the run only where its indent changes.
      const startBlock = b;
      const quoteLines = [...block.lines];
      b++;
      while (b < blocks.length && blocks[b]?.type === 'quote') {
        quoteLines.push(...(blocks[b]?.lines ?? []));
        b++;
      }
      push([makeBlock('quote', quoteLines.join('\n'))], quoteLines, startBlock);
      continue;
    }
    if (block.type === 'thematic-break' && indentOf(block.lines[0] ?? '') === 0) {
      // A horizontal rule between screen blocks (§2.2): its own
      // no-card unit in document order. Inside a `**` segment it
      // merges as an hr block of that card.
      push([makeBlock('hr', (block.lines[0] ?? '').trim())], block.lines, b, false, undefined, {
        hr: true,
      });
      b++;
      continue;
    }
    if (
      block.type === 'list-marker' &&
      indentOf(block.lines[0] ?? '') === 0 &&
      !(block.lines[0] ?? '').trimStart().startsWith('* ')
    ) {
      // A plain list (§2.5, Q9–Q11): `-`, `+`, and ordered
      // markers never make panels. The whole same-family run is
      // one block on the screen background, one reveal step in
      // document order; a marker change starts a new block, and
      // nested sub-bullets keep the parent's plain kind whatever
      // their marker. Only `* ` items are bullet panels below.
      const startBlock = b;
      const familyOf = (line: string): string => {
        const m = /^(?:([-+])|(\d+)([.)]))\s+/.exec(line.trimStart());
        return m?.[1] ?? `ordered${m?.[3] ?? '.'}`;
      };
      const family = familyOf(block.lines[0] ?? '');
      const listLines: string[] = [];
      const kindLines: string[] = [];
      while (b < blocks.length) {
        const item = blocks[b];
        if (
          item === undefined ||
          item.type !== 'list-marker' ||
          indentOf(item.lines[0] ?? '') !== 0 ||
          familyOf(item.lines[0] ?? '') !== family
        ) {
          break;
        }
        const firstLine = item.lines[0] ?? '';
        const marker = firstLine.slice(0, item.markerWidth ?? 0);
        const itemLines: string[] = [
          firstLine.slice(item.markerWidth ?? 0).trimStart(),
        ];
        kindLines.push(firstLine);
        b++;
        while (b < blocks.length) {
          const next = blocks[b];
          if (next === undefined) break;
          if (next.type === 'blank') {
            const after = blocks[b + 1];
            if (
              after !== undefined &&
              after.lines[0] !== undefined &&
              after.lines[0].trim() !== '' &&
              indentOf(after.lines[0]) > 0
            ) {
              b++;
              continue;
            }
            break;
          }
          if (indentOf(next.lines[0] ?? '') > 0) {
            itemLines.push(...next.lines);
            kindLines.push(...next.lines);
            b++;
          } else {
            break;
          }
        }
        const { lines: cleanLines, classNames: inlineClasses, id: inlineId } =
          extractInlineClassComments(itemLines);
        pendingClassNames = [...pendingClassNames, ...inlineClasses];
        if (inlineId !== undefined) pendingId = inlineId;
        listLines.push(marker + (cleanLines[0] ?? ''), ...cleanLines.slice(1));
        // A blank line between same-family items keeps one loose
        // list; anything else ends the block.
        let peek = b;
        while (blocks[peek]?.type === 'blank') peek++;
        const after = blocks[peek];
        if (
          after !== undefined &&
          after.type === 'list-marker' &&
          indentOf(after.lines[0] ?? '') === 0 &&
          familyOf(after.lines[0] ?? '') === family
        ) {
          b = peek;
          continue;
        }
        break;
      }
      const listMarkdown = listLines.join('\n');
      push([makeBlock('list', listMarkdown)], kindLines, startBlock, false, undefined, {
        plainList: true,
        listMarkdown,
      });
      continue;
    }
    if (block.type === 'list-marker' && indentOf(block.lines[0] ?? '') === 0) {
      // One top-level `*` list item — a bullet panel: its lines
      // plus indented continuation / nested-list lines (§2.6).
      // Nested sub-bullets keep the panel kind whatever their
      // marker (§2.5).
      const startBlock = b;
      const firstLine = block.lines[0] ?? '';
      const itemLines: string[] = [firstLine.slice(indentOf(firstLine) + (block.markerWidth ?? 0)).trimStart()];
      b++;
      while (b < blocks.length) {
        const next = blocks[b];
        if (next === undefined) break;
        if (next.type === 'blank') {
          // A blank line ends the item unless an indented line follows.
          // The blank peek looks at exactly the next line: a blank
          // block holds one line, so the next block's first line is it.
          const after = blocks[b + 1];
          if (after !== undefined && after.lines[0] !== undefined && after.lines[0].trim() !== '' && indentOf(after.lines[0]) > 0) {
            b++;
            continue;
          }
          break;
        }
        // A block is taken whole only when its first line is
        // indented — its lines share one indent, so the check
        // agrees with the old per-line check.
        if (indentOf(next.lines[0] ?? '') > 0) {
          itemLines.push(...next.lines);
          b++;
        } else {
          break;
        }
      }
      // Dedent: the item's content was indented under its marker.
      const dedented = itemLines.map((l) => l.replace(/^  /, ''));
      // Inline per-panel classes (§4.2, issue #165): a
      // `<!-- class: ... -->` comment on the bullet's own lines
      // sets this panel's classes, and is stripped before the
      // block is made — so the marker never reaches the rendered
      // text or the layout estimate.
      const { lines: cleanLines, classNames: inlineClasses, id: inlineId } =
        extractInlineClassComments(dedented);
      pendingClassNames = [...pendingClassNames, ...inlineClasses];
      if (inlineId !== undefined) pendingId = inlineId;
      const markdown = cleanLines.join('\n');
      // The item as list Markdown, marker kept: when `**`
      // grouping merges adjacent bullets into one panel, they
      // render as one list, not one list per bullet (§2.5).
      const marker = firstLine.slice(indentOf(firstLine), indentOf(firstLine) + (block.markerWidth ?? 0));
      const listMarkdown = [marker + (cleanLines[0] ?? ''), ...cleanLines.slice(1)].join('\n');
      push([makeBlock('list', markdown)], itemLines, startBlock, false, { listMarkdown });
      continue;
    }
    if (block.type === 'image') {
      // Screen-level image (issue #361): direct on the screen,
      // its own step in document order. A bullet image never
      // reaches this branch — the list branch consumes it.
      push([makeBlock('image', (block.lines[0] ?? '').trim())], block.lines, b, true);
      b++;
      continue;
    }
    if (block.type === 'table') {
      // A standalone table is one panel (§2.5, issue #338), with
      // the screen's title as its caption. A table inside a list
      // item never reaches this branch — the list branch below
      // consumes indented lines into the item, so it stays in
      // that item's panel, with no caption.
      push([makeBlock('table', block.lines.join('\n'), tableCaption)], block.lines, b);
      b++;
      continue;
    }
    if (block.type === 'heading') {
      const headingBlock = makeBlock('heading', (block.lines[0] ?? '').trim());
      // A heading immediately followed by a paragraph (blank
      // lines allowed, no other block between) is ONE panel:
      // the heading is the panel's lead-in, the paragraph its
      // body (§2.5). A comment between them breaks the grouping,
      // so a per-panel reveal marker there still addresses the
      // paragraph's own panel.
      let j = b + 1;
      while (blocks[j]?.type === 'blank') j++;
      const next = blocks[j];
      if (next !== undefined && next.type === 'text') {
        const { lines: paraLines, next: after } = readParagraph(j);
        const paraBlock = makeBlock('paragraph', paraLines.join('\n'));
        push([headingBlock, paraBlock], [...block.lines, ...paraLines], b);
        b = after;
        continue;
      }
      push([headingBlock], block.lines, b);
      b++;
      continue;
    }
    // Paragraph: consecutive lines until a blank line or another
    // block. A text block, an indented list-marker line, or a
    // thematic break continues it; anything else ends it.
    const { lines: para, next } = readParagraph(b);
    push([makeBlock('paragraph', para.join('\n'))], para, b);
    b = next;
  }

  // Materialise units into panels (§2.5). With no separator
  // every unit is its own panel — existing decks parse
  // identically. With a separator, each later segment is one
  // multi-block panel; the segment before the first separator
  // is panel 1 as one run (spec example: heading, plain list,
  // and code before the first separator are one card), unless
  // it is already bullet panels (all bullets), which stay
  // separate so bullet panels and `**` panels mix in document
  // order. Empty segments —
  // consecutive or trailing separators — drop (§3.3).
  const panels: Panel[] = [];
  const identities: string[] = [];
  const materialise = (units: PanelUnit[]) => {
    const first = units[0];
    if (first === undefined) return;
    if (units.length === 1) {
      const text = first.blocks
        .map((blk) => blk.text)
        .filter((t) => t !== '')
        .join('\n');
      panels.push({
        kind: first.hr ? 'hr' : panelKindFor(first.kindLines, first.blocks[0]?.type ?? 'paragraph'),
        blocks: first.blocks,
        classNames: first.classNames,
        ...(first.effect !== undefined ? { effect: first.effect } : {}),
        ...(first.durationMs !== undefined ? { durationMs: first.durationMs } : {}),
        ...(first.directImage ? { directImage: true } : {}),
        ...(first.plainList ? { plainList: true } : {}),
        text,
      });
      identities.push(first.identity);
      return;
    }
    // Merged multi-block panel: blocks in document order,
    // adjacent bullets folded into one list block. A block
    // with no text contributes nothing to the panel's text.
    const merged: Block[] = [];
    const mergedListMarkdown: Array<string | undefined> = [];
    for (const unit of units) {
      for (const blk of unit.blocks) {
        const prev = merged[merged.length - 1];
        const prevList = mergedListMarkdown[mergedListMarkdown.length - 1];
        if (blk.type === 'list' && prev?.type === 'list' && prevList !== undefined && unit.listMarkdown !== undefined) {
          const markdown = `${prevList}\n${unit.listMarkdown}`;
          merged[merged.length - 1] = makeBlock('list', markdown);
          mergedListMarkdown[mergedListMarkdown.length - 1] = markdown;
        } else {
          merged.push(blk);
          mergedListMarkdown.push(unit.listMarkdown);
        }
      }
    }
    const kind: PanelKind =
      merged[0]?.type === 'video'
        ? 'video'
        : merged.some((blk) => blk.type === 'code')
          ? 'code'
          : merged.every((blk) => blk.type === 'quote')
            ? 'quote'
            : 'text';
    const effect = units.find((u) => u.effect !== undefined)?.effect;
    const durationMs = units.find((u) => u.durationMs !== undefined)?.durationMs;
    const id = units.find((u) => u.id !== undefined)?.id;
    panels.push({
      kind,
      blocks: merged,
      classNames: [...new Set(units.flatMap((u) => u.classNames))],
      ...(effect !== undefined ? { effect } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
      text: merged
        .map((blk) => blk.text)
        .filter((t) => t !== '')
        .join('\n'),
    });
    identities.push(id !== undefined ? `id:${id}` : first.identity);
  };
  segments.forEach((units, index) => {
    if (units.length === 0) return;
    if (!sawSeparator || (index === 0 && units.every((u) => u.isBullet))) {
      for (const unit of units) materialise([unit]);
    } else {
      materialise(units);
    }
  });
  return { panels, identities };
}

/**
 * Parse a share ratio from a layout fence (`:::: 2:1`, §2.9):
 * colon-separated positive numbers, one per column in
 * authored order. Absent = equal shares. Error tolerance
 * (§3.3): a component that is not a positive finite number
 * (zero, negative, text, empty) counts as 1, missing shares
 * count as 1, and extra shares are ignored — the result
 * always has one share per column present. Shares stay
 * relative as authored; the renderer normalises.
 */
function parseShares(ratio: string | undefined, columnCount: number): number[] {
  const authored = (ratio ?? '').split(':').map((part) => {
    const n = Number(part.trim());
    return Number.isFinite(n) && n > 0 ? n : 1;
  });
  return Array.from({ length: columnCount }, (_v, i) => authored[i] ?? 1);
}

/**
 * Parse one screen's lines into flat panels plus authored
 * layout regions (§2.9, issue #378). The screen is split into
 * full-width runs and regions first — a structural `::::`
 * (column 0, outside a loose fence) opens a region, `:::`
 * separates its columns (first column implicit), the next
 * structural `::::` closes it, and an unclosed region closes
 * at the end of the screen (the `***`/`****` split already
 * bounded it, §3.3). One level only (D4): a `::::` inside a
 * region is its close, never a nested open. Each run and each
 * column is then parsed by the ordinary panel walk, so `**`
 * panels, plain lists, and every other panel rule work inside
 * a column exactly as on a screen. The flat panel list stays
 * document order; `layout` groups the same Panel objects.
 * Empty columns and regions drop (§3.3); a stray `:::` outside
 * a region stays in its run as literal text.
 */
function parsePanels(
  lines: string[],
  origins: string[],
  tableCaption?: string,
): { panels: Panel[]; identities: string[]; layout?: LayoutRegion[] } {
  interface Chunk {
    lines: string[];
    origins: string[];
  }
  type Piece =
    | { kind: 'run'; chunk: Chunk }
    | { kind: 'region'; ratio?: string; columns: Chunk[] };
  const pieces: Piece[] = [];
  let run: Chunk = { lines: [], origins: [] };
  let region: { ratio?: string; columns: Chunk[] } | undefined;
  const structural = (block: ScannedBlock): boolean =>
    (block.indent ?? 0) === 0 && !block.inLooseFence;
  let lineIndex = 0;
  for (const block of scanBlocks(lines)) {
    const chunk: Chunk = {
      lines: block.lines,
      origins: origins.slice(lineIndex, lineIndex + block.lines.length),
    };
    lineIndex += block.lines.length;
    if (block.type === 'layout-fence' && structural(block)) {
      if (region === undefined) {
        pieces.push({ kind: 'run', chunk: run });
        run = { lines: [], origins: [] };
        region = {
          ...(block.ratio !== undefined ? { ratio: block.ratio } : {}),
          columns: [{ lines: [], origins: [] }],
        };
      } else {
        pieces.push({ kind: 'region', ...region });
        region = undefined;
      }
      continue;
    }
    if (block.type === 'column-separator' && structural(block) && region !== undefined) {
      region.columns.push({ lines: [], origins: [] });
      continue;
    }
    const target =
      region !== undefined ? region.columns[region.columns.length - 1] : run;
    target?.lines.push(...chunk.lines);
    target?.origins.push(...chunk.origins);
  }
  if (region !== undefined) pieces.push({ kind: 'region', ...region });
  pieces.push({ kind: 'run', chunk: run });

  const panels: Panel[] = [];
  const identities: string[] = [];
  const layout: LayoutRegion[] = [];
  for (const piece of pieces) {
    if (piece.kind === 'run') {
      const parsed = parsePanelRun(piece.chunk.lines, piece.chunk.origins, tableCaption);
      panels.push(...parsed.panels);
      identities.push(...parsed.identities);
      continue;
    }
    // A column-top `reveal:` comment is the column marker
    // (§4.1, D6/D7): parsed and attached to the column, never
    // a panel marker. Only the first non-blank thing in the
    // column counts; a marker anywhere else keeps its ordinary
    // per-panel meaning inside the column's panel walk.
    const columns: LayoutColumn[] = [];
    const keptShares: number[] = [];
    const shares = parseShares(piece.ratio, piece.columns.length);
    piece.columns.forEach((columnChunk, columnIndex) => {
      let columnLines = columnChunk.lines;
      let columnOrigins = columnChunk.origins;
      let marker: ScreenMarker | undefined;
      const firstAt = columnLines.findIndex((l) => l.trim() !== '');
      const firstBlock =
        firstAt === -1 ? undefined : scanBlocks(columnLines.slice(firstAt))[0];
      if (firstBlock?.type === 'comment') {
        const inside = (firstBlock.inside ?? '').trim();
        if (/^reveal\s*:/i.test(inside)) {
          marker = parseRevealMarker(inside);
          if (marker !== undefined) {
            columnLines = [
              ...columnLines.slice(0, firstAt),
              ...columnLines.slice(firstAt + 1),
            ];
            columnOrigins = [
              ...columnOrigins.slice(0, firstAt),
              ...columnOrigins.slice(firstAt + 1),
            ];
          }
        }
      }
      const parsed = parsePanelRun(columnLines, columnOrigins, tableCaption);
      if (parsed.panels.length === 0) return; // empty column drops, share with it (§3.3)
      panels.push(...parsed.panels);
      identities.push(...parsed.identities);
      keptShares.push(shares[columnIndex] ?? 1);
      columns.push({
        panels: parsed.panels,
        ...(marker?.mode === 'all' ? { revealAll: true } : {}),
        ...(marker?.effect !== undefined && marker.effect !== 'stack'
          ? { effect: marker.effect }
          : {}),
        ...(marker?.durationMs !== undefined ? { durationMs: marker.durationMs } : {}),
      });
    });
    if (columns.length > 0) layout.push({ shares: keptShares, columns });
  }
  return { panels, identities, ...(layout.length > 0 ? { layout } : {}) };
}

function resolveReveal(
  deckDefaults: DeckDefaults,
  sectionParams: SectionParams | undefined,
  marker: ScreenMarker | undefined,
  panelCount: number,
): Reveal {
  const mode =
    marker?.mode ??
    (marker?.hasRevealParams ? 'step' : undefined) ??
    sectionParams?.mode ??
    deckDefaults.mode ??
    'all';
  const effect = marker?.effect ?? sectionParams?.effect ?? deckDefaults.effect ?? 'fade-in';
  const durationMs = Math.min(
    DURATION_MAX_MS,
    Math.max(DURATION_MIN_MS, marker?.durationMs ?? sectionParams?.durationMs ?? deckDefaults.durationMs ?? DURATION_DEFAULT_MS),
  );
  // `direction` cascades like the other reveal settings and
  // defaults to `left`; an invalid value is ignored at parse
  // time, so the resolved value is always a valid direction.
  // It is meaningless for every effect but `stack` (§4.2).
  const direction = marker?.direction ?? sectionParams?.direction ?? deckDefaults.direction ?? DIRECTION_DEFAULT;
  let sequence = Array.from({ length: panelCount }, (_v, i) => i);
  if (marker?.sequence) {
    const wanted = marker.sequence.map((n) => n - 1);
    const valid =
      wanted.length === panelCount &&
      new Set(wanted).size === panelCount &&
      wanted.every((n) => n >= 0 && n < panelCount);
    if (valid) sequence = wanted; // an invalid sequence is ignored in full (§4.2)
  }
  return { mode, sequence, effect, durationMs, direction };
}

/** A deck that parses to zero screens is an empty deck (§3.3) — the renderer surfaces it, the parser does not crash. */
export function isEmptyDeck(deck: Deck): boolean {
  return deck.sections.every((s) => s.screens.length === 0);
}

export function parseDeck(text: string): Deck {
  return parseDeckWithIdentity(text).deck;
}

/**
 * Parse plus structural source identity (§12.8, issue #308).
 * `lineOrigins` names each source line's origin — the template
 * compiler passes authored positions and fragment placeholder
 * chains; a plain parse defaults to authored line positions.
 * The Deck model itself is identical to `parseDeck`'s.
 */
export function parseDeckWithIdentity(
  text: string,
  lineOrigins?: readonly string[],
): { deck: Deck; identity: DeckIdentity } {
  // CRLF decks parse as their LF twin: a trailing \r is line
  // ending, never content (it otherwise breaks frontmatter
  // values, whose grammar cannot match across it).
  const allLines = text.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
  const allOrigins = allLines.map((_, i) => lineOrigins?.[i] ?? `authored@${i}`);
  const { frontmatter, rest } = parseFrontmatter(allLines);
  const restOrigins = allOrigins.slice(allLines.length - rest.length);
  const { styles, lines, origins } = extractInlineCss(rest, restOrigins);
  const screenLineGroups = splitScreens(lines, origins);

  const sections: Section[] = [];
  const identitySections: SectionIdentity[] = [];
  let current: Section = { classNames: [], screens: [] };
  let currentIdentity: SectionIdentity = { id: '', screens: [] };
  let currentParams: SectionParams = { classNames: [] };
  let firstHeading: string | undefined;
  // A Section opener on an otherwise empty screen group — a
  // rule followed by a redundant `---`, say — carries to the
  // next screen with content: writing `---` after a Section
  // rule is harmless (§2.4). A later opener wins over it.
  let pendingSection: { marker: SectionMarker; origin?: string } | undefined;

  for (const group of screenLineGroups) {
    // Top-of-screen markers: section + reveal, before any content (§2.4, §4.1).
    const markerBlocks = scanBlocks(group.lines);
    let b = 0;
    let sectionMarker: SectionMarker | undefined;
    let sectionMarkerOrigin: string | undefined;
    let revealMarker: ScreenMarker | undefined;
    let revealMarkerOrigin: string | undefined;
    // Speaker notes (issue #162, §4.4): a `notes:` comment at
    // the top of the screen. The first wins; the text after
    // `notes:` is the note, verbatim — it is not a reveal
    // parameter, so semicolons inside it are just text.
    let notes: string | undefined;
    while (b < markerBlocks.length) {
      const block = markerBlocks[b];
      if (block === undefined) break;
      if (block.type === 'blank') {
        b++;
        continue;
      }
      if (block.type === 'section-rule' && (block.indent ?? 0) === 0) {
        // The Section rule (§2.4) split this screen group, so it
        // sits at its top; a later opener in the same group
        // (legacy marker or rule) wins (§2.4).
        sectionMarker = parseSectionRule(block.lines[0] ?? '');
        sectionMarkerOrigin = group.origins[block.start];
        b++;
        continue;
      }
      if (block.type !== 'comment') break; // content begins — markers after this are ignored
      const inside = (block.inside ?? '').trim();
      if (/^section\s*:/i.test(inside)) {
        const parsed = parseSectionMarker(inside);
        if (parsed) {
          sectionMarker = parsed; // a second marker wins (§2.4)
          sectionMarkerOrigin = group.origins[block.start];
        }
      } else if (/^reveal\s*:/i.test(inside)) {
        // At most one reveal marker per screen; the first wins (§4.1).
        if (revealMarker === undefined) {
          revealMarker = parseRevealMarker(inside);
          revealMarkerOrigin = group.origins[block.start];
        }
      } else if (/^notes\s*:/i.test(inside)) {
        if (notes === undefined) {
          const text = inside.replace(/^notes\s*:/i, '').trim();
          if (text !== '') notes = text;
        }
      } else if (/^video\s*:/i.test(inside)) {
        // A `video:` marker is content, not a screen marker
        // (§2.5, issue #163): it ends the marker scan, so a
        // video marker as the first line of a screen still
        // becomes its panel instead of being skipped.
        break;
      }
      // Any other comment is ignored; it does not end the marker scan.
      b++;
    }
    const contentStart =
      b < markerBlocks.length ? (markerBlocks[b]?.start ?? group.lines.length) : group.lines.length;
    const contentLines = group.lines.slice(contentStart);
    const contentOrigins = group.origins.slice(contentStart);

    // Screen title: the first `#` / `##` heading, removed from the panel flow (§2.3).
    let title: string | undefined;
    const titleAt = contentLines.findIndex((l) => /^#{1,2}\s+\S/.test(l.trim()));
    const panelLines = [...contentLines];
    const panelOrigins = [...contentOrigins];
    if (titleAt !== -1) {
      const headingLine = panelLines[titleAt] ?? '';
      title = plainText(headingLine.replace(/^#{1,2}\s+/, ''));
      if (firstHeading === undefined && /^#\s+\S/.test(headingLine.trim())) {
        firstHeading = title;
      }
      panelLines.splice(titleAt, 1);
      panelOrigins.splice(titleAt, 1);
    }

    const { panels, identities: panelIdentities, layout } = parsePanels(panelLines, panelOrigins, title);
    if (panels.length === 0) {
      // An empty screen is dropped, not rendered blank (§1.1);
      // its Section opener, if any, carries to the next screen.
      if (sectionMarker) pendingSection = { marker: sectionMarker, origin: sectionMarkerOrigin };
      continue;
    }
    if (sectionMarker === undefined && pendingSection !== undefined) {
      sectionMarker = pendingSection.marker;
      sectionMarkerOrigin = pendingSection.origin;
    }
    pendingSection = undefined;

    if (sectionMarker) {
      const sectionId =
        sectionMarker.params.id !== undefined
          ? `id:${sectionMarker.params.id}`
          : `${sectionMarkerOrigin ?? 'authored@0'}:section`;
      if (current.screens.length === 0) {
        // Later marker wins; the earlier empty Section is dropped (§2.4).
        if (sectionMarker.title !== undefined) current.title = sectionMarker.title;
        else delete current.title; // a bare `****` opens an unnamed Section
        current.classNames = sectionMarker.params.classNames;
        currentParams = sectionMarker.params;
        currentIdentity.id = sectionId;
      } else {
        sections.push(current);
        identitySections.push(currentIdentity);
        current = {
          ...(sectionMarker.title !== undefined ? { title: sectionMarker.title } : {}),
          classNames: sectionMarker.params.classNames,
          screens: [],
        };
        currentIdentity = { id: sectionId, screens: [] };
        currentParams = sectionMarker.params;
      }
    }

    const reveal = resolveReveal(frontmatter.defaults, currentParams, revealMarker, panels.length);
    // Author column cap (issue #154): screen wins over Section
    // over deck, per property like the reveal cascade (§4.3) —
    // a level that sets only `columns` overrides only that.
    // Absent everywhere = the token default cap (3); the
    // Screen carries no field then, and the layout defaults.
    const maxColumns = revealMarker?.columns ?? currentParams.columns ?? frontmatter.columns;
    // Auto-advance (issue #167, §6.8): the screen marker wins
    // over the deck frontmatter, per property like the reveal
    // cascade (§4.3) — a screen that sets only `auto-advance`
    // overrides only that. 0 means this screen is off, even
    // when the deck has a default; absent everywhere = the
    // deck never advances on its own. The parser resolves it
    // at parse time like the reveal settings: `Screen.
    // autoAdvanceMs` carries the resolved value, and the
    // renderer MUST NOT re-resolve it.
    const autoAdvanceMs = revealMarker?.autoAdvanceMs ?? frontmatter.autoAdvanceMs;
    const panelClassNames = revealMarker?.panelClassNames ?? [];
    // A panel's own classes (§4.2, issue #165) compose with
    // the screen's `panel-class:` — the screen's first, the
    // panel's own after, both on the element. On a property
    // both classes set, the panel's own class wins by the
    // authoring rule in §4.2 (per-panel rules are defined after
    // screen panel-class rules, at equal specificity).
    for (const panel of panels) {
      // `panel-class:` styles cards; a plain list (and a rule)
      // is not a card, so it does not land there (§4.7 design
      // policy) — a `class:` marker before it still does.
      if (!panel.plainList && panel.kind !== 'hr') {
        panel.classNames = [...panelClassNames, ...panel.classNames];
      }
    }
    const screen: Screen = {
      ...(title !== undefined ? { title } : {}),
      panels,
      ...(layout !== undefined ? { layout } : {}),
      reveal,
      ...(notes !== undefined ? { notes } : {}),
      ...(maxColumns !== undefined ? { maxColumns } : {}),
      ...(revealMarker?.background !== undefined ? { background: revealMarker.background } : {}),
      ...(autoAdvanceMs !== undefined ? { autoAdvanceMs } : {}),
      // Section `class:` cascades to its screens (§11.3): the
      // Section's classes first, then the screen's own. There is
      // no section element in the renderer, so the screens are
      // where a section class lands.
      classNames: [...current.classNames, ...(revealMarker?.classNames ?? [])],
    };
    current.screens.push(screen);
    const firstContentAt = contentLines.findIndex((l) => l.trim() !== '');
    const screenOrigin =
      revealMarkerOrigin ??
      (firstContentAt === -1 ? 'authored@0' : (contentOrigins[firstContentAt] ?? 'authored@0'));
    const screenIdentity: ScreenIdentity = {
      id: revealMarker?.id !== undefined ? `id:${revealMarker.id}` : `${screenOrigin}:screen`,
      panels: panelIdentities,
    };
    if (currentIdentity.id === '') currentIdentity.id = `${screenOrigin}:section`;
    currentIdentity.screens.push(screenIdentity);
  }
  if (current.screens.length > 0) {
    sections.push(current);
    identitySections.push(currentIdentity);
  }

  const deck: Deck = {
    ...(frontmatter.title ?? firstHeading !== undefined
      ? { title: frontmatter.title ?? firstHeading }
      : {}),
    ...(frontmatter.author !== undefined ? { author: frontmatter.author } : {}),
    theme: frontmatter.theme,
    controls: frontmatter.controls,
    stylesheets: frontmatter.stylesheets,
    styles,
    sections,
  };
  return { deck, identity: { sections: identitySections } };
}
