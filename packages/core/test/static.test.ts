import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDeck } from '../src/parser.js';
import { compileDeck } from '../src/compile.js';
import { renderStatic } from '../src/static.js';

/**
 * The static (no-JS) render (spec §7.5 rung 5, issue #246):
 * a pure function over the parsed model — a linear document,
 * screens as sections, panels as cards, all visible.
 */
const SAMPLE_DECK = readFileSync(new URL('../../../examples/walkdown-itself.md', import.meta.url), 'utf8');

function count(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

describe('renderStatic', () => {
  it('renders the demo deck as 31 screens and 105 panels, all visible', () => {
    // Compiled: the Variables section resolves from its
    // frontmatter defaults (issue #411), as in the demo.
    const html = renderStatic(compileDeck(SAMPLE_DECK).deck);
    expect(count(html, 'class="wd-static-screen"')).toBe(31);
    expect(count(html, '<article class="wd-static-panel')).toBe(105);
    expect(html).toContain('Hello, reader');
    expect(html).not.toContain('{{{highlight}}}');
    // No stepping without JS: nothing is hidden, nothing is
    // aria-hidden — every panel renders, on every screen.
    expect(html).not.toContain('hidden');
    expect(html).not.toContain('aria-hidden');
  });

  it('puts the deck title in the only h1 and each screen title in an h2', () => {
    const html = renderStatic(compileDeck(SAMPLE_DECK).deck);
    expect(html).toContain('<h1 class="wd-static-deck-title">Walkdown</h1>');
    expect(count(html, '<h1')).toBe(1);
    expect(html).toContain('<h2 class="wd-static-screen-title">Walkdown</h2>');
    expect(html).toContain('<h2 class="wd-static-screen-title">Terracotta</h2>');
    expect(html).toContain('<p class="wd-static-section-title">Themes</p>');
  });

  it('numbers screens flat across Sections (data-screen 0–30)', () => {
    const html = renderStatic(compileDeck(SAMPLE_DECK).deck);
    expect(html).toContain('data-screen="0"');
    expect(html).toContain('data-screen="30"');
    expect(html).not.toContain('data-screen="31"');
  });

  it('labels named Sections and leaves the unnamed one bare', () => {
    const html = renderStatic(
      parseDeck(
        '<!-- section: Part one -->\n\n# A\n\n* One\n\n***\n\n# B\n\n* Two\n',
      ),
    );
    expect(html).toContain('<p class="wd-static-section-title">Part one</p>');
    // The second screen is still in Part one (one Section);
    // a deck with no section marker has no label at all.
    const bare = renderStatic(parseDeck('# A\n\n* One\n'));
    expect(bare).not.toContain('wd-static-section-title');
  });

  it('never renders speaker notes (issue #162, §4.4)', () => {
    // The hero screen's notes are the only notes in the demo
    // deck — they must not appear anywhere in the document.
    const html = renderStatic(compileDeck(SAMPLE_DECK).deck);
    expect(html).not.toContain('Welcome the room');
    expect(html).not.toContain('this screen is its first line');
  });

  it('never paints a screen background (presentation, not content)', () => {
    // The hero's background image is the cover's decoration;
    // the linear document carries the title and the panel, not
    // the image behind them.
    const html = renderStatic(compileDeck(SAMPLE_DECK).deck);
    expect(html).not.toContain('title-bg.svg');
  });

  it('renders a javascript: link as plain text, never a live link (§3.2, issue #83)', () => {
    const html = renderStatic(
      parseDeck('# A\n\n* Click [here](javascript:alert(1)) and [there](https://example.com)\n'),
    );
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<a href="javascript:');
    expect(html).toContain('<a href="https://example.com">there</a>');
  });

  it('renders video markers as the same player markup as the walking deck (issue #163)', () => {
    const html = renderStatic(
      parseDeck(
        '# A\n\n<!-- video: https://www.youtube.com/watch?v=jNQXAC9IVRw -->\n\n***\n\n# B\n\n<!-- video: ./videos/walkdown-sample.mp4 -->\n',
      ),
    );
    expect(html).toContain('<iframe src="https://www.youtube-nocookie.com/embed/jNQXAC9IVRw"');
    expect(html).toContain('<video controls preload="metadata" loading="lazy" playsinline');
    expect(html).toContain('src="./videos/walkdown-sample.mp4"');
  });

  it('ignores reveal markers: a stepped screen renders every panel', () => {
    const html = renderStatic(
      parseDeck('<!-- reveal: step -->\n\n# A\n\n* One\n\n* Two\n\n* Three\n'),
    );
    expect(count(html, '<article class="wd-static-panel')).toBe(3);
    expect(html).not.toContain('hidden');
  });

  it('escapes titles (a title is author text, not markup)', () => {
    const html = renderStatic(parseDeck('---\ntitle: A <b>bold</b> claim\n---\n\n# A\n\n* One\n'));
    expect(html).toContain('<h1 class="wd-static-deck-title">A &lt;b&gt;bold&lt;/b&gt; claim</h1>');
    expect(html).not.toContain('<b>bold</b>');
  });

  it('omits the h1 when the deck has no title', () => {
    // No frontmatter title and no heading anywhere: the parser
    // has no title to give the deck (a lone `#` heading would
    // become the deck title — frontmatter title wins over the
    // first heading, and the first heading is the fallback).
    const html = renderStatic(parseDeck('* One\n'));
    expect(html).not.toContain('<h1');
  });

  it('keeps a panel kind class and the author classes on each card', () => {
    const html = renderStatic(
      parseDeck('<!-- reveal: all; panel-class: wide -->\n\n# A\n\n* One\n'),
    );
    expect(html).toContain('<article class="wd-static-panel wd-static-panel--text wide"');
  });
});

describe('renderStatic direct image (issue #361)', () => {
  it('a screen-level image carries the direct class and caption', () => {
    const html = renderStatic(parseDeck('# T\n\n![Alt](pic.png "Cap")\n\n* ![B](b.png)\n'));
    expect(html).toContain('wd-static-panel--direct');
    expect(html).toContain('<figure class="wd-direct-image">');
    expect(html).toContain('<figcaption>Cap</figcaption>');
    // The bullet image panel is not direct.
    expect(html.split('wd-static-panel--direct')).toHaveLength(2);
  });
});

describe('renderStatic layout regions (§2.9, §7.5, issue #381)', () => {
  const REGION_DECK = [
    '**** Part',
    '',
    '# Offer',
    '',
    '* Before',
    '',
    ':::: 2:1',
    '* Left one',
    '',
    '**',
    '',
    '- plain left',
    '',
    ':::',
    '<!-- reveal: all -->',
    '',
    '* Right one',
    '',
    '**',
    '',
    '---',
    '',
    '::::',
    '',
    '* After',
    '',
  ].join('\n');

  it('wraps regions and columns at authored shares, full-width panels interleaved', () => {
    const html = renderStatic(parseDeck(REGION_DECK));
    expect(html).toContain('<p class="wd-static-section-title">Part</p>');
    expect(html).toContain(
      '<div class="wd-static-layout-region" data-region="0" style="--wd-static-region-cols: minmax(0, 2fr) minmax(0, 1fr)">',
    );
    expect(count(html, 'class="wd-static-layout-column"')).toBe(2);
    expect(html).toContain('data-column="0"');
    expect(html).toContain('data-column="1"');
    // Reading order is document order: before, left column
    // rows, right column rows, after — nothing dropped,
    // panel indices flat and sequential.
    const order = ['Before', 'Left one', 'plain left', 'Right one', 'After'].map((t) =>
      html.indexOf(t),
    );
    expect(order.every((pos) => pos >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect([...html.matchAll(/data-panel="(\d+)"/g)].map((m) => m[1])).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);
    // Plain list and HR keep their static classes inside a column.
    expect(html).toContain('wd-static-panel--plain');
    expect(html).toContain('wd-static-panel--hr');
    expect(html).toContain('<hr');
    // Reveal-all column: every panel still renders, none hidden.
    expect(html).not.toContain('hidden');
  });

  it('equal shares when no ratio, and multiple regions keep their own tracks', () => {
    const html = renderStatic(
      parseDeck('# A\n\n::::\n* L\n\n:::\n* R\n\n::::\n\n* Mid\n\n:::: 1:3\n* L2\n\n:::\n* R2\n\n::::\n'),
    );
    expect(html).toContain('--wd-static-region-cols: minmax(0, 1fr) minmax(0, 1fr)');
    expect(html).toContain('--wd-static-region-cols: minmax(0, 1fr) minmax(0, 3fr)');
    expect(html).toContain('data-region="1"');
    const order = ['>L<', '>R<', 'Mid', 'L2', 'R2'].map((t) => html.indexOf(t));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('the demo showcase region wraps once, other screens flat', () => {
    const html = renderStatic(compileDeck(SAMPLE_DECK).deck);
    expect(count(html, 'wd-static-layout-region')).toBe(1);
    expect(count(html, '<article class="wd-static-panel')).toBe(105);
  });
});
