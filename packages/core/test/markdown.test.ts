import { describe, expect, it } from 'vitest';
import { countHardBreaks, HARD_BREAK_HTML, isSafeLinkUrl, plainText, renderBlocks, renderInline, renderTable } from '../src/markdown.js';

/**
 * Link URL allowlisting lives here (issue #83): `renderInline` turns
 * a dangerous-scheme link into plain text, and the allowlist itself
 * is pinned through `isSafeLinkUrl`. Behaviour tests go through
 * `renderInline` (the acceptance criteria); the table test pins the
 * allowlist boundary directly, including the cases the regex alone
 * cannot see (mixed case, leading C0 controls).
 *
 * The three parser limits the F12 tests pinned are all fixed now:
 * - Balanced parens in the URL (issue #106): the destination is
 *   scanned with paren-depth counting, so
 *   `[a](https://example.com/a_(b))` is one link to the full URL,
 *   and a dead `javascript:` link with parens consumes the full
 *   URL too, leaving no stray `)`.
 * - The optional `"title"` group for links (issue #107): the
 *   scanner now accepts a double-quoted title after the
 *   destination and `renderInline` renders it as a `title`
 *   attribute. A titled dangerous link is still plain text,
 *   via the allowlist.
 * - The optional `"title"` group for images (issue #124): a
 *   titled image renders as an `<img>` with a `title`
 *   attribute, via the `scanImage`/`mapImages` scanner, with
 *   the title tokenised before the emphasis passes. The image
 *   `src` is scanned with balanced parens (issue #126), so a
 *   paren URL renders in full, and the src is tokenised before
 *   the emphasis passes (issue #128), so an underscore pair in
 *   it is not mangled.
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

/**
 * Titled images (issue #124): the `"title"` group in the image
 * regex was dead for the same reason as the link one (#107) — `"`
 * is escaped to `&quot;` before the regex runs. Fixed here with
 * the `scanImage`/`mapImages` scanner: a titled image renders as
 * an `<img>` with a `title` attribute. Only double-quoted titles;
 * a malformed title means no image at all (§3.3). The title is
 * tokenised before the emphasis passes, so `*…*` inside it is
 * not emphasis-processed. The image `src` is not tokenised — a
 * src with an underscore pair is mangled by emphasis exactly as
 * before (a separate follow-up, NOT this issue). Balanced parens
 * in the src were a separate follow-up then (fixed by #126, which
 * also updated the paren-URL test below); `plainText` already
 * strips a titled image to its alt text, which is pinned, not
 * changed.
 */
describe('renderInline — titled images (issue #124)', () => {
  it('a titled image renders a live img with the title attribute', () => {
    expect(renderInline('![alt](https://example.com/img.png "Title")')).toBe(
      '<img alt="alt" src="https://example.com/img.png" title="Title">',
    );
  });

  it('a titled image inside a paragraph renders the same way', () => {
    expect(renderInline('see ![alt](pic.png "Title") here')).toBe(
      'see <img alt="alt" src="pic.png" title="Title"> here',
    );
  });

  it('an empty title renders as title=""', () => {
    expect(renderInline('![alt](pic.png "")')).toBe('<img alt="alt" src="pic.png" title="">');
  });

  it('an untitled image is unchanged, including an empty alt', () => {
    expect(renderInline('![alt](pic.png)')).toBe('<img alt="alt" src="pic.png">');
    expect(renderInline('![](pic.png)')).toBe('<img alt="" src="pic.png">');
  });

  it('a titled image alone on a line renders as an image block with its title', () => {
    expect(renderBlocks('![Alt](pic.png "Title")')).toBe(
      '<p><img alt="Alt" src="pic.png" title="Title"></p>',
    );
  });

  it('an unclosed quote means no image — the text stays literal', () => {
    expect(renderInline('![alt](pic.png "unclosed)')).toBe('![alt](pic.png &quot;unclosed)');
  });

  it('a space before the closer with no title means no image', () => {
    expect(renderInline('![alt](pic.png )')).toBe('![alt](pic.png )');
  });

  it('no destination means no image, even with a title', () => {
    expect(renderInline('![alt]( "Title")')).toBe('![alt]( &quot;Title&quot;)');
  });

  it('anything between the title and the closer means no image', () => {
    // A space after the title is not an image (#124's rule) — but
    // the text is still a valid titled LINK (#107 allows whitespace
    // after the title), so the `!` is left and a link is rendered.
    // No `<img>` is produced either way.
    expect(renderInline('![alt](pic.png "Title" )')).toBe(
      '!<a href="pic.png" title="Title">alt</a>',
    );
    expect(renderInline('![alt](pic.png "Title" extra)')).toBe(
      '![alt](pic.png &quot;Title&quot; extra)',
    );
  });

  it('only double-quoted titles match — a single-quoted title stays literal', () => {
    expect(renderInline("![alt](pic.png 'Title')")).toBe("![alt](pic.png 'Title')");
  });

  it('the title is escaped in the attribute', () => {
    expect(renderInline('![alt](pic.png "a <b> & c")')).toBe(
      '<img alt="alt" src="pic.png" title="a &lt;b&gt; &amp; c">',
    );
  });

  it('emphasis inside the title is not processed — only the title is protected', () => {
    expect(renderInline('![alt](pic.png "a *b* c")')).toBe(
      '<img alt="alt" src="pic.png" title="a *b* c">',
    );
    expect(renderInline('![alt](pic.png "a _b_ c")')).toBe(
      '<img alt="alt" src="pic.png" title="a _b_ c">',
    );
  });

  it('plainText strips a titled image to its alt text', () => {
    expect(plainText('![alt](pic.png "Title")')).toBe('alt');
    expect(plainText('see ![alt](pic.png "Title") here')).toBe('see alt here');
  });

  it('a paren URL in the src renders in full — the #126 follow-up', () => {
    expect(renderInline('![alt](a_(b).png)')).toBe('<img alt="alt" src="a_(b).png">');
  });

  it('a titled link and a titled image in one document both keep their titles (#107 + #124)', () => {
    expect(
      renderInline('[x](https://example.com "Link") and ![alt](pic.png "Pic")'),
    ).toBe(
      '<a href="https://example.com" title="Link">x</a> and <img alt="alt" src="pic.png" title="Pic">',
    );
  });
});

/**
 * Balanced parens in image srcs (issue #126): the source runs to
 * the `)` that closes the outermost pair, so a URL may contain
 * balanced parentheses — the same rule links got in #106. The
 * title parsing (#124) composes with it: the title comes after
 * the full balanced source, not after the first `)`. The #83
 * allowlist still does not apply to images (per F12), and the
 * src is tokenised before the emphasis passes (issue #128).
 */
describe('renderInline — balanced parens in image srcs (issue #126)', () => {
  it('a URL with one balanced pair is a single live img with the full src', () => {
    expect(renderInline('![alt](https://example.com/a_(b).png)')).toBe(
      '<img alt="alt" src="https://example.com/a_(b).png">',
    );
  });

  it('nested balanced parens are consumed in full', () => {
    // The src also carries an underscore pair, which the emphasis
    // pass would mangle if the src were not tokenised (issue #128).
    expect(renderInline('![alt](https://example.com/a_(b_c(d))e.png)')).toBe(
      '<img alt="alt" src="https://example.com/a_(b_c(d))e.png">',
    );
  });

  it('several balanced groups in one src are consumed in full', () => {
    expect(renderInline('![alt](https://example.com/(x)_(y).png)')).toBe(
      '<img alt="alt" src="https://example.com/(x)_(y).png">',
    );
  });

  it('a titled paren image renders the full src AND the title attribute', () => {
    expect(renderInline('![alt](https://example.com/a_(b).png "Title")')).toBe(
      '<img alt="alt" src="https://example.com/a_(b).png" title="Title">',
    );
  });

  it('a titled paren image inside a paragraph renders the same way', () => {
    expect(renderInline('see ![alt](a_(b).png "Title") here')).toBe(
      'see <img alt="alt" src="a_(b).png" title="Title"> here',
    );
  });

  it('a paren image alone on a line renders as an image block with the full src', () => {
    expect(renderBlocks('![Alt](a_(b).png)')).toBe('<p><img alt="Alt" src="a_(b).png"></p>');
    expect(renderBlocks('![Alt](a_(b).png "Title")')).toBe(
      '<p><img alt="Alt" src="a_(b).png" title="Title"></p>',
    );
  });

  it('an unmatched `(` means no image — the text stays literal', () => {
    expect(renderInline('![alt](https://example.com/a_(b.png)')).toBe(
      '![alt](https://example.com/a_(b.png)',
    );
  });

  it('a space inside balanced parens means no image', () => {
    expect(renderInline('![alt](a_(b c).png)')).toBe('![alt](a_(b c).png)');
  });

  it('plainText strips a paren image to its alt text, with no phantom paren', () => {
    expect(plainText('![alt](a_(b).png)')).toBe('alt');
    expect(plainText('![alt](a_(b).png "Title")')).toBe('alt');
    expect(plainText('see ![alt](a_(b).png) here')).toBe('see alt here');
  });

  it('a titled dangerous link next to a paren image stays plain text (#83 still holds)', () => {
    expect(renderInline('[x](javascript:alert "title") and ![alt](a_(b).png)')).toBe(
      'x and <img alt="alt" src="a_(b).png">',
    );
  });
});

/**
 * Image srcs are tokenised (issue #128): the src is tokenised with
 * its own sentinel before the emphasis passes and restored after,
 * mirroring the link-URL (`\u0001`, issue #106) and image-title
 * (`\u0003`, issue #124) pattern. The sentinel is `\u0004` — not
 * `\u0001`/`\u0002`/`\u0003` — so the arrays can never collide.
 * The alt stays inline, so emphasis inside alt text still applies.
 */
describe('renderInline — image srcs are tokenised (issue #128)', () => {
  it('a src with an underscore pair renders intact, no <em> inside it', () => {
    expect(renderInline('![alt](https://example.com/a_b_c.png)')).toBe(
      '<img alt="alt" src="https://example.com/a_b_c.png">',
    );
  });

  it('paren + underscore compose: a paren src with an underscore pair renders in full', () => {
    expect(renderInline('![alt](https://example.com/a_(b_c).png)')).toBe(
      '<img alt="alt" src="https://example.com/a_(b_c).png">',
    );
  });

  it('a titled image with an underscore-pair src renders the full src AND the title', () => {
    expect(renderInline('![alt](https://example.com/a_b_c.png "Title")')).toBe(
      '<img alt="alt" src="https://example.com/a_b_c.png" title="Title">',
    );
  });

  it('a src with an asterisk pair renders intact too', () => {
    expect(renderInline('![alt](https://example.com/a*b*c.png)')).toBe(
      '<img alt="alt" src="https://example.com/a*b*c.png">',
    );
  });

  it('a src with a single underscore (no pair) is unchanged', () => {
    expect(renderInline('![alt](https://example.com/a_b.png)')).toBe(
      '<img alt="alt" src="https://example.com/a_b.png">',
    );
  });

  it('untitled and titled images without underscore pairs are unchanged (#124/#126)', () => {
    expect(renderInline('![alt](pic.png)')).toBe('<img alt="alt" src="pic.png">');
    expect(renderInline('![alt](pic.png "Title")')).toBe(
      '<img alt="alt" src="pic.png" title="Title">',
    );
  });

  it('emphasis inside alt text still applies — the alt stays inline', () => {
    expect(renderInline('![a *b* c](pic.png)')).toBe(
      '<img alt="a <em>b</em> c" src="pic.png">',
    );
  });

  it('a link URL with an underscore pair next to an underscore-pair image src: both intact (#106)', () => {
    expect(
      renderInline(
        '[pc](https://example.com/PC_(personal_computer)) and ![alt](https://example.com/a_b_c.png)',
      ),
    ).toBe(
      '<a href="https://example.com/PC_(personal_computer)">pc</a> and <img alt="alt" src="https://example.com/a_b_c.png">',
    );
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

/**
 * An image inside a link (issue #155): the two scanners compose —
 * `mapImages` runs first and emits the `<img>`, then `mapLinks`
 * wraps it in the `<a>`. This is the linked thumbnail the demo
 * deck's video screen uses: raw HTML is not part of the format
 * (spec §2.7), so a video arrives as a link, and the thumbnail
 * is the link's content.
 */
describe('renderInline — an image inside a link (issue #155)', () => {
  it('wraps the image in the link: a linked thumbnail', () => {
    expect(
      renderInline(
        '[![Me at the zoo, the first video on YouTube](https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg)](https://www.youtube.com/watch?v=jNQXAC9IVRw)',
      ),
    ).toBe(
      '<a href="https://www.youtube.com/watch?v=jNQXAC9IVRw"><img alt="Me at the zoo, the first video on YouTube" src="https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg"></a>',
    );
  });

  it('a titled image inside a link keeps its title on the img', () => {
    expect(
      renderInline('[![alt](pic.png "Pic")](https://example.com)'),
    ).toBe('<a href="https://example.com"><img alt="alt" src="pic.png" title="Pic"></a>');
  });

  it('a dangerous link around an image drops the link and keeps the image', () => {
    // The #83 allowlist applies to the link: a javascript: href
    // renders as plain text, but the image inside is still an
    // image — the link text is the img tag, which the allowlist
    // does not strip.
    expect(renderInline('[![alt](pic.png)](javascript:alert(1))')).toBe(
      '<img alt="alt" src="pic.png">',
    );
  });
});

/**
 * Hard breaks (spec §3.2, issue #336): a line ending in two or
 * more spaces, or in a single trailing backslash, renders as
 * `<br><br>` — a line break plus one blank line (issue #341).
 * A plain single newline still collapses to a space, as
 * before. Raw `<br>` text stays escaped — it never becomes an
 * element. The rule applies in list items and paragraphs
 * (including inside blockquotes, which render through the same
 * `renderBlocks` recursion); fenced code blocks are unaffected.
 * The last line of a block never breaks: trailing spaces there
 * are trimmed and a trailing backslash stays literal.
 */
describe('renderBlocks — hard breaks (issue #336)', () => {
  it('two trailing spaces in a list item emit a real <br><br>', () => {
    expect(renderBlocks('- First sentence here.  \n  Second sentence here.')).toBe(
      '<ul><li>First sentence here.<br><br>Second sentence here.</li></ul>',
    );
  });

  it('three trailing spaces break too — the rule is two or more', () => {
    expect(renderBlocks('- First.   \n  Second.')).toBe('<ul><li>First.<br><br>Second.</li></ul>');
  });

  it('a trailing backslash in a list item emits a real <br><br>', () => {
    expect(renderBlocks('- First sentence here.\\\n  Second sentence here.')).toBe(
      '<ul><li>First sentence here.<br><br>Second sentence here.</li></ul>',
    );
  });

  it('both spellings compose in one item — three sentences, two breaks', () => {
    expect(renderBlocks('- One.  \n  Two.\\\n  Three.')).toBe(
      '<ul><li>One.<br><br>Two.<br><br>Three.</li></ul>',
    );
  });

  it('a plain newline still collapses to a space — no break', () => {
    expect(renderBlocks('- First.\n  Second.')).toBe('<ul><li>First. Second.</li></ul>');
  });

  it('one trailing space is not a break either', () => {
    expect(renderBlocks('- First. \n  Second.')).toBe('<ul><li>First. Second.</li></ul>');
  });

  it('raw <br> text stays escaped literal text, never an element', () => {
    expect(renderBlocks('- First <br> Second.')).toBe(
      '<ul><li>First &lt;br&gt; Second.</li></ul>',
    );
    expect(renderBlocks('First <br> Second.')).toBe('<p>First &lt;br&gt; Second.</p>');
  });

  it('a mid-line backslash stays literal — only a trailing one breaks', () => {
    expect(renderBlocks('- a\\b\n  c')).toBe('<ul><li>a\\b c</li></ul>');
  });

  it('an even number of trailing backslashes is literal, not a break', () => {
    // Two backslashes: the first escapes the second, so the line
    // ends in a literal backslash and joins with a space.
    expect(renderBlocks('- First.\\\\\n  Second.')).toBe(
      '<ul><li>First.\\\\ Second.</li></ul>',
    );
  });

  it('three trailing backslashes break — the odd one out is the marker', () => {
    expect(renderBlocks('- First.\\\\\\\n  Second.')).toBe(
      '<ul><li>First.\\\\<br><br>Second.</li></ul>',
    );
  });

  it('a trailing backslash on the last line of an item stays literal', () => {
    expect(renderBlocks('- First. Second.\\')).toBe('<ul><li>First. Second.\\</li></ul>');
  });

  it('trailing spaces on the last line of an item are trimmed, no break', () => {
    expect(renderBlocks('- First. Second.  ')).toBe('<ul><li>First. Second.</li></ul>');
  });

  it('a hard break composes with emphasis and links — the break is inside the formatting', () => {
    expect(renderBlocks('- *First.*  \n  Second.')).toBe(
      '<ul><li><em>First.</em><br><br>Second.</li></ul>',
    );
    expect(renderBlocks('- See [the docs](https://example.com)  \n  for more.')).toBe(
      '<ul><li>See <a href="https://example.com">the docs</a><br><br>for more.</li></ul>',
    );
  });

  it('a hard break before a nested list does not swallow the nested list', () => {
    // The panel markdown the real flow feeds renderBlocks (see
    // parsePanels' dedent): the item text as a paragraph, then
    // the nested list at indent 0.
    expect(renderBlocks('First.  \\\nSecond.\n- Nested one.\n- Nested two.')).toBe(
      '<p>First.<br><br>Second.</p>\n<ul><li>Nested one.</li><li>Nested two.</li></ul>',
    );
  });

  it('paragraphs break the same way as list items', () => {
    expect(renderBlocks('First sentence here.  \nSecond sentence here.')).toBe(
      '<p>First sentence here.<br><br>Second sentence here.</p>',
    );
    expect(renderBlocks('First sentence here.\\\nSecond sentence here.')).toBe(
      '<p>First sentence here.<br><br>Second sentence here.</p>',
    );
    expect(renderBlocks('First.\nSecond.')).toBe('<p>First. Second.</p>');
  });

  it('hard breaks work inside blockquotes too', () => {
    expect(renderBlocks('> First.  \n> Second.')).toBe(
      '<blockquote><p>First.<br><br>Second.</p></blockquote>',
    );
  });

  it('fenced code blocks are unaffected — breaks stay literal text', () => {
    expect(renderBlocks('```\nFirst.  \nSecond.\\\n```')).toBe(
      '<pre><code>First.  \nSecond.\\</code></pre>',
    );
  });

  it('plainText drops a hard-break backslash — no phantom character in the layout estimate', () => {
    expect(plainText('First.\\\nSecond.')).toBe('First. Second.');
    expect(plainText('First.  \nSecond.')).toBe('First. Second.');
    expect(plainText('a\\\\\nb')).toBe('a\\ b');
  });
});

/**
 * Blank line between sentences (spec §3.2, issue #341): a hard
 * break renders as `<br><br>` — a line break plus one blank
 * line. The gap is markup, not CSS: no CSS on a `<br>` can
 * create it (display, margin, height, content, and ::after on
 * a `<br>` are all ignored by Chromium, probed 2026-12-11).
 */
describe('renderBlocks — hard-break blank line (issue #341)', () => {
  it('a hard break is a line break plus a blank line', () => {
    expect(HARD_BREAK_HTML).toBe('<br><br>');
    const html = renderBlocks('- One.\\\n  Two.');
    expect(html).toBe('<ul><li>One.<br><br>Two.</li></ul>');
    // Exactly two `<br>`s — one break, one blank line — and
    // they form one hard break, not two lone ones.
    expect(html.match(/<br>/g)).toHaveLength(2);
    expect(countHardBreaks(html)).toBe(1);
  });

  it('no trailing blank line: the last sentence has no break after it', () => {
    const html = renderBlocks('- One.\\\n  Two.');
    expect(html.endsWith('Two.</li></ul>')).toBe(true);
    expect(html).not.toContain('<br><br></li>');
  });

  it('countHardBreaks counts break pairs in rendered HTML', () => {
    expect(countHardBreaks('<p>A.<br><br>B.<br><br>C.</p>')).toBe(2);
    expect(countHardBreaks('<p>No breaks here.</p>')).toBe(0);
    // A lone `<br>` — escaped raw text never produces one, but
    // a foreign single break is not a hard break either.
    expect(countHardBreaks('<p>A.<br>B.</p>')).toBe(0);
    expect(countHardBreaks('')).toBe(0);
  });
});

describe('renderBlocks — GFM pipe tables (issue #338)', () => {
  const SIMPLE = '| Key | Action |\n| --- | --- |\n| O | All screens |\n| M | Markdown mode |';

  it('a standalone table renders thead/tbody with th scope=col in a .wd-table wrapper', () => {
    expect(renderBlocks(SIMPLE)).toBe(
      '<div class="wd-table"><table><thead><tr><th scope="col">Key</th><th scope="col">Action</th></tr></thead>' +
        '<tbody><tr><td>O</td><td>All screens</td></tr><tr><td>M</td><td>Markdown mode</td></tr></tbody></table></div>',
    );
  });

  it('a caption renders when supplied, and only then', () => {
    expect(renderBlocks(SIMPLE, 'Shortcuts')).toContain('<caption>Shortcuts</caption>');
    expect(renderBlocks(SIMPLE)).not.toContain('<caption>');
    expect(renderBlocks(SIMPLE, 'A <b>caption</b>')).toContain('<caption>A &lt;b&gt;caption&lt;/b&gt;</caption>');
  });

  it('alignment comes from the separator colons', () => {
    const html = renderBlocks('| L | C | R | D |\n| :--- | :---: | ---: | --- |\n| a | b | c | d |');
    expect(html).toContain('<th scope="col">L</th>');
    expect(html).toContain('<th scope="col" style="text-align: center">C</th>');
    expect(html).toContain('<th scope="col" style="text-align: right">R</th>');
    expect(html).toContain('<th scope="col">D</th>');
    expect(html).toContain('<td style="text-align: center">b</td>');
    expect(html).toContain('<td style="text-align: right">c</td>');
  });

  it('an escaped pipe is a literal pipe, and a pipe in a code span does not split the cell', () => {
    const html = renderBlocks('| A | B |\n| --- | --- |\n| a \\| b | `x | y` |');
    expect(html).toContain('<td>a | b</td>');
    expect(html).toContain('<td><code>x | y</code></td>');
    // Inside a code span the backslash is literal, not an escape —
    // CommonMark: `x \\| y` in code renders with the backslash kept.
    const lit = renderBlocks('| A |\n| --- |\n| `x \\| y` |');
    expect(lit).toContain('<td><code>x \\| y</code></td>');
  });

  it('cells carry inline Markdown: emphasis, code, links', () => {
    const html = renderBlocks('| A | B |\n| --- | --- |\n| **bold** | [walk](https://example.com) |');
    expect(html).toContain('<td><strong>bold</strong></td>');
    expect(html).toContain('<td><a href="https://example.com">walk</a></td>');
  });

  it('a dangerous link in a cell is plain text, never a live link', () => {
    const html = renderBlocks('| A |\n| --- |\n| [x](javascript:alert) |');
    expect(html).toContain('<td>x</td>');
    expect(html).not.toContain('<a');
  });

  it('raw HTML in a cell stays escaped literal text', () => {
    const html = renderBlocks('| A |\n| --- |\n| <br> |');
    expect(html).toContain('<td>&lt;br&gt;</td>');
    expect(html).not.toContain('<td><br></td>');
  });

  it('short rows pad with empty cells, long rows drop the extras', () => {
    const html = renderBlocks('| A | B | C |\n| --- | --- | --- |\n| only |\n| one | two | three | four |');
    expect(html).toContain('<tr><td>only</td><td></td><td></td></tr>');
    expect(html).toContain('<tr><td>one</td><td>two</td><td>three</td></tr>');
    expect(html).not.toContain('four');
  });

  it('empty cells render empty, and a header-only table has an empty tbody', () => {
    const html = renderBlocks('| A | B |\n| --- | --- |\n|  | x |');
    expect(html).toContain('<tr><td></td><td>x</td></tr>');
    expect(renderBlocks('| A | B |\n| --- | --- |')).toContain('<tbody></tbody>');
  });

  it('a separator whose cell count differs from the header is not a table — literal text', () => {
    const html = renderBlocks('| A | B |\n| --- |\n| x | y |');
    expect(html).not.toContain('<table>');
    expect(html).toContain('| A | B |');
  });

  it('a header with no separator after it is not a table — literal text', () => {
    const html = renderBlocks('| A | B |\n| x | y |');
    expect(html).not.toContain('<table>');
    expect(html).toContain('| A | B |');
  });

  it('a separator with a non-dash cell is not a table — literal text', () => {
    const html = renderBlocks('| A | B |\n| --- | word |\n| x | y |');
    expect(html).not.toContain('<table>');
  });

  it('a table interrupts a paragraph with no blank line before it', () => {
    const html = renderBlocks('Intro line.\n| A | B |\n| --- | --- |\n| x | y |');
    expect(html).toBe(
      '<p>Intro line.</p>\n<div class="wd-table"><table><thead><tr><th scope="col">A</th><th scope="col">B</th></tr></thead><tbody><tr><td>x</td><td>y</td></tr></tbody></table></div>',
    );
  });

  it('a table inside a fenced code block stays literal code, never a table', () => {
    const html = renderBlocks('```\n| A | B |\n| --- | --- |\n| x | y |\n```');
    expect(html).not.toContain('<table>');
    expect(html).toContain('| A | B |');
  });

  it('a table inside a blockquote renders through the quote', () => {
    const html = renderBlocks('> | A | B |\n> | --- | --- |\n> | x | y |');
    expect(html).toContain('<blockquote><div class="wd-table"><table>');
    expect(html).not.toContain('<caption>');
  });

  it('a table inside a list item renders in the same panel, with no caption', () => {
    const html = renderBlocks('- Lead text\n  | A | B |\n  | --- | --- |\n  | x | y |\n- Next panel.');
    expect(html).toBe(
      '<ul><li>Lead text<div class="wd-table"><table><thead><tr><th scope="col">A</th><th scope="col">B</th></tr></thead><tbody><tr><td>x</td><td>y</td></tr></tbody></table></div></li><li>Next panel.</li></ul>',
    );
  });

  it('renderTable with no body rows still renders thead', () => {
    expect(renderTable(['| A |', '| --- |'])).toBe(
      '<div class="wd-table"><table><thead><tr><th scope="col">A</th></tr></thead><tbody></tbody></table></div>',
    );
  });

  it('plainText counts cell text and drops the separator — no phantom colons', () => {
    expect(plainText('| Key | Action |\n| --- | --- |\n| O | All screens |')).toBe('Key Action O All screens');
    expect(plainText('| L | C |\n| :---: | ---: |\n| a | b |')).toBe('L C a b');
  });
});
