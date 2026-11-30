import { describe, expect, it } from 'vitest';
import { isSafeLinkUrl, plainText, renderBlocks, renderInline } from '../src/markdown.js';

/**
 * Link URL allowlisting lives here (issue #83): `renderInline` turns
 * a dangerous-scheme link into plain text, and the allowlist itself
 * is pinned through `isSafeLinkUrl`. Behaviour tests go through
 * `renderInline` (the acceptance criteria); the table test pins the
 * allowlist boundary directly, including the cases the regex alone
 * cannot see (mixed case, leading C0 controls).
 *
 * The two limits the F12 tests pinned are both fixed now:
 * - Balanced parens in the URL (issue #106): the destination is
 *   scanned with paren-depth counting, so
 *   `[a](https://example.com/a_(b))` is one link to the full URL,
 *   and a dead `javascript:` link with parens consumes the full
 *   URL too, leaving no stray `)`.
 * - The optional `"title"` group (issue #107): the scanner now
 *   accepts a double-quoted title after the destination and
 *   `renderInline` renders it as a `title` attribute. A titled
 *   dangerous link is still plain text, via the allowlist.
 */
describe('renderInline — link scheme allowlist (issue #83)', () => {
  it.each([
    ['javascript:alert', 'click me'],
    ['JAVASCRIPT:alert', 'click me'],
    ['JaVaScRiPt:alert', 'click me'],
    ['data:text/html,hi', 'x'],
    ['vbscript:msgbox', 'x'],
    ['\u0001javascript:alert', 'x'],
    ['tel:+1234567890', 'call us'],
    ['foo:bar', 'x'],
  ])('a %s link renders as plain text, never as a live link', (url, text) => {
    const html = renderInline(`[${text}](${url})`);
    expect(html).toBe(text);
    expect(html).not.toContain('<a');
    expect(html).not.toContain('href');
  });

  it('the issue’s own example is dead: no link, only the text — the full URL is consumed, no stray paren', () => {
    expect(renderInline('[click me](javascript:alert(1))')).toBe('click me');
  });

  it('a safe link with parens is one live link to the full URL, no stray paren (issue #106)', () => {
    expect(renderInline('[pc](https://example.com/a_(b))')).toBe(
      '<a href="https://example.com/a_(b)">pc</a>',
    );
  });

  it('the link text is still escaped when the link is dropped', () => {
    expect(renderInline('[click <me> & you](javascript:alert)')).toBe(
      'click &lt;me&gt; &amp; you',
    );
  });

  it('a titled link renders a live link with the title attribute (issue #107)', () => {
    expect(renderInline('[x](https://example.com "Title")')).toBe(
      '<a href="https://example.com" title="Title">x</a>',
    );
  });

  it('a dangerous titled link still renders as plain text, never as a live link (issue #107)', () => {
    expect(renderInline('[x](javascript:alert "title")')).toBe('x');
    expect(renderInline('[x](javascript:alert "title")')).not.toContain('javascript:');
    expect(renderInline('[x](javascript:alert "title")')).not.toContain('<a');
  });

  it.each([
    ['https://example.com', '<a href="https://example.com">x</a>'],
    ['http://example.com', '<a href="http://example.com">x</a>'],
    ['HTTPS://EXAMPLE.COM', '<a href="HTTPS://EXAMPLE.COM">x</a>'],
    ['mailto:a@example.com', '<a href="mailto:a@example.com">x</a>'],
    ['MAILTO:a@example.com', '<a href="MAILTO:a@example.com">x</a>'],
    ['guide.md', '<a href="guide.md">x</a>'],
    ['./guide.md', '<a href="./guide.md">x</a>'],
    ['/abs/path', '<a href="/abs/path">x</a>'],
    ['#section', '<a href="#section">x</a>'],
    ['?q=1', '<a href="?q=1">x</a>'],
    ['//example.com/x', '<a href="//example.com/x">x</a>'],
  ])('a %s link still becomes a live link', (url, expected) => {
    expect(renderInline(`[x](${url})`)).toBe(expected);
  });

  it('a link inside a paragraph renders the same way', () => {
    expect(renderInline('see [the docs](https://example.com) for more')).toBe(
      'see <a href="https://example.com">the docs</a> for more',
    );
    expect(renderInline('see [the docs](javascript:alert) for more')).toBe(
      'see the docs for more',
    );
  });
});

/**
 * Balanced parens in link URLs (issue #106): the destination runs to
 * the `)` that closes the outermost pair, so a URL may contain
 * balanced parentheses. The #83 allowlist still applies to the full
 * URL — a dead link consumes the whole destination too.
 */
describe('renderInline — balanced parens in link URLs (issue #106)', () => {
  it('a URL with one balanced pair is a single live link to the full URL', () => {
    expect(renderInline('[a](https://example.com/a_(b))')).toBe(
      '<a href="https://example.com/a_(b)">a</a>',
    );
  });

  it('nested balanced parens are consumed in full', () => {
    expect(renderInline('[a](https://example.com/a_(b_(c))d)')).toBe(
      '<a href="https://example.com/a_(b_(c))d">a</a>',
    );
  });

  it('several balanced groups in one URL are consumed in full', () => {
    expect(renderInline('[a](https://example.com/(x)_(y))')).toBe(
      '<a href="https://example.com/(x)_(y)">a</a>',
    );
  });

  it('the first close paren at depth 0 ends the link; the rest stays literal', () => {
    expect(renderInline('[a](https://example.com/a)b)')).toBe(
      '<a href="https://example.com/a">a</a>b)',
    );
  });

  it('an unmatched open paren means no link — the text stays literal', () => {
    expect(renderInline('[a](https://example.com/a_(b)')).toBe(
      '[a](https://example.com/a_(b)',
    );
  });

  it('an empty destination is not a link', () => {
    expect(renderInline('[x]()')).toBe('[x]()');
  });

  it('a dangerous scheme with nested parens still renders as plain text, fully consumed', () => {
    expect(renderInline('[x](javascript:foo(bar(1)))')).toBe('x');
    expect(renderInline('[x](javascript:foo(bar(1)))')).not.toContain('javascript:');
  });

  it('a paren link inside a paragraph renders the same way', () => {
    expect(renderInline('see [the page](https://example.com/a_(b)) for more')).toBe(
      'see <a href="https://example.com/a_(b)">the page</a> for more',
    );
  });

  it('a Wikipedia-style URL with underscores and parens is not mangled by the emphasis passes', () => {
    expect(renderInline('[PC](https://en.wikipedia.org/wiki/PC_(personal_computer))')).toBe(
      '<a href="https://en.wikipedia.org/wiki/PC_(personal_computer)">PC</a>',
    );
  });

  it('emphasis inside the link text still applies — only the URL is protected', () => {
    expect(renderInline('[a *b* c](https://example.com)')).toBe(
      '<a href="https://example.com">a <em>b</em> c</a>',
    );
  });

  it('plainText strips a paren link to its text with no phantom paren', () => {
    expect(plainText('[a](https://example.com/a_(b))')).toBe('a');
    expect(plainText('see [a](https://example.com/a_(b)) here')).toBe('see a here');
  });
});

/**
 * Titled links (issue #107): the destination scanner accepts an
 * optional double-quoted title after the destination, and
 * `renderInline` renders it as a `title` attribute. The #83
 * allowlist still applies to the full URL — a titled dangerous
 * link is plain text, title dropped with the URL. A malformed title
 * means no link at all (§3.3): the text stays literal.
 */
describe('renderInline — titled links (issue #107)', () => {
  it('a titled link renders a live link with the title attribute', () => {
    expect(renderInline('[x](https://example.com "Title")')).toBe(
      '<a href="https://example.com" title="Title">x</a>',
    );
  });

  it('an untitled link is unchanged', () => {
    expect(renderInline('[x](https://example.com)')).toBe(
      '<a href="https://example.com">x</a>',
    );
  });

  it('a titled link to a paren URL works — the #106 invariant holds with a title', () => {
    expect(renderInline('[x](https://example.com/a_(b) "Title")')).toBe(
      '<a href="https://example.com/a_(b)" title="Title">x</a>',
    );
    expect(renderInline('[x](https://example.com/a_(b_(c))d "Title")')).toBe(
      '<a href="https://example.com/a_(b_(c))d" title="Title">x</a>',
    );
  });

  it('a malformed title — unclosed quote — means no link; the text stays literal', () => {
    expect(renderInline('[x](https://example.com "title)')).toBe(
      '[x](https://example.com &quot;title)',
    );
  });

  it('a space before the closer with no title means no link', () => {
    expect(renderInline('[x](https://example.com )')).toBe('[x](https://example.com )');
  });

  it('a title with no destination is not a link', () => {
    expect(renderInline('[x]( "title")')).toBe('[x]( &quot;title&quot;)');
  });

  it('the title is HTML-escaped, and emphasis inside it does not apply', () => {
    expect(renderInline('[x](https://example.com "a <b> & c")')).toBe(
      '<a href="https://example.com" title="a &lt;b&gt; &amp; c">x</a>',
    );
    expect(renderInline('[x](https://example.com "a *b* c")')).toBe(
      '<a href="https://example.com" title="a *b* c">x</a>',
    );
  });

  it('an empty title renders as an empty title attribute', () => {
    expect(renderInline('[x](https://example.com "")')).toBe(
      '<a href="https://example.com" title="">x</a>',
    );
  });

  it('a titled link inside a paragraph renders the same way', () => {
    expect(renderInline('see [the docs](https://example.com "Docs") for more')).toBe(
      'see <a href="https://example.com" title="Docs">the docs</a> for more',
    );
  });

  it('plainText strips a titled link to its text', () => {
    expect(plainText('[x](https://example.com "title")')).toBe('x');
    expect(plainText('see [x](https://example.com "title") here')).toBe('see x here');
  });
});

describe('isSafeLinkUrl — the allowlist', () => {
  it.each([
    ['http://example.com', true],
    ['https://example.com', true],
    ['HTTPS://example.com', true],
    ['mailto:a@example.com', true],
    ['guide.md', true],
    ['./guide.md', true],
    ['/abs/path', true],
    ['#section', true],
    ['?q=1', true],
    ['//example.com/x', true],
    ['javascript:alert(1)', false],
    ['JAVASCRIPT:alert(1)', false],
    ['JaVaScRiPt:alert(1)', false],
    ['data:text/html,hi', false],
    ['vbscript:msgbox(1)', false],
    ['tel:+123', false],
    ['foo:bar', false],
    ['\u0001javascript:alert(1)', false],
    ['\u0000\u0020javascript:alert(1)', false],
  ])('%s → %s', (url, expected) => {
    expect(isSafeLinkUrl(url)).toBe(expected);
  });
});

/**
 * Panel headings cap at <h2> (issue #90): `renderBlocks` renders
 * panel content, and the screen title is the only <h1> (§2.3) — so
 * a `#` heading inside a panel demotes to <h2>. Deeper levels are
 * unchanged, so the outline stays sequential (h1 title, then h2).
 * The demotion also applies inside blockquotes, which render
 * through the same `renderBlocks` recursion.
 */
describe('renderBlocks — panel headings cap at h2 (issue #90)', () => {
  it.each([
    ['# Heading', '<h2>Heading</h2>'],
    ['## Heading', '<h2>Heading</h2>'],
    ['### Heading', '<h3>Heading</h3>'],
    ['#### Heading', '<h4>Heading</h4>'],
    ['###### Heading', '<h6>Heading</h6>'],
  ])('%s → %s', (markdown, expected) => {
    expect(renderBlocks(markdown)).toBe(expected);
  });

  it('never emits an <h1>, even with several # headings', () => {
    const html = renderBlocks('# One\n\n# Two\n\n## Three\n\nText.');
    expect(html).not.toContain('<h1');
    expect(html).toContain('<h2>One</h2>');
    expect(html).toContain('<h2>Two</h2>');
    expect(html).toContain('<h2>Three</h2>');
    expect(html).toContain('<p>Text.</p>');
  });

  it('keeps inline formatting inside a demoted heading', () => {
    expect(renderBlocks('# Hello *world*')).toBe('<h2>Hello <em>world</em></h2>');
  });

  it('demotes a # heading inside a blockquote too', () => {
    expect(renderBlocks('> # Quoted')).toBe('<blockquote><h2>Quoted</h2></blockquote>');
  });
});
