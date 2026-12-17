import { describe, expect, it } from 'vitest';
import { computeFoldRanges, viewLines } from '../src/markdown-fold.js';
import type { FoldRange } from '../src/markdown-fold.js';

function ranges(source: string): FoldRange[] {
  return computeFoldRanges(source);
}

/** Expanding the folds of a view reproduces the source lines exactly,
 * except blank lines between two consecutive folds, which the
 * folded projection omits (§6.13, issue #348) — they stay in the
 * buffer and Code On shows them. */
function expand(source: string, codeVisible: boolean): string[] {
  const lines = source.split('\n');
  return viewLines(source, codeVisible).flatMap((entry) =>
    entry.kind === 'fold' ? lines.slice(entry.start, entry.end + 1) : [entry.text],
  );
}

describe('computeFoldRanges (§6.13, issue #344)', () => {
  it('folds the doc-start frontmatter block, exactly as the parser reads it', () => {
    const source = '---\ntitle: Walkdown\ntheme: ocean\n---\n\n# Walkdown\n';
    expect(ranges(source)).toEqual([{ start: 0, end: 3, kind: 'frontmatter' }]);
  });

  it('does not fold frontmatter with no closing delimiter — the parser reads none either', () => {
    const source = '---\ntitle: Walkdown\n\n# Walkdown\n';
    expect(ranges(source)).toEqual([]);
  });

  it('does not fold delimiter lines or a later --- rule: authored structure, not plumbing', () => {
    const source = '**** Part\n\n# One\n\n:::: 2:1\n* A\n\n::: \n* B\n\n::::\n\n**\n\n- plain\n\n---\n\n***\n\n# Two\n';
    expect(ranges(source)).toEqual([]);
  });

  it('folds whole-line HTML comments: reveal markers and class comments', () => {
    const source = '# One\n\n<!-- reveal: step -->\n\n- A\n<!-- class: dimmed -->\n';
    expect(ranges(source)).toEqual([
      { start: 2, end: 2, kind: 'comment' },
      { start: 5, end: 5, kind: 'comment' },
    ]);
  });

  it('never folds a comment sharing its line with content', () => {
    const source = '# One\n\n- A <!-- class: highlight -->\n- B <!-- reveal: step -->\n';
    expect(ranges(source)).toEqual([]);
  });

  it('folds a multi-line comment block, and stops at its closing line', () => {
    const source = '# One\n\n<!--\n  a long note\n  over two lines\n-->\n\n- A\n';
    expect(ranges(source)).toEqual([{ start: 2, end: 5, kind: 'comment' }]);
  });

  it('does not fold comment text inside a fenced code block: it is literal code', () => {
    const source = '# One\n\n```html\n<!-- not a comment -->\n```\n\n<!-- real -->\n';
    expect(ranges(source)).toEqual([{ start: 6, end: 6, kind: 'comment' }]);
  });

  it('folds the trailing CSS fence only — the deck stylesheet, as the parser reads it', () => {
    const source = '# One\n\n```js\nconst x = 1;\n```\n\n```css\n.wd-panel { opacity: 0.5; }\n```\n';
    expect(ranges(source)).toEqual([{ start: 6, end: 8, kind: 'css' }]);
  });

  it('does not fold a CSS fence that is not last, or that has content after it', () => {
    const notLast = '# One\n\n```css\n.wd-panel {}\n```\n\n```js\nconst x = 1;\n```\n';
    expect(ranges(notLast)).toEqual([]);
    const withContent = '# One\n\n```css\n.wd-panel {}\n```\n\n# Two\n';
    expect(ranges(withContent)).toEqual([]);
  });

  it('does not fold an unclosed fence, and never folds fenced content lines', () => {
    const source = '# One\n\n```js\nconst x = 1;\n';
    expect(ranges(source)).toEqual([]);
  });

  it('never folds fenced code blocks or {{variable}} placeholders: they are content', () => {
    const source = '# {{customer.name}}\n\n```js\nconst revenue = {{revenue}};\n```\n\n- Total {{revenue}}\n';
    expect(ranges(source)).toEqual([]);
  });

  it('folds the demo deck the way the parser reads it: frontmatter, comments, trailing CSS', () => {
    const source =
      '---\ntitle: Walkdown\ntheme: ocean\n---\n\n# Walkdown\n\n<!-- reveal: step -->\n\n- A\n\n```css\n.wd-panel {}\n```\n';
    expect(ranges(source)).toEqual([
      { start: 0, end: 3, kind: 'frontmatter' },
      { start: 7, end: 7, kind: 'comment' },
      { start: 11, end: 13, kind: 'css' },
    ]);
  });
});

describe('viewLines (§6.13, issue #344)', () => {
  it('collapses each folded range to one placeholder with its line count', () => {
    const source = '---\ntitle: X\n---\n\n# Walkdown\n\n<!-- reveal: step -->\n\n- A\n';
    const lines = viewLines(source, false);
    expect(lines).toEqual([
      { kind: 'fold', start: 0, end: 2, foldKind: 'frontmatter', count: 3 },
      { kind: 'line', text: '', sourceLine: 3, inCode: false, heading: false },
      { kind: 'line', text: '# Walkdown', sourceLine: 4, inCode: false, heading: true },
      { kind: 'line', text: '', sourceLine: 5, inCode: false, heading: false },
      { kind: 'fold', start: 6, end: 6, foldKind: 'comment', count: 1 },
      { kind: 'line', text: '', sourceLine: 7, inCode: false, heading: false },
      { kind: 'line', text: '- A', sourceLine: 8, inCode: false, heading: false },
      { kind: 'line', text: '', sourceLine: 9, inCode: false, heading: false },
    ]);
  });

  it('shows every line with Code On — no folds, placeholders gone', () => {
    const source = '---\ntitle: X\n---\n\n# Walkdown\n\n<!-- reveal: step -->\n\n- A\n';
    const lines = viewLines(source, true);
    expect(lines.every((entry) => entry.kind === 'line')).toBe(true);
    expect(lines).toHaveLength(source.split('\n').length);
    expect(lines.map((entry) => (entry.kind === 'line' ? entry.text : ''))).toEqual(
      source.split('\n'),
    );
  });

  it('classifies heading lines and fenced-code lines, and never a heading inside a fence', () => {
    const source = '# Title\n\n```md\n# Not a heading\n```\n\n## Sub\n';
    const lines = viewLines(source, true);
    const bySource = new Map(
      lines.filter((e) => e.kind === 'line').map((e) => [e.sourceLine, e]),
    );
    expect(bySource.get(0)?.heading).toBe(true);
    expect(bySource.get(0)?.inCode).toBe(false);
    expect(bySource.get(3)?.heading).toBe(false);
    expect(bySource.get(3)?.inCode).toBe(true);
    expect(bySource.get(2)?.inCode).toBe(true);
    expect(bySource.get(6)?.heading).toBe(true);
  });

  it('expanding the folds reproduces the source byte-identical, folded or not', () => {
    const source =
      '---\ntitle: Walkdown\ntheme: ocean\ndefaults:\n  reveal: step\n---\n\n# Walkdown\n\n<!-- reveal: step -->\n\n- One <!-- class: highlight -->\n\n```js\nconst x = 1;\n```\n\n```css\n.wd-panel { opacity: 0.5; }\n```\n';
    expect(expand(source, false)).toEqual(source.split('\n'));
    expect(expand(source, true)).toEqual(source.split('\n'));
    expect(expand(source, false).join('\n')).toBe(source);
  });

  it('omits blank lines between two consecutive folds, so the placeholders stack (issue #348)', () => {
    // The demo deck's head: frontmatter, then three whole-line
    // comments, each separated by one blank line.
    const source = '---\ntitle: X\n---\n\n<!-- section: Intro -->\n\n<!-- reveal: step -->\n\n# Walkdown\n';
    const lines = viewLines(source, false);
    expect(lines).toEqual([
      { kind: 'fold', start: 0, end: 2, foldKind: 'frontmatter', count: 3 },
      { kind: 'fold', start: 4, end: 4, foldKind: 'comment', count: 1 },
      { kind: 'fold', start: 6, end: 6, foldKind: 'comment', count: 1 },
      { kind: 'line', text: '', sourceLine: 7, inCode: false, heading: false },
      { kind: 'line', text: '# Walkdown', sourceLine: 8, inCode: false, heading: true },
      { kind: 'line', text: '', sourceLine: 9, inCode: false, heading: false },
    ]);
    // The omitted blank lines are the only exception to the
    // expand invariant: they stay in the buffer (Code On
    // shows them), they are just not rows in the folded view.
    expect(expand(source, false)).toEqual([
      '---',
      'title: X',
      '---',
      '<!-- section: Intro -->',
      '<!-- reveal: step -->',
      '',
      '# Walkdown',
      '',
    ]);
    expect(expand(source, true)).toEqual(source.split('\n'));
  });

  it('omits a run of blank lines between two folds, and keeps blank lines next to content', () => {
    const source = '# One\n\n<!-- a -->\n\n\n<!-- b -->\n\n# Two\n';
    const lines = viewLines(source, false);
    expect(lines).toEqual([
      { kind: 'line', text: '# One', sourceLine: 0, inCode: false, heading: true },
      { kind: 'line', text: '', sourceLine: 1, inCode: false, heading: false },
      { kind: 'fold', start: 2, end: 2, foldKind: 'comment', count: 1 },
      { kind: 'fold', start: 5, end: 5, foldKind: 'comment', count: 1 },
      { kind: 'line', text: '', sourceLine: 6, inCode: false, heading: false },
      { kind: 'line', text: '# Two', sourceLine: 7, inCode: false, heading: true },
      { kind: 'line', text: '', sourceLine: 8, inCode: false, heading: false },
    ]);
  });
});
