import { describe, expect, it } from 'vitest';
import { isEmptyDeck, parseAutoAdvance, parseColumns, parseControls, parseDeck, parseTheme } from '../src/parser.js';
import { flatScreens, totalSteps } from '../src/model.js';

describe('frontmatter', () => {
  it('parses title, author, theme, defaults, and stylesheets', () => {
    const deck = parseDeck(`---
title: My deck
author: Samir
theme: dark
defaults:
  reveal: step
  effect: slide-in
  duration: 500ms
stylesheets:
  - ./theme.css
  - https://example.com/other.css
---

# Hello

* One
`);
    expect(deck.title).toBe('My deck');
    expect(deck.author).toBe('Samir');
    expect(deck.theme).toBe('dark');
    expect(deck.stylesheets).toEqual(['./theme.css', 'https://example.com/other.css']);
    const screen = flatScreens(deck)[0];
    expect(screen?.reveal.mode).toBe('step');
    expect(screen?.reveal.effect).toBe('slide-in');
    expect(screen?.reveal.durationMs).toBe(500);
  });

  it('parses every built-in theme; an unknown theme is ignored, never an error (issue #164)', () => {
    // The three new themes resolve, each to its own palette name
    // (reworked issue #223: ocean went dark, forest became rose,
    // sunset was renamed terracotta).
    for (const theme of ['ocean', 'rose', 'terracotta'] as const) {
      const deck = parseDeck(`---\ntheme: ${theme}\n---\n\n# T\n\n* One\n`);
      expect(deck.theme).toBe(theme);
    }
    // Case-insensitive, like the other frontmatter enums — and
    // quoted values work too (stripQuotes).
    expect(parseTheme('OCEAN')).toBe('ocean');
    expect(parseTheme('"terracotta"')).toBe('terracotta');
    expect(parseTheme('light')).toBe('light');
    expect(parseTheme('dark')).toBe('dark');
    // Unknown values fall back to the default: no error, no
    // half-parsed theme (§3.3).
    expect(parseTheme('midnight')).toBeUndefined();
    expect(parseTheme('')).toBeUndefined();
    const deck = parseDeck(`---\ntheme: midnight\n---\n\n# T\n\n* One\n`);
    expect(deck.theme).toBe('light');
    // No frontmatter at all: the default theme.
    expect(parseDeck('# T\n\n* One\n').theme).toBe('light');
  });

  it('frontmatter title wins over the first heading', () => {
    const deck = parseDeck(`---
title: Frontmatter wins
---

# Heading title

* One
`);
    expect(deck.title).toBe('Frontmatter wins');
    expect(flatScreens(deck)[0]?.title).toBe('Heading title');
  });

  it('ignores unknown keys and malformed defaults keys', () => {
    const deck = parseDeck(`---
unknown: whatever
defaults:
  reveal: sideways
  effect: fade-in
  bogus: 3
---

# T

* One
`);
    // reveal: sideways is malformed → ignored, so the base default 'all' applies.
    expect(flatScreens(deck)[0]?.reveal.mode).toBe('all');
    expect(flatScreens(deck)[0]?.reveal.effect).toBe('fade-in');
  });

  it('a file with no frontmatter is a one-screen deck', () => {
    const deck = parseDeck('# Hello\n\n* One\n* Two\n');
    expect(deck.sections).toHaveLength(1);
    expect(flatScreens(deck)).toHaveLength(1);
    expect(flatScreens(deck)[0]?.panels).toHaveLength(2);
  });
});

describe('screen delimiter', () => {
  it('--- splits screens; headings do not', () => {
    const deck = parseDeck(`# A

* One

# Still A

* Two

***

# B

* Three
`);
    const screens = flatScreens(deck);
    expect(screens).toHaveLength(2);
    expect(screens[0]?.title).toBe('A');
    // The second heading is content, not a title and not a screen split:
    // it renders as a heading block inside its own text panel.
    expect(screens[0]?.panels).toHaveLength(3);
    expect(screens[0]?.panels[1]?.blocks[0]?.type).toBe('heading');
    expect(screens[1]?.title).toBe('B');
  });

  it('consecutive --- lines produce no empty screen', () => {
    const deck = parseDeck(`# A

* One

***

***

# B

* Two
`);
    expect(flatScreens(deck)).toHaveLength(2);
  });

  it('a --- inside a fenced code block does not split', () => {
    const deck = parseDeck(`# A

\`\`\`
***
\`\`\`

* One
`);
    expect(flatScreens(deck)).toHaveLength(1);
    expect(flatScreens(deck)[0]?.panels).toHaveLength(2);
    expect(flatScreens(deck)[0]?.panels[0]?.kind).toBe('code');
  });

  it('an empty file parses to an empty deck, not a crash', () => {
    const deck = parseDeck('');
    expect(isEmptyDeck(deck)).toBe(true);
    const fmOnly = parseDeck('---\ntitle: Nothing here\n---\n');
    expect(isEmptyDeck(fmOnly)).toBe(true);
  });
});

describe('panels', () => {
  it('paragraphs, images, blockquotes, and code blocks are panels too', () => {
    const deck = parseDeck(`# Mixed

A paragraph panel.

![Alt](pic.png)

> A quote panel.

\`\`\`js
const x = 1;
\`\`\`
`);
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels.map((p) => p.kind)).toEqual(['text', 'image', 'quote', 'code']);
  });

  it('nested lists stay inside their parent panel', () => {
    const deck = parseDeck(`# Nested

* A panel with structure.
  - Nested one stays inside.
  - Nested two stays inside.
* Second panel.
`);
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels).toHaveLength(2);
    expect(panels[0]?.blocks[0]?.html).toContain('<ul>');
    expect(panels[0]?.blocks[0]?.html).toContain('Nested one stays inside.');
    expect(panels[0]?.text).toContain('Nested two stays inside.');
  });

  it('a list item with a fenced code block is a code panel', () => {
    const deck = parseDeck(`# Code in a bullet

* Run it:
  \`\`\`
  walkdown deck.md
  \`\`\`
* Plain.
`);
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels.map((p) => p.kind)).toEqual(['code', 'text']);
  });
});

describe('heading + paragraph grouping (§2.5)', () => {
  it('a heading immediately followed by a paragraph is one panel with both blocks', () => {
    const deck = parseDeck(`# Lead

## Subhead

Body text here.
`);
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels).toHaveLength(1);
    expect(panels[0]?.kind).toBe('text');
    expect(panels[0]?.blocks).toHaveLength(2);
    expect(panels[0]?.blocks[0]?.type).toBe('heading');
    expect(panels[0]?.blocks[0]?.html).toBe('<h2>Subhead</h2>');
    expect(panels[0]?.blocks[1]?.type).toBe('paragraph');
    expect(panels[0]?.blocks[1]?.html).toBe('<p>Body text here.</p>');
    // The panel's text combines both blocks, so the font fit counts both.
    expect(panels[0]?.text).toBe('Subhead\nBody text here.');
  });

  it('groups with no blank line between heading and paragraph', () => {
    const deck = parseDeck(`# Lead

## Subhead
Body text here.
`);
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels).toHaveLength(1);
    expect(panels[0]?.blocks).toHaveLength(2);
  });

  it('a heading followed by bullets does not group', () => {
    const deck = parseDeck(`# Lead

## Subhead

* One.
* Two.
`);
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels).toHaveLength(3);
    expect(panels[0]?.blocks[0]?.type).toBe('heading');
    expect(panels[0]?.blocks).toHaveLength(1);
    expect(panels[1]?.blocks[0]?.type).toBe('list');
    expect(panels[2]?.blocks[0]?.type).toBe('list');
  });

  it('a heading alone is still one panel, and a heading + code fence does not group', () => {
    const deck = parseDeck(`# Lead

## Alone

***

# Second

## With code

\`\`\`js
const x = 1;
\`\`\`
`);
    const screens = flatScreens(deck);
    expect(screens[0]?.panels).toHaveLength(1);
    expect(screens[0]?.panels[0]?.blocks[0]?.type).toBe('heading');
    expect(screens[1]?.panels).toHaveLength(2);
    expect(screens[1]?.panels[0]?.blocks[0]?.type).toBe('heading');
    expect(screens[1]?.panels[1]?.kind).toBe('code');
  });

  it('heading + paragraph + paragraph is two panels', () => {
    const deck = parseDeck(`# Lead

## Subhead

First paragraph.

Second paragraph.
`);
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels).toHaveLength(2);
    expect(panels[0]?.blocks).toHaveLength(2);
    expect(panels[1]?.blocks).toHaveLength(1);
    expect(panels[1]?.blocks[0]?.type).toBe('paragraph');
  });

  it('a comment between heading and paragraph breaks the grouping', () => {
    const deck = parseDeck(`# Lead

## Subhead

<!-- reveal: effect: zoom-in -->
Body text here.
`);
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels).toHaveLength(2);
    expect(panels[0]?.blocks).toHaveLength(1);
    // The marker still addresses the paragraph's own panel.
    expect(panels[1]?.effect).toBe('zoom-in');
  });

  it('a per-panel marker before the heading applies to the grouped panel', () => {
    const deck = parseDeck(`# Lead

<!-- reveal: effect: slide-in -->
## Subhead

Body text here.
`);
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels).toHaveLength(1);
    expect(panels[0]?.blocks).toHaveLength(2);
    expect(panels[0]?.effect).toBe('slide-in');
  });

  it('two headings in a row: only the second groups with the paragraph', () => {
    const deck = parseDeck(`# Lead

## First

## Second

Body text here.
`);
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels).toHaveLength(2);
    expect(panels[0]?.blocks).toHaveLength(1);
    expect(panels[0]?.blocks[0]?.html).toBe('<h2>First</h2>');
    expect(panels[1]?.blocks).toHaveLength(2);
    expect(panels[1]?.blocks[0]?.html).toBe('<h2>Second</h2>');
  });
});

describe('reveal markers', () => {
  it('semicolons separate properties; commas only inside sequence', () => {
    const deck = parseDeck(`<!-- reveal: step; sequence: 3, 1, 2; effect: fade-in; duration: 1s -->

# Ordered

* One
* Two
* Three
`);
    const screen = flatScreens(deck)[0];
    expect(screen?.reveal.mode).toBe('step');
    expect(screen?.reveal.sequence).toEqual([2, 0, 1]);
    expect(screen?.reveal.effect).toBe('fade-in');
    expect(screen?.reveal.durationMs).toBe(1000);
  });

  it('an invalid sequence is ignored in full and document order is used', () => {
    const dup = parseDeck(`<!-- reveal: step; sequence: 1, 1, 2 -->

# Dup

* One
* Two
* Three
`);
    expect(flatScreens(dup)[0]?.reveal.sequence).toEqual([0, 1, 2]);
    const oor = parseDeck(`<!-- reveal: step; sequence: 1, 5 -->

# Out of range

* One
* Two
`);
    expect(flatScreens(oor)[0]?.reveal.sequence).toEqual([0, 1]);
  });

  it('durations clamp to 0–2000ms and malformed durations fall back to the default', () => {
    const big = parseDeck(`<!-- reveal: step; duration: 5s -->

# Big

* One
`);
    expect(flatScreens(big)[0]?.reveal.durationMs).toBe(2000);
    const bad = parseDeck(`<!-- reveal: step; duration: soon -->

# Bad

* One
`);
    expect(flatScreens(bad)[0]?.reveal.durationMs).toBe(300);
  });

  it('a marker with only class does not change the reveal mode; panel-class is removed (#416)', () => {
    const deck = parseDeck(`<!-- reveal: class: hero; panel-class: big -->

# Styled

* One
* Two
`);
    const screen = flatScreens(deck)[0];
    expect(screen?.reveal.mode).toBe('all');
    expect(screen?.classNames).toEqual(['hero']);
    expect(screen?.panels[0]?.classNames).toEqual([]);
    expect(screen?.panels[1]?.classNames).toEqual([]);
    expect(deck.diagnostics?.map((d) => d.code)).toContain('panel-class-removed');
  });

  it('a panel marker with no effect or duration changes nothing', () => {
    const deck = parseDeck(`# Late marker

* One

<!-- reveal: step -->

* Two
`);
    // The second bullet is still a panel; the marker sets no
    // per-panel effect or duration, and `step` is screen-level,
    // so the screen reveal is unchanged.
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(2);
    expect(screen?.reveal.mode).toBe('all');
    expect(screen?.panels[1]?.effect).toBeUndefined();
  });

  it('a reveal marker before a panel sets that panel’s effect and duration only', () => {
    const deck = parseDeck(`# Moves

<!-- reveal: effect: zoom-in -->
* Big

<!-- reveal: effect: slide-in; duration: 250ms -->
* Glider

* Plain
`);
    const screen = flatScreens(deck)[0];
    // The screen itself keeps its defaults; only the panels change.
    expect(screen?.reveal.effect).toBe('fade-in');
    expect(screen?.reveal.durationMs).toBe(300);
    expect(screen?.panels[0]?.effect).toBe('zoom-in');
    expect(screen?.panels[0]?.durationMs).toBeUndefined();
    expect(screen?.panels[1]?.effect).toBe('slide-in');
    expect(screen?.panels[1]?.durationMs).toBe(250);
    expect(screen?.panels[2]?.effect).toBeUndefined();
    expect(screen?.panels[2]?.durationMs).toBeUndefined();
  });

  it('a panel marker with only class sets no panel effect', () => {
    const deck = parseDeck(`# Styled panel

<!-- reveal: class: accent -->

* One
`);
    const screen = flatScreens(deck)[0];
    expect(screen?.panels[0]?.effect).toBeUndefined();
  });

  it('an unknown effect in a panel marker is ignored', () => {
    const deck = parseDeck(`# Unknown

<!-- reveal: effect: spin -->

* One
`);
    expect(flatScreens(deck)[0]?.panels[0]?.effect).toBeUndefined();
  });

  it('a reveal marker before the first panel is the screen marker, not a panel marker', () => {
    const deck = parseDeck(`<!-- reveal: effect: zoom-in -->

* One
* Two
`);
    const screen = flatScreens(deck)[0];
    expect(screen?.reveal.effect).toBe('zoom-in');
    expect(screen?.panels[0]?.effect).toBeUndefined();
  });

  it('a malformed marker is ignored and the rest parses normally', () => {
    const deck = parseDeck(`<!-- reveal: sideways -->

# Bad marker

* One

***

# Next

* Two
`);
    expect(flatScreens(deck)).toHaveLength(2);
    expect(flatScreens(deck)[0]?.reveal.mode).toBe('all');
  });

  it('the first of two reveal markers wins', () => {
    const deck = parseDeck(`<!-- reveal: step -->

<!-- reveal: all -->

# Two markers

* One
* Two
`);
    expect(flatScreens(deck)[0]?.reveal.mode).toBe('step');
  });

  it('an unclosed comment is plain text, not a marker', () => {
    const deck = parseDeck(`<!-- reveal: step

# Not a marker

* One
`);
    const screen = flatScreens(deck)[0];
    expect(screen?.reveal.mode).toBe('all');
    // The unclosed comment is plain text, so it is a paragraph panel of its own.
    expect(screen?.panels).toHaveLength(2);
    expect(screen?.panels[0]?.text).toContain('reveal: step');
  });
});

describe('behaviour cascade (§4.3)', () => {
  it('resolves per property: deck → Section → screen', () => {
    const deck = parseDeck(`---
defaults:
  reveal: step
  effect: fade-in
  duration: 500ms
---

<!-- section: Part one; duration: 250ms -->

# Screen one

* One
* Two

***

<!-- reveal: duration: 1s -->

# Screen two

* One
* Two

***

# Screen three

* One
`);
    const screens = flatScreens(deck);
    // Screen one: deck fade-in/500ms, Section 250ms.
    expect(screens[0]?.reveal).toEqual({ mode: 'step', sequence: [0, 1], effect: 'fade-in', durationMs: 250, direction: 'left' });
    // Screen two: screen marker overrides duration only; effect stays deck fade-in.
    expect(screens[1]?.reveal).toEqual({ mode: 'step', sequence: [0, 1], effect: 'fade-in', durationMs: 1000, direction: 'left' });
    // Screen three: same Section, so Section duration 250ms still applies.
    expect(screens[2]?.reveal.durationMs).toBe(250);
    expect(screens[2]?.reveal.effect).toBe('fade-in');
  });

  it('sequence is never inherited from deck defaults or a Section', () => {
    const deck = parseDeck(`---
defaults:
  reveal: step
  sequence: 2, 1
---

<!-- section: S; sequence: 2, 1 -->

# T

* One
* Two
`);
    expect(flatScreens(deck)[0]?.reveal.sequence).toEqual([0, 1]);
    expect(flatScreens(deck)[0]?.reveal.mode).toBe('step');
  });
});

describe('author columns (issue #154)', () => {
  it('frontmatter columns: resolves as the deck default', () => {
    const deck = parseDeck(`---\ncolumns: 2\n---\n\n# A\n\n* One\n* Two\n* Three\n\n***\n\n# B\n\n* Four\n* Five\n`);
    expect(flatScreens(deck).map((s) => s.maxColumns)).toEqual([2, 2]);
  });

  it('resolves per property: screen wins over Section over deck', () => {
    const deck = parseDeck(`---\ncolumns: 2\n---\n\n<!-- section: S; columns: 3 -->\n\n# A\n\n* One\n* Two\n* Three\n\n***\n\n<!-- reveal: step; columns: 1 -->\n\n# B\n\n* Four\n* Five\n\n***\n\n# C\n\n* Six\n* Seven\n`);
    const screens = flatScreens(deck);
    // A: the Section's 3 beats the deck's 2. B: the screen's 1
    // beats both. C: same Section, no screen marker — the
    // Section's 3 still applies.
    expect(screens.map((s) => s.maxColumns)).toEqual([3, 1, 3]);
  });

  it('no columns anywhere leaves maxColumns absent (default cap 3)', () => {
    const deck = parseDeck(`# A\n\n* One\n* Two\n`);
    expect(flatScreens(deck)[0]?.maxColumns).toBeUndefined();
  });

  it('columns: alone in a screen marker does not flip the mode to step', () => {
    // `columns` is a layout setting, not a reveal parameter
    // (§4.2): like `class:`, it must not make a screen
    // step-reveal on its own.
    const deck = parseDeck(`<!-- reveal: columns: 1 -->\n\n# A\n\n* One\n* Two\n`);
    const screen = flatScreens(deck)[0];
    expect(screen?.maxColumns).toBe(1);
    expect(screen?.reveal.mode).toBe('all');
  });

  it('out-of-range integers clamp, malformed values are ignored', () => {
    expect(parseColumns('0')).toBe(1);
    expect(parseColumns('9')).toBe(4);
    expect(parseColumns('-3')).toBe(1);
    expect(parseColumns('2.5')).toBeUndefined();
    expect(parseColumns('two')).toBeUndefined();
    expect(parseColumns('')).toBeUndefined();
    // Through the deck: frontmatter columns: 9 clamps to 4.
    const deck = parseDeck(`---\ncolumns: 9\n---\n\n# A\n\n* One\n`);
    expect(flatScreens(deck)[0]?.maxColumns).toBe(4);
  });

  it('columns: inside defaults: is ignored (it is a top-level key)', () => {
    const deck = parseDeck(`---\ndefaults:\n  columns: 2\n---\n\n# A\n\n* One\n`);
    expect(flatScreens(deck)[0]?.maxColumns).toBeUndefined();
  });

  it('columns: in a panel marker is ignored (screen-level only)', () => {
    // The comment sits after the title, so it addresses the
    // next panel only — and panels take only effect/duration
    // from a marker (§4.1).
    const deck = parseDeck(`# A\n\n<!-- reveal: columns: 1 -->\n\n* One\n* Two\n`);
    expect(flatScreens(deck)[0]?.maxColumns).toBeUndefined();
  });
});

describe('auto-advance (issue #167, §6.8)', () => {
  it('parseAutoAdvance: seconds, with or without the s suffix', () => {
    expect(parseAutoAdvance('10')).toBe(10_000);
    expect(parseAutoAdvance('10s')).toBe(10_000);
    expect(parseAutoAdvance('2.5')).toBe(2_500);
    expect(parseAutoAdvance(' 10 ')).toBe(10_000);
    expect(parseAutoAdvance('10 s')).toBe(10_000);
    expect(parseAutoAdvance('OFF')).toBe(0);
    expect(parseAutoAdvance('off')).toBe(0);
    expect(parseAutoAdvance('0')).toBe(0);
    expect(parseAutoAdvance('0s')).toBe(0);
  });

  it('parseAutoAdvance: clamps above one hour, rejects the rest', () => {
    expect(parseAutoAdvance('3600')).toBe(3_600_000);
    expect(parseAutoAdvance('7200')).toBe(3_600_000);
    expect(parseAutoAdvance('-5')).toBeUndefined();
    expect(parseAutoAdvance('ten')).toBeUndefined();
    expect(parseAutoAdvance('')).toBeUndefined();
    expect(parseAutoAdvance('10m')).toBeUndefined();
    expect(parseAutoAdvance('1h')).toBeUndefined();
  });

  it('frontmatter auto-advance: resolves as the deck default', () => {
    const deck = parseDeck(`---\nauto-advance: 10\n---\n\n# A\n\n* One\n* Two\n\n***\n\n# B\n\n* Three\n`);
    expect(flatScreens(deck).map((s) => s.autoAdvanceMs)).toEqual([10_000, 10_000]);
  });

  it('resolves per property: screen wins over deck, off turns it off', () => {
    const deck = parseDeck(
      `---\nauto-advance: 10\n---\n\n# A\n\n* One\n\n***\n\n<!-- reveal: step; auto-advance: 30 -->\n\n# B\n\n* Two\n\n***\n\n<!-- reveal: step; auto-advance: off -->\n\n# C\n\n* Three\n\n***\n\n<!-- reveal: step; auto-advance: 0 -->\n\n# D\n\n* Four\n`,
    );
    // A: the deck default. B: the screen's 30 beats it. C and
    // D: a screen that says off (or 0) is off, even when the
    // deck has a default — 0 is a value, not an absence.
    expect(flatScreens(deck).map((s) => s.autoAdvanceMs)).toEqual([10_000, 30_000, 0, 0]);
  });

  it('no auto-advance anywhere leaves autoAdvanceMs absent', () => {
    const deck = parseDeck(`# A\n\n* One\n* Two\n`);
    expect(flatScreens(deck)[0]?.autoAdvanceMs).toBeUndefined();
  });

  it('auto-advance: alone in a screen marker does not flip the mode to step', () => {
    // `auto-advance` is a behaviour setting, not a reveal
    // parameter (§6.8): like `columns:`, it must not make a
    // screen step-reveal on its own.
    const deck = parseDeck(`<!-- reveal: auto-advance: 10 -->\n\n# A\n\n* One\n* Two\n`);
    const screen = flatScreens(deck)[0];
    expect(screen?.autoAdvanceMs).toBe(10_000);
    expect(screen?.reveal.mode).toBe('all');
  });

  it('malformed values are ignored, never an error (§3.3)', () => {
    const deck = parseDeck(`---\nauto-advance: soon\n---\n\n# A\n\n* One\n`);
    expect(flatScreens(deck)[0]?.autoAdvanceMs).toBeUndefined();
    // A malformed screen value falls through to the deck
    // default — it is ignored, not a zero.
    const deck2 = parseDeck(
      `---\nauto-advance: 10\n---\n\n<!-- reveal: step; auto-advance: soon -->\n\n# A\n\n* One\n`,
    );
    expect(flatScreens(deck2)[0]?.autoAdvanceMs).toBe(10_000);
  });

  it('auto-advance: inside defaults: is ignored (it is a top-level key)', () => {
    const deck = parseDeck(`---\ndefaults:\n  auto-advance: 10\n---\n\n# A\n\n* One\n`);
    expect(flatScreens(deck)[0]?.autoAdvanceMs).toBeUndefined();
  });

  it('auto-advance: in a panel marker is ignored (screen-level only)', () => {
    const deck = parseDeck(`# A\n\n<!-- reveal: auto-advance: 10 -->\n\n* One\n* Two\n`);
    expect(flatScreens(deck)[0]?.autoAdvanceMs).toBeUndefined();
  });
});

describe('controls (issue #169, §6.5)', () => {
  it('parseControls: auto and always; case and quotes forgiven', () => {
    expect(parseControls('auto')).toBe('auto');
    expect(parseControls('always')).toBe('always');
    expect(parseControls('Always')).toBe('always');
    expect(parseControls('"always"')).toBe('always');
    expect(parseControls(' always ')).toBe('always');
    expect(parseControls('sometimes')).toBeUndefined();
    expect(parseControls('')).toBeUndefined();
    expect(parseControls('on')).toBeUndefined();
  });

  it('frontmatter controls: always resolves onto the deck', () => {
    const deck = parseDeck(`---\ncontrols: always\n---\n\n# A\n\n* One\n`);
    expect(deck.controls).toBe('always');
  });

  it('frontmatter controls: auto, and absent, both resolve to auto (the default)', () => {
    expect(parseDeck(`---\ncontrols: auto\n---\n\n# A\n\n* One\n`).controls).toBe('auto');
    expect(parseDeck(`# A\n\n* One\n`).controls).toBe('auto');
  });

  it('a malformed controls: value is ignored, never an error (§3.3)', () => {
    const deck = parseDeck(`---\ncontrols: sometimes\n---\n\n# A\n\n* One\n`);
    expect(deck.controls).toBe('auto');
  });

  it('controls: inside defaults: is ignored (it is a top-level key)', () => {
    const deck = parseDeck(`---\ndefaults:\n  controls: always\n---\n\n# A\n\n* One\n`);
    expect(deck.controls).toBe('auto');
  });
});

describe('sections', () => {
  it('a deck with no markers is one unnamed Section', () => {
    const deck = parseDeck(`# A

* One

***

# B

* Two
`);
    expect(deck.sections).toHaveLength(1);
    expect(deck.sections[0]?.title).toBeUndefined();
    expect(deck.sections[0]?.screens).toHaveLength(2);
  });

  it('section markers group screens and carry class + defaults', () => {
    const deck = parseDeck(`<!-- section: First; reveal: step; effect: slide-in; duration: 250ms; class: dark -->

# A

* One

***

<!-- section: Second -->

# B

* Two
`);
    expect(deck.sections.map((s) => s.title)).toEqual(['First', 'Second']);
    expect(deck.sections[0]?.classNames).toEqual(['dark']);
    expect(flatScreens(deck)[0]?.reveal.effect).toBe('slide-in');
    expect(flatScreens(deck)[1]?.reveal.mode).toBe('all');
  });

  it('a section class cascades to its screens, before the screen’s own classes (§11.3)', () => {
    const deck = parseDeck(`<!-- section: Dark; class: dark wide -->

<!-- reveal: class: hero -->

# A

* One

***

# B

* Two

***

<!-- section: Plain -->

# C

* Three
`);
    const screens = flatScreens(deck);
    // Section first, then the screen's own class.
    expect(screens[0]?.classNames).toEqual(['dark', 'wide', 'hero']);
    // A screen with no marker of its own still inherits the section.
    expect(screens[1]?.classNames).toEqual(['dark', 'wide']);
    // A later Section without `class:` does not inherit the earlier one.
    expect(screens[2]?.classNames).toEqual([]);
  });

  it('a screen in a section with no class keeps empty classNames', () => {
    const deck = parseDeck(`<!-- section: Plain -->

# A

* One
`);
    expect(deck.sections[0]?.classNames).toEqual([]);
    expect(flatScreens(deck)[0]?.classNames).toEqual([]);
  });

  it('two section markers in a row: the later wins, the empty one is dropped', () => {
    const deck = parseDeck(`<!-- section: First -->

<!-- section: Second -->

# A

* One
`);
    expect(deck.sections).toHaveLength(1);
    expect(deck.sections[0]?.title).toBe('Second');
  });
});

describe('inline CSS block (§2.8)', () => {
  it('a trailing ```css block is extracted and never becomes a panel', () => {
    const deck = parseDeck(`# Styled

- One

\`\`\`css
.hero { text-align: center; }
\`\`\`
`);
    expect(deck.styles).toContain('.hero');
    expect(flatScreens(deck)[0]?.panels).toHaveLength(1);
  });

  it('a ```css block that is not last renders as an ordinary code block', () => {
    const deck = parseDeck(`# Not last

\`\`\`css
.a { color: red; }
\`\`\`

* One
`);
    expect(deck.styles).toBe('');
    expect(flatScreens(deck)[0]?.panels).toHaveLength(2);
    expect(flatScreens(deck)[0]?.panels[0]?.kind).toBe('code');
  });

  it('total steps count stepped screens honestly', () => {
    const deck = parseDeck(`<!-- reveal: all -->

# Hero

* One

***

<!-- reveal: step -->

# Stepped

* One
* Two
* Three
`);
    expect(totalSteps(deck)).toBe(1 + 3);
  });
});

describe('stack effect and direction (§4.2)', () => {
  it('parses stack as an effect with a direction', () => {
    const deck = parseDeck(`<!-- reveal: step; effect: stack; direction: right -->

# Pile

* One
* Two
* Three
`);
    const screen = flatScreens(deck)[0];
    expect(screen?.reveal.effect).toBe('stack');
    expect(screen?.reveal.direction).toBe('right');
    expect(screen?.reveal.durationMs).toBe(300);
  });

  it('direction defaults to left when the marker omits it', () => {
    const deck = parseDeck(`<!-- reveal: step; effect: stack -->

# Pile

* One
* Two
`);
    const screen = flatScreens(deck)[0];
    expect(screen?.reveal.effect).toBe('stack');
    expect(screen?.reveal.direction).toBe('left');
  });

  it('direction defaults to left on a non-stack screen too', () => {
    const deck = parseDeck(`<!-- reveal: step; effect: fade-in -->

# Plain

* One
* Two
`);
    expect(flatScreens(deck)[0]?.reveal.direction).toBe('left');
  });

  it('an invalid direction is ignored and the default used', () => {
    const deck = parseDeck(`<!-- reveal: step; effect: stack; direction: sideways -->

# Pile

* One
* Two
`);
    const screen = flatScreens(deck)[0];
    expect(screen?.reveal.effect).toBe('stack');
    expect(screen?.reveal.direction).toBe('left');
  });

  it('direction cascades deck → Section → screen, per property', () => {
    const deck = parseDeck(`---
defaults:
  reveal: step
  effect: stack
  direction: up
---

<!-- section: Part one; direction: down -->

# Screen one

* One
* Two

***

<!-- reveal: direction: right -->

# Screen two

* One
* Two

***

# Screen three

* One
* Two
`);
    const screens = flatScreens(deck);
    // Screen one: deck direction up, Section overrides to down.
    expect(screens[0]?.reveal.direction).toBe('down');
    expect(screens[0]?.reveal.effect).toBe('stack');
    // Screen two: screen marker overrides direction only; effect stays deck stack.
    expect(screens[1]?.reveal.direction).toBe('right');
    expect(screens[1]?.reveal.effect).toBe('stack');
    // Screen three: same Section, so Section direction down still applies.
    expect(screens[2]?.reveal.direction).toBe('down');
  });

  it('a per-panel stack marker falls back to the screen effect; its duration still applies', () => {
    const deck = parseDeck(`<!-- reveal: step; effect: fade-in; duration: 500ms -->

# Moves

* One

<!-- reveal: effect: stack; duration: 1s -->

* Two
`);
    const screen = flatScreens(deck)[0];
    expect(screen?.reveal.effect).toBe('fade-in');
    expect(screen?.panels[1]?.effect).toBeUndefined();
    expect(screen?.panels[1]?.durationMs).toBe(1000);
  });

  it('a stack screen with a sequence deals its cards in sequence order', () => {
    const deck = parseDeck(`<!-- reveal: step; sequence: 3, 1, 2; effect: stack -->

# Ordered pile

* One
* Two
* Three
`);
    const screen = flatScreens(deck)[0];
    expect(screen?.reveal.sequence).toEqual([2, 0, 1]);
    expect(screen?.reveal.effect).toBe('stack');
    // Step count is unchanged by the effect: one step per panel.
    expect(totalSteps(deck)).toBe(3);
  });
});

describe('panel headings cap at h2 (issue #90)', () => {
  it('a # heading inside a panel renders as <h2>; the screen title is untouched', () => {
    const deck = parseDeck(`# Screen title\n\n# Panel heading\n\nBody text.\n`);
    const screen = flatScreens(deck)[0];
    expect(screen?.title).toBe('Screen title');
    const html = (screen?.panels ?? []).flatMap((p) => p.blocks.map((b) => b.html)).join('');
    expect(html).toContain('<h2>Panel heading</h2>');
    expect(html).not.toContain('<h1');
  });

  it('the deck title still comes from the first # heading when a later # is a panel heading', () => {
    const deck = parseDeck(`# Deck title\n\n# Panel heading\n\nBody text.\n`);
    expect(deck.title).toBe('Deck title');
    const screen = flatScreens(deck)[0];
    expect(screen?.title).toBe('Deck title');
    const html = (screen?.panels ?? []).flatMap((p) => p.blocks.map((b) => b.html)).join('');
    expect(html).toContain('<h2>Panel heading</h2>');
    expect(html).not.toContain('<h1');
  });
});

describe('speaker notes (issue #162, §4.4)', () => {
  it('a notes comment at the top of a screen lands on Screen.notes, verbatim', () => {
    const deck = parseDeck(
      '<!-- notes: Welcome the room: this deck explains Walkdown itself. -->\n\n# Hello\n\n* One\n',
    );
    const screen = flatScreens(deck)[0];
    expect(screen?.notes).toBe('Welcome the room: this deck explains Walkdown itself.');
  });

  it('semicolons and colons inside a note are just text — the note is not a reveal marker', () => {
    const deck = parseDeck(
      '<!-- notes: Remind the room: the demo is live; do not click the menu yet. -->\n\n# Hello\n\n* One\n',
    );
    const screen = flatScreens(deck)[0];
    expect(screen?.notes).toBe('Remind the room: the demo is live; do not click the menu yet.');
    // And it does not flip the screen into step-reveal on its own.
    expect(screen?.reveal.mode).toBe('all');
  });

  it('the first notes comment wins; notes sit beside section and reveal markers, in any order', () => {
    const deck = parseDeck(
      '<!-- reveal: step -->\n\n<!-- notes: Second note wins? No — the first does. -->\n\n<!-- notes: Ignored, the second. -->\n\n# Hello\n\n* One\n* Two\n',
    );
    const screen = flatScreens(deck)[0];
    expect(screen?.notes).toBe('Second note wins? No — the first does.');
    expect(screen?.reveal.mode).toBe('step');
  });

  it('an empty notes comment means no notes', () => {
    const deck = parseDeck('<!-- notes:   -->\n\n# Hello\n\n* One\n');
    expect(flatScreens(deck)[0]?.notes).toBeUndefined();
  });

  it('a notes comment after the content begins is ignored — notes live at the top of the screen', () => {
    const deck = parseDeck('# Hello\n\n* One\n\n<!-- notes: Too late, this is a panel comment. -->\n\n* Two\n');
    expect(flatScreens(deck)[0]?.notes).toBeUndefined();
  });

  it('notes stay on their own screen and never become panels, steps, or deck content', () => {
    const deck = parseDeck(
      '<!-- notes: Screen one note. -->\n\n# One\n\n* A\n\n***\n\n# Two\n\n* B\n\n***\n\n<!-- notes: Screen three note. -->\n\n# Three\n\n* C\n',
    );
    const screens = flatScreens(deck);
    expect(screens.map((s) => s.notes)).toEqual(['Screen one note.', undefined, 'Screen three note.']);
    expect(screens.map((s) => s.panels.length)).toEqual([1, 1, 1]);
    expect(totalSteps(deck)).toBe(3);
    const html = screens.flatMap((s) => s.panels.flatMap((p) => p.blocks.map((b) => b.html))).join('');
    expect(html).not.toContain('Screen one note');
    expect(html).not.toContain('Screen three note');
  });
});

describe('video markers (issue #163)', () => {
  it('a `video:` line on its own is a video panel, with the player as its only block', () => {
    const deck = parseDeck('# T\n\n<!-- video: https://www.youtube.com/watch?v=jNQXAC9IVRw -->\n\n* Text\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(2);
    const panel = screen?.panels[0];
    expect(panel?.kind).toBe('video');
    expect(panel?.blocks).toHaveLength(1);
    expect(panel?.blocks[0]?.type).toBe('video');
    expect(panel?.blocks[0]?.html).toContain(
      '<iframe src="https://www.youtube-nocookie.com/embed/jNQXAC9IVRw" title="YouTube video" loading="lazy"',
    );
    // A video panel has no text: its height is fixed by the fit,
    // not by text — the fit must not count it as an empty line.
    expect(panel?.text).toBe('');
  });

  it('a local .mp4 becomes a `<video>` panel', () => {
    const deck = parseDeck('# T\n\n<!-- video: ./videos/clip.mp4 -->\n');
    const panel = flatScreens(deck)[0]?.panels[0];
    expect(panel?.kind).toBe('video');
    expect(panel?.blocks[0]?.html).toContain('<video controls preload="metadata" loading="lazy" playsinline');
    expect(panel?.blocks[0]?.html).toContain('src="./videos/clip.mp4"');
  });

  it('a non-allowlisted URL is a text panel with the URL as a link, never an embed', () => {
    const deck = parseDeck('# T\n\n<!-- video: https://example.com/clip.mp4 -->\n');
    const panel = flatScreens(deck)[0]?.panels[0];
    expect(panel?.kind).toBe('text');
    expect(panel?.blocks[0]?.html).toBe('<p><a href="https://example.com/clip.mp4">https://example.com/clip.mp4</a></p>');
    expect(panel?.blocks[0]?.html).not.toContain('<iframe');
    expect(panel?.blocks[0]?.html).not.toContain('<video');
  });

  it('a `javascript:` URL in a video marker renders as plain text, not a live link', () => {
    const deck = parseDeck('# T\n\n<!-- video: javascript:alert(1) -->\n');
    const panel = flatScreens(deck)[0]?.panels[0];
    expect(panel?.kind).toBe('text');
    expect(panel?.blocks[0]?.html).toBe('<p>javascript:alert(1)</p>');
  });

  it('an empty `video:` marker is ignored (§3.3): it adds no panel', () => {
    const deck = parseDeck('# T\n\n<!-- video: -->\n\n* Text\n');
    expect(flatScreens(deck)[0]?.panels).toHaveLength(1);
  });

  it('a video marker as the first line of a screen still becomes its panel', () => {
    // The top-of-screen marker scan ends at a `video:` comment
    // instead of skipping it — otherwise a video-first screen
    // would lose its player.
    const deck = parseDeck('<!-- video: https://youtu.be/jNQXAC9IVRw -->\n\n# T\n\n* Text\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(2);
    expect(screen?.panels[0]?.kind).toBe('video');
  });

  it('a video marker after the screen reveal marker still becomes a panel', () => {
    const deck = parseDeck('<!-- reveal: step -->\n\n<!-- video: https://youtu.be/jNQXAC9IVRw -->\n\n# T\n\n* Text\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(2);
    expect(screen?.panels[0]?.kind).toBe('video');
    expect(screen?.reveal.mode).toBe('step');
  });

  it('a per-panel reveal marker immediately before a video marker applies to the video panel', () => {
    const deck = parseDeck('# T\n\n<!-- reveal: effect: zoom-in; duration: 1s -->\n\n<!-- video: https://youtu.be/jNQXAC9IVRw -->\n');
    const panel = flatScreens(deck)[0]?.panels[0];
    expect(panel?.kind).toBe('video');
    expect(panel?.effect).toBe('zoom-in');
    expect(panel?.durationMs).toBe(1000);
  });

  it('a video marker inside a list item is literal text, not a panel', () => {
    const deck = parseDeck('# T\n\n* point <!-- video: https://www.youtube.com/watch?v=jNQXAC9IVRw -->\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(1);
    expect(screen?.panels[0]?.kind).toBe('text');
    expect(screen?.panels[0]?.blocks[0]?.html).toContain('&lt;!-- video:');
    expect(screen?.panels[0]?.blocks[0]?.html).not.toContain('<iframe');
  });

  it('a video panel carries a panel-run class like any panel (#416)', () => {
    const deck = parseDeck('<!-- reveal: step -->\n\n# T\n\n<!-- class: big -->\n\n<!-- video: https://youtu.be/jNQXAC9IVRw -->\n');
    const panel = flatScreens(deck)[0]?.panels[0];
    expect(panel?.kind).toBe('video');
    expect(panel?.classNames).toEqual(['big']);
  });

  it('a semicolon in the URL survives: the marker never splits on `;`', () => {
    const deck = parseDeck('# T\n\n<!-- video: ./clip;v2.mp4 -->\n');
    const panel = flatScreens(deck)[0]?.panels[0];
    expect(panel?.kind).toBe('video');
    expect(panel?.blocks[0]?.html).toContain('src="./clip;v2.mp4"');
  });

  it('the URL is the first token: trailing words are ignored', () => {
    const deck = parseDeck('# T\n\n<!-- video: https://youtu.be/jNQXAC9IVRw some words -->\n');
    const panel = flatScreens(deck)[0]?.panels[0];
    expect(panel?.kind).toBe('video');
    expect(panel?.blocks[0]?.html).toContain('src="https://www.youtube-nocookie.com/embed/jNQXAC9IVRw"');
  });

  it('a caption paragraph and a code block attached to a video marker join its panel (issue #234)', () => {
    const deck = parseDeck(
      '# T\n\n<!-- video: https://www.youtube.com/watch?v=jNQXAC9IVRw -->\nEmbed an online video with:\n```html\n<!-- video: https://www.youtube.com/watch?v=jNQXAC9IVRw -->\n```\n\n<!-- video: ./videos/clip.mp4 -->\nEmbed a local video file with:\n```html\n<!-- video: ./videos/clip.mp4 -->\n```\n',
    );
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(2);
    // The YouTube panel: player, caption, snippet — one card.
    const youTube = screen?.panels[0];
    expect(youTube?.kind).toBe('video');
    expect(youTube?.blocks.map((b) => b.type)).toEqual(['video', 'paragraph', 'code']);
    expect(youTube?.text).toBe('Embed an online video with:');
    expect(youTube?.blocks[1]?.html).toBe('<p>Embed an online video with:</p>');
    expect(youTube?.blocks[2]?.html).toBe(
      '<pre><code class="language-html">&lt;!-- video: https://www.youtube.com/watch?v=jNQXAC9IVRw --&gt;</code></pre>',
    );
    // No iframe or <video> inside the code block: the marker
    // shown as code is text, not a second player.
    expect(youTube?.blocks[2]?.html).not.toContain('<iframe');
    expect(youTube?.blocks[2]?.html).not.toContain('<video');
    // The local panel: the same shape, its own caption.
    const local = screen?.panels[1];
    expect(local?.kind).toBe('video');
    expect(local?.blocks.map((b) => b.type)).toEqual(['video', 'paragraph', 'code']);
    expect(local?.text).toBe('Embed a local video file with:');
    expect(local?.blocks[2]?.html).toBe(
      '<pre><code class="language-html">&lt;!-- video: ./videos/clip.mp4 --&gt;</code></pre>',
    );
  });

  it('a blank line between a video marker and its caption ends the video panel (issue #234)', () => {
    const deck = parseDeck('# T\n\n<!-- video: https://youtu.be/jNQXAC9IVRw -->\n\nCaption here.\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(2);
    expect(screen?.panels[0]?.kind).toBe('video');
    expect(screen?.panels[0]?.blocks).toHaveLength(1);
    expect(screen?.panels[1]?.kind).toBe('text');
    expect(screen?.panels[1]?.text).toBe('Caption here.');
  });

  it('a list after a video marker is its own panel, not attached content (issue #234)', () => {
    const deck = parseDeck('# T\n\n<!-- video: https://youtu.be/jNQXAC9IVRw -->\n* Caption\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(2);
    expect(screen?.panels[0]?.kind).toBe('video');
    expect(screen?.panels[0]?.blocks).toHaveLength(1);
    expect(screen?.panels[1]?.kind).toBe('text');
  });

  it('a heading after a video marker is its own panel (issue #234)', () => {
    const deck = parseDeck('# T\n\n<!-- video: https://youtu.be/jNQXAC9IVRw -->\n## Head\n\nBody.\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(2);
    expect(screen?.panels[0]?.kind).toBe('video');
    expect(screen?.panels[0]?.blocks).toHaveLength(1);
    expect(screen?.panels[1]?.blocks.map((b) => b.type)).toEqual(['heading', 'paragraph']);
  });

  it('a non-allowlisted video marker does not open a panel for attached content (issue #234)', () => {
    const deck = parseDeck('# T\n\n<!-- video: https://example.com/clip.mp4 -->\nCaption here.\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(2);
    expect(screen?.panels[0]?.kind).toBe('text');
    expect(screen?.panels[1]?.kind).toBe('text');
  });

  it('an unclosed fence after a video marker still joins its panel, to the end of the screen (issue #234)', () => {
    const deck = parseDeck(
      '# T\n\n<!-- video: https://youtu.be/jNQXAC9IVRw -->\nCaption.\n```html\n<!-- video: https://youtu.be/jNQXAC9IVRw -->\n',
    );
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(1);
    expect(screen?.panels[0]?.blocks.map((b) => b.type)).toEqual(['video', 'paragraph', 'code']);
  });

  it('a per-panel reveal marker before a video marker applies to the whole grouped panel (issue #234)', () => {
    const deck = parseDeck(
      '# T\n\n<!-- reveal: effect: zoom-in; duration: 1s -->\n\n<!-- video: https://youtu.be/jNQXAC9IVRw -->\nCaption.\n',
    );
    const panel = flatScreens(deck)[0]?.panels[0];
    expect(panel?.kind).toBe('video');
    expect(panel?.effect).toBe('zoom-in');
    expect(panel?.durationMs).toBe(1000);
    expect(panel?.blocks.map((b) => b.type)).toEqual(['video', 'paragraph']);
  });
});

describe('per-panel classes (issue #165, §4.2)', () => {
  it('an inline `class:` comment on a bullet sets that panel only, and is stripped from the text', () => {
    const deck = parseDeck('# T\n\n* One\n* Two <!-- class: highlight -->\n* Three\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(3);
    expect(screen?.panels.map((p) => p.classNames)).toEqual([[], ['highlight'], []]);
    // The marker is gone from the rendered panel: no comment in
    // the HTML, and the plain text is just the bullet's words.
    expect(screen?.panels[1]?.blocks[0]?.html).not.toContain('<!--');
    expect(screen?.panels[1]?.blocks[0]?.html).not.toContain('highlight');
    expect(screen?.panels[1]?.text).toBe('Two');
  });

  it('a `class:` comment on its own line before a panel opens a run (#416)', () => {
    const deck = parseDeck('# T\n\n* One\n\n<!-- class: highlight -->\n\n* Two\n\n* Three\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(3);
    expect(screen?.panels.map((p) => p.classNames)).toEqual([[], ['highlight'], ['highlight']]);
  });

  it('the standalone form works before a paragraph panel, not just a bullet', () => {
    const deck = parseDeck('# T\n\nFirst para.\n\n<!-- class: lead -->\n\nSecond para.\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(2);
    expect(screen?.panels.map((p) => p.classNames)).toEqual([[], ['lead']]);
  });

  it('an inline panel class composes with the panel run — run first, own after (#416)', () => {
    const deck = parseDeck('<!-- reveal: step -->\n\n# T\n\n<!-- class: dimmed -->\n\n* One\n* Two <!-- class: highlight -->\n* Three\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.panels.map((p) => p.classNames)).toEqual([['dimmed'], ['dimmed', 'highlight'], ['dimmed']]);
  });

  it('invalid class tokens are ignored, and two class comments before one panel combine', () => {
    const deck = parseDeck('# T\n\n<!-- class: 123bad ok -->\n\n* One <!-- class: also-ok -->\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(1);
    expect(screen?.panels[0]?.classNames).toEqual(['ok', 'also-ok']);
  });

  it('a `class:` comment inside a backtick code span is displayed text, not a marker', () => {
    const deck = parseDeck('# T\n\n* Show `<!-- class: not-a-marker -->` as code\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.panels).toHaveLength(1);
    expect(screen?.panels[0]?.classNames).toEqual([]);
    expect(screen?.panels[0]?.blocks[0]?.html).toContain('<code>&lt;!-- class: not-a-marker --&gt;</code>');
  });

  it('a class marker and a reveal marker on the same panel both apply', () => {
    const deck = parseDeck('# T\n\n<!-- reveal: effect: zoom-in; duration: 1s -->\n\n<!-- class: highlight -->\n\n* One\n');
    const panel = flatScreens(deck)[0]?.panels[0];
    expect(panel?.effect).toBe('zoom-in');
    expect(panel?.durationMs).toBe(1000);
    expect(panel?.classNames).toEqual(['highlight']);
  });

  it('a class marker before a video panel applies to the video panel', () => {
    const deck = parseDeck('# T\n\n<!-- class: framed -->\n\n<!-- video: https://youtu.be/jNQXAC9IVRw -->\n');
    const panel = flatScreens(deck)[0]?.panels[0];
    expect(panel?.kind).toBe('video');
    expect(panel?.classNames).toEqual(['framed']);
  });

  it('a `class:` comment before the screen title scopes inside the screen (#416)', () => {
    const deck = parseDeck('<!-- class: highlight -->\n\n# T\n\n* One\n');
    expect(flatScreens(deck)[0]?.classNames).toEqual(['highlight']);
    expect(flatScreens(deck)[0]?.panels[0]?.classNames).toEqual([]);
  });

  it('a `class:` key inside a panel `reveal:` marker obeys position scope (#416 Q6)', () => {
    const deck = parseDeck('# T\n\n<!-- reveal: effect: fade-in; class: highlight -->\n\n* One\n* Two\n');
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels[0]?.effect).toBe('fade-in');
    expect(panels.map((p) => p.classNames)).toEqual([['highlight'], ['highlight']]);
  });
});

describe('screen backgrounds (issue #166, §4.2)', () => {
  it('a `background:` colour lands on the screen model', () => {
    const deck = parseDeck('<!-- reveal: step; background: #0B2545 -->\n\n# T\n\n* One\n');
    expect(flatScreens(deck)[0]?.background).toEqual({ kind: 'color', value: '#0B2545' });
  });

  it('a `background:` image path lands on the screen model', () => {
    const deck = parseDeck('<!-- reveal: step; background: ./images/title.jpg -->\n\n# T\n\n* One\n');
    expect(flatScreens(deck)[0]?.background).toEqual({ kind: 'image', value: './images/title.jpg' });
  });

  it('a `background:` does not change the reveal mode, and composes with class and columns', () => {
    const deck = parseDeck('<!-- reveal: background: ./images/title.jpg; class: hero; columns: 2 -->\n\n# T\n\n* One\n');
    const screen = flatScreens(deck)[0];
    expect(screen?.reveal.mode).toBe('all');
    expect(screen?.background).toEqual({ kind: 'image', value: './images/title.jpg' });
    expect(screen?.classNames).toEqual(['hero']);
    expect(screen?.maxColumns).toBe(2);
  });

  it('a `background:` that cannot be a background is ignored, never an error', () => {
    const deck = parseDeck('<!-- reveal: step; background: http://example.com/bg.jpg -->\n\n# T\n\n* One\n');
    expect(flatScreens(deck)[0]?.background).toBeUndefined();
    const deck2 = parseDeck('<!-- reveal: step; background: //example.com/bg.jpg -->\n\n# T\n\n* One\n');
    expect(flatScreens(deck2)[0]?.background).toBeUndefined();
  });

  it('a screen with no `background:` carries no background field', () => {
    const deck = parseDeck('# T\n\n* One\n');
    expect(flatScreens(deck)[0]?.background).toBeUndefined();
  });

  it('a `background:` in a panel marker is ignored — it is screen-level only (§4.1)', () => {
    const deck = parseDeck('# T\n\n* One\n\n<!-- reveal: effect: zoom-in; background: #0B2545 -->\n\n* Two\n');
    expect(flatScreens(deck)[0]?.background).toBeUndefined();
  });
});

describe('tables (§2.5, §3.2, issue #338)', () => {
  it('a standalone table is one table panel, captioned with the screen title', () => {
    const deck = parseDeck(`# Shortcuts\n\n| Key | Action |\n| --- | --- |\n| O | All screens |\n`);
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels).toHaveLength(1);
    expect(panels[0]?.kind).toBe('table');
    expect(panels[0]?.blocks).toHaveLength(1);
    expect(panels[0]?.blocks[0]?.type).toBe('table');
    expect(panels[0]?.blocks[0]?.html).toContain('<caption>Shortcuts</caption>');
    expect(panels[0]?.blocks[0]?.html).toContain('<th scope="col">Key</th>');
    expect(panels[0]?.text).toBe('Key Action O All screens');
  });

  it('a table screen keeps its own step: bullets and a table are two panels', () => {
    const deck = parseDeck(`# Mixed\n\n- One bullet.\n\n| A | B |\n| --- | --- |\n| x | y |\n`);
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels.map((p) => p.kind)).toEqual(['text', 'table']);
  });

  it('a table inside a list item stays in that item’s panel, with no caption', () => {
    const deck = parseDeck(`# In a bullet\n\n* Lead text\n  | A | B |\n  | --- | --- |\n  | x | y |\n* Next panel.\n`);
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels).toHaveLength(2);
    expect(panels[0]?.kind).toBe('text');
    // The bullet marker is stripped before the panel renders, so
    // the item's text is a paragraph and the table follows it in
    // the same panel — one panel, two blocks, no caption.
    expect(panels[0]?.blocks[0]?.html).toContain('<p>Lead text</p>');
    expect(panels[0]?.blocks[0]?.html).toContain('<div class="wd-table"><table>');
    expect(panels[0]?.blocks[0]?.html).not.toContain('<caption>');
    expect(panels[0]?.blocks[0]?.html).toContain('<td>x</td>');
  });

  it('a malformed table is literal text, not a table panel', () => {
    const deck = parseDeck(`# Broken\n\n| A | B |\n| --- |\n| x | y |\n`);
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels).toHaveLength(1);
    expect(panels[0]?.kind).toBe('text');
    expect(panels[0]?.blocks[0]?.html).not.toContain('<table>');
    // The literal pipes survive in the HTML; plainText strips
    // Markdown syntax, so the panel text has the words only.
    expect(panels[0]?.blocks[0]?.html).toContain('| A | B |');
    expect(panels[0]?.text).toBe('A B x y');
  });

  it('a table in a deck variable resolves as text, escaped (issue #338)', () => {
    // Placeholders in cells are plain template text: the value
    // lands escaped, like any other paragraph text.
    const deck = parseDeck(`# Vars\n\n| Key | Value |\n| --- | --- |\n| {{name}} | {{n}} |\n`);
    const panel = flatScreens(deck)[0]?.panels[0];
    expect(panel?.kind).toBe('table');
    expect(panel?.text).toContain('{{name}}');
  });
});

describe('direct image (issue #361)', () => {
  it('a screen-level image is direct, with the title as caption', () => {
    const deck = parseDeck('# T\n\n![Alt text](pic.png "My caption")\n');
    const panel = flatScreens(deck)[0]?.panels[0];
    expect(panel?.kind).toBe('image');
    expect(panel?.directImage).toBe(true);
    expect(panel?.blocks[0]?.html).toBe(
      '<figure class="wd-direct-image"><img alt="Alt text" src="pic.png"><figcaption>My caption</figcaption></figure>',
    );
  });

  it('no title, no caption', () => {
    const deck = parseDeck('# T\n\n![Alt](pic.png)\n');
    const html = flatScreens(deck)[0]?.panels[0]?.blocks[0]?.html ?? '';
    expect(html).toContain('<figure class="wd-direct-image">');
    expect(html).not.toContain('figcaption');
    expect(html).not.toContain('title=');
  });

  it('a bullet image stays a card: no direct flag, no figure', () => {
    const deck = parseDeck('# T\n\n* ![Alt](pic.png "Cap")\n');
    const panel = flatScreens(deck)[0]?.panels[0];
    expect(panel?.kind).toBe('image');
    expect(panel?.directImage).toBeUndefined();
    expect(panel?.blocks[0]?.html).not.toContain('wd-direct-image');
    expect(panel?.blocks[0]?.html).toContain('title="Cap"');
  });

  it('mixed screen: direct image in document order, its own panel', () => {
    const deck = parseDeck('<!-- reveal: step -->\n\n# T\n\n* One\n\n![Alt](pic.png)\n\n* Two\n');
    const panels = flatScreens(deck)[0]?.panels ?? [];
    expect(panels.map((p) => p.kind)).toEqual(['text', 'image', 'text']);
    expect(panels.map((p) => p.directImage === true)).toEqual([false, true, false]);
    expect(totalSteps(deck)).toBe(3);
  });

  it('an unsafe source renders as alt text only, no figure', () => {
    const deck = parseDeck('# T\n\n![Alt](javascript:alert(1) "Cap")\n');
    const html = flatScreens(deck)[0]?.panels[0]?.blocks[0]?.html ?? '';
    expect(html).toBe('Alt');
  });

  it('caption and alt are escaped', () => {
    const deck = parseDeck('# T\n\n![A <b> & "q"](pic.png "C <script> & more")\n');
    const html = flatScreens(deck)[0]?.panels[0]?.blocks[0]?.html ?? '';
    expect(html).not.toContain('<script>');
    expect(html).toContain('<figcaption>C &lt;script&gt; &amp; more</figcaption>');
    expect(html).toContain('alt="A &lt;b&gt; &amp; &quot;q&quot;"');
  });
});
