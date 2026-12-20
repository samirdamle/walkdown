import { describe, expect, it } from 'vitest';
import { parseDeck } from '../src/parser.js';
import { renderStatic } from '../src/static.js';
import { screenThemeFromClasses } from '../src/tokens.js';

const screens = (md: string) => parseDeck(md).sections.flatMap((s) => s.screens);

describe('style scope by position (#416)', () => {
  it('document wins above first delimiter, whatever it is', () => {
    const deck = parseDeck('<!-- class: brand -->\n**** Opening\n# A\n* One\n***\n# B\n* Two\n');
    expect(deck.classNames).toEqual(['brand']);
    expect(screens('<!-- class: brand -->\n**** Opening\n# A\n* One\n***\n# B\n* Two\n').map(s=>s.classNames)).toEqual([['brand'],['brand']]);
    const deck2 = parseDeck('<!-- class: brand -->\n***\n# A\n* One\n***\n# B\n* Two\n');
    expect(deck2.classNames).toEqual(['brand']);
    expect(deck2.sections.flatMap(s=>s.screens).map(s=>s.classNames)).toEqual([['brand'],['brand']]);
  });
  it('above section scopes section only; above screen exactly one screen', () => {
    const md = '# A\n* One\n<!-- class: showcase -->\n**** Results\n# B\n* Two\n***\n# C\n* Three\n<!-- class: solo -->\n***\n# D\n* Four\n***\n# E\n* Five\n**** Next\n# F\n* Six\n';
    const deck = parseDeck(md);
    expect(deck.sections.map(s=>s.classNames)).toEqual([[],['showcase'],[]]);
    expect(deck.sections.flatMap(s=>s.screens).map(s=>s.classNames)).toEqual([[],['showcase'],['showcase'],['showcase','solo'],['showcase'],[]]);
  });
  it('inside screen scopes that screen; stacking outer to inner deduped', () => {
    const md = '<!-- class: brand shared -->\n**** S\n<!-- class: inside shared -->\n# A\n* One\n***\n# B\n* Two\n';
    expect(screens(md).map(s=>s.classNames)).toEqual([['brand','shared','inside'],['brand','shared']]);
  });
  it('panel run after heading preamble, later run, inline only', () => {
    const md = '# T\n<!-- class: dimmed -->\n* One\n* Two <!-- class: highlight -->\n<!-- class: late -->\n* Three\n* Four\n';
    expect(screens(md)[0]?.panels.map(p=>p.classNames)).toEqual([['dimmed'],['dimmed','highlight'],['dimmed','late'],['dimmed','late']]);
  });
  it('panel run does not leak next screen; class above ** runs following', () => {
    const md = '# A\n<!-- class: dimmed -->\n* One\n***\n# B\n* Two\n';
    expect(screens(md).map(s=>s.panels[0]?.classNames)).toEqual([['dimmed'],[]]);
    const md2 = 'One.\n<!-- class: hot -->\n**\nTwo.\n**\nThree.\n';
    expect(screens(md2)[0]?.panels.map(p=>p.classNames)).toEqual([[],['hot'],['hot']]);
  });
  it('columns: above region, above separator, inside column, panel run ends column', () => {
    const md = '# T\n<!-- class: region -->\n:::: 1:1\n<!-- class: col-a -->\n<!-- class: pa -->\n* A1\n* A2\n<!-- class: col-b -->\n:::\n* B1\n* B2\n::::\n';
    // col-a inside first column; pa after it is also inside-column position before content -> column stack
    const screen = screens(md)[0]!;
    expect(screen.layout?.[0]?.classNames).toEqual(['region']);
    expect(screen.layout?.[0]?.columns.map(c=>c.classNames)).toEqual([['col-a','pa'],['col-b']]);
    const html = renderStatic(parseDeck(md));
    expect(html).toContain('wd-static-layout-region region');
    expect(html).toContain('wd-static-layout-column col-b');
  });
  it('panel run inside column ends at separator', () => {
    const md = '# T\n::::\n* A0\n<!-- class: pa -->\n* A1\n:::\n* B1\n::::\n';
    expect(screens(md)[0]?.panels.map(p=>p.classNames)).toEqual([[],['pa'],[]]);
  });
  it('panel-class removed with diagnostic, ignored', () => {
    const deck = parseDeck('<!-- reveal: step; panel-class: dimmed -->\n# T\n* One\n');
    expect(deck.sections[0]?.screens[0]?.panels[0]?.classNames).toEqual([]);
    expect(deck.diagnostics?.map(d=>d.code)).toContain('panel-class-removed');
    expect(deck.diagnostics?.[0]?.message).toContain('<!-- class:');
  });
  it('innermost theme pin wins; same scope theme order tie', () => {
    const md = '<!-- class: wd-theme--rose -->\n**** S\n<!-- class: wd-theme--ocean -->\n# A\n* One\n***\n# B\n* Two\n';
    const ss = screens(md);
    expect(ss[0]?.classNames).toContain('wd-theme--ocean');
    expect(ss[0]?.classNames).not.toContain('wd-theme--rose');
    expect(screenThemeFromClasses(ss[0]!.classNames)).toBe('ocean');
    expect(screenThemeFromClasses(ss[1]!.classNames)).toBe('rose');
    const same = screens('<!-- class: wd-theme--ocean wd-theme--terracotta -->\n# A\n* One\n');
    expect(screenThemeFromClasses(same[0]!.classNames)).toBe('terracotta');
  });
  it('reveal class obeys position inside screen and before panel', () => {
    expect(screens('<!-- reveal: step; class: hero -->\n# A\n* One\n')[0]?.classNames).toEqual(['hero']);
    expect(screens('# A\n* One\n<!-- reveal: effect: zoom-in; class: hot -->\n* Two\n* Three\n')[0]?.panels.map(p=>p.classNames)).toEqual([[],['hot'],['hot']]);
  });
  it('zero-container scope warns, classes apply nowhere (#416 Q9)', () => {
    const cases: Array<[string, string]> = [
      ['# A\n* One\n<!-- class: ghost -->\n***\n', 'ghost'],
      ['# A\n* One\n<!-- class: ghost -->\n**** Empty\n', 'ghost'],
      [
        '# A\n* One\n<!-- class: ghost -->\n**** Empty\n<!-- class: real -->\n**** Real\n# B\n* Two\n',
        'ghost',
      ],
      ['# A\n* One\n<!-- class: ghost -->\n', 'ghost'],
      ['<!-- class: ghost -->\n', 'ghost'],
      ['# A\n<!-- class: ghost -->\n::::\n::::\n* One\n', 'ghost'],
      ['# A\n::::\n* One\n<!-- class: ghost -->\n:::\n::::\n', 'ghost'],
      ['# A\n* One\n***\n<!-- class: ghost -->\n***\n# B\n* Two\n', 'real-screen-scope'],
    ];
    for (const [md, marker] of cases.slice(0, 7)) {
      const deck = parseDeck(md);
      const diag = deck.diagnostics?.filter((d) => d.code === 'style-scope-empty') ?? [];
      expect(diag, md).toHaveLength(1);
      expect(diag[0]?.severity).toBe('warning');
      expect(diag[0]?.message).toContain(marker);
      const all = [
        ...deck.classNames,
        ...deck.sections.flatMap((s) => [
          ...s.classNames,
          ...s.screens.flatMap((x) => [...x.classNames, ...x.panels.flatMap((p) => p.classNames)]),
        ]),
      ];
      expect(all).not.toContain('ghost');
    }
    // Above a screen delimiter is a real scope, never zero-container.
    const ok = parseDeck(cases[7]![0]);
    expect(ok.diagnostics).toBeUndefined();
    expect(ok.sections.flatMap((s) => s.screens)[1]?.classNames).toEqual(['ghost']);
    // A scope that lands somewhere never warns.
    expect(parseDeck('# A\n<!-- class: dimmed -->\n* One\n').diagnostics).toBeUndefined();
  });

  it('scope chips only when requested, origins labelled outer to inner (#416 Q9)', () => {
    const md =
      '<!-- class: brand -->\n**** Opening\n# A\n* One\n<!-- class: showcase -->\n**** Results\n<!-- class: hero -->\n# B\n<!-- class: dimmed -->\n* Two <!-- class: highlight -->\n';
    const deck = parseDeck(md);
    expect(renderStatic(deck)).not.toContain('wd-scope-chip');
    const html = renderStatic(deck, { scopeChips: true });
    expect(html).toContain(
      '<p class="wd-scope-chip" data-scope="screen">scope — document: brand · section: showcase · screen: hero</p>',
    );
    expect(html).toContain(
      '<p class="wd-scope-chip" data-scope="panel">scope — panel: dimmed highlight</p>',
    );
    // A screen/panel with no classes gets no chip.
    expect(html.match(/wd-scope-chip/g)).toHaveLength(3);
  });

  it('fenced class comment literal', () => {
    const deck = parseDeck('# A\n```\n<!-- class: nope -->\n```\n* One\n');
    expect(deck.classNames).toEqual([]);
    expect(deck.sections[0]?.screens[0]?.panels.flatMap(p=>p.classNames)).toEqual([]);
  });
});
