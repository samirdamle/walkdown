/**
 * A hand-rolled Markdown subset (spec §3.2): headings, lists
 * (including nested), emphasis, inline code, fenced code blocks,
 * links, images, blockquotes, thematic breaks. This is the
 * parser choice recorded in README.md — it keeps the core
 * zero-dependency and covers exactly what the spec needs.
 *
 * These functions render Markdown to HTML strings. They run
 * with no DOM (the parser is a pure function, §3.1).
 *
 * Block classification lives in scan.ts: renderBlocks walks
 * scanner blocks instead of re-testing fence / heading / list
 * regexes over lines. renderList still walks lines — a list
 * item's continuation rules are line-level — but over lines the
 * scanner already grouped into a list run, and it uses the
 * scanner's single LIST_MARKER definition.
 */

import {
  indentWidth,
  isTableStart,
  LIST_MARKER,
  parseTableSeparator,
  scanBlocks,
  splitTableRow,
  stripIndent,
  type ScannedBlock,
} from './scan.js';

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * URL schemes a Markdown link may use and still become a live
 * `<a href>` (spec §3.2, issue #83). Anything else — `javascript:`,
 * `data:`, `vbscript:`, unknown schemes — renders as plain text.
 * Relative references and fragments have no scheme and are always safe.
 * `tel:` is deliberately NOT here: the allowlist is exactly
 * `http:`/`https:`/`mailto:` plus relative/fragment.
 */
const ALLOWED_LINK_SCHEMES = new Set(['http', 'https', 'mailto']);

/**
 * Whether a link URL from deck Markdown may become a live link.
 * The check is case-insensitive, and strips the leading C0 controls
 * and spaces browsers strip before parsing — otherwise
 * `\u0001javascript:…` would slip through (WHATWG URL removes
 * leading C0 controls and space, so it would execute as
 * `javascript:`). A URL with no scheme (relative / fragment /
 * protocol-relative) is safe. The URL arrives already HTML-escaped,
 * so an entity-encoded scheme (`javascript&colon;…`) never matches
 * a scheme here and is treated as a relative URL — which is what
 * the browser does with it too, since entities decode only once.
 */
export function isSafeLinkUrl(url: string): boolean {
  const cleaned = url.replace(/^[\u0000-\u0020]+/, '');
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(cleaned);
  if (scheme === null) return true;
  return ALLOWED_LINK_SCHEMES.has((scheme[1] ?? '').toLowerCase());
}

/**
 * Whether an image source may become a live `<img src>` (§3.2,
 * issue #308): http/https, relative/fragment references, and
 * `data:image/...` (an `<img>` never runs script from its
 * source). Any other scheme — `javascript:`, `data:text/html`,
 * `vbscript:`, unknown schemes — renders as the alt text only,
 * the image analogue of the link rule. Fragment-supplied images
 * obey the same rule as authored ones.
 */
export function isSafeImageUrl(url: string): boolean {
  const cleaned = url.replace(/^[\u0000-\u0020]+/, '');
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(cleaned);
  if (scheme === null) return true;
  const name = (scheme[1] ?? '').toLowerCase();
  if (name === 'http' || name === 'https') return true;
  if (name === 'data') return /^data:image\/(png|gif|jpe?g|webp|avif|svg\+xml)[;,]/i.test(cleaned);
  return false;
}

/**
 * Scan a link destination starting just after `(` at `start`.
 * Returns the destination and the index just past the link's closing
 * `)`, or null when there is no well-formed destination here.
 *
 * CommonMark balanced parens (issue #106): `(` opens a level and the
 * `)` that closes level 0 ends the link, so a URL may contain balanced
 * parentheses. An unmatched `(` before the end of the string means no
 * link (the text is left literal, §3.3). An empty destination is not
 * a link either. With `allowSpace` false — the renderInline rule — a
 * space at depth 0 ends the destination: what follows may be a
 * `"title"` (issue #107), parsed by `scanTitle` — in escaped form
 * the quotes are `&quot;`. A space inside balanced parens, or a
 * malformed title, means no link.
 */
function scanLinkDestination(
  text: string,
  start: number,
  allowSpace: boolean,
): { url: string; title?: string; end: number } | null {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      if (depth === 0) {
        return i === start ? null : { url: text.slice(start, i), end: i + 1 };
      }
      depth--;
    } else if (!allowSpace && /\s/.test(ch ?? '')) {
      // A space ends the destination (renderInline only): a `"title"`
      // may follow, or there is no link. Inside balanced parens a
      // space still means no link, as before.
      if (depth !== 0) return null;
      return scanTitle(text, start, i);
    }
    i++;
  }
  return null;
}

/**
 * Parse an optional `"title"` after a link destination, starting at
 * the space that ended it (`spaceAt`). The text is already
 * HTML-escaped, so the title's quotes are `&quot;` and its content
 * is escaped too — it goes into the `title` attribute verbatim.
 * Returns the destination, the title, and the index just past the
 * closing `)`, or null when there is no well-formed title here
 * (then there is no link at all, §3.3 — the text stays literal).
 * Only double-quoted titles, as the old regex had them; a
 * single-quoted or parenthesised title is not a title here.
 */
function scanTitle(
  text: string,
  urlStart: number,
  spaceAt: number,
): { url: string; title: string; end: number } | null {
  const url = text.slice(urlStart, spaceAt);
  if (url === '') return null;
  let i = spaceAt;
  while (i < text.length && /\s/.test(text[i] ?? '')) i++;
  if (text.slice(i, i + 6) !== '&quot;') return null;
  const titleStart = i + 6;
  const close = text.indexOf('&quot;', titleStart);
  if (close === -1) return null;
  const title = text.slice(titleStart, close);
  i = close + 6;
  while (i < text.length && /\s/.test(text[i] ?? '')) i++;
  if (text[i] !== ')') return null;
  return { url, title, end: i + 1 };
}

/**
 * Walk `text` left to right, replacing each `[text](destination)`
 * with `replace(linkText, url, title)`. The destination is scanned with
 * balanced parens (issue #106); an optional double-quoted `"title"`
 * after the destination is scanned too (issue #107). When no
 * well-formed destination follows, the `[` is copied through and
 * scanning resumes after it. The link text is `[^\]]+`, as the old
 * regex had it.
 */
function mapLinks(
  text: string,
  allowSpace: boolean,
  replace: (linkText: string, url: string, title?: string) => string,
): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('[', i);
    if (open === -1) {
      out += text.slice(i);
      break;
    }
    const close = text.indexOf(']', open + 1);
    if (close === -1 || close === open + 1 || text[close + 1] !== '(') {
      out += text.slice(i, open + 1);
      i = open + 1;
      continue;
    }
    const dest = scanLinkDestination(text, close + 2, allowSpace);
    if (dest === null) {
      out += text.slice(i, open + 1);
      i = open + 1;
      continue;
    }
    out += text.slice(i, open);
    out += replace(text.slice(open + 1, close), dest.url, dest.title);
    i = dest.end;
  }
  return out;
}

/**
 * Scan an image's `(src "title")` starting just after `(` at `start`.
 * Returns the source, the title (null when untitled), and the index
 * just past the image's closing `)`, or null when there is no
 * well-formed image here.
 *
 * CommonMark balanced parens (issue #126): `(` opens a level and the
 * `)` that closes level 0 ends the source, so a URL may contain
 * balanced parentheses — the same rule `scanLinkDestination` applies
 * to links since #106. An unmatched `(` before the end of the string
 * means no image (the text is left literal, §3.3). An empty source
 * is not an image either. With `allowSpace` false — the renderInline
 * rule — a space at depth 0 ends the source: what follows may be a
 * `"title"` (issue #124), parsed in escaped form. A space inside
 * balanced parens means no image. With `allowSpace` true — the
 * plainText rule — a space is part of the source, as the old `[^)]+`
 * had it, so the whole span strips to the alt text.
 *
 * The title is parsed in escaped form (issue #124): renderInline
 * escapes `"` to `&quot;` before this runs, so the title is
 * `&quot;…&quot;` here — the same shape as #107's `scanTitle` for
 * links. Only double-quoted titles; a space before the closer with
 * no title, an unclosed quote, or anything between the title and
 * `)` means no image (the text is left literal, §3.3) — including
 * a space after the title, which is why `![alt](pic.png "Title" )`
 * is not an image here (it parses as a titled link instead, since
 * #107 allows whitespace after its title).
 */
function scanImage(
  text: string,
  start: number,
  allowSpace: boolean,
): { src: string; title: string | null; end: number } | null {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      if (depth === 0) {
        return i === start ? null : { src: text.slice(start, i), title: null, end: i + 1 };
      }
      depth--;
    } else if (!allowSpace && /\s/.test(ch ?? '')) {
      // A space ends the source (renderInline only): a `"title"`
      // may follow, or there is no image. Inside balanced parens a
      // space still means no image, as before.
      if (depth !== 0 || i === start) return null;
      const src = text.slice(start, i);
      // Whitespace after the source: only a double-quoted title may
      // follow — and the `)` must come right after its closing
      // quote, with no whitespace in between (#124's rule).
      let j = i;
      while (j < text.length && /\s/.test(text[j] ?? '')) j++;
      if (!text.startsWith('&quot;', j)) return null;
      const titleStart = j + '&quot;'.length;
      const titleEnd = text.indexOf('&quot;', titleStart);
      if (titleEnd === -1) return null;
      if (text[titleEnd + '&quot;'.length] !== ')') return null;
      return { src, title: text.slice(titleStart, titleEnd), end: titleEnd + '&quot;'.length + 1 };
    }
    i++;
  }
  return null;
}

/**
 * Walk `text` left to right, replacing each `![alt](src "title")`
 * with `replace(alt, src, title)`. The source is scanned with
 * balanced parens (issue #126); an optional double-quoted `"title"`
 * after the source is scanned too (issue #124). When no well-formed
 * image follows, the `!` is copied through and scanning resumes
 * after it. The alt is `[^\]]*`, as the old regex had it.
 */
function mapImages(
  text: string,
  allowSpace: boolean,
  replace: (alt: string, src: string, title: string | null) => string,
): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const bang = text.indexOf('![', i);
    if (bang === -1) {
      out += text.slice(i);
      break;
    }
    const close = text.indexOf(']', bang + 2);
    if (close === -1 || text[close + 1] !== '(') {
      out += text.slice(i, bang + 1);
      i = bang + 1;
      continue;
    }
    const image = scanImage(text, close + 2, allowSpace);
    if (image === null) {
      out += text.slice(i, bang + 1);
      i = bang + 1;
      continue;
    }
    out += text.slice(i, bang);
    out += replace(text.slice(bang + 2, close), image.src, image.title);
    i = image.end;
  }
  return out;
}

/** Inline Markdown: `code`, **bold**, *italic*, [links](…), ![images](…). */
export function renderInline(text: string): string {
  // Tokenise code spans first so nothing inside them is parsed.
  const codeSpans: string[] = [];
  let out = text.replace(/`([^`]+)`/g, (_m, code: string) => {
    codeSpans.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000${codeSpans.length - 1}\u0000`;
  });
  out = escapeHtml(out);
  // Image titles are tokenised like link URLs (#107's pattern):
  // the emphasis passes below would otherwise rewrite `*…*`
  // inside the title attribute into an `<em>` tag. The title
  // sentinel is `\u0003` — not #107's `\u0002` for link titles —
  // so the two title arrays can never collide when the branches
  // merge. The alt stays inline, as the old regex had it. The src
  // is tokenised the same way (issue #128): the emphasis passes
  // would otherwise mangle a src containing an underscore pair —
  // `a_b_c.png` — turning `_b_` into `<em>`, exactly as link URLs
  // were mangled before #106. The src sentinel is `\u0004` — not
  // `\u0001`/`\u0002`/`\u0003` — so the arrays can never collide.
  const imageTitles: string[] = [];
  const imageSrcs: string[] = [];
  out = mapImages(out, false, (alt, src, title) =>
    // An unsafe scheme renders as alt text only (§3.2, #308).
    isSafeImageUrl(src)
      ? `<img alt="${alt}" src="\u0004${imageSrcs.push(src) - 1}\u0004"${title === null ? '' : ` title="\u0003${imageTitles.push(title) - 1}\u0003"`}>`
      : alt,
  );
  // Link URLs are tokenised like code spans: the emphasis passes
  // below would otherwise mangle a URL containing an underscore
  // pair — the canonical Wikipedia case, `PC_(personal_computer)` —
  // turning `_(…)_` into `<em>`. The link text stays inline, so
  // emphasis inside it still applies. (Issue #106: balanced-paren
  // URLs put more underscores in the href, which is what exposed
  // this ordering bug.) A link title is tokenised the same way
  // (issue #107): it sits in an attribute, and the emphasis passes
  // would otherwise rewrite `*…*` inside it into an `<em>` tag.
  const linkUrls: string[] = [];
  const linkTitles: string[] = [];
  out = mapLinks(out, false, (text: string, url: string, title?: string) =>
    // A disallowed scheme renders as plain text (§3.2, issue #83):
    // the link text stays, the URL is dropped, no `<a>` is emitted.
    // The whole destination is consumed either way (issue #106), so
    // a dead link leaves no stray `)` behind. A titled dead link is
    // plain text too (issue #107) — the title is dropped with the URL.
    isSafeLinkUrl(url)
      ? `<a href="\u0001${linkUrls.push(url) - 1}\u0001"${
          title !== undefined ? ` title="\u0002${linkTitles.push(title) - 1}\u0002"` : ''
        }>${text}</a>`
      : text,
  );
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/_([^_]+)_/g, '<em>$1</em>');
  out = out.replace(/\u0001(\d+)\u0001/g, (_m, i: string) => linkUrls[Number(i)] ?? '');
  out = out.replace(/\u0002(\d+)\u0002/g, (_m, i: string) => linkTitles[Number(i)] ?? '');
  out = out.replace(/\u0003(\d+)\u0003/g, (_m, i: string) => imageTitles[Number(i)] ?? '');
  out = out.replace(/\u0004(\d+)\u0004/g, (_m, i: string) => imageSrcs[Number(i)] ?? '');
  out = out.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => codeSpans[Number(i)] ?? '');
  // Hard breaks (§3.2, issue #336) become real breaks here, at
  // the very end, after every sentinel is restored — so a break
  // survives escaping while raw `<br>` text stays escaped.
  // (A sentinel inside an inline code span — a span straddling
  // a hard-break line — lands inside the `<code>` as a break;
  // that input is undefined by the spec and vanishingly rare.)
  // Two breaks, not one (issue #341): the second is the blank
  // line between sentences. No CSS on a `<br>` can create it —
  // `display`, `margin`, `height`, `content`, and `::after`
  // are all ignored by Chromium (probed 2026-12-11) — so the
  // gap is markup, and `HARD_BREAK_HTML` below is its one
  // definition: the fit counts breaks by counting it.
  out = out.replace(/\u0005/g, HARD_BREAK_HTML);
  return out;
}

/**
 * The HTML one hard break renders as (spec §3.2, issue #341):
 * a line break plus one blank line. Single source of truth
 * for the emitted markup — `countHardBreaks` counts it.
 */
export const HARD_BREAK_HTML = '<br><br>';

/** Count hard breaks in rendered panel HTML (layout estimation). */
export function countHardBreaks(html: string): number {
  return html.split(HARD_BREAK_HTML).length - 1;
}

/**
 * A screen-level image (issue #361): a figure whose caption is
 * the image title — the title moves out of the attribute, where
 * nobody sees it on a presentation screen, into a visible
 * caption under the image. No title, no caption. An unsafe
 * source renders as alt text only, exactly as inline (§3.2).
 * The input is the image's own line; anything that is not a
 * well-formed image falls back to the inline rendering.
 */
export function renderDirectImage(markdown: string): string {
  let matched = false;
  const html = mapImages(escapeHtml(markdown.trim()), false, (alt, src, title) => {
    matched = true;
    if (!isSafeImageUrl(src)) return alt;
    const caption = title === null || title === '' ? '' : `<figcaption>${title}</figcaption>`;
    return `<figure class="wd-direct-image"><img alt="${alt}" src="${src}">${caption}</figure>`;
  });
  return matched ? html : renderInline(markdown.trim());
}

/** Strip Markdown syntax down to plain text (layout estimation). */
export function plainText(markdown: string): string {
  let out = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1');
  // A hard-break backslash before a newline is a break, not text
  // (§3.2, issue #336): drop it so the layout estimate does not
  // count a phantom character per break. (Trailing spaces already
  // collapse in the whitespace pass below.) An escaped backslash
  // keeps one literal backslash: the regex takes the second one.
  out = out.replace(/\\\n/g, ' ');
  // A table separator row is not text (§3.2, issue #338): drop
  // lines made only of pipes, spaces, colons and dashes, so the
  // layout estimate does not count phantom `:` characters. Cell
  // text survives — the `|` and `-` in it are stripped by the
  // character pass below.
  out = out.replace(/^[ \t]*\|[ \t:|-]*\|?[ \t]*$/gm, ' ');
  // List markers are not text either (plain lists carry theirs
  // in the block Markdown, §2.5): strip a leading marker per line.
  out = out.replace(/^[ \t]*(?:[-+*]|\d+[.)])[ \t]+/gm, ' ');
  // Images strip to their alt text, with the source scanned the same
  // balanced-paren way as renderInline (issue #126) — otherwise a
  // paren image leaves a phantom `)` in the estimated text. Spaces are
  // allowed in the source here, as the old `[^)]+` had them.
  out = mapImages(out, true, (alt) => alt);
  // Links strip to their text, with the destination scanned the same
  // balanced-paren way as renderInline (issue #106) — otherwise a
  // paren link leaves a phantom `)` in the estimated text. Spaces are
  // allowed in the destination here, as the old `[^)]+` had them.
  out = mapLinks(out, true, (text) => text);
  return out
    .replace(/[*_#>|>-]/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface Line {
  indent: number;
  text: string;
}

function toLines(markdown: string): Line[] {
  return markdown.split('\n').map((raw) => ({ indent: indentWidth(raw), text: stripIndent(raw) }));
}

/**
 * Hard-break sentinel (spec §3.2, issue #336): `\u0005` — not
 * `\u0000`–`\u0004`, the code/link/image sentinels — so it can
 * never collide with them. `joinInlineLines` puts it where a
 * line ends in a hard break; `renderInline` turns it into `<br>`
 * at the very end, after every sentinel is restored.
 */
const HARD_BREAK = '\u0005';

/**
 * Join the lines of one list item or paragraph (spec §3.2, issue
 * #336). A line ending in two or more spaces, or in an odd number
 * of trailing backslashes (one backslash escapes the next, so an
 * even count is literal), is a hard break: the marker is stripped
 * and the sentinel joins, with no space after it. Any other line
 * joins with a single space, as before — a plain newline still
 * collapses. The last line never breaks: trailing spaces there
 * are trimmed by the caller and a trailing backslash stays
 * literal.
 */
function joinInlineLines(lines: string[]): string {
  let out = '';
  lines.forEach((line, i) => {
    // Leading indent is structural (list indentation), not
    // content: the old join kept it, so a continuation line
    // rendered with phantom spaces before its first word.
    const text = i === 0 ? line : line.replace(/^\s+/, '');
    const last = i === lines.length - 1;
    if (!last) {
      const backslashes = /\\+$/.exec(text);
      if (backslashes !== null && backslashes[0].length % 2 === 1) {
        // Strip the marker backslash and any spaces before it —
        // spaces before a hard break are invisible either way.
        out += text.replace(/ *\\$/, '') + HARD_BREAK;
        return;
      }
      if (/ {2,}$/.test(text)) {
        out += text.replace(/ +$/, '') + HARD_BREAK;
        return;
      }
    }
    // A plain line: trailing spaces are meaningless once the
    // join supplies the space, so strip them — otherwise a
    // one-space line end renders with a doubled space.
    out += text.replace(/ +$/, '') + (last ? '' : ' ');
  });
  return out;
}

/**
 * Render a GFM pipe table (spec §3.2, issue #338): `lines` is the
 * header, separator, and body rows. Cells are inline Markdown;
 * a row with fewer cells than the header is padded with empty
 * cells, extra cells are dropped. The wrapper is the horizontal
 * scroll surface (§7.4); the `<caption>` — the screen title —
 * is present only for a standalone table panel, never for a
 * table inside a list item.
 */
export function renderTable(lines: string[], caption?: string): string {
  const header = splitTableRow(lines[0] ?? '');
  const aligns = parseTableSeparator(lines[1] ?? '') ?? [];
  const alignAttr = (i: number): string => {
    const align = aligns[i] ?? 'left';
    return align === 'left' ? '' : ` style="text-align: ${align}"`;
  };
  const head = header.map((cell, i) => `<th scope="col"${alignAttr(i)}>${renderInline(cell)}</th>`).join('');
  const body = lines
    .slice(2)
    .map((line) => {
      const cells = splitTableRow(line);
      const tds = header
        .map((_, i) => `<td${alignAttr(i)}>${renderInline(cells[i] ?? '')}</td>`)
        .join('');
      return `<tr>${tds}</tr>`;
    })
    .join('');
  const cap = caption === undefined ? '' : `<caption>${escapeHtml(caption)}</caption>`;
  return `<div class="wd-table"><table>${cap}<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

/**
 * Render one list item's own lines (spec §3.2, issue #338): text
 * lines join as before, and a table run inside the item renders
 * as a table in the same panel — the parser MUST NOT split it
 * into an extra panel. Table lines are trimmed: their indent is
 * structural (under the marker), not content.
 */
function renderItemContent(lines: string[]): string {
  let out = '';
  let textRun: string[] = [];
  const flushText = (): void => {
    if (textRun.length === 0) return;
    out += renderInline(joinInlineLines(textRun).trim());
    textRun = [];
  };
  let i = 0;
  while (i < lines.length) {
    if (isTableStart(lines, i)) {
      flushText();
      const run: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
        run.push((lines[i] ?? '').trim());
        i++;
      }
      out += renderTable(run);
    } else {
      textRun.push(lines[i] ?? '');
      i++;
    }
  }
  flushText();
  return out;
}

/**
 * A list marker's family: the bullet character, or the ordered
 * delimiter (`1.` vs `1)`). A marker change starts a new list
 * (spec §2.5, Q10) — `-` then `*` is two blocks, never one.
 */
function markerFamily(text: string): string | undefined {
  const m = /^(?:([-+*])|(\d+)([.)]))\s+/.exec(text);
  if (m === null) return undefined;
  return m[1] !== undefined ? m[1] : `ordered${m[3] ?? '.'}`;
}

function renderList(lines: Line[], start: number, baseIndent: number): { html: string; next: number } {
  const first = lines[start];
  const family = first === undefined ? undefined : markerFamily(first.text);
  const ordered = family !== undefined && family.startsWith('ordered');
  const startNumber = ordered ? Number(/^(\d+)/.exec(first?.text ?? '')?.[1] ?? '1') : 1;
  let html = ordered ? `<ol${startNumber !== 1 ? ` start="${startNumber}"` : ''}>` : '<ul>';
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (line === undefined || line.text.trim() === '') break;
    if (line.indent < baseIndent) break;
    const marker = LIST_MARKER.exec(line.text);
    if (line.indent === baseIndent && marker && markerFamily(line.text) === family) {
      // One top-level item: its text plus any deeper / continuation lines.
      const itemLines: string[] = [line.text.slice(marker[0].length)];
      let j = i + 1;
      while (j < lines.length) {
        const next = lines[j];
        if (next === undefined || next.text.trim() === '') break;
        if (next.indent > baseIndent) {
          itemLines.push(' '.repeat(next.indent - baseIndent) + next.text);
          j++;
        } else if (next.indent === baseIndent && !LIST_MARKER.test(next.text)) {
          // Continuation paragraph of the same item (indented to the marker).
          itemLines.push(next.text);
          j++;
        } else {
          break;
        }
      }
      // Split the item's lines into its own text and a nested list, if any.
      const nestedAt = itemLines.findIndex((l) => LIST_MARKER.test(l.trimStart()));
      const ownLines = nestedAt === -1 ? itemLines : itemLines.slice(0, nestedAt);
      html += `<li>${renderItemContent(ownLines)}`;
      if (nestedAt !== -1) {
        const nestedLines = itemLines.slice(nestedAt).map((l) => {
          const trimmed = l.replace(/^\s+/, '');
          return { indent: l.length - trimmed.length, text: trimmed };
        });
        // Successive nested lists (a marker change inside the
        // item) each render; nested kinds keep the parent's
        // panel/plain kind at parse time (§2.5), rendering is
        // ordinary Markdown either way.
        let at = 0;
        while (at < nestedLines.length) {
          const nested = renderList(nestedLines, at, nestedLines[at]?.indent ?? 0);
          if (nested.next === at) break;
          html += nested.html;
          at = nested.next;
        }
      }
      html += '</li>';
      i = j;
    } else {
      break;
    }
  }
  html += ordered ? '</ol>' : '</ul>';
  return { html, next: i };
}

/** Block Markdown → HTML. Handles headings, lists (nested), blockquotes, fenced code, images, paragraphs, tables. */
export function renderBlocks(markdown: string, tableCaption?: string): string {
  const blocks = scanBlocks(markdown.split('\n'));
  const out: string[] = [];
  let i = 0;
  while (i < blocks.length) {
    const block = blocks[i];
    if (block === undefined) break;
    if (block.type === 'blank') {
      i++;
      continue;
    }
    if (block.type === 'fence' && block.strictOpen) {
      // Strict fence only (M3): a non-strict ``` line is not a
      // fence here — it falls through to the paragraph below.
      const lang = block.lang ?? '';
      const code: string[] = [];
      i++;
      while (i < blocks.length) {
        const next = blocks[i];
        if (next === undefined) break;
        if (next.type === 'fence' && next.close) {
          i++;
          break;
        }
        for (const line of next.lines) code.push(stripIndent(line));
        i++;
      }
      out.push(
        `<pre><code${lang ? ` class="language-${escapeHtml(lang)}"` : ''}>${escapeHtml(code.join('\n'))}</code></pre>`,
      );
      continue;
    }
    if (block.type === 'heading') {
      // Panel content MUST NOT contain an <h1> (issue #90): the
      // screen title is the only <h1> (§2.3). A `#` heading inside a
      // panel renders as <h2>; deeper levels are unchanged, so the
      // outline stays sequential (h1 title, then h2 panel heading).
      const level = Math.max(2, block.level ?? 1);
      const text = stripIndent(block.lines[0] ?? '').replace(/^#{1,6}\s+/, '');
      out.push(`<h${level}>${renderInline(text)}</h${level}>`);
      i++;
      continue;
    }
    if (block.type === 'quote') {
      // Consecutive quote blocks are one quote; the scanner
      // split the run only where its indent changes.
      const quoteLines: string[] = [...block.lines];
      i++;
      while (i < blocks.length && blocks[i]?.type === 'quote') {
        quoteLines.push(...(blocks[i]?.lines ?? []));
        i++;
      }
      const stripped = quoteLines.map((l) => stripIndent(l).replace(/^>\s?/, ''));
      out.push(`<blockquote>${renderBlocks(stripped.join('\n'))}</blockquote>`);
      continue;
    }
    if (block.type === 'list-marker') {
      const baseIndent = block.indent ?? 0;
      // The list run: blocks from here while their first line
      // sits at or below the base indent. A blank or a shallower
      // line ends it; renderList consumes the whole run, so the
      // walk advances past the span.
      let j = i;
      const span: ScannedBlock[] = [];
      while (j < blocks.length) {
        const next = blocks[j];
        if (next === undefined || next.type === 'blank') break;
        if (indentWidth(next.lines[0] ?? '') < baseIndent) break;
        span.push(next);
        j++;
      }
      const listLines = toLines(span.flatMap((b) => b.lines).join('\n'));
      let at = 0;
      while (at < listLines.length) {
        const rendered = renderList(listLines, at, listLines[at]?.indent ?? baseIndent);
        if (rendered.next === at) break;
        out.push(rendered.html);
        at = rendered.next;
      }
      i = j;
      continue;
    }
    if (block.type === 'thematic-break') {
      // A horizontal rule (spec §2.2): `---` is Markdown's rule
      // again, never a screen boundary.
      out.push('<hr>');
      i++;
      continue;
    }
    if (block.type === 'table') {
      // A table block is one table: header, separator, body rows.
      // The caption is the screen title, supplied by the parser
      // for a standalone table panel only (§3.2, issue #338).
      out.push(renderTable(block.lines, tableCaption));
      i++;
      continue;
    }
    if (block.type === 'image') {
      out.push(`<p>${renderInline((block.lines[0] ?? '').trim())}</p>`);
      i++;
      continue;
    }
    // Paragraph: consecutive lines that start no other block. A
    // comment, an image, a thematic break, or a non-strict fence
    // line inside it is absorbed; a strict fence, heading, quote,
    // list marker, or blank ends it.
    const para: string[] = [];
    while (i < blocks.length) {
      const next = blocks[i];
      if (next === undefined) break;
      if (
        next.type === 'text' ||
        next.type === 'comment' ||
        next.type === 'image' ||
        // Structural symbols inside panel content are literal
        // text (§2.4–§2.5): the parser claims them only at
        // screen level, so a renderer meeting one here — in a
        // bullet, a quote, a merged list — renders it as written.
        next.type === 'section-rule' ||
        next.type === 'screen-separator' ||
        next.type === 'panel-separator' ||
        next.type === 'layout-fence' ||
        next.type === 'column-separator' ||
        (next.type === 'fence' && !next.strictOpen)
      ) {
        for (const line of next.lines) para.push(stripIndent(line));
        i++;
        continue;
      }
      break;
    }
    out.push(`<p>${renderInline(joinInlineLines(para))}</p>`);
  }
  return out.join('\n');
}
