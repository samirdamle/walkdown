import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileDeck } from '../src/compile.js';
import { flatScreens, totalSteps } from '../src/model.js';

/**
 * The first real deck (spec §9): a deck explaining Walkdown
 * itself. The parser must produce this exact model.
 */
const SAMPLE_DECK = readFileSync(new URL('../../../examples/walkdown-itself.md', import.meta.url), 'utf8');

describe('examples/walkdown-itself.md', () => {
  // Compiled, not just parsed: the Variables section (issue
  // #411) resolves from its frontmatter defaults, exactly as
  // the demo renders it.
  const deck = compileDeck(SAMPLE_DECK).deck;
  const screens = flatScreens(deck);

  it('parses to 31 screens in 8 Sections', () => {
    expect(screens).toHaveLength(31);
    expect(deck.sections.map((s) => s.title)).toEqual(['Intro', 'How it works', 'Walking', 'Customize', 'Examples', 'Themes', 'Layout', 'Variables']);
    expect(deck.sections.map((s) => s.screens.length)).toEqual([3, 4, 3, 6, 7, 4, 2, 2]);
  });

  it('parses to 105 panels and 104 steps', () => {
    const panelCount = screens.reduce((sum, s) => sum + s.panels.length, 0);
    expect(panelCount).toBe(105);
    expect(totalSteps(deck)).toBe(104);
  });

  it('showcases each delimiter symbol once in the Layout section (issue #382, D12)', () => {
    const [symbols, columns] = screens.slice(27, 29);
    expect(deck.sections[6]?.title).toBe('Layout');
    // **** section + *** screen + * panels, then - plain list,
    // --- rule, and a **-separated multi-block panel.
    expect(symbols?.panels.map((p) => [p.kind, p.plainList ?? false])).toEqual([
      ['text', false],
      ['text', false],
      ['text', true],
      ['text', false],
      ['text', false],
      ['hr', false],
      ['text', false],
    ]);
    expect(symbols?.panels[6]?.blocks).toHaveLength(2);
    // :::: 2:1 region, ::: separator, reveal-all second column,
    // full-width panel after the region.
    expect(columns?.layout).toHaveLength(1);
    expect(columns?.layout?.[0]?.shares).toEqual([2, 1]);
    expect(columns?.layout?.[0]?.columns.map((c) => c.panels.length)).toEqual([1, 2]);
    expect(columns?.layout?.[0]?.columns[1]?.revealAll).toBe(true);
    expect(columns?.panels).toHaveLength(4);
  });

  it('showcases deck variables resolved from defaults (issue #411)', () => {
    const [values, embedded] = screens.slice(29);
    expect(deck.sections[7]?.title).toBe('Variables');
    // {{audience}} resolved from the frontmatter default;
    // the code span and the escaped form stay literal.
    expect(values?.panels[0]?.text).toContain('Hello, reader');
    expect(values?.panels[1]?.blocks[0]?.html).toContain('<code>{{audience}}</code>');
    expect(values?.panels[1]?.text).toContain('{{audience}} escaped stays literal');
    expect(values?.panels[2]?.text).toContain('Markdown mode (M)');
    // {{{highlight}}} embedded two panels from the declared
    // Markdown default, ahead of the two authored panels.
    expect(embedded?.panels).toHaveLength(4);
    expect(embedded?.panels[0]?.text).toContain('arrived from a Markdown variable');
    expect(embedded?.panels[1]?.text).toContain('Swap the value');
    // No unresolved placeholder reaches the reader: the only
    // braces left are the literal code/escaped samples above.
    const allText = screens.map((s) => s.panels.map((panel) => panel.text).join(' ')).join(' ');
    expect(allText).not.toContain('{{{');
    expect(allText).not.toContain('Hello, {{');
  });

  it('the shortcuts screen carries a second, wide table sample (issue #358)', () => {
    const screen = screens[9];
    expect(screen?.title).toBe('Shortcuts at a glance');
    // One column, so both table panels span the content width
    // on desktop; the wide one scrolls sideways on a phone.
    expect(screen?.maxColumns).toBe(1);
    expect(screen?.panels).toHaveLength(2);
    const [first, wide] = screen?.panels ?? [];
    // The original three-column table is unchanged.
    expect(first?.blocks[0]?.html).toContain('<th scope="col">When</th>');
    expect(wide?.text).toContain('drag this wider table sideways');
    const wideHtml = wide?.blocks.map((b) => b.html).join('') ?? '';
    expect(wideHtml.match(/<th scope="col">/g)).toHaveLength(7);
    expect(wideHtml).toContain('<th scope="col">Presentation</th>');
    expect(wideHtml).toContain('<th scope="col">Remember</th>');
  });

  it('every multi-sentence panel renders one sentence per line (issue #336)', () => {
    // The deck uses the backslash hard break (§3.2): each
    // sentence after the first starts on a new line in the same
    // panel — 52 breaks in all, and the totals above are
    // unchanged, so no sentence became a panel of its own.
    // Each break renders as `<br><br>` (issue #341): a line
    // break plus one blank line — so the count below counts
    // break pairs, not single `<br>`s.
    const breaks = screens.map((s) =>
      s.panels.reduce(
        (sum, p) => sum + p.blocks.reduce((n, b) => n + (b.html.match(/<br><br>/g) ?? []).length, 0),
        0,
      ),
    );
    expect(breaks).toEqual([0, 1, 3, 2, 0, 0, 7, 3, 3, 0, 3, 2, 3, 2, 2, 4, 0, 0, 0, 2, 0, 3, 0, 1, 1, 2, 2, 1, 2, 2, 1]);
    expect(breaks.reduce((a, b) => a + b, 0)).toBe(52);
    // Spot checks: a two-sentence panel, a three-sentence one
    // on the long screen, and a break inside a link-heavy panel.
    expect(screens[1]?.panels[2]?.blocks[0]?.html).toBe(
      '<p>A deck is a plain Markdown file.<br><br>Read it as a document, or walk it as a presentation.</p>',
    );
    expect(screens[6]?.panels[0]?.blocks[0]?.html).toBe(
      '<p>A screen has a height, and sometimes the content is taller than it.<br><br>Walkdown does not shrink the words until they are unreadable, and it does not cut anything off.</p>',
    );
    expect(screens[23]?.panels[2]?.blocks[0]?.html).toContain(
      'lands back here on this section.<br><br>The next three screens are pinned',
    );
    // The fenced example deck is literal code, not sentences:
    // no break leaked into it.
    expect(screens[14]?.panels[1]?.blocks[0]?.html).not.toContain('<br>');
    // And the plain-text estimate carries no phantom backslash
    // per break: the fit text joins the sentences with a space.
    expect(screens[1]?.panels[2]?.text).toBe(
      'A deck is a plain Markdown file. Read it as a document, or walk it as a presentation.',
    );
  });

  it('the hero screen carries speaker notes; no other screen does (issue #162)', () => {
    expect(screens[0]?.notes).toBe(
      'Welcome the room: this deck explains Walkdown itself. The whole deck is one Markdown file — this screen is its first line.',
    );
    expect(screens.slice(1).map((s) => s.notes)).toEqual(Array(30).fill(undefined));
  });

  it('no screen carries a background override — the cover wears the Ocean theme like every other screen (issue #400)', () => {
    expect(screens.map((s) => s.background)).toEqual(Array(31).fill(undefined));
  });

  it('has the right panel counts per screen', () => {
    expect(screens.map((s) => s.panels.length)).toEqual([1, 3, 3, 6, 3, 2, 8, 3, 5, 2, 3, 3, 4, 4, 3, 3, 3, 3, 2, 3, 2, 3, 3, 3, 3, 3, 3, 7, 4, 3, 4]);
  });

  it('has the right screen titles', () => {
    expect(screens.map((s) => s.title)).toEqual([
      'Walkdown',
      'What it is',
      'Screens, not slides',
      'Bullets become panels',
      'The punchline first',
      'Lists inside panels',
      'When a screen is too tall',
      'Next and Previous',
      'Scroll or advance, never both',
      'Shortcuts at a glance',
      'Defaults, then overrides',
      'Make it look like yours',
      'Make it move',
      'Make it yours',
      'The smallest deck',
      'Your first deck',
      'Links in the text',
      'Pictures in the deck',
      'A video, right here',
      'A screen of its own',
      'Back to default',
      'Built in themes',
      'One panel, standing out',
      'Three palettes, settled',
      'Ocean',
      'Rose',
      'Terracotta',
      'One hierarchy, by count',
      'Columns, authored',
      'One deck, many audiences',
      'Markdown, embedded',
    ]);
  });

  it('the shortcuts screen opens with one table panel with a caption (issue #338)', () => {
    const screen = screens[9];
    expect(screen?.title).toBe('Shortcuts at a glance');
    expect(screen?.panels).toHaveLength(2);
    const panel = screen?.panels[0];
    expect(panel?.kind).toBe('table');
    expect(panel?.blocks).toHaveLength(1);
    expect(panel?.blocks[0]?.type).toBe('table');
    expect(panel?.blocks[0]?.html).toBe(
      '<div class="wd-table"><table><caption>Shortcuts at a glance</caption>' +
        '<thead><tr><th scope="col">Key</th><th scope="col">Action</th><th scope="col">When</th></tr></thead>' +
        '<tbody><tr><td>Right arrow</td><td>Next step</td><td>Always</td></tr>' +
        '<tr><td>Left arrow</td><td>Previous step</td><td>Always</td></tr>' +
        '<tr><td>O</td><td>All screens</td><td>Not blanked</td></tr>' +
        '<tr><td>M</td><td>Markdown mode</td><td>Not blanked</td></tr></tbody></table></div>',
    );
    // The panel's text is the cell text, separator excluded:
    // the fit counts the words, not the `|` or `***` syntax.
    expect(panel?.text).toBe(
      'Key Action When Right arrow Next step Always Left arrow Previous step Always O All screens Not blanked M Markdown mode Not blanked',
    );
  });

  it('resolves the frontmatter defaults', () => {
    expect(deck.title).toBe('Walkdown');
    expect(deck.author).toBe('Samir Damle');
    expect(deck.theme).toBe('ocean');
    // No `controls:` in the deck: the demo runs on the default.
    expect(deck.controls).toBe('auto');
    expect(deck.stylesheets).toEqual([
      'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;700&family=Merriweather:wght@700;900&display=swap',
      './walkdown-theme.css',
    ]);
    // Screen 2 has no marker: deck defaults apply (step, fade-in, 500ms).
    expect(screens[1]?.reveal).toEqual({ mode: 'step', sequence: [0, 1, 2], effect: 'fade-in', durationMs: 500, direction: 'left' });
  });

  it('the "Screens, not slides" screen is a stack pile, dismissing left', () => {
    // Screen 3 (index 2) is the stack demo (§4.2): three short
    // uniform panels, and the third panel says the panels are
    // the cards you see. Deck totals are unchanged: the effect
    // is a layout, not a new screen.
    expect(screens[2]?.title).toBe('Screens, not slides');
    expect(screens[2]?.panels).toHaveLength(3);
    expect(screens[2]?.reveal).toEqual({ mode: 'step', sequence: [0, 1, 2], effect: 'stack', durationMs: 500, direction: 'left' });
  });

  it('the hero screen reveals all, with the hero class', () => {
    expect(screens[0]?.reveal.mode).toBe('all');
    expect(screens[0]?.classNames).toEqual(['hero']);
    expect(screens[0]?.panels).toHaveLength(1);
    // The hero panel is one grouped panel: an h2 lead-in plus
    // the paragraph (§2.5) — the screen stays a 1-panel hero.
    const panel = screens[0]?.panels[0];
    expect(panel?.blocks).toHaveLength(2);
    expect(panel?.blocks[0]?.type).toBe('heading');
    expect(panel?.blocks[0]?.html).toBe('<h2>Walkdown</h2>');
    expect(panel?.blocks[1]?.type).toBe('paragraph');
    expect(panel?.blocks[1]?.html).toContain('Simple, magical presentation from Markdown');
    expect(panel?.text).toContain('Walkdown');
    expect(panel?.text).toContain('Simple, magical presentation from Markdown');
  });

  it('the punchline screen reveals in sequence 3, 1, 2', () => {
    expect(screens[4]?.reveal.sequence).toEqual([2, 0, 1]);
    expect(screens[4]?.reveal.effect).toBe('fade-in');
    expect(screens[4]?.reveal.durationMs).toBe(1000);
  });

  it('nested lists stay inside their parent panel', () => {
    const panels = screens[5]?.panels ?? [];
    expect(panels).toHaveLength(2);
    expect(panels[0]?.blocks[0]?.html).toContain('A nested list stays inside its panel.');
    expect(panels[0]?.blocks[0]?.html).toContain('It never becomes a panel of its own.');
  });

  it('the long screen is 8 panels — it scrolls internally, it is not split', () => {
    expect(screens[6]?.panels).toHaveLength(8);
    expect(screens[6]?.title).toBe('When a screen is too tall');
    // The type floor is 14px since PR #58 (was 12px) — the deck
    // copy says so too (issue #64).
    expect(screens[6]?.panels[2]?.text).toContain('Type never goes below 14 pixels');
    expect(screens[6]?.panels[2]?.text).not.toContain('12 pixels');
  });

  it('the last Section overrides to slide-in at 250ms with the dark class', () => {
    expect(deck.sections[3]?.classNames).toEqual(['dark']);
    expect(screens[10]?.reveal).toEqual({ mode: 'step', sequence: [0, 1, 2], effect: 'slide-in', durationMs: 250, direction: 'left' });
    // Screen 11 inherits the Section override (its own marker sets
    // only the step reveal, no effect/duration)…
    expect(screens[11]?.reveal.effect).toBe('slide-in');
    expect(screens[11]?.reveal.durationMs).toBe(250);
    // …and inherits the Section's `dark` class (§11.3 cascade — the
    // accent/big demo was removed in #61, so the inherited class is
    // its only one). The whole Customize section carries it.
    expect(screens[11]?.classNames).toEqual(['dark']);
    expect(screens.slice(10, 16).map((s) => s.classNames)).toEqual([
      ['dark'],
      ['dark'],
      ['dark'],
      ['dark'],
      ['dark'],
      ['dark'],
    ]);
    // The smallest-deck screen (#65) sits in this Section too, so it
    // gains the class as well — no marker of its own needed.
    expect(screens[14]?.classNames).toEqual(['dark']);
    // Outside the Section, only the hero has a class of its own.
    expect(screens[0]?.classNames).toEqual(['hero']);
    expect(screens.slice(1, 10).map((s) => s.classNames)).toEqual([[], [], [], [], [], [], [], [], []]);
    expect(screens[11]?.panels.every((p) => p.classNames.length === 0)).toBe(true);
  });

  it('the effects screen gives each panel its own effect', () => {
    const screen = screens[12];
    expect(screen?.title).toBe('Make it move');
    expect(screen?.panels).toHaveLength(4);
    // fade-in, slide-in, zoom-in on the first three panels; the
    // fourth carries no marker and inherits the Section's slide-in.
    expect(screen?.panels.map((p) => p.effect)).toEqual(['fade-in', 'slide-in', 'zoom-in', undefined]);
    expect(screen?.panels.every((p) => p.durationMs === undefined)).toBe(true);
    // The screen itself keeps the Section override (slide-in, 250ms).
    expect(screen?.reveal.effect).toBe('slide-in');
    expect(screen?.reveal.durationMs).toBe(250);
  });

  it('the customization screen shows a styling sample and a live animation sample', () => {
    const screen = screens[13];
    expect(screen?.title).toBe('Make it yours');
    expect(screen?.panels).toHaveLength(4);
    // The screen keeps the Section override (step, slide-in, 250ms).
    expect(screen?.reveal).toEqual({ mode: 'step', sequence: [0, 1, 2, 3], effect: 'slide-in', durationMs: 250, direction: 'left' });
    const panels = screen?.panels ?? [];
    // Styling sample: the backticked phrase renders as inline code,
    // which carries the highlighted background — no deck CSS needed.
    expect(panels[1]?.blocks[0]?.html).toContain('<code>custom styling using CSS</code>');
    // Animation sample as code: the comment is fenced, so it is
    // DISPLAYED as a code panel, not consumed as a marker — the
    // screen still has exactly 4 panels and its reveal is untouched.
    const code = panels[2]?.blocks[0];
    expect(code?.type).toBe('code');
    expect(code?.markdown).toContain('<!-- reveal: effect: zoom-in; duration: 1s -->');
    expect(code?.html).toContain('&lt;!-- reveal: effect: zoom-in; duration: 1s --&gt;');
    // Animation sample live: the same marker, for real, on the last
    // panel — a slow (1s) zoom-in, noticeably slower than the 500ms
    // deck default and the 250ms Section override.
    expect(panels[3]?.effect).toBe('zoom-in');
    expect(panels[3]?.durationMs).toBe(1000);
    // The first three panels carry no per-panel marker.
    expect(panels.slice(0, 3).map((p) => p.effect)).toEqual([undefined, undefined, undefined]);
    expect(panels.slice(0, 3).every((p) => p.durationMs === undefined)).toBe(true);
  });

  it('the smallest deck screen shows a minimal sample deck as code', () => {
    const screen = screens[14];
    expect(screen?.title).toBe('The smallest deck');
    expect(screen?.panels).toHaveLength(3);
    // No screen marker: the Section override applies (step, slide-in, 250ms).
    expect(screen?.reveal).toEqual({ mode: 'step', sequence: [0, 1, 2], effect: 'slide-in', durationMs: 250, direction: 'left' });
    const panels = screen?.panels ?? [];
    // Intro and closing panels carry the framing copy.
    // (Panel text is plain text: the hyphen in "twenty-two"
    // becomes a space, so assert on the unhyphenated words.)
    expect(panels[0]?.text).toContain('Copy it into a file, walk it');
    expect(panels[2]?.text).toContain('smallest deck that still shows how it works');
    // The sample itself is displayed as code, verbatim — its `***`
    // lines and `<!-- ... -->` comment lines are inert text inside
    // the fence, so they create no extra screen or panel.
    const sample = [
      '---',
      'title: My first walkdown',
      'defaults:',
      '  reveal: step',
      '  effect: fade-in',
      '---',
      '',
      '<!-- section: Start -->',
      '',
      '# Hello',
      '',
      '* One bullet is one panel.',
      '* The walk reveals them one step at a time.',
      '',
      '***',
      '',
      '# One more screen',
      '',
      '<!-- reveal: effect: slide-in; duration: 1s -->',
      '',
      '* Three asterisks start a new screen.',
      '* Headings do not.',
    ].join('\n');
    const code = panels[1]?.blocks[0];
    expect(code?.type).toBe('code');
    expect(code?.markdown).toBe('```markdown\n' + sample + '\n```');
    expect(code?.html).toContain('&lt;!-- section: Start --&gt;');
    expect(code?.html).toContain('&lt;!-- reveal: effect: slide-in; duration: 1s --&gt;');
    // A code panel's text is empty (plainText strips fenced code),
    // so the fit estimator does not count the sample's lines.
    expect(panels[1]?.text).toBe('');
  });

  it('extracts the trailing CSS block as the deck stylesheet', () => {
    expect(deck.styles).toContain('.hero');
    // The accent/big demo was removed in #61: no border rule, no
    // bigger-type rule — and the green in the old accent rule was the
    // deck's own copy of the theme accent, not the theme itself.
    expect(deck.styles).not.toContain('.accent');
    expect(deck.styles).not.toContain('.big');
    expect(deck.styles).not.toContain('#2E7D6B');
  });

  it('the deck stylesheet left-aligns the hero; fonts come from theme tokens (issue #397)', () => {
    expect(deck.styles).toContain('.hero');
    expect(deck.styles).toContain('text-align: left;');
    expect(deck.styles).not.toContain('text-align: center;');
    // No deck font override: Merriweather headings and Inter
    // body are the theme-token defaults in every theme; the
    // deck only loads the families via frontmatter.
    expect(deck.styles).not.toContain('Open Sans');
    expect(deck.styles).not.toContain(".wd-deck {\n  --wd-font-family-body");
  });

  it('the Examples section adds seven screens, and only the showcase one carries a screen class (issue #155)', () => {
    expect(deck.sections[4]?.title).toBe('Examples');
    expect(deck.sections[4]?.screens.map((s) => s.title)).toEqual([
      'Links in the text',
      'Pictures in the deck',
      'A video, right here',
      'A screen of its own',
      'Back to default',
      'Built in themes',
      'One panel, standing out',
    ]);
    expect(deck.sections[4]?.screens.map((s) => s.panels.length)).toEqual([3, 3, 2, 3, 2, 3, 3]);
    // The Examples section sets no class of its own: the first
    // three screens, the revert screen and the themes screen
    // carry none, and the showcase screen's class is its own.
    expect(screens.slice(16, 19).map((s) => s.classNames)).toEqual([[], [], []]);
    expect(screens[19]?.classNames).toEqual(['showcase']);
    expect(screens[20]?.classNames).toEqual([]);
    expect(screens[21]?.classNames).toEqual([]);
    expect(screens[22]?.classNames).toEqual([]);
    // Deck defaults apply to the whole section (step, fade-in,
    // 500ms) — the showcase screen's marker sets only its class.
    expect(screens[19]?.reveal).toEqual({ mode: 'step', sequence: [0, 1, 2], effect: 'fade-in', durationMs: 500, direction: 'left' });
    expect(screens[20]?.reveal).toEqual({ mode: 'step', sequence: [0, 1], effect: 'fade-in', durationMs: 500, direction: 'left' });
    expect(screens[21]?.reveal).toEqual({ mode: 'step', sequence: [0, 1, 2], effect: 'fade-in', durationMs: 500, direction: 'left' });
    expect(screens[22]?.reveal).toEqual({ mode: 'step', sequence: [0, 1, 2], effect: 'fade-in', durationMs: 500, direction: 'left' });
  });

  it('the per-panel screen dims every panel and highlights exactly one, by its own class (issue #165)', () => {
    const screen = screens[22];
    expect(screen?.title).toBe('One panel, standing out');
    expect(screen?.panels).toHaveLength(3);
    // The screen's `panel-class: dimmed` lands on all three
    // panels; the middle panel's own `class: highlight` — an
    // inline marker on the bullet — composes after it, and the
    // neighbours carry no trace of it.
    expect(screen?.panels.map((p) => p.classNames)).toEqual([['dimmed'], ['dimmed', 'highlight'], ['dimmed']]);
    // The marker never reaches the panel's text or HTML: the
    // middle panel's words are its own copy, not the marker.
    expect(screen?.panels[1]?.text).toContain('carries its own class');
    expect(screen?.panels[1]?.blocks[0]?.html).not.toContain('<!--');
    // The deck stylesheet defines both rules, the highlight
    // after the dim — so on opacity, the property they both
    // set, the panel's own class wins (equal specificity,
    // later wins).
    expect(deck.styles).toContain('.wd-panel.dimmed');
    expect(deck.styles).toContain('opacity: 0.45;');
    expect(deck.styles).toContain('.wd-panel.highlight');
    expect(deck.styles.indexOf('.wd-panel.highlight')).toBeGreaterThan(deck.styles.indexOf('.wd-panel.dimmed'));
    expect(deck.styles).toContain('opacity: 1;');
  });

  it('the built-in themes screen names the three new themes, and the deck itself runs on ocean (issue #164)', () => {
    const screen = screens[21];
    expect(screen?.title).toBe('Built in themes');
    expect(screen?.panels).toHaveLength(3);
    // One panel per new theme, each naming its frontmatter value.
    expect(screen?.panels[0]?.text).toContain('theme: ocean');
    expect(screen?.panels[1]?.text).toContain('theme: rose');
    expect(screen?.panels[2]?.text).toContain('theme: terracotta');
    // The ocean panel says so: the deck renders in ocean, so the
    // reader is looking at the theme it describes.
    expect(screen?.panels[0]?.text).toContain('The theme you are looking at');
    // A class still wins over the theme: the showcase screen two
    // back keeps its own palette, and this screen (no class)
    // renders in the deck theme.
    expect(screens[19]?.classNames).toEqual(['showcase']);
    expect(screen?.classNames).toEqual([]);
  });

  it('the Themes section documents the three settled palettes with values, ratios, and preview links (issues #215, #218, #223, #226, #227, #241, #243)', () => {
    // Appended at the end, so every earlier screen keeps its
    // position: the section is last, with four screens.
    expect(deck.sections[5]?.title).toBe('Themes');
    expect(deck.sections[5]?.screens.map((s) => s.title)).toEqual([
      'Three palettes, settled',
      'Ocean',
      'Rose',
      'Terracotta',
    ]);
    expect(deck.sections[5]?.screens.map((s) => s.panels.length)).toEqual([3, 3, 3, 3]);
    // The intro names the settled pair and the three settled
    // palettes, and links all three previews.
    const intro = screens[23];
    // The preview links deep-link back to this intro screen
    // (issue #218): a bare `?theme=` reloads the deck at the
    // cover, so the repaint was invisible until the reader
    // advanced past it. The target is derived from the
    // parsed deck, not hardcoded — if the section moves, the
    // links must move with it and this test says so.
    const introIndex = screens.findIndex((s) => s.title === 'Three palettes, settled');
    expect(introIndex).toBe(23);
    const deepLink = `#/${introIndex + 1}/1`;
    expect(intro?.panels[0]?.text).toContain('light');
    expect(intro?.panels[0]?.text).toContain('dark');
    expect(intro?.panels[1]?.text).toContain('ocean');
    expect(intro?.panels[1]?.text).toContain('rose');
    expect(intro?.panels[1]?.text).toContain('terracotta');
    // Refined in #226: terracotta is dark now, not light.
    // Reworked in #227: ocean is light again, from Samir's photo.
    // Settled in #240 (issue #241): the three are settled as of
    // 2026-12-05, and future updates may change them. Panel `.text`
    // turns the hyphens in the date into spaces, so the exact date
    // is pinned in the HTML, like the hex values below.
    expect(intro?.panels[1]?.text).toContain('a light ocean');
    expect(intro?.panels[1]?.text).toContain('a dark terracotta');
    expect(intro?.panels[1]?.blocks[0]?.html).toContain('settled as of 2026-12-05');
    expect(intro?.panels[1]?.text).toContain('future updates may change them');
    expect(intro?.panels[2]?.blocks[0]?.html).toContain(`<a href="?theme=ocean${deepLink}">ocean</a>`);
    expect(intro?.panels[2]?.blocks[0]?.html).toContain(`<a href="?theme=rose${deepLink}">rose</a>`);
    expect(intro?.panels[2]?.blocks[0]?.html).toContain(`<a href="?theme=terracotta${deepLink}">terracotta</a>`);
    // Issue #400: the cover has no background override of its
    // own — it wears the deck theme like every other screen.
    expect(intro?.panels[2]?.text).toContain('the cover wears the deck theme like every other screen');
    // Each theme screen carries its palette values and its
    // recomputed contrast ratios, plus its own preview link.
    // (Panel `.text` strips the `#` from hex codes; the HTML
    // keeps the code spans, so the values are pinned there.)
    // Reworked in #223: ocean went dark, forest became rose,
    // sunset was renamed terracotta — the values below are the
    // new palettes, not the #215 ones. Refined in #226:
    // terracotta went dark and monospaced, rose's panel
    // borders went 2px. Reworked in #227: ocean went light
    // again, from Samir's photo.
    const [ocean, rose, terracotta] = [screens[24], screens[25], screens[26]];
    expect(ocean?.panels[0]?.blocks[0]?.html).toContain('<code>#A9DCD8</code>');
    expect(ocean?.panels[1]?.blocks[0]?.html).toContain('<code>#005270</code>');
    expect(ocean?.panels[2]?.text).toContain('ink 8.0:1, accent 5.7:1, muted 5.8:1');
    expect(ocean?.panels[2]?.blocks[0]?.html).toContain(`<a href="?theme=ocean${deepLink}">Preview ocean</a>`);
    expect(rose?.panels[0]?.blocks[0]?.html).toContain('<code>#FCEEF1</code>');
    expect(rose?.panels[1]?.blocks[0]?.html).toContain('<code>#9E294B</code>');
    expect(rose?.panels[1]?.text).toContain('2px');
    expect(rose?.panels[2]?.text).toContain('ink 9.4:1, accent 6.5:1, muted 6.6:1');
    expect(rose?.panels[2]?.blocks[0]?.html).toContain(`<a href="?theme=rose${deepLink}">Preview rose</a>`);
    expect(terracotta?.panels[0]?.blocks[0]?.html).toContain('<code>#4B200C</code>');
    expect(terracotta?.panels[0]?.text).toContain('Merriweather');
    expect(terracotta?.panels[1]?.blocks[0]?.html).toContain('<code>#ECB185</code>');
    expect(terracotta?.panels[2]?.text).toContain('ink 12.7:1, accent 7.4:1, muted 7.9:1');
    expect(terracotta?.panels[2]?.blocks[0]?.html).toContain(`<a href="?theme=terracotta${deepLink}">Preview terracotta</a>`);
    // Issue #316: each palette screen is pinned to its own
    // theme with a built-in theme class, reveal behaviour
    // unchanged (step, the deck default), and the preview
    // copy no longer claims the whole deck re-paints.
    expect(ocean?.classNames).toEqual(['wd-theme--ocean']);
    expect(rose?.classNames).toEqual(['wd-theme--rose']);
    expect(terracotta?.classNames).toEqual(['wd-theme--terracotta']);
    for (const screen of [ocean, rose, terracotta]) {
      expect(screen?.reveal.mode).toBe('step');
    }
    expect(intro?.panels[2]?.text).toContain('keep their themes whatever the central theme is');
    expect(intro?.panels[2]?.text).not.toContain('whole deck re-paints');
    // No deck font override for pinned screens: Merriweather/
    // Inter are the token defaults in every theme (#397).
    expect(deck.styles).not.toContain('.wd-screen.wd-theme--ocean');
    // The section documents the palettes; it does not change
    // the deck's own theme — the deck still opens in ocean.
    expect(deck.theme).toBe('ocean');
  });

  it('the links screen exercises plain, titled, and balanced-paren links (issues #106, #107)', () => {
    const screen = screens[16];
    expect(screen?.title).toBe('Links in the text');
    expect(screen?.panels).toHaveLength(3);
    const html = screen?.panels.map((p) => p.blocks[0]?.html ?? '');
    expect(html[0]).toContain('<a href="https://github.com/samirdamle/walkdown">Walkdown on GitHub</a>');
    expect(html[1]).toContain('<a href="https://github.com/samirdamle/walkdown/blob/develop/docs/spec.md" title="Walkdown spec">the Walkdown spec</a>');
    expect(html[2]).toContain('<a href="https://en.wikipedia.org/wiki/PC_(personal_computer)">PC (personal computer)</a>');
  });

  it('the images screen exercises plain, titled, and balanced-paren images (issues #124, #126, #128)', () => {
    const screen = screens[17];
    expect(screen?.title).toBe('Pictures in the deck');
    expect(screen?.panels).toHaveLength(3);
    const html = screen?.panels.map((p) => p.blocks[0]?.html ?? '');
    expect(html[0]).toContain('<img alt="A random photograph" src="https://picsum.photos/seed/walkdown/800/500">');
    expect(html[1]).toContain('<img alt="A random photograph" src="https://picsum.photos/seed/walkdown-2/800/500" title="Random photograph">');
    // The paren-URL image is a small local asset under demo/, so
    // the example is verifiable without the network: the src is
    // page-relative — the renderer emits it verbatim and the
    // browser resolves it against the demo page, not the deck URL
    // — and demo/images/ is copied to the published site
    // alongside the demo.
    expect(html[2]).toContain('<img alt="Walkdown cover art" src="./images/cover(dark).svg">');
  });

  it('the video screen embeds YouTube and a local clip through the `video:` marker (issue #163)', () => {
    const screen = screens[18];
    expect(screen?.title).toBe('A video, right here');
    // Two panels, one per video (issue #234): each video's
    // caption and snippet ride in the video's own panel — the
    // six-panel shape from #231 (video, video, text, code,
    // text, code) was the wrong grouping, and the reader saw
    // the explanations trailing behind as separate cards.
    expect(screen?.panels).toHaveLength(2);
    // The YouTube panel is a video panel: the marker becomes an
    // iframe to the privacy-enhanced embed — no linked thumbnail
    // any more, and no raw HTML anywhere (spec §2.7).
    const youTube = screen?.panels[0];
    expect(youTube?.kind).toBe('video');
    expect(youTube?.blocks.map((b) => b.type)).toEqual(['video', 'paragraph', 'code']);
    expect(youTube?.blocks[0]?.type).toBe('video');
    expect(youTube?.blocks[0]?.html).toBe(
      '<div class="wd-video"><iframe src="https://www.youtube-nocookie.com/embed/jNQXAC9IVRw" title="YouTube video" loading="lazy" allowfullscreen allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"></iframe></div>',
    );
    // The caption is the panel's text; the player block itself
    // has none, so the text is exactly the caption line.
    expect(youTube?.text).toBe('Embed an online video (YouTube or Vimeo) with:');
    expect(youTube?.blocks[1]?.html).toBe('<p>Embed an online video (YouTube or Vimeo) with:</p>');
    // The two instructional lines (issue #231) name their
    // source — an online video vs a file that ships with the
    // deck — and each is followed by its `video:` marker shown
    // as code, not as a player. The markers inside the fences
    // stay code: the parser only treats a bare
    // `<!-- video: ... -->` comment line as a video panel.
    expect(youTube?.blocks[2]?.html).toBe(
      '<pre><code class="language-html">&lt;!-- video: https://www.youtube.com/watch?v=jNQXAC9IVRw --&gt;</code></pre>',
    );
    expect(youTube?.blocks[2]?.html).not.toContain('<iframe');
    expect(youTube?.blocks[2]?.html).not.toContain('<video');
    // The local clip is a `<video>` panel: a 2-second sample
    // under demo/, page-relative — the renderer emits it
    // verbatim and the browser resolves it against the demo
    // page, not the deck URL, and demo/videos/ is copied to
    // the published site alongside the demo.
    const local = screen?.panels[1];
    expect(local?.kind).toBe('video');
    expect(local?.blocks.map((b) => b.type)).toEqual(['video', 'paragraph', 'code']);
    expect(local?.blocks[0]?.html).toBe(
      '<div class="wd-video"><video controls preload="metadata" loading="lazy" playsinline width="1280" height="720" poster="./videos/walkdown-sample-poster.jpg" src="./videos/walkdown-sample.mp4" title="Video"></video></div>',
    );
    expect(local?.text).toBe('Embed a local video file with:');
    expect(local?.blocks[1]?.html).toBe('<p>Embed a local video file with:</p>');
    expect(local?.blocks[2]?.html).toBe(
      '<pre><code class="language-html">&lt;!-- video: ./videos/walkdown-sample.mp4 --&gt;</code></pre>',
    );
    expect(local?.blocks[2]?.html).not.toContain('<iframe');
    expect(local?.blocks[2]?.html).not.toContain('<video');
  });

  it('the showcase screen re-themes one screen only, and the next screen reverts (issue #155)', () => {
    // The theme lives in the deck stylesheet as public vars on
    // `.wd-screen.showcase` — the renderer's aliases re-resolve
    // them per element, so the whole screen subtree follows with
    // no !important, and screens without the class are untouched.
    expect(deck.styles).toContain('.wd-screen.showcase');
    expect(deck.styles).toContain('background: #0B2545;');
    expect(deck.styles).toContain('--wd-color-panel: #13315C;');
    expect(deck.styles).toContain('--wd-color-accent: lightseagreen;');
    expect(deck.styles).toContain("Georgia, 'Times New Roman', serif;");
    expect(deck.styles).toContain('.wd-screen.showcase .wd-title');
    // The showcase rules never mention the dark class or the hero:
    // they key off .showcase alone, so no other screen is touched.
    // (The '#0B2545' value appears exactly once — on the showcase
    // screen's background, nowhere else in the deck.)
    expect(deck.styles.split('#0B2545').length - 1).toBe(1);
  });
});
