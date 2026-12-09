import { describe, expect, it } from 'vitest';
import { compileDeck, parseDeck } from '../src/index.js';
import type { DeckIdentity } from '../src/index.js';

const flatScreenIds = (identity: DeckIdentity): string[] =>
  identity.sections.flatMap((section) => section.screens.map((screen) => screen.id));
const flatTitles = (deck: ReturnType<typeof compileDeck>['deck']): Array<string | undefined> =>
  deck.sections.flatMap((section) => section.screens.map((screen) => screen.title));

const INSERT_MD = ['# One', '- a', '---', '', '{{{extra}}}', '', '---', '# Three', '- z'].join('\n');

describe('structural identity (§12.8, issue #308)', () => {
  it('authored identity survives fragment insertion/removal before it', () => {
    const empty = compileDeck(INSERT_MD, { extra: '' });
    const filled = compileDeck(INSERT_MD, { extra: '# Two\n- x\n- y\n---\n# Two B\n- q' });
    expect(flatTitles(empty.deck)).toEqual(['One', 'Three']);
    expect(flatTitles(filled.deck)).toEqual(['One', 'Two', 'Two B', 'Three']);
    const emptyIds = flatScreenIds(empty.identity);
    const filledIds = flatScreenIds(filled.identity);
    expect(filledIds[0]).toBe(emptyIds[0]);
    expect(filledIds[filledIds.length - 1]).toBe(emptyIds[emptyIds.length - 1]);
    // Fragment screens are identified by placeholder path + local position.
    expect(filledIds[1]).toContain('extra');
    expect(filledIds[2]).toContain('extra');
    expect(filledIds[1]).not.toBe(filledIds[2]);
  });

  it('identity is stable across unrelated value changes and fragment edits in place', () => {
    const md = '# {{name}}\n- Revenue {{revenue}}\n---\n\n{{{extra}}}\n\n---\n# End\n- done';
    const first = compileDeck(md, { name: 'Acme', revenue: 1, extra: '# Mid\n- one' });
    const second = compileDeck(md, { name: 'Globex', revenue: 999, extra: '# Mid renamed\n- one edited' });
    expect(first.identity.sections[0]?.screens).toHaveLength(3);
    expect(flatScreenIds(first.identity).every((id) => id.length > 0)).toBe(true);
    expect(second.identity).toEqual(first.identity);
  });

  it('identity mapping is parallel to the deck model', () => {
    const md =
      '<!-- section: Start -->\n# One\n- a\n- b\n---\n\n{{{extra}}}\n\n---\n<!-- section: End -->\n# Three\n- z';
    const { deck, identity } = compileDeck(md, { extra: '# Two\n- x' });
    expect(identity.sections).toHaveLength(deck.sections.length);
    identity.sections.forEach((section, si) => {
      expect(section.screens).toHaveLength(deck.sections[si]?.screens.length ?? -1);
      section.screens.forEach((screen, i) => {
        expect(screen.panels).toHaveLength(deck.sections[si]?.screens[i]?.panels.length ?? -1);
      });
    });
  });

  it('explicit marker ids identify section, screen, and panels', () => {
    const md = [
      '<!-- section: Intro; id: intro-section -->',
      '<!-- reveal: step; id: intro-screen -->',
      '# One',
      '<!-- id: first-panel -->',
      '- a',
      '- b <!-- id: second-panel -->',
      '---',
      '<!-- reveal: id: only-id -->',
      '# Two',
      '<!-- reveal: effect: fade-in; id: third-panel -->',
      '- c',
    ].join('\n');
    const { deck, identity } = compileDeck(md, {});
    expect(identity.sections[0]?.id).toBe('id:intro-section');
    expect(identity.sections[0]?.screens[0]?.id).toBe('id:intro-screen');
    expect(identity.sections[0]?.screens[0]?.panels).toEqual(['id:first-panel', 'id:second-panel']);
    expect(identity.sections[0]?.screens[1]?.id).toBe('id:only-id');
    expect(identity.sections[0]?.screens[1]?.panels).toEqual(['id:third-panel']);
    // An id-only reveal marker is not a reveal parameter: mode stays default.
    expect(deck.sections[0]?.screens[1]?.reveal.mode).toBe('all');
    expect(deck.sections[0]?.screens[0]?.reveal.mode).toBe('step');
  });

  it('explicit ids inside fragments survive fragment content changes', () => {
    const first = compileDeck(INSERT_MD, {
      extra: '<!-- reveal: step; id: dynamic -->\n# Two\n<!-- id: dyn-panel -->\n- x',
    });
    const second = compileDeck(INSERT_MD, {
      extra: '<!-- reveal: step; id: dynamic -->\n# Renamed\n<!-- id: dyn-panel -->\n- changed',
    });
    expect(flatScreenIds(second.identity)).toEqual(flatScreenIds(first.identity));
    expect(second.identity.sections[0]?.screens[1]?.panels).toEqual(['id:dyn-panel']);
  });

  it('dynamic marker id values are validated and cannot smuggle marker parameters', () => {
    const md = '<!-- reveal: step; id: {{screenId}} -->\n# One\n- a';
    const good = compileDeck(md, { screenId: 'welcome' });
    expect(good.identity.sections[0]?.screens[0]?.id).toBe('id:welcome');
    const hostile = compileDeck(md, { screenId: 'x; class: evil -->\n# Pwned' });
    expect(hostile.diagnostics.some((d) => d.code === 'invalid-source-id')).toBe(true);
    expect(hostile.identity.sections[0]?.screens[0]?.id).not.toContain('evil');
    expect(hostile.deck.sections[0]?.screens).toHaveLength(1);
    expect(hostile.deck.sections[0]?.screens[0]?.classNames).not.toContain('evil');
    expect(JSON.stringify(hostile.diagnostics)).not.toContain('Pwned');
  });

  it('duplicate explicit ids degrade deterministically with a diagnostic', () => {
    const md = [
      '<!-- reveal: step; id: dup -->',
      '# One',
      '- a <!-- id: same -->',
      '---',
      '<!-- reveal: step; id: dup -->',
      '# Two',
      '- b <!-- id: same -->',
    ].join('\n');
    const first = compileDeck(md, {});
    const second = compileDeck(md, {});
    expect(flatScreenIds(first.identity)).toEqual(['id:dup~1', 'id:dup~2']);
    expect(first.identity.sections[0]?.screens[0]?.panels).toEqual(['id:same~1']);
    expect(first.identity.sections[0]?.screens[1]?.panels).toEqual(['id:same~2']);
    expect(first.diagnostics.filter((d) => d.code === 'duplicate-source-id')).toHaveLength(2);
    expect(second.identity).toEqual(first.identity);
  });

  it('the same fragment path spliced twice stays distinguishable', () => {
    const md = '# One\n- a\n---\n\n{{{extra}}}\n\n---\n# Mid\n- m\n---\n\n{{{extra}}}\n\n---\n# End\n- z';
    const { deck, identity } = compileDeck(md, { extra: '# Dyn\n- x' });
    expect(flatTitles(deck)).toEqual(['One', 'Dyn', 'Mid', 'Dyn', 'End']);
    const ids = flatScreenIds(identity);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[1]).toContain('extra');
    expect(ids[3]).toContain('extra');
  });

  it('nested fragments carry the placeholder chain and stay stable in place', () => {
    const md = '# One\n- a\n---\n\n{{{outer}}}\n\n---\n# End\n- z';
    const first = compileDeck(md, { outer: '# Outer\n\n{{{inner}}}', inner: '- deep' });
    const second = compileDeck(md, { outer: '# Outer renamed\n\n{{{inner}}}', inner: '- deep edited' });
    expect(second.identity).toEqual(first.identity);
    const panelIds = first.identity.sections[0]?.screens[1]?.panels ?? [];
    expect(panelIds.some((id) => id.includes('outer') && id.includes('inner'))).toBe(true);
  });

  it('inline fragments keep the authored panel identity', () => {
    const md = '# One\n- Before {{{extra}}} after\n- b';
    const first = compileDeck(md, { extra: '**bold**' });
    const second = compileDeck(md, { extra: '[link](https://example.com)' });
    expect(first.identity.sections[0]?.screens[0]?.panels).toHaveLength(2);
    expect(second.identity).toEqual(first.identity);
    expect(first.deck.sections[0]?.screens[0]?.panels).toHaveLength(2);
  });

  it('a plain deck compiles deep-equal to parseDeck and still carries identity', () => {
    const md = '# One\n- a\n---\n# Two\n- b';
    const { deck, identity } = compileDeck(md, {});
    expect(deck).toEqual(parseDeck(md));
    expect(flatScreenIds(identity)).toHaveLength(2);
  });
});

describe('fragment embedding (§12.10, issue #308)', () => {
  it('block fragments add sections, screens, and panels with legal markers', () => {
    const { deck } = compileDeck(INSERT_MD, {
      extra:
        '<!-- section: Dynamic -->\n<!-- reveal: step -->\n# Two\n- x\n- y\n---\n# Two B\n- q',
    });
    expect(deck.sections.map((section) => section.title)).toEqual([undefined, 'Dynamic']);
    expect(flatTitles(deck)).toEqual(['One', 'Two', 'Two B', 'Three']);
    const dynamic = deck.sections[1]?.screens[0];
    expect(dynamic?.reveal.mode).toBe('step');
    expect(dynamic?.panels).toHaveLength(2);
  });

  it('inline fragments cannot smuggle structure or markers', () => {
    const md = '# One\n- Before {{{extra}}} after\n- b';
    const { deck } = compileDeck(md, {
      extra: '# Heading\n- item\n---\n<!-- section: Evil -->\n> quote',
    });
    expect(deck.sections).toHaveLength(1);
    expect(deck.sections[0]?.title).toBeUndefined();
    expect(deck.sections[0]?.screens).toHaveLength(1);
    expect(deck.sections[0]?.screens[0]?.panels).toHaveLength(2);
    const text = deck.sections[0]?.screens[0]?.panels[0]?.text ?? '';
    expect(text).toContain('Heading');
    expect(text).not.toContain('Evil');
  });

  it('raw HTML and unsafe links/images inside fragments follow Markdown safety rules', () => {
    const { deck } = compileDeck(INSERT_MD, {
      extra:
        '# Two\n- <script>alert(1)</script> safe\n- [click](javascript:alert(1))\n- ![x](data:text/html;base64,AAAA)\n- <img src=x onerror=alert(1)>',
    });
    const html = deck.sections
      .flatMap((section) => section.screens)
      .flatMap((screen) => screen.panels)
      .flatMap((panel) => panel.blocks)
      .map((block) => block.html)
      .join('\n');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('javascript:');
    // Raw HTML is escaped text, never a live tag with handlers.
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('data:text/html');
    expect(html).toContain('safe');
  });

  it('missing fragment on first load renders empty with a diagnostic, never throws', () => {
    const { deck, diagnostics } = compileDeck(INSERT_MD, {});
    expect(flatTitles(deck)).toEqual(['One', 'Three']);
    expect(diagnostics.some((d) => d.code === 'missing-variable')).toBe(true);
  });

  it('non-string fragment values diagnose without leaking raw values', () => {
    const secret = 'sk-live-secret-value';
    const { deck, diagnostics } = compileDeck(INSERT_MD, {
      extra: { token: secret } as unknown as string,
    });
    expect(flatTitles(deck)).toEqual(['One', 'Three']);
    expect(diagnostics.some((d) => d.code === 'invalid-fragment-value')).toBe(true);
    expect(JSON.stringify(diagnostics)).not.toContain(secret);
  });

  it('last-good fragment is kept on invalid, cyclic, and oversized updates', () => {
    const good = compileDeck(INSERT_MD, { extra: '# Two\n- x' });
    const invalid = compileDeck(
      INSERT_MD,
      { extra: 42 as unknown as string },
      { lastGoodFragments: good.fragments },
    );
    expect(flatTitles(invalid.deck)).toEqual(['One', 'Two', 'Three']);
    expect(invalid.diagnostics.map((d) => d.code)).toContain('fragment-last-good');

    const cyclic = compileDeck(
      INSERT_MD,
      { extra: '{{{extra}}}' },
      { lastGoodFragments: good.fragments },
    );
    expect(flatTitles(cyclic.deck)).toEqual(['One', 'Two', 'Three']);
    expect(cyclic.diagnostics.map((d) => d.code)).toContain('fragment-cycle');
    expect(cyclic.diagnostics.map((d) => d.code)).toContain('fragment-last-good');

    const huge = compileDeck(
      INSERT_MD,
      { extra: `# Huge\n- ${'x'.repeat(250_000)}` },
      { lastGoodFragments: good.fragments },
    );
    expect(flatTitles(huge.deck)).toEqual(['One', 'Two', 'Three']);
    expect(huge.diagnostics.map((d) => d.code)).toContain('fragment-last-good');
  });

  it('missing or emptied fragments do not resurrect last-good content', () => {
    const good = compileDeck(INSERT_MD, { extra: '# Two\n- x' });
    const missing = compileDeck(INSERT_MD, {}, { lastGoodFragments: good.fragments });
    expect(flatTitles(missing.deck)).toEqual(['One', 'Three']);
    const emptied = compileDeck(INSERT_MD, { extra: '' }, { lastGoodFragments: good.fragments });
    expect(flatTitles(emptied.deck)).toEqual(['One', 'Three']);
    const nulled = compileDeck(
      INSERT_MD,
      { extra: null as unknown as string },
      { lastGoodFragments: good.fragments },
    );
    expect(flatTitles(nulled.deck)).toEqual(['One', 'Three']);
  });

  it('fragment cycles and excessive depth degrade to empty on first load', () => {
    const cyclic = compileDeck(INSERT_MD, { extra: '{{{extra}}}' });
    expect(flatTitles(cyclic.deck)).toEqual(['One', 'Three']);
    expect(cyclic.diagnostics.some((d) => d.code === 'fragment-cycle')).toBe(true);

    const values: Record<string, string> = {};
    for (let i = 0; i < 12; i++) values[`f${i}`] = `{{{f${i + 1}}}}`;
    values.f12 = '# Deep\n- x';
    const deep = compileDeck(INSERT_MD.replace('extra', 'f0'), values);
    expect(deep.diagnostics.some((d) => d.code === 'fragment-too-deep')).toBe(true);
    expect(flatTitles(deep.deck)).not.toContain('Deep');
  });

  it('oversized first-load fragments are capped, not rendered', () => {
    const { deck, diagnostics } = compileDeck(INSERT_MD, {
      extra: `# Huge\n- ${'x'.repeat(250_000)}`,
    });
    expect(flatTitles(deck)).not.toContain('Huge');
    expect(diagnostics.length).toBeGreaterThan(0);
  });
});
