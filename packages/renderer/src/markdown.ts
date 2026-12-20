// Markdown mode (§6.13, issues #329, #344, #349): the deck as a
// reader-first surface — a rendered preview in View (the core's
// static render of the resolved deck, in document flow, not
// screens), and an editable textarea in Edit mode that works
// with Walkdown Code On or Off.
//
// The mode owns the DOM, the focus, and the open state; the
// element owns entry/exit precedence, the debounced edit
// apply, and the keys (its `_onKeyDown` routes around the
// editor and the view while the mode is open, so typing
// never triggers a deck shortcut). The element also owns the
// preview HTML: the mode asks for it through a callback, so
// the preview is always the element's current resolved deck
// — the same deck the presentation shows — and can never
// drift from it.
//
// One buffer, two edit surfaces (§6.13, editing while
// folded): the mode owns `_source` — the whole source —
// and the textarea is a surface onto it. With Code On the
// textarea holds the whole source; with Code Off it holds
// the folded projection, one line per visible source line,
// each bound to its source line number. Every input in the
// folded surface reconciles by a line diff against the
// previous projection (prefix/suffix strip, LCS over the
// middle, so two edits in one input stay two hunks),
// splicing each changed hunk into the buffer at its
// mapped source lines. The one guard,
// enforced in that reconcile step so it covers typing,
// paste, drag, IME, and programmatic sets alike: an edit
// whose source span intersects a folded range is refused
// and the projected text and caret are restored. Backspace
// at a line start and Delete at a line end next to a fold
// are caught earlier, at keydown: instead of merging, the
// caret moves to the neighbouring visible line. Folded
// ranges are never removed and spliced back, so folding
// can never eat plumbing — there is no filter-and-write-back
// path at all.
//
// Theme: neutral light/dark, decoupled from the deck theme
// (§6.13). The default follows the deck theme's scheme on
// entry; an explicit toggle persists per host in
// localStorage (guarded — a host that blocks storage
// simply defaults on every entry).
//
// No editor library and no focus trap, deliberately: the
// platform's textarea gives native selection, undo, and
// mobile keyboards in Edit mode, and Tab moves natively
// between the view/editor, the bar buttons, and out of the
// deck. There is no focus-based close — the mode ends only
// via the Walkdown button, `M` outside the editor, Escape,
// or a host loading a new deck.

import { computeFoldRanges, viewLines } from './markdown-fold.js';
import { TableGridEditor, findTable } from './table-editor.js';
import type { TableModel } from './table-editor.js';

export interface MarkdownModeCallbacks {
  /** Re-arm the idle timer when the mode opens or closes (§6.5). */
  onOpen?: () => void;
  onClose?: () => void;
  /**
   * The current preview HTML (the static render of the
   * element's resolved deck, §6.13 Preview), or null when
   * there is no deck to preview. The mode keeps the last
   * good preview when this returns null, so a deck with no
   * screens never blanks the view.
   */
  getPreviewHtml?: () => string | null;
  /**
   * Called before View renders, so the element can flush
   * any pending edit first — the preview then shows the
   * latest buffer, including an edit still inside its
   * debounce (§6.13 Preview).
   */
  onEnterView?: () => void;
}

/** View (read-only) or Edit (textarea, Code On or Off). */
export type MarkdownEditMode = 'view' | 'edit';

/** The mode's neutral scheme — light or dark, never a deck palette. */
export type MarkdownScheme = 'light' | 'dark';

const SCHEME_STORAGE_KEY = 'walkdown:markdown-scheme';

function readStoredScheme(): MarkdownScheme | null {
  try {
    const value = globalThis.localStorage?.getItem(SCHEME_STORAGE_KEY) ?? null;
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function storeScheme(scheme: MarkdownScheme): void {
  try {
    globalThis.localStorage?.setItem(SCHEME_STORAGE_KEY, scheme);
  } catch {
    // Storage blocked: the mode simply defaults on every entry.
  }
}

/** A caret as a source position: a source line and a column in it. */
interface SourceCaret {
  sourceLine: number;
  col: number;
}

/**
 * A changed run between two line lists: the prev lines
 * [prevStart, prevEnd) are replaced by the next lines
 * [nextStart, nextEnd). Either side may be empty (a pure
 * insertion or deletion).
 */
interface LineHunk {
  prevStart: number;
  prevEnd: number;
  nextStart: number;
  nextEnd: number;
}

/** A hunk with its source insertion point resolved. */
interface AppliedHunk extends LineHunk {
  insertAt: number;
}

/**
 * The changed runs between two line lists: common
 * prefix/suffix stripped first, then an LCS walk over the
 * middle region, so two edits in one input (a paste, a
 * programmatic whole-value set) stay two hunks instead of
 * one span that spuriously crosses a fold. The DP is
 * capped: a huge middle region falls back to a single
 * hunk, which the fold guard still keeps safe (it can
 * only refuse, never corrupt).
 */
function diffLineRanges(prev: string[], next: string[]): LineHunk[] {
  let start = 0;
  while (start < prev.length && start < next.length && prev[start] === next[start]) start++;
  let endPrev = prev.length;
  let endNext = next.length;
  while (
    endPrev > start &&
    endNext > start &&
    prev[endPrev - 1] === next[endNext - 1]
  ) {
    endPrev--;
    endNext--;
  }
  if (start === endPrev && start === endNext) return [];
  const a = prev.slice(start, endPrev);
  const b = next.slice(start, endNext);
  if (a.length * b.length > 250000) {
    return [{ prevStart: start, prevEnd: endPrev, nextStart: start, nextEnd: endNext }];
  }
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i]![j] =
        a[i] === b[j] ? (dp[i + 1]?.[j + 1] ?? 0) + 1 : Math.max(dp[i + 1]?.[j] ?? 0, dp[i]?.[j + 1] ?? 0);
    }
  }
  const hunks: LineHunk[] = [];
  let i = 0;
  let j = 0;
  let hunk: LineHunk | null = null;
  const flush = (): void => {
    if (hunk !== null) {
      hunks.push(hunk);
      hunk = null;
    }
  };
  while (i < m || j < n) {
    if (i < m && j < n && a[i] === b[j]) {
      flush();
      i++;
      j++;
    } else if (j < n && (i === m || (dp[i]?.[j + 1] ?? 0) >= (dp[i + 1]?.[j] ?? 0))) {
      if (hunk === null) {
        hunk = { prevStart: start + i, prevEnd: start + i, nextStart: start + j, nextEnd: start + j + 1 };
      } else {
        hunk.nextEnd = start + j + 1;
      }
      j++;
    } else {
      if (hunk === null) {
        hunk = { prevStart: start + i, prevEnd: start + i + 1, nextStart: start + j, nextEnd: start + j };
      } else {
        hunk.prevEnd = start + i + 1;
      }
      i++;
    }
  }
  flush();
  return hunks;
}


/** A visible line of the folded edit surface and its source line. */
interface ProjectedLine {
  text: string;
  sourceLine: number;
}

/** Markdown mode: the reader-first raw-source surface (§6.13). */
export class MarkdownMode {
  private _isOpen = false;
  private _mode: MarkdownEditMode = 'view';
  private _codeVisible = false;
  private _scheme: MarkdownScheme = 'light';

  /**
   * Whether the viewport is below the 480px compact-bar
   * breakpoint (§6.13, issue #347): the Code button shows
   * its short label. Tracked by a matchMedia listener, so
   * the label follows a live resize; false where
   * matchMedia is unavailable (the long label then shows).
   */
  private _codeNarrow = false;
  private _codeNarrowQuery: MediaQueryList | null = null;
  private _onCodeNarrowChange = (): void => {
    this._codeNarrow = this._codeNarrowQuery?.matches ?? false;
    this._sync();
  };

  /**
   * The buffer: the whole source, folds included. The
   * textarea is a surface onto it, never the source of
   * truth — in folded Edit it holds only the projection.
   */
  private _source = '';

  /**
   * The visible-line → source-line mapping of the folded
   * edit surface, or null when the editor shows the whole
   * source (Code On). Only meaningful in Edit + Code Off.
   */
  private _projected: ProjectedLine[] | null = null;

  /**
   * The last good preview HTML. The view renders from the
   * element's resolved deck through `getPreviewHtml`; when
   * that returns null (no deck, or a deck with no screens)
   * the last preview stays, so the view never blanks.
   */
  private _previewHtml = '';

  /**
   * The table grid editor (§6.13, issue #417): opens when
   * the caret enters a table in Edit, writes back only on
   * explicit Save. `_caretTableKey` is the table range the
   * caret currently sits in; `_suppressedTableKey` is the
   * range just saved/cancelled, which must not reopen until
   * the caret leaves it.
   */
  private readonly _tableEditor: TableGridEditor;
  private _caretTableKey: string | null = null;
  private _suppressedTableKey: string | null = null;
  private _tableCaret: SourceCaret | null = null;

  /**
   * @param el the `.wd-markdown` region element.
   * @param viewEl the `.wd-markdown-view` read-only projection.
   * @param editorEl the `.wd-markdown-editor` textarea.
   * @param modeBtn the View / Edit toggle button.
   * @param codeBtn the Walkdown Code Off/On toggle button.
   * @param schemeBtn the Dark / Light toggle button.
   * @param deckEl the `.wd-deck` element (carries the markdown-open class).
   * @param screenEl the screen region, for returning focus on close.
   */
  constructor(
    private readonly el: HTMLElement,
    private readonly viewEl: HTMLElement,
    private readonly editorEl: HTMLTextAreaElement,
    private readonly modeBtn: HTMLButtonElement,
    private readonly codeBtn: HTMLButtonElement,
    private readonly schemeBtn: HTMLButtonElement,
    private readonly deckEl: HTMLElement,
    private readonly screenEl: HTMLElement,
    private readonly callbacks: MarkdownModeCallbacks = {},
  ) {
    this.modeBtn.addEventListener('click', this._onModeClick);
    this.codeBtn.addEventListener('click', this._onCodeClick);
    this.schemeBtn.addEventListener('click', this._onSchemeClick);
    if (typeof window.matchMedia === 'function') {
      this._codeNarrowQuery = window.matchMedia('(max-width: 480px)');
      this._codeNarrow = this._codeNarrowQuery.matches;
      this._codeNarrowQuery.addEventListener('change', this._onCodeNarrowChange);
    }
    // Registered in the constructor, before the element's
    // own `input` listener (connectedCallback), so the
    // buffer is reconciled before the element reads `text`
    // for its debounced apply.
    this.editorEl.addEventListener('input', this._onEditorInput);
    this.editorEl.addEventListener('keydown', this._onEditorKeyDown);
    this.editorEl.addEventListener('click', this._onEditorTap);
    this.editorEl.addEventListener('keyup', this._onEditorCaretMove);
    this._tableEditor = new TableGridEditor(this.el, {
      onSave: this._onTableSave,
      onCancel: this._onTableCancel,
    });
  }

  /** Remove the listeners added in the constructor. */
  destroy(): void {
    this.modeBtn.removeEventListener('click', this._onModeClick);
    this.codeBtn.removeEventListener('click', this._onCodeClick);
    this.schemeBtn.removeEventListener('click', this._onSchemeClick);
    this._codeNarrowQuery?.removeEventListener('change', this._onCodeNarrowChange);
    this.editorEl.removeEventListener('input', this._onEditorInput);
    this.editorEl.removeEventListener('keydown', this._onEditorKeyDown);
    this.editorEl.removeEventListener('click', this._onEditorTap);
    this.editorEl.removeEventListener('keyup', this._onEditorCaretMove);
    this._tableEditor.destroy();
  }

  /** Whether the table grid editor is open (§6.13, issue #417). */
  get tableEditorOpen(): boolean {
    return this._tableEditor.isOpen;
  }

  get isOpen(): boolean {
    return this._isOpen;
  }

  get mode(): MarkdownEditMode {
    return this._mode;
  }

  get codeVisible(): boolean {
    return this._codeVisible;
  }

  get scheme(): MarkdownScheme {
    return this._scheme;
  }

  /** The buffer's current text — the source as edited so far, folds included. */
  get text(): string {
    return this._source;
  }

  /**
   * Open the mode showing `source` (the template source,
   * placeholders intact — §6.13) in View mode with
   * Walkdown Code Off, and move focus into the read-only
   * view. The value is set only on the closed→open
   * transition, so re-opening an open mode never clobbers
   * in-progress edits or the caret. `deckScheme` is the
   * current Walkdown theme's light/dark scheme — the
   * default when the host has no stored choice.
   */
  open(source: string, deckScheme: MarkdownScheme): void {
    if (this._isOpen) return;
    this._isOpen = true;
    this._mode = 'view';
    this._codeVisible = false;
    this._scheme = readStoredScheme() ?? deckScheme;
    this._source = source;
    this._projected = null;
    this._caretTableKey = null;
    this._suppressedTableKey = null;
    this.editorEl.value = source;
    this._renderPreview();
    this._sync();
    this.viewEl.focus();
    this.callbacks.onOpen?.();
  }

  /**
   * Close the mode. `returnFocus` defaults to true — focus
   * returns to the screen region, as for the overview
   * (§6.10). Pass false when the close is not the user's
   * exit (a host loading a new deck): focus is wherever
   * the host left it, and yanking it would surprise.
   */
  close(returnFocus = true): void {
    if (!this._isOpen) return;
    this._tableEditor.close();
    this._isOpen = false;
    this._sync();
    if (returnFocus) this.screenEl.focus();
    this.callbacks.onClose?.();
  }

  /**
   * Switch mode. Edit shows the editor surface for the
   * current Code state (whole source, or the folded
   * projection — Code Off stays in Edit); View flushes any
   * pending edit first (so the preview shows the latest
   * buffer) and re-renders the preview from the applied
   * deck, then takes focus.
   */
  setMode(mode: MarkdownEditMode): void {
    if (!this._isOpen || mode === this._mode) return;
    this._tableEditor.close();
    if (mode === 'view') this.callbacks.onEnterView?.();
    this._mode = mode;
    if (mode === 'edit') {
      this._showEditor();
      this._sync();
      this.editorEl.focus();
    } else {
      this._renderPreview();
      this._sync();
      this.viewEl.focus();
    }
  }

  /**
   * Re-render the preview from the element's current deck.
   * A no-op unless the mode is open in View — the element
   * calls this after a resolved-deck apply, so an edit or a
   * variable change while in View updates the preview.
   */
  refreshPreview(): void {
    if (!this._isOpen || this._mode !== 'view') return;
    this._renderPreview();
  }

  /**
   * Flip Walkdown Code. In Edit mode the edit surface is
   * re-rendered (whole source or folded projection) and
   * the mode stays Edit, caret preserved by source line;
   * in View mode the button is hidden, so this only runs
   * from Edit — the preview re-renders, unchanged, since
   * plumbing never shows in it.
   */
  toggleCode(): void {
    if (!this._isOpen) return;
    this._codeVisible = !this._codeVisible;
    if (this._mode === 'edit') {
      const caret = this._captureCaretSource();
      this._showEditor();
      if (caret !== null) this._restoreCaretSource(caret);
    } else {
      this._renderPreview();
    }
    this._sync();
  }

  /** Flip the neutral scheme and persist the choice. */
  toggleScheme(): void {
    if (!this._isOpen) return;
    this._scheme = this._scheme === 'light' ? 'dark' : 'light';
    storeScheme(this._scheme);
    this._sync();
  }

  private _onModeClick = (): void => {
    this.setMode(this._mode === 'view' ? 'edit' : 'view');
  };

  private _onCodeClick = (): void => {
    this.toggleCode();
  };

  private _onSchemeClick = (): void => {
    this.toggleScheme();
  };

  /**
   * An edit in the editor. With Code On the textarea is
   * the buffer; with Code Off it is the folded projection
   * and the edit reconciles into the buffer (§6.13).
   * Runs before the element's own `input` listener, so
   * the element's debounced apply always reads the
   * reconciled buffer through `text`.
   */
  private _onEditorInput = (): void => {
    if (!this._isOpen || this._mode !== 'edit') return;
    if (this._codeVisible || this._projected === null) {
      this._source = this.editorEl.value;
      this._projected = null;
    } else {
      this._reconcileFoldedEdit();
    }
    // Typing never opens the grid (authoring a table pipe
    // by pipe stays plain text); it only tracks where the
    // caret sits, so a later entry is a real transition.
    this._trackCaretTable();
  };

  /** A tap/click into a table opens the grid (§6.13, issue #417). */
  private _onEditorTap = (): void => {
    this._maybeOpenTable(true);
  };

  /** Keyboard caret movement into a table opens the grid. */
  private _onEditorCaretMove = (event: KeyboardEvent): void => {
    if (
      event.key.startsWith('Arrow') ||
      event.key === 'Home' ||
      event.key === 'End' ||
      event.key === 'PageUp' ||
      event.key === 'PageDown'
    ) {
      this._maybeOpenTable(false);
    }
  };

  /** The table at the caret, or null — never inside a fence or folded plumbing. */
  private _tableAtCaret(): { model: TableModel; caret: SourceCaret } | null {
    const caret = this._captureCaretSource();
    if (caret === null) return null;
    const lines = this._source.split('\n');
    const model = findTable(lines, caret.sourceLine);
    if (model === null) return null;
    const headerLine = viewLines(this._source, true).find(
      (e) => e.kind === 'line' && e.sourceLine === model.start,
    );
    if (headerLine?.kind === 'line' && headerLine.inCode) return null;
    if (computeFoldRanges(this._source).some((r) => model.start >= r.start && model.start <= r.end)) {
      return null;
    }
    return { model, caret };
  }

  private _trackCaretTable(): void {
    const found = this._isOpen && this._mode === 'edit' ? this._tableAtCaret() : null;
    const key = found === null ? null : `${found.model.start}:${found.model.end}`;
    this._caretTableKey = key;
    if (key !== this._suppressedTableKey) this._suppressedTableKey = null;
  }

  private _maybeOpenTable(fromTap: boolean): void {
    if (!this._isOpen || this._mode !== 'edit' || this._tableEditor.isOpen) return;
    const found = this._tableAtCaret();
    if (found === null) {
      this._caretTableKey = null;
      this._suppressedTableKey = null;
      return;
    }
    const { model, caret } = found;
    const key = `${model.start}:${model.end}`;
    const wasInside = this._caretTableKey === key;
    this._caretTableKey = key;
    if (this._suppressedTableKey === key) return;
    if (!fromTap && wasInside) return;
    this._tableCaret = caret;
    const row = caret.sourceLine <= model.start + 1 ? -1 : caret.sourceLine - model.start - 2;
    const lineText = this._source.split('\n')[caret.sourceLine] ?? '';
    const pipes = lineText.slice(0, caret.col).split('|').length - 1;
    this._tableEditor.open(model, { row, col: Math.max(0, pipes - 1) });
  }

  /**
   * Explicit Save (§6.13, issue #417): splice only the
   * table's lines into the buffer, re-render the edit
   * surface, and fire the editor's input path so the edit
   * applies through the normal debounced route. The caret
   * returns to the table without reopening the grid.
   */
  private _onTableSave = (model: TableModel, tableLines: string[]): void => {
    const lines = this._source.split('\n');
    lines.splice(model.start, model.end - model.start + 1, ...tableLines);
    this._source = lines.join('\n');
    const key = `${model.start}:${model.start + tableLines.length - 1}`;
    this._caretTableKey = key;
    this._suppressedTableKey = key;
    this._showEditor();
    this.editorEl.focus();
    this._restoreCaretSource(this._tableCaret ?? { sourceLine: model.start, col: 0 });
    this.editorEl.dispatchEvent(new Event('input', { bubbles: true }));
  };

  /** Cancel: source untouched, caret back where it entered the table. */
  private _onTableCancel = (): void => {
    const found = this._tableAtCaret();
    if (found !== null) {
      const key = `${found.model.start}:${found.model.end}`;
      this._caretTableKey = key;
      this._suppressedTableKey = key;
    }
    this.editorEl.focus();
    if (this._tableCaret !== null) this._restoreCaretSource(this._tableCaret);
  };

  /**
   * Backspace at a line start / Delete at a line end in
   * the folded editor: when the neighbouring visible
   * lines are separated by a fold, merging would eat the
   * fold — so the key is swallowed and the caret moves to
   * the neighbouring visible line instead. A selection is
   * left alone: the reconcile guard refuses it if it
   * spans a fold.
   */
  private _onEditorKeyDown = (event: KeyboardEvent): void => {
    if (!this._isOpen || this._mode !== 'edit' || this._codeVisible || this._projected === null) return;
    if (event.key !== 'Backspace' && event.key !== 'Delete') return;
    const el = this.editorEl;
    if (el.selectionStart === null || el.selectionStart !== el.selectionEnd) return;
    const projected = this._projected;
    const { line, col } = this._lineColAt(el.value, el.selectionStart);
    if (event.key === 'Backspace') {
      if (col !== 0 || line === 0) return;
      const prevLine = projected[line - 1];
      const curLine = projected[line];
      if (prevLine === undefined || curLine === undefined) return;
      if (curLine.sourceLine > prevLine.sourceLine + 1) {
        event.preventDefault();
        const offset = this._offsetOfProjectedLine(line - 1, prevLine.text.length);
        el.setSelectionRange(offset, offset);
      }
      return;
    }
    const curLine = projected[line];
    const nextLine = projected[line + 1];
    if (curLine === undefined || nextLine === undefined) return;
    if (col !== curLine.text.length) return;
    if (nextLine.sourceLine > curLine.sourceLine + 1) {
      event.preventDefault();
      const offset = this._offsetOfProjectedLine(line + 1, 0);
      el.setSelectionRange(offset, offset);
    }
  };

  /**
   * Reconcile one input in the folded editor into the
   * buffer: diff the textarea's lines against the previous
   * projection and splice each changed hunk into the
   * buffer at its mapped source lines. Refuses — restoring
   * the projected text and caret — any edit with a hunk
   * whose source span intersects a folded range, so a
   * merge across a fold can never eat plumbing. A pure
   * insertion at the very start of the source lands after
   * a doc-start frontmatter fold, so the frontmatter
   * always still starts at line 0.
   */
  private _reconcileFoldedEdit(): void {
    const prev = this._projected;
    if (prev === null) return;
    const nextLines = this.editorEl.value.split('\n');
    const prevLines = prev.map((p) => p.text);
    const hunks = diffLineRanges(prevLines, nextLines);
    if (hunks.length === 0) return;
    const folds = computeFoldRanges(this._source);
    const applied: AppliedHunk[] = [];
    for (const h of hunks) {
      if (h.prevEnd > h.prevStart) {
        const srcStart = prev[h.prevStart]?.sourceLine ?? 0;
        const srcEnd = prev[h.prevEnd - 1]?.sourceLine ?? 0;
        if (folds.some((r) => r.start <= srcEnd && r.end >= srcStart)) {
          this._restoreProjectedEditor(h.prevStart);
          return;
        }
        applied.push({ ...h, insertAt: srcStart });
      } else {
        let insertAt = h.prevStart === 0 ? 0 : (prev[h.prevStart - 1]?.sourceLine ?? -1) + 1;
        const fm = folds.find((r) => r.kind === 'frontmatter' && r.start === 0);
        if (fm !== undefined && insertAt <= fm.end) insertAt = fm.end + 1;
        applied.push({ ...h, insertAt });
      }
    }
    // Apply last hunk first, so earlier source indices
    // stay valid while splicing.
    const sourceLines = this._source.split('\n');
    for (let k = applied.length - 1; k >= 0; k--) {
      const h = applied[k]!;
      const inserted = nextLines.slice(h.nextStart, h.nextEnd);
      if (h.prevEnd > h.prevStart) {
        const srcStart = prev[h.prevStart]?.sourceLine ?? 0;
        const srcEnd = prev[h.prevEnd - 1]?.sourceLine ?? 0;
        sourceLines.splice(srcStart, srcEnd - srcStart + 1, ...inserted);
      } else {
        sourceLines.splice(h.insertAt, 0, ...inserted);
      }
    }
    this._source = sourceLines.join('\n');
    this._refreshProjectedEditor(prev, applied, nextLines);
  }

  /**
   * Restore the folded editor after a refused edit: the
   * projected text back as it was, caret at the start of
   * the first changed line.
   */
  private _restoreProjectedEditor(changedLine: number): void {
    const prev = this._projected;
    if (prev === null) return;
    this.editorEl.value = prev.map((p) => p.text).join('\n');
    const offset = this._offsetOfProjectedLine(changedLine, 0);
    this.editorEl.setSelectionRange(offset, offset);
  }

  /**
   * After a reconciled edit, refresh the folded editor's
   * projection: an edit can create or destroy a foldable
   * line, so the mapping may have moved. When the
   * projection is unchanged the textarea is left alone —
   * native undo and IME composition are untouched — and
   * only the mapping refreshes. When it changed, the
   * textarea re-renders and the caret returns by source
   * line.
   */
  private _refreshProjectedEditor(prev: ProjectedLine[], applied: AppliedHunk[], nextLines: string[]): void {
    const caret = this._caretSourceAfterEdit(prev, applied, nextLines);
    const next = viewLines(this._source, false)
      .filter((e): e is Extract<typeof e, { kind: 'line' }> => e.kind === 'line')
      .map((e) => ({ text: e.text, sourceLine: e.sourceLine }));
    const nextText = next.map((p) => p.text).join('\n');
    this._projected = next;
    if (nextText === this.editorEl.value) return;
    this.editorEl.value = nextText;
    if (caret !== null) this._restoreCaretSource(caret);
  }

  /**
   * The caret as a source position, from its place in the
   * just-edited textarea text and the hunks that applied:
   * inserted lines land at their hunk's source point,
   * unchanged lines keep their source lines.
   */
  private _caretSourceAfterEdit(
    prev: ProjectedLine[],
    applied: AppliedHunk[],
    nextLines: string[],
  ): SourceCaret | null {
    const el = this.editorEl;
    if (el.selectionStart === null) return null;
    const { line, col } = this._lineColAt(el.value, el.selectionStart);
    // Map each new line to its source line: walk the new
    // lines in order, consuming the previous projection's
    // lines for unchanged runs and each hunk's range for
    // its inserted lines.
    const map: number[] = new Array<number>(nextLines.length).fill(0);
    let p = 0;
    let j = 0;
    while (j < nextLines.length) {
      const hunk = applied.find((h) => j >= h.nextStart && j < h.nextEnd);
      if (hunk !== undefined) {
        for (let k = hunk.nextStart; k < hunk.nextEnd; k++) map[k] = hunk.insertAt + (k - hunk.nextStart);
        p = hunk.prevEnd;
        j = hunk.nextEnd;
      } else {
        map[j] = prev[p]?.sourceLine ?? 0;
        p++;
        j++;
      }
    }
    return { sourceLine: map[line] ?? 0, col };
  }

  /** The caret as a source position, from the current edit surface. */
  private _captureCaretSource(): SourceCaret | null {
    const el = this.editorEl;
    if (el.selectionStart === null) return null;
    const { line, col } = this._lineColAt(el.value, el.selectionStart);
    if (this._codeVisible || this._projected === null) {
      return { sourceLine: line, col };
    }
    const mapped = this._projected[line];
    if (mapped === undefined) return null;
    return { sourceLine: mapped.sourceLine, col };
  }

  /** Move the caret to a source position on the current edit surface. */
  private _restoreCaretSource(pos: SourceCaret): void {
    const offset = this._offsetForSource(pos);
    if (offset === null) return;
    this.editorEl.setSelectionRange(offset, offset);
  }

  /** The textarea offset of a source position on the current edit surface. */
  private _offsetForSource(pos: SourceCaret): number | null {
    if (this._codeVisible || this._projected === null) {
      const lines = this._source.split('\n');
      if (pos.sourceLine >= lines.length) return null;
      let offset = 0;
      for (let i = 0; i < pos.sourceLine; i++) offset += (lines[i] ?? '').length + 1;
      return offset + Math.min(pos.col, (lines[pos.sourceLine] ?? '').length);
    }
    const projected = this._projected;
    const idx = projected.findIndex((p) => p.sourceLine === pos.sourceLine);
    if (idx !== -1) return this._offsetOfProjectedLine(idx, pos.col);
    // The source line is folded: land on the next visible
    // line, or the end of the last one when there is none.
    const after = projected.find((p) => p.sourceLine > pos.sourceLine);
    if (after !== undefined) return this._offsetOfProjectedLine(projected.indexOf(after), 0);
    if (projected.length === 0) return 0;
    return this._offsetOfProjectedLine(projected.length - 1, Number.POSITIVE_INFINITY);
  }

  /** The textarea offset of a projected line and column. */
  private _offsetOfProjectedLine(idx: number, col: number): number {
    const projected = this._projected ?? [];
    let offset = 0;
    for (let i = 0; i < idx && i < projected.length; i++) offset += (projected[i]?.text.length ?? 0) + 1;
    const line = projected[idx];
    return offset + Math.min(col, line?.text.length ?? 0);
  }

  /** The (line, column) of a textarea offset. */
  private _lineColAt(text: string, offset: number): { line: number; col: number } {
    let line = 0;
    let lineStart = 0;
    for (let i = 0; i < offset && i < text.length; i++) {
      if (text[i] === '\n') {
        line++;
        lineStart = i + 1;
      }
    }
    return { line, col: offset - lineStart };
  }

  /**
   * Show the editor surface for the current Code state:
   * the whole source, or the folded projection with its
   * line mapping (Edit + Code Off).
   */
  private _showEditor(): void {
    if (this._codeVisible) {
      this._projected = null;
      this.editorEl.value = this._source;
      return;
    }
    this._projected = viewLines(this._source, false)
      .filter((e): e is Extract<typeof e, { kind: 'line' }> => e.kind === 'line')
      .map((e) => ({ text: e.text, sourceLine: e.sourceLine }));
    this.editorEl.value = this._projected.map((p) => p.text).join('\n');
  }

  /**
   * Rebuild the preview from the element's resolved deck:
   * the core's static render (§7.5, `renderStatic`) — the
   * same linear document the noscript fallback embeds — so
   * the preview is the presentation's own HTML, not a
   * second Markdown renderer. The HTML is core-produced
   * (titles escaped, block HTML from the parser's
   * allowlisted render), the same trust as the panels the
   * element already sets through innerHTML. When the
   * element has no deck to preview, the last good preview
   * stays instead of blanking.
   */
  private _renderPreview(): void {
    const html = this.callbacks.getPreviewHtml?.() ?? null;
    if (html !== null) this._previewHtml = html;
    this.viewEl.innerHTML = this._previewHtml;
  }

  private _sync(): void {
    this.el.hidden = !this._isOpen;
    this.deckEl.classList.toggle('wd-deck--markdown-open', this._isOpen);
    this.el.classList.toggle('wd-markdown--dark', this._scheme === 'dark');
    this.viewEl.hidden = !this._isOpen || this._mode !== 'view';
    this.editorEl.hidden = !this._isOpen || this._mode !== 'edit';
    this.modeBtn.textContent = this._mode === 'view' ? 'View' : 'Edit';
    this.modeBtn.setAttribute('aria-pressed', this._mode === 'edit' ? 'true' : 'false');
    // The Code toggle has nothing to do in View — plumbing
    // never shows in the preview — so it is hidden there
    // and only appears in Edit (§6.13 Preview).
    this.codeBtn.hidden = this._mode === 'view';
    // The Code button shows one label at a time (§6.13,
    // issue #347): the short label below 480px, swapped in
    // by the media-query listener, so the button's text is
    // always exactly one label — never both concatenated.
    // The accessible name is always the full label.
    const codeLabel = this._codeVisible ? 'Walkdown Code On' : 'Walkdown Code Off';
    this.codeBtn.textContent = this._codeNarrow
      ? this._codeVisible
        ? 'Code On'
        : 'Code Off'
      : codeLabel;
    this.codeBtn.setAttribute('aria-label', codeLabel);
    this.codeBtn.setAttribute('aria-pressed', this._codeVisible ? 'true' : 'false');
    this.schemeBtn.textContent = this._scheme === 'light' ? 'Light' : 'Dark';
    this.schemeBtn.setAttribute('aria-pressed', this._scheme === 'dark' ? 'true' : 'false');
  }
}
