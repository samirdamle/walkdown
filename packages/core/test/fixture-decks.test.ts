import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDeck } from '../src/parser.js';
import { flatScreens, totalSteps } from '../src/model.js';
import { COLORS } from '../src/tokens.generated.js';

/**
 * The spec §9 fixture decks (Phase 4, issue #248): nine decks that
 * exercise the parser end to end. Each must parse to its expected
 * model exactly — screens, Sections, panels, resolved reveal
 * settings, steps — including the defaults cascade (§4.3), class
 * names (§11.3), the `stylesheets` list, and the inline `styles`
 * text (§2.8). The demo deck (`walkdown-itself.md`) is the tenth
 * fixture in §9; it is covered by `sample-deck.test.ts`.
 */
const FIXTURE_NAMES = [
  'hero',
  'three-panels',
  'six-panels',
  'stepped-reveal',
  'long-content',
  'multi-section',
  'defaults-cascade',
  'styled',
  'delimiter-standard',
] as const;

function loadFixture(name: (typeof FIXTURE_NAMES)[number]): string {
  return readFileSync(new URL(`../../../examples/fixtures/${name}.md`, import.meta.url), 'utf8');
}

describe('spec §9 fixture decks', () => {
  it('lists all nine fixture decks', () => {
    expect(FIXTURE_NAMES).toEqual([
      'hero',
      'three-panels',
      'six-panels',
      'stepped-reveal',
      'long-content',
      'multi-section',
      'defaults-cascade',
      'styled',
      'delimiter-standard',
    ]);
    // Every listed fixture exists and parses to a non-empty deck.
    for (const name of FIXTURE_NAMES) {
      const deck = parseDeck(loadFixture(name));
      expect(flatScreens(deck).length).toBeGreaterThan(0);
    }
  });

  it('hero: one panel, reveal all, hero class, colour background', () => {
    const deck = parseDeck(loadFixture('hero'));
    const screens = flatScreens(deck);
    expect(deck.title).toBe('Hero');
    expect(deck.author).toBe('Fixture');
    expect(deck.theme).toBe('light');
    expect(deck.controls).toBe('auto');
    expect(deck.sections.map((s) => s.title)).toEqual([undefined]);
    expect(screens).toHaveLength(1);
    const screen = screens[0]!;
    expect(screen.title).toBe('Hero');
    expect(screen.panels).toHaveLength(1);
    expect(screen.reveal).toEqual({ mode: 'all', sequence: [0], effect: 'fade-in', durationMs: 300, direction: 'left' });
    expect(screen.classNames).toEqual(['hero']);
    expect(screen.background).toEqual({ kind: 'color', value: '#CFE6DD' });
    // The title sits directly on the colour background, so the
    // background must be light enough for the light-theme ink to
    // read (§4.2; issue #260: the dark #0B2545 gave 1.12:1 and the
    // title was invisible). Same WCAG 2.x relative luminance as
    // the token tests (kept local so each test stands alone).
    const luminance = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
    };
    const ratio = (fg: string, bg: string): number => {
      const hi = Math.max(luminance(fg), luminance(bg));
      const lo = Math.min(luminance(fg), luminance(bg));
      return (hi + 0.05) / (lo + 0.05);
    };
    expect(ratio(COLORS.light.ink, screen.background.value)).toBeGreaterThanOrEqual(4.5);
    expect(screen.maxColumns).toBeUndefined();
    expect(screen.autoAdvanceMs).toBeUndefined();
    // The hero panel is one grouped panel: an h2 lead-in plus the
    // paragraph (§2.5) — the screen stays a 1-panel hero.
    const panel = screen.panels[0]!;
    expect(panel.kind).toBe('text');
    expect(panel.blocks).toHaveLength(2);
    expect(panel.blocks[0]?.type).toBe('heading');
    expect(panel.blocks[0]?.html).toBe('<h2>Hero</h2>');
    expect(panel.blocks[1]?.type).toBe('paragraph');
    expect(panel.text).toBe('Hero\nOne panel, standing tall');
    expect(totalSteps(deck)).toBe(1);
  });

  it('three-panels: the spec base case — no marker, no defaults (§4.3)', () => {
    const deck = parseDeck(loadFixture('three-panels'));
    const screens = flatScreens(deck);
    expect(deck.title).toBe('Three panels');
    expect(deck.sections.map((s) => s.title)).toEqual([undefined]);
    expect(screens).toHaveLength(1);
    const screen = screens[0]!;
    expect(screen.title).toBe('Three panels');
    expect(screen.panels).toHaveLength(3);
    // Base case: all panels visible on arrival, one step, fade-in
    // at 300ms, document order, direction left.
    expect(screen.reveal).toEqual({ mode: 'all', sequence: [0, 1, 2], effect: 'fade-in', durationMs: 300, direction: 'left' });
    expect(screen.classNames).toEqual([]);
    expect(screens[0]?.panels.map((p) => p.kind)).toEqual(['text', 'text', 'text']);
    expect(screens[0]?.panels.map((p) => p.text)).toEqual([
      'First panel, one line.',
      'Second panel, one line.',
      'Third panel, one line.',
    ]);
    expect(totalSteps(deck)).toBe(1);
  });

  it('six-panels: six panels, one step each', () => {
    const deck = parseDeck(loadFixture('six-panels'));
    const screens = flatScreens(deck);
    expect(deck.title).toBe('Six panels');
    expect(screens).toHaveLength(1);
    const screen = screens[0]!;
    expect(screen.title).toBe('Six panels');
    expect(screen.panels).toHaveLength(6);
    expect(screen.reveal).toEqual({ mode: 'step', sequence: [0, 1, 2, 3, 4, 5], effect: 'fade-in', durationMs: 300, direction: 'left' });
    expect(screens[0]?.panels.map((p) => p.text)).toEqual([
      'Panel one.',
      'Panel two.',
      'Panel three.',
      'Panel four.',
      'Panel five.',
      'Panel six.',
    ]);
    expect(totalSteps(deck)).toBe(6);
  });

  it('stepped-reveal: sequence 3, 1, 2 with slide-in at 1s (§4.2)', () => {
    const deck = parseDeck(loadFixture('stepped-reveal'));
    const screens = flatScreens(deck);
    expect(deck.title).toBe('Stepped reveal');
    expect(screens).toHaveLength(1);
    const screen = screens[0]!;
    expect(screen.title).toBe('Stepped reveal');
    expect(screen.panels).toHaveLength(3);
    expect(screen.reveal).toEqual({ mode: 'step', sequence: [2, 0, 1], effect: 'slide-in', durationMs: 1000, direction: 'left' });
    expect(screens[0]?.panels.map((p) => p.text)).toEqual([
      'First you write the deck.',
      'Then you walk it, one step at a time.',
      'The point of this screen is that order is a choice, not an accident.',
    ]);
    expect(totalSteps(deck)).toBe(3);
  });

  it('long-content: eight panels, each long — it must scroll internally', () => {
    const deck = parseDeck(loadFixture('long-content'));
    const screens = flatScreens(deck);
    expect(deck.title).toBe('Long content');
    expect(screens).toHaveLength(1);
    const screen = screens[0]!;
    expect(screen.title).toBe('Long content');
    expect(screen.panels).toHaveLength(8);
    expect(screen.reveal).toEqual({ mode: 'step', sequence: [0, 1, 2, 3, 4, 5, 6, 7], effect: 'fade-in', durationMs: 300, direction: 'left' });
    // Eight is the most a screen may hold (§12); every panel is
    // long enough that the screen cannot fit without scrolling.
    const texts = screens[0]?.panels.map((p) => p.text) ?? [];
    expect(texts).toHaveLength(8);
    for (const text of texts) expect(text.length).toBeGreaterThan(200);
    expect(texts.reduce((sum, t) => sum + t.length, 0)).toBeGreaterThan(1800);
    expect(texts[0]).toBe(
      'A long screen is not a broken screen. It is a screen with more to say than fits in one view, so the reader scrolls inside it instead of splitting it across two screens. The walk stays on this screen until the reader advances.',
    );
    expect(texts[7]).toBe(
      'Print the long screen and it becomes a handout. Every panel appears in order on the page, nothing is hidden behind a reveal, and the reader can read it top to bottom without touching a key. The same deck, read two ways.',
    );
    expect(totalSteps(deck)).toBe(8);
  });

  it('multi-section: three Sections, the Section class lands on its screens', () => {
    const deck = parseDeck(loadFixture('multi-section'));
    const screens = flatScreens(deck);
    expect(deck.title).toBe('Many sections');
    expect(deck.sections.map((s) => s.title)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(deck.sections.map((s) => s.screens.length)).toEqual([2, 1, 2]);
    expect(deck.sections.map((s) => s.classNames)).toEqual([[], ['dark'], []]);
    expect(screens.map((s) => s.title)).toEqual([
      'First of Alpha',
      'Second of Alpha',
      'Only of Beta',
      'First of Gamma',
      'Second of Gamma',
    ]);
    expect(screens.map((s) => s.panels.length)).toEqual([2, 1, 2, 1, 2]);
    // A Section's `class:` cascades to its screens (§4.3, §11.3):
    // Beta's screen carries `dark`; the others carry nothing.
    expect(screens.map((s) => s.classNames)).toEqual([[], [], ['dark'], [], []]);
    expect(screens.map((s) => s.reveal.mode)).toEqual(['all', 'all', 'all', 'all', 'all']);
    expect(totalSteps(deck)).toBe(5);
    // Beta's screen is genuinely dark (issue #261): the fixture
    // defines the `.dark` background rule its class needs — the
    // same rule the demo deck's walkdown-theme.css carries — so
    // the screen goes dark with its panels instead of floating
    // dark panels on a light screen.
    expect(deck.styles).toBe('.dark { background: #18181c; color: #f5f5f0; }');
    // The section label on a dark screen wears the renderer's
    // dark muted (styles.ts: `.wd-screen.dark .wd-section-label`).
    // Before this rule the label sat on the light deck background
    // at 2.26:1 — the D screenshot pass measured exactly that —
    // and after it the same label on the dark background is AAA.
    // Same WCAG 2.x relative luminance as tokens.test.ts (kept
    // local so each test stands alone).
    const luminance = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
    };
    const ratio = (fg: string, bg: string): number => {
      const hi = Math.max(luminance(fg), luminance(bg));
      const lo = Math.min(luminance(fg), luminance(bg));
      return (hi + 0.05) / (lo + 0.05);
    };
    const darkBg = /\.dark\s*\{\s*background:\s*(#[0-9a-f]{6})/.exec(deck.styles)?.[1];
    expect(darkBg).toBe('#18181c');
    expect(ratio(COLORS.dark.muted, COLORS.light.bg)).toBeCloseTo(2.26, 1);
    expect(ratio(COLORS.dark.muted, darkBg ?? '')).toBeCloseTo(7.5, 1);
    expect(ratio(COLORS.dark.muted, darkBg ?? ''), 'BETA label on the dark Beta screen').toBeGreaterThanOrEqual(4.5);
  });

  it('defaults-cascade: deck → Section → screen, per property (§4.3)', () => {
    const deck = parseDeck(loadFixture('defaults-cascade'));
    const screens = flatScreens(deck);
    expect(deck.title).toBe('Defaults cascade');
    expect(deck.sections.map((s) => s.title)).toEqual(['Plain', 'Overridden']);
    expect(deck.sections.map((s) => s.screens.length)).toEqual([1, 3]);
    expect(screens.map((s) => s.title)).toEqual([
      'Deck defaults only',
      'Section overrides',
      'Screen overrides',
      'Reveal all, the rest cascades',
    ]);
    // Screen 1: deck defaults only. The `sequence: 2, 1` in
    // frontmatter `defaults:` is ignored — sequence is never a
    // deck default (§4.3).
    expect(screens[0]?.reveal).toEqual({ mode: 'step', sequence: [0, 1], effect: 'fade-in', durationMs: 500, direction: 'right' });
    expect(screens[0]?.maxColumns).toBe(2);
    expect(screens[0]?.autoAdvanceMs).toBe(10000);
    // Screen 2: the Section overrides effect and duration (and
    // columns) only — mode and direction still come from the deck.
    expect(screens[1]?.reveal).toEqual({ mode: 'step', sequence: [0, 1], effect: 'slide-in', durationMs: 250, direction: 'right' });
    expect(screens[1]?.maxColumns).toBe(4);
    expect(screens[1]?.autoAdvanceMs).toBe(10000);
    // Screen 3: the screen overrides duration, columns, and
    // auto-advance (off) — effect and direction still cascade.
    expect(screens[2]?.reveal).toEqual({ mode: 'step', sequence: [0, 1], effect: 'slide-in', durationMs: 1000, direction: 'right' });
    expect(screens[2]?.maxColumns).toBe(1);
    expect(screens[2]?.autoAdvanceMs).toBe(0);
    // Screen 4: `reveal: all` flips only the mode — effect,
    // duration, direction, columns, and auto-advance still
    // cascade from the Section and the deck.
    expect(screens[3]?.reveal).toEqual({ mode: 'all', sequence: [0], effect: 'slide-in', durationMs: 250, direction: 'right' });
    expect(screens[3]?.maxColumns).toBe(4);
    expect(screens[3]?.autoAdvanceMs).toBe(10000);
    expect(screens.map((s) => s.panels.length)).toEqual([2, 2, 2, 1]);
    expect(totalSteps(deck)).toBe(7);
  });

  it('styled: external stylesheet, trailing css block, screen and panel classes', () => {
    const deck = parseDeck(loadFixture('styled'));
    const screens = flatScreens(deck);
    expect(deck.title).toBe('Styled');
    expect(deck.stylesheets).toEqual(['./fixture-theme.css']);
    expect(deck.styles).toBe(
      '.dark { background: #18181c; color: #f5f5f0; }\n.card { border: 2px solid #2e7d6b; }\n.card.highlight { border-color: #a62b4f; }\n.lead { font-size: 1.25em; }',
    );
    expect(screens).toHaveLength(2);
    // Screen 1: `class: dark` on the screen, `panel-class: card`
    // on every panel; the second panel adds its own `highlight`
    // inline — the screen's class first, the panel's own after.
    expect(screens[0]?.title).toBe('Styled');
    expect(screens[0]?.classNames).toEqual(['dark']);
    expect(screens[0]?.reveal.mode).toBe('step');
    expect(screens[0]?.panels.map((p) => p.classNames)).toEqual([['card'], ['card', 'highlight']]);
    expect(screens[0]?.panels.map((p) => p.text)).toEqual(['First card, plain.', 'Second card, standing out.']);
    // Screen 2: a class comment on its own line, after the title,
    // annotates the paragraph panel below it (§4.2).
    expect(screens[1]?.title).toBe('Leading off');
    expect(screens[1]?.panels).toHaveLength(1);
    expect(screens[1]?.panels[0]?.classNames).toEqual(['lead']);
    expect(screens[1]?.panels[0]?.kind).toBe('text');
    expect(screens[1]?.panels[0]?.text).toBe('A paragraph panel, leading the screen.');
    expect(totalSteps(deck)).toBe(3);
  });

  it('delimiter-standard: **** Sections, ** panels, :::: regions (epic #371, §2.4–§2.5, §2.9)', () => {
    const deck = parseDeck(loadFixture('delimiter-standard'));
    const screens = flatScreens(deck);
    expect(deck.title).toBe('Delimiters');
    expect(deck.sections.map((s) => s.title)).toEqual(['Foundations', 'Proof']);
    expect(deck.sections.map((s) => s.screens.length)).toEqual([2, 2]);
    expect(deck.sections.map((s) => s.classNames)).toEqual([[], ['dark']]);
    expect(screens.map((s) => s.title)).toEqual([
      'First screen',
      'Second screen',
      'Third screen',
      'Fourth screen',
    ]);
    // Screen 1: the run before the first +++ is panel 1 — a
    // heading lead-in, a paragraph, and a list in one panel —
    // and the run after it is panel 2, two paragraphs.
    expect(screens[0]?.panels).toHaveLength(2);
    expect(screens[0]?.panels[0]?.blocks.map((b) => b.type)).toEqual(['heading', 'paragraph', 'list']);
    expect(screens[0]?.panels[0]?.text).toBe(
      'The claim\nPanels hold real documents, not just bullets.\nParagraphs Lists',
    );
    expect(screens[0]?.panels[1]?.blocks.map((b) => b.type)).toEqual(['paragraph', 'paragraph']);
    expect(screens[0]?.panels[1]?.text).toBe(
      'And the next panel is just the next panel.\nIt can hold more than one paragraph.',
    );
    // Screen 2: bullet panels before the separator stay
    // separate; the bullets after it group into one list panel.
    expect(screens[1]?.panels.map((p) => p.text)).toEqual([
      'Bullet one.',
      'Bullet two.',
      'Grouped one. Grouped two.',
    ]);
    expect(screens[1]?.panels[2]?.blocks).toHaveLength(1);
    expect(screens[1]?.panels[2]?.blocks[0]?.html).toContain('<li>Grouped one.</li>');
    expect(screens[1]?.panels[2]?.blocks[0]?.html).toContain('<li>Grouped two.</li>');
    // The Section's reveal: step cascades to both its screens;
    // Proof sets only a class, so its screens are back to all.
    expect(screens.map((s) => s.reveal.mode)).toEqual(['step', 'step', 'all', 'all']);
    expect(screens[2]?.classNames).toEqual(['dark']);
    expect(screens[2]?.panels.map((p) => p.text)).toEqual(['The rule implies the screen break.']);
    // Screen 4: an authored layout region (§2.9, issue #378) —
    // shares 2:1, rows in the right column, and a full-width
    // panel below the region outside the layout.
    expect(screens[3]?.panels.map((p) => p.text)).toEqual([
      'The wide column.',
      'Right top.',
      'Right bottom.',
      'Full width below the region.',
    ]);
    expect(screens[3]?.layout).toHaveLength(1);
    expect(screens[3]?.layout?.[0]?.shares).toEqual([2, 1]);
    expect(
      screens[3]?.layout?.[0]?.columns.map((c) => c.panels.map((p) => p.text)),
    ).toEqual([['The wide column.'], ['Right top.', 'Right bottom.']]);
    expect(screens[0]?.layout).toBeUndefined();
    expect(totalSteps(deck)).toBe(7);
  });
});
