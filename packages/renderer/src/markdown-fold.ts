// Walkdown Code folding for Markdown mode (§6.13, issue
// #344): which source lines are deck plumbing, and how the
// read-only view renders them — folded, never filtered.
//
// The rules mirror the core parser, so a fold can never
// hide a line the parser treats as content:
//   - frontmatter: the doc-start `---` … `---` block, exactly
//     as `parseFrontmatter` reads it (§2.1) — a `---` later in
//     the file is a horizontal rule, not frontmatter, and the
//     `****`/`***`/`**` delimiter lines are authored structure,
//     never folded;
//   - HTML comments: only lines that are entirely a comment
//     (a whole-line `<!-- … -->`, or lines inside a multi-line
//     comment block). A comment sharing its line with content
//     (a `class:` comment after a bullet) is that content's
//     line and is never folded;
//   - the trailing CSS fence: the last fenced block, only
//     when its language is `css` and nothing but blank lines
//     follows it, exactly as `extractInlineCss` reads it
//     (§2.8). Any other fenced block is content.
// Comments and fences inside a fenced code block are literal
// code, never plumbing.
//
// Folding is a projection of the buffer, not an edit: the
// source always stays whole in the editor's textarea, and
// the view renders folded ranges as one placeholder row
// each. Toggling Code Off/On therefore round-trips
// byte-identical — there is no splice-back path that could
// eat a reveal marker.

export type FoldKind = 'frontmatter' | 'comment' | 'css';

/** A folded range: inclusive 0-based line indexes. */
export interface FoldRange {
  start: number;
  end: number;
  kind: FoldKind;
}

export type ViewLine =
  | {
      kind: 'line';
      /** The source line's text, verbatim. */
      text: string;
      sourceLine: number;
      /** Inside a fenced block (fence lines included): monospace in the view. */
      inCode: boolean;
      /** An ATX heading line outside a fence: title font in the view. */
      heading: boolean;
    }
  | {
      kind: 'fold';
      start: number;
      end: number;
      foldKind: FoldKind;
      /** Lines hidden by this fold (end - start + 1). */
      count: number;
    };

/** Split a source into lines, exactly as the view does. */
function splitLines(source: string): string[] {
  return source.split('\n');
}

/**
 * Fence tracking: which lines sit inside (or on the fence
 * lines of) a fenced code block, and the closed fences found
 * — the same strict-fence reading the parser uses (an
 * unclosed fence is not recorded, so its lines stay code).
 */
function fenceState(lines: string[]): {
  inFence: boolean[];
  fences: Array<{ start: number; end: number; lang: string }>;
} {
  const inFence = new Array<boolean>(lines.length).fill(false);
  const fences: Array<{ start: number; end: number; lang: string }> = [];
  let open: { start: number; lang: string } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? '').trim();
    if (!trimmed.startsWith('```')) {
      if (open !== null) inFence[i] = true;
      continue;
    }
    const rest = trimmed.slice(3).trim();
    if (open === null) {
      open = { start: i, lang: (rest.split(/\s+/)[0] ?? '').toLowerCase() };
      inFence[i] = true;
    } else if (rest === '') {
      fences.push({ start: open.start, end: i, lang: open.lang });
      inFence[i] = true;
      open = null;
    } else {
      // A fenced line inside a fence is content, not a close.
      inFence[i] = true;
    }
  }
  return { inFence, fences };
}

/** Remove every complete `<!-- … -->` span on one line. */
function removeCommentSpans(line: string): string {
  let out = line;
  for (;;) {
    const open = out.indexOf('<!--');
    if (open === -1) return out;
    const close = out.indexOf('-->', open + 4);
    if (close === -1) return out.slice(0, open);
    out = out.slice(0, open) + out.slice(close + 3);
  }
}

/**
 * Which lines are entirely an HTML comment — whole-line
 * comments and the lines of a multi-line comment block.
 * Lines inside a fence are skipped (literal code), and
 * lines before `skipFrom` are skipped (the frontmatter
 * block, already folded on its own).
 */
function commentPlumbingLines(
  lines: string[],
  inFence: boolean[],
  skipFrom: number,
): boolean[] {
  const plumbing = new Array<boolean>(lines.length).fill(false);
  let inComment = false;
  for (let i = skipFrom; i < lines.length; i++) {
    if (inFence[i] === true) continue;
    const line = lines[i] ?? '';
    if (!inComment) {
      const open = line.indexOf('<!--');
      if (open === -1) continue;
      if (removeCommentSpans(line).trim() === '') plumbing[i] = true;
      if (line.indexOf('-->', open + 4) === -1) inComment = true;
    } else {
      const close = line.indexOf('-->');
      if (close === -1) {
        // The whole line is comment text.
        plumbing[i] = true;
      } else {
        const rest = line.slice(close + 3);
        if (rest.trim() === '' && !rest.includes('<!--')) plumbing[i] = true;
        inComment = false;
      }
    }
  }
  return plumbing;
}

/** The frontmatter range, or null — mirrors parseFrontmatter. */
function frontmatterRange(lines: string[]): FoldRange | null {
  if ((lines[0] ?? '').trim() !== '---') return null;
  for (let i = 1; i < lines.length; i++) {
    if ((lines[i] ?? '').trim() === '---') {
      return { start: 0, end: i, kind: 'frontmatter' };
    }
  }
  return null;
}

/** Group consecutive plumbing lines into ranges of one kind. */
function groupRanges(plumbing: boolean[], kind: FoldKind): FoldRange[] {
  const ranges: FoldRange[] = [];
  let start = -1;
  for (let i = 0; i <= plumbing.length; i++) {
    if (plumbing[i] === true && start === -1) start = i;
    if ((plumbing[i] ?? false) === false && start !== -1) {
      ranges.push({ start, end: i - 1, kind });
      start = -1;
    }
  }
  return ranges;
}

/**
 * The plumbing ranges of a source, sorted by start line:
 * frontmatter, whole-line HTML comments, and the trailing
 * CSS fence. Content lines — bullets, headings, fenced code
 * blocks, `{{…}}` placeholders, delimiter lines — are
 * never in a range.
 */
export function computeFoldRanges(source: string): FoldRange[] {
  const lines = splitLines(source);
  const { inFence, fences } = fenceState(lines);
  const ranges: FoldRange[] = [];
  const fm = frontmatterRange(lines);
  if (fm !== null) ranges.push(fm);
  const skipFrom = fm !== null ? fm.end + 1 : 0;
  ranges.push(...groupRanges(commentPlumbingLines(lines, inFence, skipFrom), 'comment'));
  const last = fences[fences.length - 1];
  if (last !== undefined && last.lang === 'css') {
    const after = lines.slice(last.end + 1);
    if (after.every((line) => line.trim() === '')) {
      ranges.push({ start: last.start, end: last.end, kind: 'css' });
    }
  }
  ranges.sort((a, b) => a.start - b.start);
  return ranges;
}

const HEADING = /^#{1,6}(?:\s|$)/;

/**
 * The view projection of a source: one entry per visible
 * line plus one placeholder per folded range. With
 * `codeVisible` every line is shown (Edit mode, and View
 * mode with Walkdown Code On). Expanding the folds
 * reproduces the source lines exactly, except blank lines
 * between two consecutive folds, which the folded
 * projection omits (rhythm, §6.13 issue #348): they stay
 * in the buffer and Code On shows them, but a folded
 * view renders no empty row between two placeholders,
 * so the placeholders stack one after another.
 */
export function viewLines(source: string, codeVisible: boolean): ViewLine[] {
  const lines = splitLines(source);
  const { inFence } = fenceState(lines);
  const ranges = codeVisible ? [] : computeFoldRanges(source);
  const out: ViewLine[] = [];
  let i = 0;
  while (i < lines.length) {
    const range = ranges.find((r) => r.start === i);
    if (range !== undefined) {
      out.push({
        kind: 'fold',
        start: range.start,
        end: range.end,
        foldKind: range.kind,
        count: range.end - range.start + 1,
      });
      i = range.end + 1;
      continue;
    }
    const text = lines[i] ?? '';
    const inCode = inFence[i] === true;
    out.push({
      kind: 'line',
      text,
      sourceLine: i,
      inCode,
      heading: !inCode && HEADING.test(text.trimStart()),
    });
    i++;
  }
  // A blank line between two folds is not a row: the
  // placeholders either side of it are consecutive rows.
  // A run of blank lines between two folds is omitted
  // whole — the check looks past blank lines either way,
  // so two blank lines cannot hide each other from it.
  // Blank lines next to content still render as empty
  // rows, as the source reads them.
  const isBlank = (entry: ViewLine): boolean =>
    entry.kind === 'line' && entry.text.trim() === '';
  return out.filter((entry, index) => {
    if (!isBlank(entry)) return true;
    let prev = index - 1;
    while (prev >= 0 && isBlank(out[prev] as ViewLine)) prev--;
    let next = index + 1;
    while (next < out.length && isBlank(out[next] as ViewLine)) next++;
    return !(out[prev]?.kind === 'fold' && out[next]?.kind === 'fold');
  });
}
