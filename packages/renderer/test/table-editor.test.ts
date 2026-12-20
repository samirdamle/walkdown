/**
 * Table grid editor (issue #417): the pure table grammar
 * (find/serialize, alignment + escaped-pipe round-trip), the
 * overlay controls and cell navigation, and the Markdown
 * mode trigger — caret entry/tap opens, typing never does,
 * Save rewrites only the table lines, Cancel discards, and
 * neither reopens until the caret leaves and re-enters.
 */
import { describe, expect, it } from 'vitest';
import { MarkdownMode } from '../src/markdown.js';
import { escapeTableCell, findTable, serializeTable } from '../src/table-editor.js';

const SOURCE = [
  '# Deck',
  '',
  '| Name | Note |',
  '| :--- | ---: |',
  '| a \\| b | `x|y` |',
  '| c | d |',
  '',
  'tail',
].join('\n');

describe('findTable / serializeTable', () => {
  it('finds the table from any of its lines, aligns raw, escaped pipes restored', () => {
    const lines = SOURCE.split('\n');
    for (const line of [2, 3, 4, 5]) {
      const model = findTable(lines, line);
      expect(model?.start).toBe(2);
      expect(model?.end).toBe(5);
      expect(model?.header).toEqual(['Name', 'Note']);
      expect(model?.aligns).toEqual([':---', '---:']);
      expect(model?.rows).toEqual([
        ['a | b', '`x|y`'],
        ['c', 'd'],
      ]);
    }
    expect(findTable(lines, 0)).toBeNull();
    expect(findTable(lines, 7)).toBeNull();
  });

  it('round-trips: alignment markers verbatim, literal pipes re-escaped, code-span pipes bare', () => {
    const model = findTable(SOURCE.split('\n'), 4);
    expect(model).not.toBeNull();
    expect(serializeTable(model!)).toEqual([
      '| Name | Note |',
      '| :--- | ---: |',
      '| a \\| b | `x|y` |',
      '| c | d |',
    ]);
  });

  it('rejects a separator whose cell count differs, and a header with no separator', () => {
    expect(findTable(['| A | B |', '| --- |', '| 1 | 2 |'], 0)).toBeNull();
    expect(findTable(['| A | B |', '| 1 | 2 |'], 0)).toBeNull();
    expect(findTable(['| A |', 'text'], 0)).toBeNull();
  });

  it('pads short rows, drops extra cells, keeps the header indent on every row', () => {
    const model = findTable(['  | A | B |', '  | --- | :---: |', '  | 1 |', '  | 2 | 3 | 4 |'], 2);
    expect(model?.rows).toEqual([
      ['1', ''],
      ['2', '3'],
    ]);
    expect(serializeTable(model!)).toEqual([
      '  | A | B |',
      '  | --- | :---: |',
      '  | 1 |  |',
      '  | 2 | 3 |',
    ]);
  });

  it('finds a table after pipe-prefixed text, as the core scanner does', () => {
    const model = findTable(['| not a table |', '| A |', '| --- |', '| 1 |'], 3);
    expect(model?.start).toBe(1);
    expect(model?.rows).toEqual([['1']]);
  });

  it('keeps a trailing escaped-pipe cell in header and body (#422)', () => {
    const model = findTable(['| A | B \\|', '| --- | --- |', '| 1 | 2 \\|'], 2);
    expect(model?.header).toEqual(['A', 'B |']);
    expect(model?.rows).toEqual([['1', '2 |']]);
    expect(serializeTable(model!)).toEqual([
      '| A | B \\| |',
      '| --- | --- |',
      '| 1 | 2 \\| |',
    ]);
  });

  it('escapeTableCell collapses newlines and never double-escapes', () => {
    expect(escapeTableCell(' a\n b ')).toBe('a b');
    expect(escapeTableCell('a | b')).toBe('a \\| b');
    expect(escapeTableCell('a \\| b')).toBe('a \\| b');
    expect(escapeTableCell('`a|b`')).toBe('`a|b`');
  });
});

function fixture(source = SOURCE): {
  mode: MarkdownMode;
  editor: HTMLTextAreaElement;
  overlay: () => HTMLElement | null;
  cell: (row: number, col: number) => HTMLInputElement;
  button: (label: string) => HTMLButtonElement;
  clickAt: (needle: string) => void;
} {
  document.body.innerHTML = `
    <div class="wd-deck"><div class="wd-screen" tabindex="0"></div>
    <div class="wd-markdown" hidden><div class="wd-markdown-inner">
      <div class="wd-markdown-bar">
        <button class="wd-markdown-mode" type="button">View</button>
        <button class="wd-markdown-code" type="button">Walkdown Code Off</button>
        <button class="wd-markdown-scheme" type="button">Light</button>
        <button class="wd-markdown-exit" type="button">Walkdown</button>
      </div>
      <div class="wd-markdown-view" tabindex="0" hidden></div>
      <textarea class="wd-markdown-editor" hidden></textarea>
    </div></div></div>`;
  const q = <T extends HTMLElement>(sel: string): T => document.querySelector(sel) as T;
  const editor = q<HTMLTextAreaElement>('.wd-markdown-editor');
  const mode = new MarkdownMode(
    q('.wd-markdown'),
    q('.wd-markdown-view'),
    editor,
    q('.wd-markdown-mode'),
    q('.wd-markdown-code'),
    q('.wd-markdown-scheme'),
    q('.wd-deck'),
    q('.wd-screen'),
  );
  mode.open(source, 'light');
  mode.setMode('edit');
  return {
    mode,
    editor,
    overlay: () => document.querySelector('.wd-table-editor'),
    cell: (row, col) =>
      document.querySelector(`input[data-row="${row}"][data-col="${col}"]`) as HTMLInputElement,
    button: (label) =>
      Array.from(document.querySelectorAll<HTMLButtonElement>('.wd-table-editor-btn')).find(
        (b) => b.textContent === label,
      ) as HTMLButtonElement,
    clickAt: (needle) => {
      const at = editor.value.indexOf(needle);
      editor.focus();
      editor.setSelectionRange(at, at);
      editor.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    },
  };
}

describe('Markdown mode table grid', () => {
  it('tap into a table opens the grid focused on that cell; View never opens it', () => {
    const f = fixture();
    f.mode.setMode('view');
    f.clickAt('| c');
    expect(f.mode.tableEditorOpen).toBe(false);
    f.mode.setMode('edit');
    f.clickAt('| c');
    expect(f.mode.tableEditorOpen).toBe(true);
    expect(f.overlay()?.hidden).toBe(false);
    expect(f.cell(1, 0).value).toBe('c');
    expect(document.activeElement).toBe(f.cell(1, 0));
    expect(f.cell(0, 0).value).toBe('a | b');
    expect(f.cell(0, 1).value).toBe('`x|y`');
  });

  it('keyboard caret entry opens; typing inside a table never does', () => {
    const f = fixture();
    const at = f.editor.value.indexOf('| c');
    f.editor.focus();
    f.editor.setSelectionRange(at, at);
    f.editor.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowDown', bubbles: true }));
    expect(f.mode.tableEditorOpen).toBe(true);
    f.button('Cancel').click();
    expect(f.mode.tableEditorOpen).toBe(false);
    // Still inside, suppressed: another arrow keyup does not reopen.
    f.editor.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp', bubbles: true }));
    expect(f.mode.tableEditorOpen).toBe(false);
    // Leave and re-enter: opens again.
    f.clickAt('tail');
    f.clickAt('| c');
    expect(f.mode.tableEditorOpen).toBe(true);
  });

  it('Save rewrites only the table lines; everything else byte-identical', () => {
    const f = fixture();
    f.clickAt('| c');
    f.cell(1, 0).value = 'cee | see';
    f.button('Save').click();
    expect(f.mode.tableEditorOpen).toBe(false);
    expect(f.mode.text).toBe(
      [
        '# Deck',
        '',
        '| Name | Note |',
        '| :--- | ---: |',
        '| a \\| b | `x|y` |',
        '| cee \\| see | d |',
        '',
        'tail',
      ].join('\n'),
    );
    // Suppressed after save: tapping the table again stays raw.
    f.clickAt('| cee');
    expect(f.mode.tableEditorOpen).toBe(false);
  });

  it('Cancel and Escape discard every edit, source untouched', () => {
    const f = fixture();
    f.clickAt('| c');
    f.cell(1, 0).value = 'changed';
    f.button('Add row').click();
    f.button('Cancel').click();
    expect(f.mode.text).toBe(SOURCE);
    f.clickAt('tail');
    f.clickAt('| c');
    expect(f.mode.tableEditorOpen).toBe(true);
    f.cell(0, 0).value = 'changed';
    f.cell(0, 0).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(f.mode.tableEditorOpen).toBe(false);
    expect(f.mode.text).toBe(SOURCE);
  });

  it('row/column controls: add, move, delete, with header and last-column guards', () => {
    const f = fixture();
    f.clickAt('| a');
    expect(f.button('Delete row').disabled).toBe(false);
    f.button('Add row').click();
    expect(f.cell(1, 0).value).toBe('');
    f.cell(1, 0).value = 'new';
    f.cell(1, 1).value = 'row';
    f.button('Move row down').click();
    expect(f.cell(2, 0).value).toBe('new');
    expect(f.button('Move row down').disabled).toBe(true);
    f.button('Move row up').click();
    f.button('Add column').click();
    // Inserted right of the selected column; Note shifts right.
    expect(f.cell(-1, 1).value).toBe('');
    expect(f.cell(-1, 2).value).toBe('Note');
    f.cell(-1, 1).value = 'Extra';
    f.button('Save').click();
    expect(f.mode.text).toContain('| Name | Extra | Note |');
    expect(f.mode.text).toContain('| :--- | --- | ---: |');
    expect(f.mode.text).toContain('| new |  | row |');

    const g = fixture('| Only |\n| --- |\n| 1 |');
    g.clickAt('| 1');
    expect(g.button('Delete column').disabled).toBe(true);
    g.cell(-1, 0).focus();
    expect(g.button('Delete row').disabled).toBe(true);
    expect(g.button('Move row up').disabled).toBe(true);
    g.button('Add row').click();
    expect(g.cell(0, 0).value).toBe('');
    g.button('Delete row').click();
    g.button('Save').click();
    expect(g.mode.text).toBe('| Only |\n| --- |\n| 1 |');
  });

  it('Tab walks cells, Enter moves down and adds a row from the last row', () => {
    const f = fixture();
    f.clickAt('| Name');
    const key = (k: string, shift = false): void => {
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true }),
      );
    };
    expect(document.activeElement).toBe(f.cell(-1, 0));
    key('Tab');
    expect(document.activeElement).toBe(f.cell(-1, 1));
    key('Tab');
    expect(document.activeElement).toBe(f.cell(0, 0));
    key('Tab', true);
    expect(document.activeElement).toBe(f.cell(-1, 1));
    key('Enter');
    expect(document.activeElement).toBe(f.cell(0, 1));
    key('Enter');
    expect(document.activeElement).toBe(f.cell(1, 1));
    key('Enter');
    expect(document.activeElement).toBe(f.cell(2, 1));
    f.button('Cancel').click();
    expect(f.mode.text).toBe(SOURCE);
  });

  it('IME composition: Enter/Escape/Tab do not act on the grid (#422)', () => {
    const f = fixture();
    f.clickAt('| Name');
    const composing = (k: string): void => {
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', {
          key: k,
          bubbles: true,
          cancelable: true,
          // jsdom honours isComposing in the init dict.
          isComposing: true,
        } as KeyboardEventInit),
      );
    };
    composing('Enter');
    expect(document.activeElement).toBe(f.cell(-1, 0));
    composing('Tab');
    expect(document.activeElement).toBe(f.cell(-1, 0));
    composing('Escape');
    expect(f.mode.tableEditorOpen).toBe(true);
    f.button('Cancel').click();
    expect(f.mode.text).toBe(SOURCE);
  });

  it('cell inputs disable autocapitalize/autocorrect/spellcheck (#422)', () => {
    const f = fixture();
    f.clickAt('| Name');
    for (const input of [f.cell(-1, 0), f.cell(0, 1)]) {
      expect(input.getAttribute('autocapitalize')).toBe('off');
      expect(input.getAttribute('autocorrect')).toBe('off');
      expect(input.spellcheck).toBe(false);
      expect(input.autocomplete).toBe('off');
    }
    f.button('Cancel').click();
  });

  it('works with Code On, and table-like lines in a fence never open it', () => {
    const f = fixture();
    f.mode.toggleCode();
    expect(f.mode.codeVisible).toBe(true);
    f.clickAt('| c');
    expect(f.mode.tableEditorOpen).toBe(true);
    f.button('Cancel').click();

    const g = fixture('```md\n| A |\n| --- |\n| 1 |\n```');
    g.clickAt('| 1');
    expect(g.mode.tableEditorOpen).toBe(false);
  });
});
