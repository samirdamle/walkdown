/**
 * One fence-aware line scanner (architecture review candidate 1).
 *
 * The block grammar — what counts as a fence, a heading, a list
 * marker, an image, a comment — lives here and nowhere else.
 * parser.ts (screen splitting, fence extraction, panel splitting)
 * and markdown.ts (HTML rendering) all read blocks from this
 * module instead of re-testing the same regexes over lines.
 *
 * Three fence models coexist in the old code, and the scanner
 * preserves all three exactly — it does not unify them, because
 * they disagree on edge inputs (an info string with spaces, a
 * four-backtick fence, a ```lang line used as a closer):
 * - M1, the loose ```-toggle, which splitScreens uses to decide
 *   whether a `***` line splits screens. Tracked here as
 *   `inLooseFence` on every block.
 * - M2, loose-open / strict-close, which parsePanels uses for
 *   code panels: any ```-starting line opens, only a ```-only
 *   line closes. Any `fence` block opens an M2 fence; a fence
 *   block with `close` ends it.
 * - M3, strict-open / strict-close, which findFences and
 *   renderBlocks use: only a line matching FENCE opens, only a
 *   ```-only line closes. A fence block with `strictOpen` opens
 *   an M3 fence; `lang` is its info string.
 * A consumer derives its model from the fence blocks; no
 * consumer tracks fence state itself any more.
 *
 * Blocks are fine-grained on purpose: a run of ordinary lines
 * splits when its indent changes, and a run of quote lines
 * splits the same way, so a consumer can take or leave a whole
 * block by checking one line's indent. Blank lines are single
 * blocks — parsePanels' list-item blank peek looks at exactly
 * the next line, and grouping blanks would change it.
 *
 * Deliberately NOT here: parseFrontmatter (a different grammar),
 * plainText (its ```-pair regex works on mid-line pairs and feeds
 * layout estimates — unifying it would change fitted type sizes),
 * and the title search (a single findIndex, not a walker).
 */

/** Strict fence open: exactly three backticks plus a word-only info string. */
const FENCE = /^```(\w*)\s*$/;

/** A list marker: `-`, `*`, `+`, or `1.` / `1)` … followed by space. */
export const LIST_MARKER = /^(?:[-*+]|\d+[.)])\s+/;

const HEADING = /^(#{1,6})\s+(.*)$/;
const COMMENT_LINE = /^\s*<!--(.*?)-->\s*$/;

/**
 * A Section rule (spec §2.4, epic #371 Approach F): exactly
 * four asterisks, then either end of line (an unnamed
 * Section) or whitespace and a title/parameters.
 * `****Title` and five asterisks are ordinary text.
 */
const SECTION_RULE = /^\*\*\*\*(\s+.*)?$/;

/** A screen separator (spec §2.2): exactly three asterisks alone on a line. */
const SCREEN_SEPARATOR = '***';

/** A panel separator (spec §2.5): exactly two asterisks alone on a line. */
const PANEL_SEPARATOR = '**';

/**
 * A layout fence (spec §2.9, issue #378): exactly four colons,
 * then either end of line (a close, or an open with equal
 * shares) or whitespace and the share ratio (`:::: 2:1`).
 * Five colons and `::::2:1` (no space) are ordinary text.
 */
const LAYOUT_FENCE = /^::::(?:\s+(.*\S))?\s*$/;

/** A column separator (spec §2.9): exactly three colons alone on a line. */
const COLUMN_SEPARATOR = ':::';

/**
 * A thematic break / horizontal rule (spec §2.2): `---` (or
 * more dashes), `___`, or spaced asterisks (`* * *`) — the
 * Markdown forms that are not Walkdown structure. The exact
 * asterisk runs `**`/`***`/`****` are structure above, and
 * five or more unspaced asterisks are literal text (§2.5).
 */
const THEMATIC_BREAK = /^(?:-{3,}|_{3,}|\*(?:[ \t]+\*){2,})$/;

/**
 * Whether a trimmed line is a lone image (`![alt](src "title")`).
 * A regex cannot count parens, so this is a scanner, not a regex:
 * the src is scanned with CommonMark balanced parens (issue #126)
 * — `(` opens a level and the `)` that closes level 0 ends the
 * src, so it may contain balanced parentheses to any depth — the
 * same rule `scanImage` applies in markdown.ts. The title, when
 * present, is double-quoted and the line ends right after `)`.
 * A space inside balanced parens, an unmatched `(`, an empty src,
 * or anything after the title's closer other than `)` means the
 * line is not an image. The quotes here are literal: this runs on
 * raw lines, before any escaping.
 */
function isImageLine(trimmed: string): boolean {
  if (!trimmed.startsWith('![')) return false;
  const close = trimmed.indexOf(']');
  if (close === -1 || trimmed[close + 1] !== '(') return false;
  let depth = 0;
  let i = close + 2;
  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      if (depth === 0) return i === trimmed.length - 1 && i > close + 2;
      depth--;
    } else if (/\s/.test(ch ?? '')) {
      if (depth !== 0) return false;
      // Whitespace at depth 0 ends the src: only a double-quoted
      // title may follow, and the line must end right after `)`.
      const rest = trimmed.slice(i).trim();
      return i > close + 2 && /^"[^"]*"\)$/.test(rest);
    }
    i++;
  }
  return false;
}

/** Leading-whitespace width in columns (a tab counts as two) — the same rule markdown.ts's toLines uses. */
export function indentWidth(line: string): number {
  const leading = /^(\s*)(.*)$/.exec(line)?.[1] ?? '';
  return leading.replace(/\t/g, '  ').length;
}

/** A line minus its leading whitespace. */
export function stripIndent(line: string): string {
  return /^(\s*)(.*)$/.exec(line)?.[2] ?? '';
}

/**
 * Table grammar (spec §3.2, issue #338): a row line starts with
 * `|` (a trailing `|` is optional) and cells split on unescaped
 * pipes. A `|` inside a code span does not split the cell, and
 * `\|` is a literal pipe — both are GFM rules. `splitTableRow`
 * returns the cells with `\|` restored to `|`; the split itself
 * already happened, so the restored pipe can never re-split.
 */
export function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  const cells: string[] = [];
  let current = '';
  let i = 0;
  let codeLen = 0;
  // Only a final pipe that acted as a delimiter contributes an
  // empty edge cell; a trailing escaped/code-span pipe is cell
  // content and must not drop the last cell (#422).
  let endedOnDelimiter = false;
  while (i < trimmed.length) {
    const ch = trimmed[i] ?? '';
    if (ch === '`') {
      let j = i;
      while (j < trimmed.length && trimmed[j] === '`') j++;
      const run = j - i;
      if (codeLen === 0) codeLen = run;
      else if (run === codeLen) codeLen = 0;
      endedOnDelimiter = false;
      current += trimmed.slice(i, j);
      i = j;
      continue;
    }
    if (ch === '\\' && codeLen === 0 && trimmed[i + 1] === '|') {
      endedOnDelimiter = false;
      current += '|';
      i += 2;
      continue;
    }
    if (ch === '|' && codeLen === 0) {
      endedOnDelimiter = true;
      cells.push(current);
      current = '';
      i++;
      continue;
    }
    endedOnDelimiter = false;
    current += ch;
    i++;
  }
  cells.push(current);
  // A leading / trailing pipe contributes an empty edge cell —
  // drop it, so `| a | b |` is two cells, not four.
  if (trimmed.startsWith('|')) cells.shift();
  if (endedOnDelimiter) cells.pop();
  return cells.map((c) => c.trim());
}

/**
 * Parse a table separator line into per-column alignments, or
 * null when it is not a separator: every cell must be dashes
 * with optional leading/trailing colons (`:---` left, `:---:`
 * centre, `---:` right, `---` left). A cell with no dash — or
 * any other text — is not a separator.
 */
export function parseTableSeparator(line: string): ('left' | 'center' | 'right')[] | null {
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;
  const aligns: ('left' | 'center' | 'right')[] = [];
  for (const cell of cells) {
    const m = /^(:?)-+(:?)$/.exec(cell);
    if (m === null) return null;
    aligns.push(m[1] === ':' && m[2] === ':' ? 'center' : m[2] === ':' ? 'right' : 'left');
  }
  return aligns;
}

/**
 * Whether `lines[i]` starts a table: a pipe row followed by a
 * separator whose cell count matches the header's. A header
 * with no separator after it is an ordinary text line, and a
 * separator whose count differs is not a table at all — both
 * stay literal text (§3.3).
 */
export function isTableStart(lines: string[], i: number): boolean {
  const header = lines[i]?.trim() ?? '';
  if (!header.startsWith('|')) return false;
  const separator = lines[i + 1];
  if (separator === undefined) return false;
  const aligns = parseTableSeparator(separator);
  if (aligns === null) return false;
  return splitTableRow(header).length === aligns.length;
}

export type ScannedBlockType =
  | 'fence'
  | 'blank'
  | 'heading'
  | 'quote'
  | 'list-marker'
  | 'image'
  | 'comment'
  | 'thematic-break'
  | 'section-rule'
  | 'screen-separator'
  | 'panel-separator'
  | 'layout-fence'
  | 'column-separator'
  | 'table'
  | 'text';

export interface ScannedBlock {
  type: ScannedBlockType;
  /** Raw lines of this block, in document order. */
  lines: string[];
  /** 0-based line index of the first line. */
  start: number;
  /** Fence blocks: info string from a strict fence open, '' when bare. */
  lang?: string;
  /** Fence blocks: the line matches the strict fence grammar. */
  strictOpen?: boolean;
  /** Fence blocks: the line is exactly ``` — a strict close. */
  close?: boolean;
  /** Heading blocks: 1–6. */
  level?: number;
  /** List-marker blocks: marker length on the trimmed line, trailing space included. */
  markerWidth?: number;
  /** List-marker blocks: leading-whitespace width of the line. */
  indent?: number;
  /** Comment blocks: the text inside <!-- ... -->. */
  inside?: string;
  /** Layout-fence blocks: the raw ratio text after `::::`, absent when bare. */
  ratio?: string;
  /**
   * Whether the block's first line sits inside a loose fence (the
   * M1 ```-toggle model). The delimiter symbols read it — `****`,
   * `***`, `**`, `::::`, and `:::` are structure only when it
   * is false — and
   * it is recorded on every block so the fence state is visible
   * here, not recomputed by a consumer.
   */
  inLooseFence: boolean;
}

/** Classify lines into blocks, in one pass. Pure: no DOM, no I/O. */
export function scanBlocks(lines: string[]): ScannedBlock[] {
  const blocks: ScannedBlock[] = [];
  let i = 0;
  let looseIn = false;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    const inLoose = looseIn;
    if (trimmed.startsWith('```')) {
      const fence = FENCE.exec(trimmed);
      blocks.push({
        type: 'fence',
        lines: [line],
        start: i,
        lang: fence ? (fence[1] ?? '') : undefined,
        strictOpen: fence !== null,
        close: trimmed === '```',
        inLooseFence: inLoose,
      });
      looseIn = !looseIn;
      i++;
      continue;
    }
    if (trimmed === '') {
      blocks.push({ type: 'blank', lines: [line], start: i, inLooseFence: inLoose });
      i++;
      continue;
    }
    const heading = HEADING.exec(trimmed);
    if (heading) {
      blocks.push({ type: 'heading', lines: [line], start: i, level: heading[1]?.length ?? 1, inLooseFence: inLoose });
      i++;
      continue;
    }
    if (trimmed.startsWith('>')) {
      const start = i;
      const indent = indentWidth(line);
      const run: string[] = [];
      while (i < lines.length) {
        const next = lines[i] ?? '';
        if (next.trim().startsWith('>') && indentWidth(next) === indent) {
          run.push(next);
          i++;
        } else {
          break;
        }
      }
      blocks.push({ type: 'quote', lines: run, start, inLooseFence: inLoose });
      continue;
    }
    if (THEMATIC_BREAK.test(trimmed)) {
      blocks.push({ type: 'thematic-break', lines: [line], start: i, indent: indentWidth(line), inLooseFence: inLoose });
      i++;
      continue;
    }
    const marker = LIST_MARKER.exec(trimmed);
    if (marker) {
      blocks.push({
        type: 'list-marker',
        lines: [line],
        start: i,
        markerWidth: marker[0].length,
        indent: indentWidth(line),
        inLooseFence: inLoose,
      });
      i++;
      continue;
    }
    if (isImageLine(trimmed)) {
      blocks.push({ type: 'image', lines: [line], start: i, inLooseFence: inLoose });
      i++;
      continue;
    }
    const comment = COMMENT_LINE.exec(line);
    if (comment) {
      blocks.push({ type: 'comment', lines: [line], start: i, inside: comment[1] ?? '', inLooseFence: inLoose });
      i++;
      continue;
    }
    if (isTableStart(lines, i)) {
      // A table run: consecutive pipe lines — header, separator,
      // body rows. A row line without a leading pipe ends the
      // run (the subset requires the leading pipe, §3.2); a
      // blank line ends it too.
      const start = i;
      const run: string[] = [];
      while (i < lines.length) {
        const next = lines[i] ?? '';
        if (!next.trim().startsWith('|')) break;
        run.push(next);
        i++;
      }
      blocks.push({ type: 'table', lines: run, start, inLooseFence: inLoose });
      continue;
    }
    if (SECTION_RULE.test(trimmed)) {
      blocks.push({
        type: 'section-rule',
        lines: [line],
        start: i,
        indent: indentWidth(line),
        inLooseFence: inLoose,
      });
      i++;
      continue;
    }
    if (trimmed === SCREEN_SEPARATOR) {
      blocks.push({
        type: 'screen-separator',
        lines: [line],
        start: i,
        indent: indentWidth(line),
        inLooseFence: inLoose,
      });
      i++;
      continue;
    }
    if (trimmed === PANEL_SEPARATOR) {
      blocks.push({
        type: 'panel-separator',
        lines: [line],
        start: i,
        indent: indentWidth(line),
        inLooseFence: inLoose,
      });
      i++;
      continue;
    }
    const layoutFence = LAYOUT_FENCE.exec(trimmed);
    if (layoutFence) {
      blocks.push({
        type: 'layout-fence',
        lines: [line],
        start: i,
        indent: indentWidth(line),
        ...(layoutFence[1] !== undefined ? { ratio: layoutFence[1] } : {}),
        inLooseFence: inLoose,
      });
      i++;
      continue;
    }
    if (trimmed === COLUMN_SEPARATOR) {
      blocks.push({
        type: 'column-separator',
        lines: [line],
        start: i,
        indent: indentWidth(line),
        inLooseFence: inLoose,
      });
      i++;
      continue;
    }
    // Text run: ordinary lines at one indent. A run ends at any
    // line another kind claims, or when the indent changes.
    const start = i;
    const indent = indentWidth(line);
    const run: string[] = [];
    while (i < lines.length) {
      const next = lines[i] ?? '';
      const nt = next.trim();
      if (
        nt === '' ||
        nt.startsWith('```') ||
        HEADING.test(nt) ||
        nt.startsWith('>') ||
        LIST_MARKER.test(nt) ||
        isImageLine(nt) ||
        COMMENT_LINE.test(next) ||
        THEMATIC_BREAK.test(nt) ||
        SECTION_RULE.test(nt) ||
        nt === SCREEN_SEPARATOR ||
        nt === PANEL_SEPARATOR ||
        LAYOUT_FENCE.test(nt) ||
        nt === COLUMN_SEPARATOR ||
        isTableStart(lines, i) ||
        indentWidth(next) !== indent
      ) {
        break;
      }
      run.push(next);
      i++;
    }
    blocks.push({ type: 'text', lines: run, start, inLooseFence: inLoose });
  }
  return blocks;
}
