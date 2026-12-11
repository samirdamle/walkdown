// Markdown mode (§6.13, issues #329, #344): the deck's raw
// source as a reader-first editor — a read-only View with
// Walkdown plumbing folded away, and an Edit mode with the
// full source in a plain textarea.
//
// The mode owns the DOM, the focus, and the open state; the
// element owns entry/exit precedence, the debounced edit
// apply, and the keys (its `_onKeyDown` routes around the
// editor and the view while the mode is open, so typing
// never triggers a deck shortcut).
//
// State model (§6.13): View is the default and always
// read-only; Edit is full source, editable, with Walkdown
// Code forced On — Edit never allows Code Off, and
// flipping Code Off while in Edit drops back to View.
// There is no mode in which the user edits text while
// lines are hidden, so folding can never eat plumbing:
// the buffer (the textarea's value) always holds the whole
// source, and the view is a projection of it — folded
// ranges render as one placeholder row each, via
// `markdown-fold.ts`. Toggling Code Off/On is a
// byte-identical round-trip by construction: nothing is
// ever removed and spliced back.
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

import { viewLines } from './markdown-fold.js';

export interface MarkdownModeCallbacks {
  /** Re-arm the idle timer when the mode opens or closes (§6.5). */
  onOpen?: () => void;
  onClose?: () => void;
}

/** View (read-only) or Edit (full source, textarea). */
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

/** Markdown mode: the reader-first raw-source surface (§6.13). */
export class MarkdownMode {
  private _isOpen = false;
  private _mode: MarkdownEditMode = 'view';
  private _codeVisible = false;
  private _scheme: MarkdownScheme = 'light';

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
    this.viewEl.addEventListener('click', this._onViewClick);
  }

  /** Remove the listeners added in the constructor. */
  destroy(): void {
    this.modeBtn.removeEventListener('click', this._onModeClick);
    this.codeBtn.removeEventListener('click', this._onCodeClick);
    this.schemeBtn.removeEventListener('click', this._onSchemeClick);
    this.viewEl.removeEventListener('click', this._onViewClick);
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

  /** The editor's current text — the source as edited so far. */
  get text(): string {
    return this.editorEl.value;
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
    this.editorEl.value = source;
    this._renderView();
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
    this._isOpen = false;
    this._sync();
    if (returnFocus) this.screenEl.focus();
    this.callbacks.onClose?.();
  }

  /**
   * Switch mode. Edit forces Walkdown Code On (the state
   * model: Edit never allows Code Off); View re-renders
   * the projection from the buffer and takes focus.
   */
  setMode(mode: MarkdownEditMode): void {
    if (!this._isOpen || mode === this._mode) return;
    this._mode = mode;
    if (mode === 'edit') {
      this._codeVisible = true;
      this._sync();
      this.editorEl.focus();
    } else {
      this._renderView();
      this._sync();
      this.viewEl.focus();
    }
  }

  /**
   * Flip Walkdown Code. In Edit mode, flipping it Off
   * drops back to View (the state model: Edit never
   * allows Code Off); in View mode it re-renders the
   * projection with the plumbing shown or folded.
   */
  toggleCode(): void {
    if (!this._isOpen) return;
    if (this._mode === 'edit' && this._codeVisible) {
      this._codeVisible = false;
      this.setMode('view');
      return;
    }
    this._codeVisible = !this._codeVisible;
    this._renderView();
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
   * A fold placeholder in the view reveals the code (Code
   * On) in the read-only view — the placeholder is the
   * only control inside the view.
   */
  private _onViewClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('.wd-markdown-fold') !== null && !this._codeVisible) {
      this._codeVisible = true;
      this._renderView();
      this._sync();
    }
  };

  /**
   * Rebuild the read-only view from the buffer: one line
   * row per visible source line (heading lines in the
   * title font, fenced-code lines in monospace), one
   * placeholder row per folded range. textContent only —
   * the source is untrusted text and never becomes HTML.
   */
  private _renderView(): void {
    this.viewEl.replaceChildren();
    for (const entry of viewLines(this.editorEl.value, this._codeVisible)) {
      if (entry.kind === 'fold') {
        const placeholder = document.createElement('button');
        placeholder.type = 'button';
        placeholder.className = 'wd-markdown-fold';
        placeholder.textContent = `Walkdown code hidden · ${entry.count} line${entry.count === 1 ? '' : 's'}`;
        this.viewEl.appendChild(placeholder);
        continue;
      }
      const row = document.createElement('div');
      row.className = 'wd-markdown-line';
      if (entry.heading) row.classList.add('wd-markdown-line--heading');
      if (entry.inCode) row.classList.add('wd-markdown-line--code');
      row.textContent = entry.text;
      this.viewEl.appendChild(row);
    }
  }

  private _sync(): void {
    this.el.hidden = !this._isOpen;
    this.deckEl.classList.toggle('wd-deck--markdown-open', this._isOpen);
    this.el.classList.toggle('wd-markdown--dark', this._scheme === 'dark');
    this.viewEl.hidden = !this._isOpen || this._mode !== 'view';
    this.editorEl.hidden = !this._isOpen || this._mode !== 'edit';
    this.modeBtn.textContent = this._mode === 'view' ? 'View' : 'Edit';
    this.modeBtn.setAttribute('aria-pressed', this._mode === 'edit' ? 'true' : 'false');
    this.codeBtn.textContent = this._codeVisible ? 'Walkdown Code On' : 'Walkdown Code Off';
    this.codeBtn.setAttribute('aria-pressed', this._codeVisible ? 'true' : 'false');
    this.schemeBtn.textContent = this._scheme === 'light' ? 'Light' : 'Dark';
    this.schemeBtn.setAttribute('aria-pressed', this._scheme === 'dark' ? 'true' : 'false');
  }
}
