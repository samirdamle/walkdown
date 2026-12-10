// Markdown mode (§6.13, issue #329): the deck's raw source
// in a plain monospace textarea, editable in place, with an
// always-visible Walkdown button back to the presentation.
// Modelled on the overview grid (`overview.ts`) and the
// shortcut help (`help.ts`) — this class owns the DOM, the
// focus, and the open state; the element owns entry/exit
// precedence, the debounced edit apply, and the keys (its
// `_onKeyDown` routes around the editor while the mode is
// open, so typing never triggers a deck shortcut).
//
// No editor library and no focus trap, deliberately: the
// platform's textarea gives native selection, undo, and
// mobile keyboards, and Tab moves natively between the
// editor, the Walkdown button, and out of the deck. There
// is no focus-based close — the mode ends only via the
// Walkdown button, `M` outside the editor, Escape, or a
// host loading a new deck.

export interface MarkdownModeCallbacks {
  /** Re-arm the idle timer when the mode opens or closes (§6.5). */
  onOpen?: () => void;
  onClose?: () => void;
}

/** Markdown mode: the editable raw-source surface (§6.13). */
export class MarkdownMode {
  private _isOpen = false;

  /**
   * @param el the `.wd-markdown` region element.
   * @param editorEl the `.wd-markdown-editor` textarea.
   * @param deckEl the `.wd-deck` element (carries the markdown-open class).
   * @param screenEl the screen region, for returning focus on close.
   */
  constructor(
    private readonly el: HTMLElement,
    private readonly editorEl: HTMLTextAreaElement,
    private readonly deckEl: HTMLElement,
    private readonly screenEl: HTMLElement,
    private readonly callbacks: MarkdownModeCallbacks = {},
  ) {}

  get isOpen(): boolean {
    return this._isOpen;
  }

  /** The editor's current text — the source as edited so far. */
  get text(): string {
    return this.editorEl.value;
  }

  /**
   * Open the mode showing `source` (the template source,
   * placeholders intact — §6.13) and move focus into the
   * editor. The value is set only on the closed→open
   * transition, so re-opening an open mode never clobbers
   * in-progress edits or the caret.
   */
  open(source: string): void {
    if (this._isOpen) return;
    this._isOpen = true;
    this.editorEl.value = source;
    this._sync();
    this.editorEl.focus();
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

  private _sync(): void {
    this.el.hidden = !this._isOpen;
    this.deckEl.classList.toggle('wd-deck--markdown-open', this._isOpen);
  }
}
