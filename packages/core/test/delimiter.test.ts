import { describe, expect, it } from 'vitest';
import { parseDeck, parseDeckWithIdentity } from '../src/parser.js';
import { scanBlocks } from '../src/scan.js';
import { flatScreens, totalSteps } from '../src/model.js';

/**
 * Delimiter standard impl 1/6 (issue #377, epic #371):
 * `----- Title` Sections (§2.4, D1/D8) and `+++` multi-block
 * panels (§2.5, D2–D3). Layout regions are #378, not here.
 */

const panelsOf = (md: string) => flatScreens(parseDeck(md)).map((s) => s.panels.map((p) => p.text));

describe('scanBlocks — delimiter symbols', () => {
  it('classifies the Section rule and panel separator, with indent', () => {
    expect(scanBlocks(['----- Proof'])[0]).toMatchObject({ type: 'section-rule', indent: 0 });
    expect(scanBlocks(['-----'])[0]?.type).toBe('section-rule');
    expect(scanBlocks(['-----  '])[0]?.type).toBe('section-rule');
    expect(scanBlocks(['  ----- Proof'])[0]).toMatchObject({ type: 'section-rule', indent: 2 });
    expect(scanBlocks(['+++'])[0]).toMatchObject({ type: 'panel-separator', indent: 0 });
    expect(scanBlocks(['+++  '])[0]?.type).toBe('panel-separator');
    expect(scanBlocks(['  +++'])[0]).toMatchObject({ type: 'panel-separator', indent: 2 });
  });

  it('near-miss spellings stay text', () => {
    for (const line of ['----', '------', '-----Proof', '++', '++++', '+++ panel']) {
      expect(scanBlocks([line])[0]?.type, line).toBe('text');
    }
  });

  it('a text run ends at a delimiter line', () => {
    expect(scanBlocks(['words', '+++', 'more']).map((b) => b.type)).toEqual([
      'text',
      'panel-separator',
      'text',
    ]);
    expect(scanBlocks(['words', '----- Next', 'more']).map((b) => b.type)).toEqual([
      'text',
      'section-rule',
      'text',
    ]);
  });
});

describe('----- Sections (§2.4)', () => {
  it('opens a Section, implies a screen break, and cascades class + defaults', () => {
    const deck = parseDeck(
      '# Before\n\n- One\n\n----- Proof; class: dark; reveal: step; effect: slide-in; duration: 250ms; columns: 2\n\n# After\n\n- Two\n- Three\n',
    );
    expect(deck.sections.map((s) => s.title)).toEqual([undefined, 'Proof']);
    expect(deck.sections.map((s) => s.screens.length)).toEqual([1, 1]);
    const screen = deck.sections[1]?.screens[0];
    expect(screen?.title).toBe('After');
    expect(screen?.classNames).toEqual(['dark']);
    expect(screen?.reveal).toMatchObject({ mode: 'step', effect: 'slide-in', durationMs: 250 });
    expect(screen?.maxColumns).toBe(2);
  });

  it('a bare rule opens an unnamed Section; params without a title still apply', () => {
    const bare = parseDeck('# A\n\n- One\n\n-----\n\n# B\n\n- Two\n');
    expect(bare.sections.map((s) => s.title)).toEqual([undefined, undefined]);
    expect(bare.sections.map((s) => s.screens.length)).toEqual([1, 1]);
    const paramsOnly = parseDeck('# A\n\n- One\n\n----- ; class: dark\n\n# B\n\n- Two\n');
    expect(paramsOnly.sections[1]?.title).toBeUndefined();
    expect(paramsOnly.sections[1]?.screens[0]?.classNames).toEqual(['dark']);
  });

  it('the title may contain a colon; unknown keys and sequence are ignored', () => {
    const deck = parseDeck(
      '----- Q&A: hard parts; sequence: 2, 1; bogus: yes; reveal: step\n\n# T\n\n- One\n- Two\n',
    );
    expect(deck.sections[0]?.title).toBe('Q&A: hard parts');
    expect(deck.sections[0]?.screens[0]?.reveal.sequence).toEqual([0, 1]);
    expect(deck.sections[0]?.screens[0]?.reveal.mode).toBe('step');
  });

  it('there is no bare mode value on the rule, as on the legacy marker', () => {
    const deck = parseDeck('----- Proof; step\n\n# T\n\n- One\n- Two\n');
    expect(deck.sections[0]?.screens[0]?.reveal.mode).toBe('all');
  });

  it('is equivalent to the legacy section comment (D8)', () => {
    const body = '# T\n\n- One\n- Two\n\n---\n\n# U\n\n- Three\n';
    const rule = parseDeck(`----- Proof; class: dark; reveal: step; columns: 2\n\n${body}`);
    const legacy = parseDeck(`<!-- section: Proof; class: dark; reveal: step; columns: 2 -->\n\n${body}`);
    expect(rule.sections).toEqual(legacy.sections);
  });

  it('two openers in a row: the later wins, the empty Section drops', () => {
    const deck = parseDeck('----- First\n\n----- Second\n\n# T\n\n- One\n');
    expect(deck.sections.map((s) => s.title)).toEqual(['Second']);
    const mixed = parseDeck('----- First\n\n<!-- section: Second -->\n\n# T\n\n- One\n');
    expect(mixed.sections.map((s) => s.title)).toEqual(['Second']);
  });

  it('a redundant --- after the rule is harmless — the Section carries', () => {
    const deck = parseDeck('# A\n\n- One\n\n----- Proof\n\n---\n\n# B\n\n- Two\n');
    expect(deck.sections.map((s) => s.title)).toEqual([undefined, 'Proof']);
    expect(deck.sections[1]?.screens[0]?.title).toBe('B');
  });

  it('a rule inside a fenced code block is literal code', () => {
    const deck = parseDeck('# T\n\n```md\n----- Not a section\n+++\n```\n');
    expect(deck.sections).toHaveLength(1);
    expect(deck.sections[0]?.title).toBeUndefined();
    const panel = flatScreens(deck)[0]?.panels[0];
    expect(panel?.kind).toBe('code');
    expect(panel?.blocks[0]?.html).toContain('----- Not a section');
    expect(panel?.blocks[0]?.html).toContain('+++');
  });

  it('an indented rule is content, not structure', () => {
    const deck = parseDeck('# T\n\n- One\n  ----- not a section\n- Two\n');
    expect(deck.sections).toHaveLength(1);
    expect(panelsOf('# T\n\n- One\n  ----- not a section\n- Two\n')).toEqual([
      ['One not a section', 'Two'],
    ]);
    expect(flatScreens(deck)[0]?.panels).toHaveLength(2);
  });

  it('works after frontmatter and with CRLF line endings', () => {
    const deck = parseDeck('---\r\ntitle: T\r\n---\r\n\r\n----- Proof\r\n\r\n# S\r\n\r\n- One\r\n');
    expect(deck.title).toBe('T');
    expect(deck.sections.map((s) => s.title)).toEqual(['Proof']);
    expect(flatScreens(deck)[0]?.panels[0]?.text).toBe('One');
  });

  it('a trailing rule with no screen after it drops', () => {
    const deck = parseDeck('# T\n\n- One\n\n----- Empty\n');
    expect(deck.sections.map((s) => s.title)).toEqual([undefined]);
    expect(flatScreens(deck)).toHaveLength(1);
  });

  it('section identity comes from the rule line, or its id: parameter', () => {
    const { identity } = parseDeckWithIdentity('----- Proof\n\n# T\n\n- One\n');
    expect(identity.sections[0]?.id).toBe('authored@0:section');
    const withId = parseDeckWithIdentity('----- Proof; id: proof-1\n\n# T\n\n- One\n');
    expect(withId.identity.sections[0]?.id).toBe('id:proof-1');
  });
});

describe('+++ panels (§2.5)', () => {
  it('the run before the first separator is panel 1, however many blocks', () => {
    const deck = parseDeck(
      '# T\n\n## The claim\n\nPanels hold documents.\n\n- Paragraphs\n- Lists\n\n```sh\nwalkdown deck.md\n```\n\n+++\n\nNext panel.\n',
    );
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels).toHaveLength(2);
    expect(panels[0]?.blocks.map((b) => b.type)).toEqual(['heading', 'paragraph', 'list', 'code']);
    expect(panels[0]?.kind).toBe('code');
    expect(panels[1]?.text).toBe('Next panel.');
  });

  it('each later segment is one multi-block panel', () => {
    expect(panelsOf('One.\n\n+++\n\nTwo.\n\nStill two.\n\n+++\n\nThree.\n')).toEqual([
      ['One.', 'Two.\nStill two.', 'Three.'],
    ]);
  });

  it('bullet panels before the separator stay separate; bullets after group as one list', () => {
    const deck = parseDeck('- a\n- b\n\n+++\n\n- c\n- d\n');
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels.map((p) => p.text)).toEqual(['a', 'b', 'c d']);
    expect(panels[2]?.blocks).toHaveLength(1);
    expect(panels[2]?.blocks[0]?.html).toContain('<li>c</li>');
    expect(panels[2]?.blocks[0]?.html).toContain('<li>d</li>');
  });

  it('ordered bullets in a grouped panel render as one list', () => {
    const deck = parseDeck('Intro.\n\n+++\n\n1. first\n2. second\n');
    const panel = flatScreens(deck)[0]?.panels[1];
    expect(panel?.blocks).toHaveLength(1);
    expect(panel?.blocks[0]?.html).toContain('<li>first</li>');
  });

  it('a stray separator with nothing before it is ignored', () => {
    expect(panelsOf('+++\n\nOne.\n\nTwo.\n')).toEqual([['One.', 'Two.']]);
    expect(panelsOf('+++\n\n- a\n- b\n')).toEqual([['a', 'b']]);
  });

  it('consecutive and trailing separators drop empty panels', () => {
    expect(panelsOf('One.\n\n+++\n\n+++\n\nTwo.\n\n+++\n')).toEqual([['One.', 'Two.']]);
  });

  it('per-panel markers before a grouped panel apply to the whole panel', () => {
    const deck = parseDeck(
      'One.\n\n<!-- class: hot -->\n<!-- reveal: effect: zoom-in; duration: 900ms -->\n\n+++\n\nTwo.\n\nStill two.\n',
    );
    const panel = flatScreens(deck)[0]?.panels[1];
    expect(panel?.classNames).toEqual(['hot']);
    expect(panel?.effect).toBe('zoom-in');
    expect(panel?.durationMs).toBe(900);
  });

  it('a marker inside a grouped run still lands on that panel', () => {
    const deck = parseDeck('One.\n\n+++\n\nTwo.\n\n<!-- class: hot -->\n\nStill two.\n');
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels).toHaveLength(2);
    expect(panels[1]?.classNames).toEqual(['hot']);
    expect(panels[1]?.text).toBe('Two.\nStill two.');
  });

  it('kind is dominant content: quote-only, video-first, mixed text', () => {
    const quote = parseDeck('One.\n\n+++\n\n> quoted\n\n> more\n');
    expect(flatScreens(quote)[0]?.panels[1]?.kind).toBe('quote');
    const mixed = parseDeck('One.\n\n+++\n\n> quoted\n\nplain\n');
    expect(flatScreens(mixed)[0]?.panels[1]?.kind).toBe('text');
  });

  it('a separator inside a list item, quote, or table cell stays literal', () => {
    expect(panelsOf('- a\n  +++\n- b\n')).toEqual([['a +++', 'b']]);
    expect(panelsOf('> +++\n> quoted\n\n+++\n\nAfter\n')).toEqual([['+++ quoted', 'After']]);
    const table = parseDeck('| A |\n| --- |\n| +++ |\n\n+++\n\nAfter\n');
    const panels = flatScreens(table)[0]?.panels ?? [];
    expect(panels).toHaveLength(2);
    expect(panels[0]?.kind).toBe('table');
    expect(panels[0]?.text).toContain('+++');
    expect(panels[1]?.text).toBe('After');
  });

  it('an indented separator continues a paragraph', () => {
    expect(panelsOf('Words\n  +++\nmore words\n')).toEqual([['Words +++ more words']]);
  });

  it('a separator inside a loose fence is literal, like --- and ----- (M1)', () => {
    // The fence opener sits inside a list item, so parsePanels
    // never enters its code-fence branch — only the loose-fence
    // (M1) guard keeps the symbols literal, exactly as it keeps
    // `---` from splitting the screen and `-----` from opening
    // a Section in the same position.
    const deck = '# T\n\n- One\n  ```md\n+++\n  ```\n- Two\n';
    expect(panelsOf(deck)).toEqual([['One ```md', '+++', '``` Two']]);
    expect(flatScreens(parseDeck(deck))).toHaveLength(1);
    expect(panelsOf('# T\n\n- One\n  ```md\nWords\n+++\n  ```\n- Two\n')).toEqual([
      ['One ```md', 'Words +++', '``` Two'],
    ]);
  });

  it('trailing spaces and CRLF still separate', () => {
    expect(panelsOf('One.  \r\n\r\n+++  \r\n\r\nTwo.\r\n')).toEqual([['One.', 'Two.']]);
  });

  it('steps count grouped panels, not blocks', () => {
    const deck = parseDeck('<!-- reveal: step -->\n\n# T\n\nOne.\n\nStill one.\n\n+++\n\nTwo.\n');
    expect(flatScreens(deck)[0]?.panels).toHaveLength(2);
    expect(totalSteps(deck)).toBe(2);
  });

  it('a direct image alone in its segment keeps direct rendering; grouped, it does not claim the screen', () => {
    const alone = parseDeck('One.\n\n+++\n\n![Alt](pic.png "Cap")\n');
    expect(flatScreens(alone)[0]?.panels[1]?.directImage).toBe(true);
    expect(flatScreens(alone)[0]?.panels[1]?.kind).toBe('image');
    const grouped = parseDeck('One.\n\n+++\n\n![Alt](pic.png)\n\nCaption-ish paragraph.\n');
    const panel = flatScreens(grouped)[0]?.panels[1];
    expect(panel?.directImage).toBeUndefined();
    expect(panel?.blocks.map((b) => b.type)).toEqual(['image', 'paragraph']);
  });

  it('placeholders in grouped panels and section titles stay literal at parse time', () => {
    const deck = parseDeck('----- {{sectionName}}\n\n# T\n\nHello {{name}}.\n\n+++\n\nBye {{name}}.\n');
    expect(deck.sections[0]?.title).toBe('{{sectionName}}');
    expect(panelsOf('Hello {{name}}.\n\n+++\n\nBye {{name}}.\n')).toEqual([
      ['Hello {{name}}.', 'Bye {{name}}.'],
    ]);
  });

  it('grouped panel identity is its first unit, or its id: marker', () => {
    const { identity } = parseDeckWithIdentity('One.\n\n+++\n\nTwo.\n\nStill two.\n');
    expect(identity.sections[0]?.screens[0]?.panels).toEqual([
      'authored@0:panel',
      'authored@4:panel',
    ]);
    const withId = parseDeckWithIdentity('One.\n\n<!-- id: second -->\n\n+++\n\nTwo.\n');
    expect(withId.identity.sections[0]?.screens[0]?.panels[1]).toBe('id:second');
  });
});

describe('existing decks parse identically', () => {
  it('no separator: paragraphs, bullets, and blocks stay separate panels', () => {
    expect(panelsOf('One.\n\nTwo.\n\n- a\n- b\n\nThree.\n')).toEqual([
      ['One.', 'Two.', 'a', 'b', 'Three.'],
    ]);
  });

  it('near-miss lines remain ordinary content', () => {
    const deck = parseDeck('# T\n\n++++\n\n++\n\n+++ panel\n');
    expect(flatScreens(deck)[0]?.panels.map((p) => p.text)).toEqual(['++++', '++', '+++ panel']);
    expect(deck.sections).toHaveLength(1);
  });
});
