/**
 * Markdown mode controller (issue #407 step 3): entry/exit
 * precedence, the debounced edit apply, and the editor/exit
 * listeners around the §6.13 surface in `markdown.ts`
 * (View/Edit, Walkdown Code On/Off, Dark/Light, the folding
 * editor, the preview). Extracted verbatim from `element.ts`;
 * the element is the composition root and this controller
 * reaches deck state and effects only through
 * `MarkdownModeHost`. See `docs/element-decomposition.md`.
 */
import { MarkdownMode } from './markdown.js';
import type { MarkdownEditMode, MarkdownScheme } from './markdown.js';

/** Markdown-mode edit debounce (§6.13): typing coalesces into one live apply. */
const MARKDOWN_EDIT_DEBOUNCE_MS = 300;

/** Live state and effects the Markdown mode controller needs from the element. */
export interface MarkdownModeHost {
  armIdleTimer(): void;
  /** The current template source, placeholders intact (§6.13). */
  markdownText(): string;
  /** The current theme's light/dark scheme — the mode's default scheme on entry. */
  themeScheme(): MarkdownScheme;
  /**
   * The preview HTML: the static render of the current
   * resolved deck (§6.13 Preview) — null when there is no
   * deck, or the deck has no screens, so the mode keeps its
   * last good preview instead of blanking.
   */
  getPreviewHtml(): string | null;
  /** Close the section-jump menu if it is open (one surface at a time, §6.9). */
  closeNavMenuIfOpen(): void;
  clearPendingJump(): void;
  clearAutoAdvanceTimers(): void;
  armAutoAdvance(): void;
  /**
   * Apply edited source live (§6.13): recompile against the
   * current host values and dispatch `markdown-change`. Stays
   * on the element until Variables/DeckSession.
   */
  applyMarkdownEdit(text: string): void;
}

export class MarkdownModeController {
  /** The Markdown mode surface (`markdown.ts`, §6.13). */
  readonly surface: MarkdownMode;
  private readonly editorEl: HTMLTextAreaElement;
  private readonly exitBtn: HTMLButtonElement;
  /** Pending debounced Markdown-mode edit (§6.13), null when none is waiting to apply. */
  private _pendingText: string | null = null;
  private _editTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    shadow: ShadowRoot,
    deckEl: HTMLDivElement,
    screenEl: HTMLDivElement,
    private readonly host: MarkdownModeHost,
  ) {
    this.editorEl = shadow.querySelector('.wd-markdown-editor') as HTMLTextAreaElement;
    this.exitBtn = shadow.querySelector('.wd-markdown-exit') as HTMLButtonElement;
    this.surface = new MarkdownMode(
      shadow.querySelector('.wd-markdown') as HTMLDivElement,
      shadow.querySelector('.wd-markdown-view') as HTMLDivElement,
      this.editorEl,
      shadow.querySelector('.wd-markdown-mode') as HTMLButtonElement,
      shadow.querySelector('.wd-markdown-code') as HTMLButtonElement,
      shadow.querySelector('.wd-markdown-scheme') as HTMLButtonElement,
      deckEl,
      screenEl,
      {
        onOpen: () => this.host.armIdleTimer(),
        onClose: () => this.host.armIdleTimer(),
        // The preview is the static render of the current
        // resolved deck (§6.13 Preview), asked of the host so
        // it is always the deck the presentation shows.
        // Entering View flushes any pending edit first, so
        // the preview shows the latest buffer.
        getPreviewHtml: () => this.host.getPreviewHtml(),
        onEnterView: () => this.flushPendingEdit(),
      },
    );
  }

  /** Whether Markdown mode (§6.13) is open — the editable raw-source surface. */
  get isOpen(): boolean {
    return this.surface.isOpen;
  }

  /** The surface's View / Edit state (§6.13) — `'view'` (read-only) or `'edit'`. */
  get mode(): MarkdownEditMode {
    return this.surface.mode;
  }

  /** Whether Walkdown Code (plumbing) is shown (§6.13). */
  get codeVisible(): boolean {
    return this.surface.codeVisible;
  }

  /** The neutral scheme (§6.13) — `'light'` or `'dark'`. */
  get scheme(): MarkdownScheme {
    return this.surface.scheme;
  }

  /**
   * Register the editor/exit listeners. Called from
   * `connectedCallback`, after the surface's own constructor
   * listeners, so the folded buffer is reconciled before the
   * input handler reads `text` for its debounced apply.
   */
  attach(): void {
    this.editorEl.addEventListener('input', this._onInput);
    this.exitBtn.addEventListener('click', this._onExitClick);
  }

  /** Remove the listeners, destroy the surface, and drop any pending edit. */
  detach(): void {
    this.editorEl.removeEventListener('input', this._onInput);
    this.exitBtn.removeEventListener('click', this._onExitClick);
    this.surface.destroy();
    this.discardPendingEdit();
  }

  /**
   * Enter or exit Markdown mode. Entering closes the menu
   * first (one surface at a time — the blanking precedent,
   * §6.9), clears a pending jump number (digits typed in
   * the editor are text, §6.11), and clears the
   * auto-advance countdown at once (the deck must not
   * advance underneath the editor — the gate in the
   * element's auto-advance delay also keeps the resume
   * timer from firing while open). The editor shows the
   * current template source, placeholders intact. Exiting
   * flushes any pending debounced edit first, so the
   * presentation the user returns to already carries it,
   * then re-arms auto-advance with a fresh delay. A no-op
   * when the state does not change.
   */
  setOpen(open: boolean): void {
    if (open === this.surface.isOpen) return;
    if (open) {
      this.host.closeNavMenuIfOpen();
      this.host.clearPendingJump();
      this.host.clearAutoAdvanceTimers();
      this.surface.open(this.host.markdownText(), this.host.themeScheme());
    } else {
      this.flushPendingEdit();
      this.surface.close();
      this.host.armAutoAdvance();
    }
  }

  /**
   * A host loading a new deck exits Markdown mode without
   * flushing pending edits (§6.13): the new source wins,
   * and the editor would otherwise show the old deck's
   * text over the new presentation. Callers discard the
   * pending edit first (`discardPendingEdit`).
   */
  closeForLoad(): void {
    if (this.surface.isOpen) this.surface.close(false);
  }

  /**
   * The preview follows the applied deck (§6.13 Preview):
   * an edit or a variable change while the mode sits in
   * View re-renders it. In Edit, or with the mode closed,
   * this is a no-op.
   */
  refreshPreview(): void {
    this.surface.refreshPreview();
  }

  /** The Walkdown button (§6.13): the always-visible way back to the presentation. */
  private _onExitClick = (): void => {
    this.setOpen(false);
  };

  /**
   * An edit in the editor (§6.13): record the text and
   * debounce the apply, so a burst of typing coalesces
   * into one re-resolve. The pending text is flushed early
   * on exit, and discarded if the host loads a new deck.
   */
  private _onInput = (): void => {
    this._pendingText = this.surface.text;
    if (this._editTimer !== null) clearTimeout(this._editTimer);
    this._editTimer = setTimeout(() => {
      this._editTimer = null;
      this.flushPendingEdit();
    }, MARKDOWN_EDIT_DEBOUNCE_MS);
  };

  /** Apply a pending edit now, if it actually changes the source. */
  flushPendingEdit(): void {
    if (this._editTimer !== null) {
      clearTimeout(this._editTimer);
      this._editTimer = null;
    }
    const text = this._pendingText;
    this._pendingText = null;
    if (text === null || text === this.host.markdownText()) return;
    this.host.applyMarkdownEdit(text);
  }

  /** Drop a pending edit without applying it (host load, disconnect). */
  discardPendingEdit(): void {
    if (this._editTimer !== null) {
      clearTimeout(this._editTimer);
      this._editTimer = null;
    }
    this._pendingText = null;
  }
}
