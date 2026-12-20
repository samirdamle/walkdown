import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileDeck, parseDeckTemplate, resolveDeck } from '../src/compile.js';
import { flatScreens, totalSteps } from '../src/model.js';
import { parseDeck } from '../src/parser.js';
import type { DeckVariableValue } from '../src/variables.js';

function loadFixture(name: string): string {
  return readFileSync(new URL(`../../../examples/fixtures/deck-variables/${name}.md`, import.meta.url), 'utf8');
}

function codes(result: ReturnType<typeof compileDeck>): string[] {
  return result.diagnostics.map((d) => d.code);
}

function panelTexts(result: ReturnType<typeof compileDeck>): string[] {
  return flatScreens(result.deck).flatMap((screen) => screen.panels.map((panel) => panel.text));
}

describe('deck variables compiler fixtures (spec §12.14, core level)', () => {
  it('personalised-text: declarations, nested paths, declaration format, notes, link/image', () => {
    const result = compileDeck(loadFixture('personalised-text'));
    expect(result.diagnostics).toEqual([]);
    expect(result.deck.title).toContain('Acme quarterly review');
    const screen = flatScreens(result.deck)[0]!;
    expect(screen.title).toBe('Acme');
    expect(screen.notes).toBe('Welcome Acme; revenue is $1,250,000.00.');
    expect(panelTexts(result)).toEqual([
      'Revenue is $1,250,000.00.',
      'Health is Green.',
      'Open the account',
      'Revenue chart',
    ]);
    const html = screen.panels.flatMap((p) => p.blocks.map((b) => b.html)).join('\n');
    expect(html).toContain('<a href="https://example.com/acme" title="Account for Acme">');
    expect(html).toContain('<img alt="Revenue chart" src="./revenue.png" title="Revenue by quarter">');
    expect(html).not.toContain('{{');
    expect(result.dependencies).toContain('customer.name');
    expect(result.dependencies).toContain('revenue');
  });

  it('dynamic-theme-stylesheets: theme, list, class, background, CSS selector/value/fragment', () => {
    const result = compileDeck(loadFixture('dynamic-theme-stylesheets'));
    expect(result.diagnostics).toEqual([]);
    expect(result.deck.theme).toBe('ocean');
    expect(result.deck.stylesheets).toEqual(['../fixture-theme.css']);
    const screen = flatScreens(result.deck)[0]!;
    expect(screen.classNames).toEqual(['acme']);
    expect(screen.background).toEqual({ kind: 'color', value: '#0B2545' });
    expect(screen.panels.map((p) => p.classNames)).toEqual([['card'], ['card']]);
    expect(result.deck.styles).toContain('--wd-color-accent: #20B2AA');
    expect(result.deck.styles).toContain('.wd-screen.acme .wd-panel');
    expect(result.deck.styles).toContain('.acme .wd-panel { outline-color: #20B2AA; }');
    expect(result.deck.styles).not.toContain('{{');
  });

  it('embedded-markdown: inline splice stays inline, block splice adds screens, nested resolves', () => {
    const result = compileDeck(loadFixture('embedded-markdown'));
    expect(result.diagnostics).toEqual([]);
    const screens = flatScreens(result.deck);
    expect(screens.map((s) => s.title)).toEqual([
      'Embedded content',
      'Welcome Acme',
      'Embedded screen',
      'After the fragment',
    ]);
    expect(screens[0]?.panels[0]?.blocks[0]?.html).toContain('<strong>strong growth</strong>');
    expect(screens[1]?.panels.map((p) => p.text)).toEqual(['What changed', 'What happens next']);
    expect(result.dependencies).toEqual(['resultSummary', 'intro', 'customer.name']);
    expect(totalSteps(result.deck)).toBe(4);
  });

  it('invalid-missing-values: diagnostics and degradation, never a blank deck', () => {
    const result = compileDeck(loadFixture('invalid-missing-values'));
    expect(result.deck.theme).toBe('light');
    expect(flatScreens(result.deck)).toHaveLength(1);
    expect(panelTexts(result).join('\n')).toContain('The deck must still render');
    expect(codes(result)).toEqual(
      expect.arrayContaining([
        'missing-required-variable',
        'missing-variable',
        'rejected-path-segment',
        'invalid-theme-value',
        'invalid-class-token',
        'invalid-url-value',
      ]),
    );
    const html = flatScreens(result.deck)[0]!.panels.flatMap((p) => p.blocks.map((b) => b.html)).join('\n');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('<a href="#">Open</a>');
  });

  it('literal-placeholders and code-literal stay literal outside resolution contexts', () => {
    const literal = compileDeck(loadFixture('literal-placeholders'));
    expect(literal.diagnostics).toEqual([]);
    expect(panelTexts(literal)).toEqual([
      'Escaped value placeholder: {{name}}',
      'Escaped Markdown placeholder: {{{name}}}',
      'Single braces are ordinary text: {name}',
      'Unescaped value still resolves: Acme',
    ]);
    const code = compileDeck(loadFixture('code-literal'));
    expect(code.diagnostics).toEqual([]);
    expect(panelTexts(code)).toContain('Inline code: {{name}} and {{{name}}}');
    expect(panelTexts(code)).toContain('Outside code resolves: Acme');
    expect(code.deck.styles).toContain('#20B2AA');
    const codeHtml = flatScreens(code.deck)[0]!.panels.flatMap((p) => p.blocks.map((b) => b.html)).join('\n');
    expect(codeHtml).toContain('# {{name}}');
    expect(codeHtml).toContain('- {{{intro}}}');
  });
});

describe('no-placeholder regression (spec §12.12)', () => {
  it.each([
    '# Plain\n\n* One {name}\n* Two\n',
    '---\ntitle: Plain\ntheme: ocean\nstylesheets:\n  - ./theme.css\n---\n\n<!-- reveal: step; class: hero -->\n\n# Plain\n\n* [Open](https://example.com)\n\n```css\n.hero { color: red; }\n```\n',
    '<!-- section: Alpha; class: dark -->\n\n# One\n\n* A\n\n***\n\n<!-- video: https://youtu.be/dQw4w9WgXcQ -->\n',
    '* Inline `{{name}}` code\n\n```md\n{{name}}\n```\n',
  ])('compileDeck deep-equals parseDeck without active placeholders', (markdown) => {
    expect(compileDeck(markdown).deck).toEqual(parseDeck(markdown));
  });

  it('declarations without placeholders do not change the deck', () => {
    const markdown = `---
title: Plain
variables:
  name:
    type: string
    default: Acme
---

# Plain

* One
`;
    expect(compileDeck(markdown).deck).toEqual(parseDeck(markdown));
  });
});

describe('text-context injection (spec §12.4)', () => {
  it('a text value cannot create structure, links, HTML, markers, or screens', () => {
    const evil = '**bold** [x](javascript:alert(1)) <script>alert(1)</script>\n\n***\n\n# Injected\n\n* Panel\n<!-- reveal: all -->';
    const result = compileDeck('# {{title}}\n\n* Value: {{value}}\n', { title: evil, value: evil });
    const screens = flatScreens(result.deck);
    expect(screens).toHaveLength(1);
    expect(screens[0]?.title).toBe(evil);
    expect(screens[0]?.panels).toHaveLength(1);
    expect(screens[0]?.panels[0]?.text).toBe(`Value: ${evil}`);
    const html = screens[0]!.panels[0]!.blocks[0]!.html;
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<strong>');
    expect(html).not.toContain('<a ');
    expect(html).toContain('&lt;script&gt;');
  });

  it('notes, section titles, and frontmatter titles cannot break out', () => {
    const evil = 'x --> <script>alert(1)</script>; class: hacked';
    const result = compileDeck(
      `---
title: "{{name}} review"
author: "{{name}}"
---

<!-- section: {{name}} -->
<!-- notes: Note {{name}} -->

# Screen

* One
`,
      { name: evil },
    );
    expect(result.deck.title).toBe(`${evil} review`);
    expect(result.deck.author).toBe(evil);
    expect(result.deck.sections[0]?.title).toBe(evil);
    const screen = flatScreens(result.deck)[0]!;
    expect(screen.notes).toBe(`Note ${evil}`);
    expect(screen.classNames).toEqual([]);
    expect(screen.panels).toHaveLength(1);
  });

  it('sentinel-shaped values are data, not substitution tokens', () => {
    const value = '\uE000wdvar0\uE001 and \uE000wdvar1\uE001';
    const result = compileDeck('* {{a}}\n* {{b}}\n', { a: value, b: 'B' });
    expect(panelTexts(result)).toEqual([value, 'B']);
  });
});

describe('URL, alt, and title contexts', () => {
  it.each(['javascript:alert(1)', 'data:text/html,<script>1</script>', 'vbscript:x', '//evil.example/x', 'file:///etc/passwd'])(
    'whole link URL %s is dropped to # with a diagnostic',
    (url) => {
      const result = compileDeck('* [Open]({{url}})\n', { url });
      const html = flatScreens(result.deck)[0]!.panels[0]!.blocks[0]!.html;
      expect(html).toContain('<a href="#">Open</a>');
      expect(codes(result)).toContain('invalid-url-value');
    },
  );

  it('partial URL values are percent-encoded as one segment', () => {
    const result = compileDeck('* [Open](https://example.com/{{id}}/view)\n', {
      id: 'a/b?x=1&y=2#frag (1)',
    });
    const html = flatScreens(result.deck)[0]!.panels[0]!.blocks[0]!.html;
    expect(html).toContain('href="https://example.com/a%2Fb%3Fx%3D1%26y%3D2%23frag%20%281%29/view"');
  });

  it('image destination validates scheme; alt/title cannot break out', () => {
    const result = compileDeck('* ![{{alt}}]({{src}} "{{title}}")\n', {
      alt: 'x](javascript:alert(1)) " onload="alert(1)',
      src: 'javascript:alert(1)',
      title: 't" onmouseover="alert(1)',
    });
    const html = flatScreens(result.deck)[0]!.panels[0]!.blocks[0]!.html;
    expect(html).toContain('src="#"');
    expect(html).not.toContain('onload="');
    expect(html).not.toContain('onmouseover="');
    expect(html).toContain('&quot;');
    expect(codes(result)).toContain('invalid-url-value');
  });

  it('video URL resolves to an embed; unsafe values degrade without break-out', () => {
    const good = compileDeck('<!-- video: {{url}} -->\n', { url: 'https://youtu.be/dQw4w9WgXcQ' });
    expect(flatScreens(good.deck)[0]?.panels[0]?.kind).toBe('video');
    const evil = compileDeck('<!-- video: {{url}} -->\n\n* After\n', {
      url: 'javascript:alert(1) --> <script>alert(1)</script>',
    });
    const html = flatScreens(evil.deck)[0]!.panels.flatMap((p) => p.blocks.map((b) => b.html)).join('\n');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('href="javascript:');
    expect(panelTexts(evil)).toContain('After');
  });
});

describe('frontmatter contexts', () => {
  it('dynamic theme/controls/columns/auto-advance/defaults coerce and clamp', () => {
    const result = compileDeck(
      `---
theme: "{{theme}}"
controls: "{{controls}}"
columns: "{{columns}}"
auto-advance: "{{advance}}"
defaults:
  reveal: "{{mode}}"
  effect: "{{effect}}"
  duration: "{{duration}}"
  direction: "{{direction}}"
---

# T

* One
* Two
`,
      {
        theme: 'rose',
        controls: 'always',
        columns: 9,
        advance: 2.5,
        mode: 'step',
        effect: 'zoom-in',
        duration: 500,
        direction: 'up',
      },
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.deck.theme).toBe('rose');
    expect(result.deck.controls).toBe('always');
    const screen = flatScreens(result.deck)[0]!;
    expect(screen.maxColumns).toBe(4);
    expect(screen.autoAdvanceMs).toBe(2500);
    expect(screen.reveal).toMatchObject({ mode: 'step', effect: 'zoom-in', durationMs: 500, direction: 'up' });
  });

  it('frontmatter injection falls back with diagnostics and keeps structure', () => {
    const result = compileDeck(
      `---
theme: "{{theme}}"
columns: "{{columns}}"
---

# T

* One
`,
      { theme: 'ocean\nstylesheets:\n  - https://evil.example/x.css', columns: '2; hacked' },
    );
    expect(result.deck.theme).toBe('light');
    expect(result.deck.stylesheets).toEqual([]);
    expect(flatScreens(result.deck)[0]?.maxColumns).toBeUndefined();
    expect(codes(result)).toEqual(expect.arrayContaining(['invalid-theme-value', 'invalid-columns-value']));
  });

  it('stylesheet lists: string, array, inline list, block item, partial; order preserved', () => {
    const whole = compileDeck('---\nstylesheets: "{{sheets}}"\n---\n\n# T\n\n* One\n', {
      sheets: ['./a.css', 'https://cdn.example.com/b.css'],
    });
    expect(whole.deck.stylesheets).toEqual(['./a.css', 'https://cdn.example.com/b.css']);
    const single = compileDeck('---\nstylesheets: "{{sheet}}"\n---\n\n# T\n\n* One\n', { sheet: './one.css' });
    expect(single.deck.stylesheets).toEqual(['./one.css']);
    const inline = compileDeck('---\nstylesheets: [./a.css, "{{sheet}}", ./c.css]\n---\n\n# T\n\n* One\n', {
      sheet: './b.css',
    });
    expect(inline.deck.stylesheets).toEqual(['./a.css', './b.css', './c.css']);
    const block = compileDeck(
      '---\nstylesheets:\n  - ./a.css\n  - "{{sheets}}"\n  - ./{{name}}.css\n---\n\n# T\n\n* One\n',
      { sheets: ['./b.css', './c.css'], name: 'brand' },
    );
    expect(block.deck.stylesheets).toEqual(['./a.css', './b.css', './c.css', './brand.css']);
  });

  it.each(['http://evil.example/x.css', '//evil.example/x.css', 'data:text/css,body{}', 'blob:https://x/y'])(
    'variable stylesheet %s is dropped with a diagnostic',
    (sheet) => {
      const result = compileDeck('---\nstylesheets: "{{sheets}}"\n---\n\n# T\n\n* One\n', {
        sheets: ['./ok.css', sheet],
      });
      expect(result.deck.stylesheets).toEqual(['./ok.css']);
      expect(codes(result)).toContain('invalid-stylesheet-url');
    },
  );
});

describe('marker contexts', () => {
  it('dynamic classes, panel-run classes, background, and reveal parameters resolve', () => {
    const result = compileDeck(
      `<!-- section: Brand; class: {{sectionClass}} -->

<!-- reveal: {{mode}}; effect: {{effect}}; duration: {{duration}}; columns: {{columns}}; sequence: {{sequence}}; class: {{screenClass}}; background: {{background}}; auto-advance: {{advance}} -->

# T

<!-- class: {{panelClass}} -->

* One <!-- class: {{ownClass}} -->
* Two
`,
      {
        sectionClass: 'acme',
        mode: 'step',
        effect: 'slide-in',
        duration: '1s',
        columns: 2,
        sequence: [2, 1],
        screenClass: ['hero', 'brand'],
        panelClass: 'card',
        background: './bg.jpg',
        advance: 'off',
        ownClass: 'highlight',
      },
    );
    expect(result.diagnostics).toEqual([]);
    const screen = flatScreens(result.deck)[0]!;
    expect(screen.classNames).toEqual(['acme', 'hero', 'brand']);
    expect(screen.panels.map((p) => p.classNames)).toEqual([['card', 'highlight'], ['card']]);
    expect(screen.background).toEqual({ kind: 'image', value: './bg.jpg' });
    expect(screen.maxColumns).toBe(2);
    expect(screen.autoAdvanceMs).toBe(0);
    expect(screen.reveal).toMatchObject({ mode: 'step', effect: 'slide-in', durationMs: 1000, sequence: [1, 0] });
  });

  it('marker injection cannot add parameters or break the comment', () => {
    const result = compileDeck(
      '<!-- reveal: step; class: {{cls}}; effect: {{effect}}; background: {{bg}} -->\n\n# T\n\n* One\n',
      {
        cls: 'ok; background: https://evil.example/x.jpg --> <script>1</script>',
        effect: 'fade-in; duration: 1ms -->',
        bg: 'red; } -->',
      },
    );
    const screen = flatScreens(result.deck)[0]!;
    expect(screen.classNames).toEqual([]);
    expect(screen.background).toBeUndefined();
    expect(screen.reveal.effect).toBe('fade-in');
    expect(screen.reveal.durationMs).toBe(300);
    expect(codes(result)).toEqual(
      expect.arrayContaining(['invalid-class-token', 'invalid-effect-value', 'invalid-background-value']),
    );
  });
});

describe('CSS contexts', () => {
  const deckWithCss = (css: string): string => `# T\n\n* One\n\n\`\`\`css\n${css}\n\`\`\`\n`;

  it('valid selector/value/fragment/string/comment placeholders resolve', () => {
    const result = compileDeck(
      deckWithCss(
        '/* {{label}} */\n.wd-screen.{{cls}} { --wd-color-accent: {{accent}}; content: "{{label}}"; }\n{{{extra}}}',
      ),
      { cls: 'acme', accent: 'rgb(1, 2, 3)', label: 'a"; } evil', extra: '.acme { color: red; }' },
    );
    expect(result.deck.styles).toContain('.wd-screen.acme');
    expect(result.deck.styles).toContain('--wd-color-accent: rgb(1, 2, 3)');
    expect(result.deck.styles).toContain('.acme { color: red; }');
    expect(result.deck.styles).not.toContain('content: "a"; }');
    expect(result.deck.styles).toContain('\\"');
  });

  it('media-query breakpoint and property-name placeholders resolve as values/identifiers', () => {
    const result = compileDeck(
      deckWithCss('@media (min-width: {{bp}}) { .wd-panel { {{property}}: {{value}}; } }'),
      { bp: '600px', property: 'color', value: 'red' },
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.deck.styles).toContain('@media (min-width: 600px)');
    expect(result.deck.styles).toContain('color: red');
    const evil = compileDeck(deckWithCss('@media (min-width: {{bp}}) { .wd-panel { color: red; } }'), {
      bp: '600px) { .wd-panel { display: none',
    });
    expect(evil.deck.styles).not.toContain('display: none');
    expect(codes(evil)).toContain('invalid-css-selector');
  });

  it.each([
    'red; } .wd-panel { display: none',
    'url(https://evil.example/x.css)',
    '@import "https://evil.example/x.css"',
    'expression(alert(1))',
    '</style><script>alert(1)</script>',
    'red }',
  ])('CSS value injection %s is dropped', (accent) => {
    const result = compileDeck(deckWithCss('.wd-deck { --wd-color-accent: {{accent}}; color: blue; }'), { accent });
    expect(result.deck.styles).not.toContain('display: none');
    expect(result.deck.styles).not.toContain('evil.example');
    expect(result.deck.styles).not.toContain('</style>');
    expect(result.deck.styles).toContain('color: blue');
    expect(codes(result)).toContain('invalid-css-value');
  });

  it('invalid selector fragment drops only its rule', () => {
    const result = compileDeck(
      deckWithCss('.wd-screen.{{cls}} { color: red; }\n.wd-panel { color: blue; }'),
      { cls: 'x { display: none } .evil' },
    );
    expect(result.deck.styles).not.toContain('display: none');
    expect(result.deck.styles).not.toContain('color: red');
    expect(result.deck.styles).toContain('.wd-panel { color: blue; }');
    expect(codes(result)).toContain('invalid-css-selector');
  });

  it.each([
    '@import "https://evil.example/x.css";',
    '.x { background: url(https://evil.example/x.png); }',
    '.x { width: expression(alert(1)); }',
    '</style><script>alert(1)</script>',
    '.x { color: red;',
    '```\n# Injected screen\n- Panel',
  ])('CSS fragment injection %s is dropped whole', (extra) => {
    const result = compileDeck(deckWithCss('.wd-panel { color: blue; }\n{{{extra}}}'), { extra });
    expect(result.deck.styles).toContain('.wd-panel { color: blue; }');
    expect(result.deck.styles).not.toContain('evil.example');
    expect(result.deck.styles).not.toContain('</style>');
    expect(flatScreens(result.deck)).toHaveLength(1);
    expect(codes(result)).toContain('invalid-css-fragment');
  });
});

describe('Markdown fragments', () => {
  it('inline fragment cannot create panels/screens; raw HTML and unsafe links stay safe', () => {
    const result = compileDeck('* Before {{{frag}}} after\n', {
      frag: '# Heading\n\n* Panel\n\n***\n\n<script>alert(1)</script> [x](javascript:alert(1))',
    });
    expect(flatScreens(result.deck)).toHaveLength(1);
    expect(flatScreens(result.deck)[0]?.panels).toHaveLength(1);
    const html = flatScreens(result.deck)[0]!.panels[0]!.blocks[0]!.html;
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('href="javascript:');
  });

  it('block fragment markers and sections are honoured where legal', () => {
    const result = compileDeck('# Start\n\n* One\n\n***\n\n{{{frag}}}\n', {
      frag: '<!-- section: Embedded -->\n\n# Embedded\n\n* Panel',
    });
    expect(result.deck.sections.map((s) => s.title)).toEqual([undefined, 'Embedded']);
    expect(flatScreens(result.deck).map((s) => s.title)).toEqual(['Start', 'Embedded']);
  });

  it('fragment cycles, depth, size, and non-strings degrade with diagnostics', () => {
    const cycle = compileDeck('{{{a}}}\n', { a: '{{{b}}}', b: '{{{a}}}' });
    expect(codes(cycle)).toContain('fragment-cycle');
    const deepValues: Record<string, DeckVariableValue> = {};
    for (let i = 0; i < 12; i++) deepValues[`f${i}`] = `{{{f${i + 1}}}}`;
    deepValues.f12 = 'end';
    const deep = compileDeck('{{{f0}}}\n', deepValues);
    expect(codes(deep)).toContain('fragment-too-deep');
    const huge = compileDeck('{{{a}}}\n\n{{{b}}}\n\n{{{c}}}\n', {
      a: 'x'.repeat(90_000),
      b: 'y'.repeat(90_000),
      c: 'z'.repeat(90_000),
    });
    expect(codes(huge)).toContain('fragment-too-large');
    const nonString = compileDeck('* {{{frag}}}\n', { frag: 42 });
    expect(codes(nonString)).toContain('invalid-fragment-value');
    expect(panelTexts(nonString)).toEqual(['']);
  });
});

describe('precedence, formatting, validation, diagnostics', () => {
  it('defaults < adapters < host < updates; formatter default is last', () => {
    const markdown = `---
variables:
  name:
    type: string
    default: Default
  missing:
    type: string
---

* {{name}}
* {{missing | default:"Guest"}}
`;
    const result = compileDeck(
      markdown,
      { name: 'Host' },
      { adapterValues: [{ name: 'Adapter' }], updates: { name: 'Update' } },
    );
    expect(panelTexts(result)).toEqual(['Update', 'Guest']);
    expect(result.values.name).toBe('Update');
    expect(codes(result)).not.toContain('missing-variable');
  });

  it('placeholder formatters override declaration format; locale is explicit', () => {
    const markdown = `---
variables:
  revenue:
    type: number
    format: currency:USD
    default: 1234.5
---

* {{revenue}}
* {{revenue | number:0}}
`;
    const result = compileDeck(markdown, {}, { locale: 'de-DE' });
    expect(panelTexts(result)[0]).toContain('1.234,50');
    expect(panelTexts(result)[1]).toBe('1.235');
  });

  it('invalid declared values degrade empty instead of rendering', () => {
    const markdown = `---
variables:
  revenue:
    type: number
    min: 0
  themeName:
    type: enum
    values: [ocean, rose]
  code:
    type: string
    pattern: "^[A-Z]+$"
---

* {{revenue}}
* {{themeName}}
* {{code}}
`;
    const result = compileDeck(markdown, { revenue: -1, themeName: 'evil', code: 'lower' });
    expect(panelTexts(result)).toEqual(['', '', '']);
    expect(codes(result)).toEqual(
      expect.arrayContaining(['variable-below-min', 'invalid-enum-value', 'variable-pattern-mismatch']),
    );
  });

  it('malformed, reserved, unknown-formatter, and unclosed placeholders never throw or blank', () => {
    const result = compileDeck('* {{#if x}}yes{{/if}}\n* {{name | nope}}\n* {{ }}\n* Tail {{name\n\n***\n\n# After\n\n* Still here\n', {
      name: 'Acme',
    });
    expect(flatScreens(result.deck).map((s) => s.title)).toEqual([undefined, 'After']);
    expect(panelTexts(result).join('\n')).toContain('Still here');
    expect(codes(result)).toEqual(
      expect.arrayContaining(['reserved-logic', 'unknown-formatter', 'malformed-path', 'malformed-placeholder']),
    );
  });

  it('diagnostics carry path, context, and source; dependencies are exact', () => {
    const result = compileDeck('# {{customer.name}}\n\n* [Open]({{customer.url}})\n', {});
    const missing = result.diagnostics.filter((d) => d.code === 'missing-variable');
    expect(missing.map((d) => [d.path, d.context, d.source?.line])).toEqual([
      ['customer.name', 'heading', 1],
      ['customer.url', 'link-destination', 3],
    ]);
    expect(result.dependencies).toEqual(['customer.name', 'customer.url']);
  });

  it('resolveDeck reuses one template for many snapshots deterministically', () => {
    const template = parseDeckTemplate('* Hello {{name}}\n');
    const first = resolveDeck(template, { name: 'A' });
    const second = resolveDeck(template, { name: 'B' });
    const again = resolveDeck(template, { name: 'A' });
    expect(panelTexts(first)).toEqual(['Hello A']);
    expect(panelTexts(second)).toEqual(['Hello B']);
    expect(again.deck).toEqual(first.deck);
    expect(again.diagnostics).toEqual(first.diagnostics);
  });

  it('hostile value trees do not throw, invoke getters, or pollute prototypes', () => {
    const values: Record<string, unknown> = { name: 'Acme' };
    Object.defineProperty(values, 'evil', { enumerable: true, get: () => 'pwned' });
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    values.cyclic = cyclic;
    values.fn = () => 'pwned';
    const result = compileDeck('* {{name}}\n* {{evil}}\n* {{cyclic}}\n* {{fn}}\n', values as Record<string, DeckVariableValue>);
    expect(panelTexts(result)[0]).toBe('Acme');
    expect(panelTexts(result).join('\n')).not.toContain('pwned');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(result.diagnostics.length).toBeGreaterThan(0);
  });
});
