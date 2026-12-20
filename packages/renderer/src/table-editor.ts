/**
 * Table grid editor (issue #417, docs/prd/table-editor.md):
 * the editable grid overlay for a GFM pipe table in Markdown
 * Edit. The pure half mirrors the core table grammar (§3.2):
 * a row line starts with a pipe, cells split on unescaped
 * pipes, a pipe inside a code span does not split, and an
 * escaped pipe is a literal pipe. The DOM half is a labelled
 * overlay with one text input per cell; nothing is written
 * back until the author explicitly saves, and a save hands
 * the caller only the table's replacement lines.
 */

/** A table found in source lines: header, raw alignment markers, body rows. */
export interface TableModel {
  /** First source line (the header row), 0-based. */
  start: number;
  /** Last source line (the last body row, or the separator), 0-based. */
  end: number;
  /** The header line's leading whitespace, kept on every row. */
  indent: string;
  header: string[];
  /** Raw separator cells (---, :---, :---:, ---:), preserved verbatim. */
  aligns: string[];
  rows: string[][];
}

const SEPARATOR_CELL = /^:?-+:?$/;

/**
 * Split one table row line into trimmed cells, restoring an
 * escaped pipe to a literal one — the core's splitTableRow
 * reading (§3.2), mirrored here because the renderer may not
 * import core internals.
 */
export function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  const cells: string[] = [];
  let current = '';
  let i = 0;
  let codeLen = 0;
  // Only a final pipe that acted as a delimiter contributes an
  // empty edge cell; a trailing escaped/code-span pipe is cell
  // content and must not drop the last cell (#422).
  let endedOnDelimiter = false;
  while (i < trimmed.length) {
    const ch = trimmed[i] ?? '';
    if (ch === '`') {
      let j = i;
      while (j < trimmed.length && trimmed[j] === '`') j++;
      const run = j - i;
      if (codeLen === 0) codeLen = run;
      else if (run === codeLen) codeLen = 0;
      endedOnDelimiter = false;
      current += trimmed.slice(i, j);
      i = j;
      continue;
    }
    if (ch === '\\' && codeLen === 0 && trimmed[i + 1] === '|') {
      endedOnDelimiter = false;
      current += '|';
      i += 2;
      continue;
    }
    if (ch === '|' && codeLen === 0) {
      endedOnDelimiter = true;
      cells.push(current);
      current = '';
      i++;
      continue;
    }
    endedOnDelimiter = false;
    current += ch;
    i++;
  }
  cells.push(current);
  if (trimmed.startsWith('|')) cells.shift();
  if (endedOnDelimiter && trimmed.length > 1) cells.pop();
  return cells.map((c) => c.trim());
}

/** The raw separator cells of a line, or null when it is not a separator row. */
function separatorCells(line: string): string[] | null {
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;
  return cells.every((c) => SEPARATOR_CELL.test(c)) ? cells : null;
}

function isTableStart(lines: string[], i: number): boolean {
  const header = lines[i]?.trim() ?? '';
  if (!header.startsWith('|')) return false;
  const separator = lines[i + 1];
  if (separator === undefined) return false;
  const aligns = separatorCells(separator);
  if (aligns === null) return false;
  return splitTableRow(header).length === aligns.length;
}

/**
 * The table containing source line `line`, or null. The table
 * is the earliest valid header in the consecutive pipe-line
 * run around the caret — the same run the core scanner
 * claims — so a separator-like body row never starts a
 * second table, and a table after pipe-prefixed text is
 * still found. Body rows normalise to the header's cell
 * count, as the parser reads them.
 */
export function findTable(lines: string[], line: number): TableModel | null {
  if (line < 0 || line >= lines.length) return null;
  if (!(lines[line] ?? '').trim().startsWith('|')) return null;
  let runStart = line;
  while (runStart > 0 && (lines[runStart - 1] ?? '').trim().startsWith('|')) runStart--;
  let runEnd = line;
  while (runEnd + 1 < lines.length && (lines[runEnd + 1] ?? '').trim().startsWith('|')) runEnd++;
  for (let start = runStart; start <= line; start++) {
    if (!isTableStart(lines, start)) continue;
    const header = splitTableRow(lines[start] ?? '');
    const aligns = separatorCells(lines[start + 1] ?? '') ?? [];
    const rows: string[][] = [];
    for (let i = start + 2; i <= runEnd; i++) {
      const cells = splitTableRow(lines[i] ?? '');
      rows.push(header.map((_, c) => cells[c] ?? ''));
    }
    const indent = /^\s*/.exec(lines[start] ?? '')?.[0] ?? '';
    return { start, end: runEnd, indent, header, aligns, rows };
  }
  return null;
}

/**
 * One cell as written back: trimmed, newlines collapsed to
 * spaces (one row is one line), and a literal pipe escaped
 * unless it sits inside a code span or is already escaped —
 * the exact inverse of the split reading.
 */
export function escapeTableCell(text: string): string {
  const flat = text.replace(/\s*\r?\n\s*/g, ' ').trim();
  let out = '';
  let i = 0;
  let codeLen = 0;
  while (i < flat.length) {
    const ch = flat[i] ?? '';
    if (ch === '`') {
      let j = i;
      while (j < flat.length && flat[j] === '`') j++;
      const run = j - i;
      if (codeLen === 0) codeLen = run;
      else if (run === codeLen) codeLen = 0;
      out += flat.slice(i, j);
      i = j;
      continue;
    }
    if (ch === '\\' && codeLen === 0 && flat[i + 1] === '|') {
      out += '\\|';
      i += 2;
      continue;
    }
    out += ch === '|' && codeLen === 0 ? '\\|' : ch;
    i++;
  }
  return out;
}

/** The table as Markdown lines: indent kept, alignment markers verbatim. */
export function serializeTable(model: TableModel): string[] {
  const row = (cells: string[]): string =>
    `${model.indent}| ${cells.map(escapeTableCell).join(' | ')} |`;
  return [
    row(model.header),
    `${model.indent}| ${model.aligns.join(' | ')} |`,
    ...model.rows.map(row),
  ];
}

export interface TableGridCallbacks {
  /** Explicit Save: the replacement lines for the table's source range. */
  onSave: (model: TableModel, lines: string[]) => void;
  /** Cancel / Escape: discard, source untouched. */
  onCancel: () => void;
}

const TOOLBAR: Array<{ action: string; label: string }> = [
  { action: 'add-row', label: 'Add row' },
  { action: 'delete-row', label: 'Delete row' },
  { action: 'move-up', label: 'Move row up' },
  { action: 'move-down', label: 'Move row down' },
  { action: 'add-column', label: 'Add column' },
  { action: 'delete-column', label: 'Delete column' },
];

/**
 * The grid overlay. Owns its DOM and a working copy of the
 * model; cell inputs are the working copy's surface, read
 * back into the model before every structural operation and
 * on Save. Row -1 is the header; body rows are 0-based.
 */
export class TableGridEditor {
  private readonly overlay: HTMLDivElement;
  private readonly gridWrap: HTMLDivElement;
  private readonly toolbarBtns = new Map<string, HTMLButtonElement>();
  private readonly saveBtn: HTMLButtonElement;
  private model: TableModel | null = null;
  private selected = { row: -1, col: 0 };

  constructor(
    hostEl: HTMLElement,
    private readonly callbacks: TableGridCallbacks,
  ) {
    this.overlay = document.createElement('div');
    this.overlay.className = 'wd-table-editor';
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    this.overlay.setAttribute('aria-label', 'Edit table');
    this.overlay.hidden = true;

    const title = document.createElement('div');
    title.className = 'wd-table-editor-title';
    title.textContent = 'Edit table';
    this.overlay.append(title);

    const toolbar = document.createElement('div');
    toolbar.className = 'wd-table-editor-toolbar';
    for (const { action, label } of TOOLBAR) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wd-table-editor-btn';
      btn.dataset.action = action;
      btn.textContent = label;
      btn.addEventListener('click', this._onToolbar);
      this.toolbarBtns.set(action, btn);
      toolbar.append(btn);
    }
    this.overlay.append(toolbar);

    this.gridWrap = document.createElement('div');
    this.gridWrap.className = 'wd-table-editor-scroll';
    this.gridWrap.tabIndex = 0;
    this.gridWrap.setAttribute('role', 'region');
    this.gridWrap.setAttribute('aria-label', 'Table cells');
    this.overlay.append(this.gridWrap);

    const footer = document.createElement('div');
    footer.className = 'wd-table-editor-footer';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'wd-table-editor-btn wd-table-editor-cancel';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => this._cancel());
    this.saveBtn = document.createElement('button');
    this.saveBtn.type = 'button';
    this.saveBtn.className = 'wd-table-editor-btn wd-table-editor-save';
    this.saveBtn.textContent = 'Save';
    this.saveBtn.addEventListener('click', () => this._save());
    footer.append(cancelBtn, this.saveBtn);
    this.overlay.append(footer);

    this.overlay.addEventListener('keydown', this._onKeyDown);
    this.gridWrap.addEventListener('focusin', this._onFocusIn);
    hostEl.append(this.overlay);
  }

  get isOpen(): boolean {
    return this.model !== null;
  }

  /** Open on a working copy of `model`, focusing the given cell. */
  open(model: TableModel, focus: { row: number; col: number }): void {
    this.model = {
      ...model,
      header: [...model.header],
      aligns: [...model.aligns],
      rows: model.rows.map((r) => [...r]),
    };
    this.selected = {
      row: Math.min(Math.max(focus.row, -1), this.model.rows.length - 1),
      col: Math.min(Math.max(focus.col, 0), this.model.header.length - 1),
    };
    this.overlay.hidden = false;
    this._render();
    this._focusCell(this.selected.row, this.selected.col);
  }

  /** Close without saving or firing callbacks (host load, mode exit). */
  close(): void {
    this.model = null;
    this.overlay.hidden = true;
  }

  destroy(): void {
    this.overlay.removeEventListener('keydown', this._onKeyDown);
    this.gridWrap.removeEventListener('focusin', this._onFocusIn);
    this.overlay.remove();
  }

  private _cancel(): void {
    if (this.model === null) return;
    this.close();
    this.callbacks.onCancel();
  }

  private _save(): void {
    if (this.model === null) return;
    this._readInputs();
    const model = this.model;
    this.close();
    this.callbacks.onSave(model, serializeTable(model));
  }

  /** Read every cell input back into the working model. */
  private _readInputs(): void {
    if (this.model === null) return;
    for (const input of Array.from(this.gridWrap.querySelectorAll<HTMLInputElement>('input[data-row]'))) {
      const row = Number(input.dataset.row);
      const col = Number(input.dataset.col);
      if (row === -1) this.model.header[col] = input.value;
      else if (this.model.rows[row] !== undefined) this.model.rows[row][col] = input.value;
    }
  }

  private _onFocusIn = (event: FocusEvent): void => {
    const input = event.target as HTMLInputElement;
    if (input.dataset?.row === undefined) return;
    this.selected = { row: Number(input.dataset.row), col: Number(input.dataset.col) };
    this._syncToolbar();
  };

  private _onToolbar = (event: Event): void => {
    const action = (event.currentTarget as HTMLButtonElement).dataset.action;
    if (this.model === null || action === undefined) return;
    this._readInputs();
    const { row, col } = this.selected;
    const blank = (): string[] => this.model!.header.map(() => '');
    switch (action) {
      case 'add-row':
        this.model.rows.splice(row + 1, 0, blank());
        this.selected.row = row + 1;
        break;
      case 'delete-row':
        if (row < 0) return;
        this.model.rows.splice(row, 1);
        this.selected.row = Math.min(row, this.model.rows.length - 1);
        break;
      case 'move-up':
      case 'move-down': {
        const to = action === 'move-up' ? row - 1 : row + 1;
        if (row < 0 || to < 0 || to >= this.model.rows.length) return;
        const [moved] = this.model.rows.splice(row, 1);
        this.model.rows.splice(to, 0, moved ?? blank());
        this.selected.row = to;
        break;
      }
      case 'add-column':
        this.model.header.splice(col + 1, 0, '');
        this.model.aligns.splice(col + 1, 0, '---');
        for (const r of this.model.rows) r.splice(col + 1, 0, '');
        this.selected.col = col + 1;
        break;
      case 'delete-column':
        if (this.model.header.length <= 1) return;
        this.model.header.splice(col, 1);
        this.model.aligns.splice(col, 1);
        for (const r of this.model.rows) r.splice(col, 1);
        this.selected.col = Math.min(col, this.model.header.length - 1);
        break;
      default:
        return;
    }
    this._render();
    this._focusCell(this.selected.row, this.selected.col);
  };

  private _onKeyDown = (event: KeyboardEvent): void => {
    if (this.model === null) return;
    // The overlay owns its keys: deck shortcuts and the
    // Markdown-mode Escape never fire from inside the grid.
    event.stopPropagation();
    // IME composition owns Enter/Escape/Tab (confirm/cancel the
    // composition) — never act on the grid mid-composition (#422).
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this._cancel();
      return;
    }
    const target = event.target as HTMLElement;
    const isCell = target instanceof HTMLInputElement && target.dataset.row !== undefined;
    if (event.key === 'Tab') {
      if (isCell) {
        event.preventDefault();
        this._stepCell(event.shiftKey ? -1 : 1);
      } else if (target === this.saveBtn && !event.shiftKey) {
        event.preventDefault();
        this._focusCell(-1, 0);
      } else if (event.shiftKey && target === this.toolbarBtns.get('add-row')) {
        event.preventDefault();
        this.saveBtn.focus();
      }
      return;
    }
    if (event.key === 'Enter' && isCell) {
      event.preventDefault();
      const { row, col } = this.selected;
      if (row < this.model.rows.length - 1) {
        this._focusCell(row + 1, col);
      } else {
        // Enter on the last row adds a row, like a spreadsheet.
        this._readInputs();
        this.model.rows.push(this.model.header.map(() => ''));
        this._render();
        this._focusCell(this.model.rows.length - 1, col);
      }
    }
  };

  /** Tab order over cells, header first; out of the ends reaches the controls. */
  private _stepCell(delta: 1 | -1): void {
    if (this.model === null) return;
    const cols = this.model.header.length;
    const total = cols * (this.model.rows.length + 1);
    const index = (this.selected.row + 1) * cols + this.selected.col + delta;
    if (index < 0) {
      this.toolbarBtns.get('add-row')?.focus();
      return;
    }
    if (index >= total) {
      this.saveBtn.focus();
      return;
    }
    this._focusCell(Math.floor(index / cols) - 1, index % cols);
  }

  private _focusCell(row: number, col: number): void {
    const input = this.gridWrap.querySelector<HTMLInputElement>(
      `input[data-row="${row}"][data-col="${col}"]`,
    );
    input?.focus();
    input?.select();
  }

  private _syncToolbar(): void {
    if (this.model === null) return;
    const { row } = this.selected;
    const set = (action: string, disabled: boolean): void => {
      const btn = this.toolbarBtns.get(action);
      if (btn !== undefined) btn.disabled = disabled;
    };
    set('delete-row', row < 0);
    set('move-up', row <= 0);
    set('move-down', row < 0 || row >= this.model.rows.length - 1);
    set('delete-column', this.model.header.length <= 1);
  }

  private _render(): void {
    if (this.model === null) return;
    const table = document.createElement('table');
    table.className = 'wd-table-editor-grid';
    const cell = (row: number, col: number, value: string, head: boolean): HTMLElement => {
      const wrap = document.createElement(head ? 'th' : 'td');
      if (head) wrap.scope = 'col';
      const input = document.createElement('input');
      input.type = 'text';
      input.value = value;
      input.dataset.row = String(row);
      input.dataset.col = String(col);
      input.setAttribute(
        'aria-label',
        head ? `Header column ${col + 1}` : `Row ${row + 1} column ${col + 1}`,
      );
      input.autocomplete = 'off';
      // Markdown typed on iPhone must not be capitalised or
      // autocorrected into different cell content (#422).
      input.setAttribute('autocapitalize', 'off');
      input.setAttribute('autocorrect', 'off');
      input.spellcheck = false;
      wrap.append(input);
      return wrap;
    };
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    this.model.header.forEach((value, col) => headRow.append(cell(-1, col, value, true)));
    thead.append(headRow);
    const tbody = document.createElement('tbody');
    this.model.rows.forEach((cells, row) => {
      const tr = document.createElement('tr');
      cells.forEach((value, col) => tr.append(cell(row, col, value, false)));
      tbody.append(tr);
    });
    table.append(thead, tbody);
    this.gridWrap.replaceChildren(table);
    this._syncToolbar();
  }
}
