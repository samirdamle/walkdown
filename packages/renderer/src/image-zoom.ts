/**
 * Image zoom lightbox (issue #360).
 *
 * Double-click / double-tap a panel image (direct images
 * included, issue #361) and it opens full-screen: pinch,
 * drag-pan, Cmd/Ctrl+wheel (and plain wheel), double-tap
 * toggle, and a top-right Zoom out / Zoom in / Reset /
 * Close cluster. The deck underneath is untouched; while
 * open, the lightbox owns every gesture and key — the
 * element routes its keydown here and the overlay covers
 * the deck, so no tap, swipe, or wheel can walk it.
 *
 * One mechanism: a single overlay <img> under a native
 * `transform: translate(x, y) scale(s)` with origin 0 0.
 * All input is Pointer Events with `touch-action: none`
 * on the overlay (styles.ts) — iOS Safari's own
 * double-tap zoom never gets a claim on the gesture
 * (the #128/#144 lesson), and no click timing is trusted:
 * a double-tap is two pointerup taps the module itself
 * pairs. Chromium cannot prove the real-iOS path; that
 * check is Samir's phone.
 */

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 5;
export const ZOOM_DOUBLE_TAP = 2.5;
export const ZOOM_STEP = 1.5;

const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_PX = 40;
const TAP_MAX_MOVE_PX = 8;
const PAN_KEY_PX = 40;

export interface ZoomCallbacks {
  onOpen(): void;
  onClose(): void;
  /** Whether zoom may open now (no other overlay owns the deck). */
  canOpen(): boolean;
}

interface Point {
  x: number;
  y: number;
}

export class ImageZoom {
  private _open = false;
  private _scale = 1;
  private _x = 0;
  private _y = 0;
  private _baseW = 0;
  private _baseH = 0;
  private _source: HTMLImageElement | null = null;
  private _pointers = new Map<number, Point>();
  private _pinch: { dist: number; mid: Point } | null = null;
  private _drag: { start: Point; x: number; y: number; moved: boolean } | null = null;
  private _lastTap: { time: number; x: number; y: number } | null = null;
  private _lastSourceTap: { time: number; x: number; y: number; img: HTMLImageElement } | null = null;
  // Browsers fire dblclick after the pointerup pair that
  // already opened/toggled; without this guard the dblclick
  // toggles straight back. A dblclick with no preceding
  // pointer pair (synthetic, assistive tech) still works.
  private _lastPointerAction: { time: number; x: number; y: number } | null = null;

  constructor(
    private readonly _el: HTMLDivElement,
    private readonly _img: HTMLImageElement,
    private readonly _screenEl: HTMLDivElement,
    private readonly _callbacks: ZoomCallbacks,
  ) {
    this._screenEl.addEventListener('pointerdown', this._onSourcePointerDown);
    this._screenEl.addEventListener('pointerup', this._onSourcePointerUp);
    this._screenEl.addEventListener('dblclick', this._onSourceDblClick);
    this._screenEl.addEventListener('keydown', this._onSourceKeyDown);
    this._el.addEventListener('pointerdown', this._onPointerDown);
    this._el.addEventListener('pointermove', this._onPointerMove);
    this._el.addEventListener('pointerup', this._onPointerUp);
    this._el.addEventListener('pointercancel', this._onPointerUp);
    this._el.addEventListener('wheel', this._onWheel, { passive: false });
    this._el.addEventListener('dblclick', this._onDblClick);
    for (const btn of this._buttons()) {
      btn.addEventListener('click', this._onButtonClick);
    }
  }

  get isOpen(): boolean {
    return this._open;
  }

  /** Current zoom scale (1 = fit). Exposed for tests and the element's gate. */
  get scale(): number {
    return this._scale;
  }

  private _buttons(): HTMLButtonElement[] {
    return Array.from(this._el.querySelectorAll<HTMLButtonElement>('.wd-zoom-btn'));
  }

  private _button(action: string): HTMLButtonElement | null {
    return this._el.querySelector<HTMLButtonElement>(`[data-zoom-action="${action}"]`);
  }

  /** Make panel images focusable after a panels rebuild. Linked images keep their link. */
  decorate(panelsEl: HTMLElement): void {
    for (const img of Array.from(panelsEl.querySelectorAll<HTMLImageElement>('.wd-panel img'))) {
      if (img.closest('a') !== null) continue;
      img.tabIndex = 0;
      img.classList.add('wd-zoomable');
      if (img.alt === '') img.setAttribute('aria-label', 'Zoom image');
    }
  }

  open(source: HTMLImageElement): void {
    if (this._open || !this._callbacks.canOpen()) return;
    this._source = source;
    this._img.src = source.currentSrc || source.src;
    this._img.alt = source.alt;
    this._el.setAttribute(
      'aria-label',
      source.alt !== '' ? `Image zoom: ${source.alt}` : 'Image zoom',
    );
    this._open = true;
    this._el.hidden = false;
    this._fit(false);
    this._el.focus();
    this._callbacks.onOpen();
  }

  close(returnFocus = true): void {
    if (!this._open) return;
    this._open = false;
    this._el.hidden = true;
    this._pointers.clear();
    this._pinch = null;
    this._drag = null;
    this._lastTap = null;
    const source = this._source;
    this._source = null;
    if (returnFocus && source !== null && source.isConnected) source.focus();
    else if (returnFocus) this._screenEl.focus();
    this._callbacks.onClose();
  }

  // --- geometry -----------------------------------------------------

  private _fit(animate: boolean): void {
    const rect = this._el.getBoundingClientRect();
    const naturalW = this._img.naturalWidth || this._source?.naturalWidth || rect.width;
    const naturalH = this._img.naturalHeight || this._source?.naturalHeight || rect.height;
    const ratio = Math.min(rect.width / naturalW, rect.height / naturalH) || 1;
    this._baseW = naturalW * ratio;
    this._baseH = naturalH * ratio;
    this._img.style.width = `${this._baseW}px`;
    this._img.style.height = `${this._baseH}px`;
    this._scale = 1;
    this._x = (rect.width - this._baseW) / 2;
    this._y = (rect.height - this._baseH) / 2;
    this._apply(animate);
  }

  private _clamp(): void {
    const rect = this._el.getBoundingClientRect();
    const w = this._baseW * this._scale;
    const h = this._baseH * this._scale;
    this._x = w <= rect.width ? (rect.width - w) / 2 : Math.min(0, Math.max(rect.width - w, this._x));
    this._y = h <= rect.height ? (rect.height - h) / 2 : Math.min(0, Math.max(rect.height - h, this._y));
  }

  private _apply(animate: boolean): void {
    this._clamp();
    this._img.classList.toggle('wd-zoom-img--animate', animate);
    this._img.style.transform = `translate(${this._x}px, ${this._y}px) scale(${this._scale})`;
    this._el.classList.toggle('wd-zoom--zoomed', this._scale > ZOOM_MIN + 0.001);
    const out = this._button('out');
    const into = this._button('in');
    const reset = this._button('reset');
    if (out) out.disabled = this._scale <= ZOOM_MIN + 0.001;
    if (reset) reset.disabled = this._scale <= ZOOM_MIN + 0.001;
    if (into) into.disabled = this._scale >= ZOOM_MAX - 0.001;
  }

  /** Zoom to `next` keeping the overlay point (px, py) over the same image point. */
  private _zoomAt(next: number, px: number, py: number, animate: boolean): void {
    const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next));
    const ratio = clamped / this._scale;
    this._x = px - (px - this._x) * ratio;
    this._y = py - (py - this._y) * ratio;
    this._scale = clamped;
    this._apply(animate);
  }

  private _zoomCentre(factor: number): void {
    const rect = this._el.getBoundingClientRect();
    this._zoomAt(this._scale * factor, rect.width / 2, rect.height / 2, true);
  }

  private _toggleAt(px: number, py: number): void {
    if (this._scale > ZOOM_MIN + 0.001) this._fit(true);
    else this._zoomAt(ZOOM_DOUBLE_TAP, px, py, true);
  }

  // --- opening from the deck ---------------------------------------

  private _zoomableImage(target: EventTarget | null): HTMLImageElement | null {
    if (!(target instanceof Element)) return null;
    const img = target.closest('.wd-panel img');
    if (!(img instanceof HTMLImageElement) || img.closest('a') !== null) return null;
    return img;
  }

  private _onSourcePointerDown = (): void => {
    // Pairing happens on pointerup; nothing to arm here.
  };

  private _onSourcePointerUp = (e: PointerEvent): void => {
    if (this._open) return;
    const img = this._zoomableImage(e.target);
    if (img === null) {
      this._lastSourceTap = null;
      return;
    }
    const now = performance.now();
    const last = this._lastSourceTap;
    if (
      last !== null &&
      last.img === img &&
      now - last.time <= DOUBLE_TAP_MS &&
      Math.hypot(e.clientX - last.x, e.clientY - last.y) <= DOUBLE_TAP_PX
    ) {
      this._lastSourceTap = null;
      this._lastPointerAction = { time: now, x: e.clientX, y: e.clientY };
      this.open(img);
      return;
    }
    this._lastSourceTap = { time: now, x: e.clientX, y: e.clientY, img };
  };

  private _isPointerEcho(e: MouseEvent): boolean {
    const last = this._lastPointerAction;
    return (
      last !== null &&
      performance.now() - last.time <= 600 &&
      Math.hypot(e.clientX - last.x, e.clientY - last.y) <= DOUBLE_TAP_PX
    );
  }

  private _onSourceDblClick = (e: MouseEvent): void => {
    if (this._open || this._isPointerEcho(e)) return;
    const img = this._zoomableImage(e.target);
    if (img === null) return;
    e.preventDefault();
    this.open(img);
  };

  private _onSourceKeyDown = (e: KeyboardEvent): void => {
    if (this._open || (e.key !== 'Enter' && e.key !== ' ')) return;
    const img = this._zoomableImage(e.target);
    if (img === null) return;
    e.preventDefault();
    e.stopPropagation();
    this.open(img);
  };

  // --- inside the lightbox ------------------------------------------

  private _onButtonClick = (e: Event): void => {
    const btn = (e.currentTarget as HTMLButtonElement).dataset.zoomAction;
    if (btn === 'in') this._zoomCentre(ZOOM_STEP);
    else if (btn === 'out') this._zoomCentre(1 / ZOOM_STEP);
    else if (btn === 'reset') this._fit(true);
    else if (btn === 'close') this.close();
  };

  private _onPointerDown = (e: PointerEvent): void => {
    if ((e.target as Element).closest('.wd-zoom-controls') !== null) return;
    e.preventDefault();
    try {
      this._el.setPointerCapture?.(e.pointerId);
    } catch {
      // A synthetic or already-released pointer: capture is an
      // optimisation for drags leaving the overlay, not a need.
    }
    this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this._pointers.size === 2) {
      const [a, b] = [...this._pointers.values()] as [Point, Point];
      this._pinch = {
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      };
      this._drag = null;
    } else if (this._pointers.size === 1) {
      this._drag = { start: { x: e.clientX, y: e.clientY }, x: this._x, y: this._y, moved: false };
    }
  };

  private _onPointerMove = (e: PointerEvent): void => {
    if (!this._pointers.has(e.pointerId)) return;
    this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const rect = this._el.getBoundingClientRect();
    if (this._pointers.size === 2 && this._pinch !== null) {
      const [a, b] = [...this._pointers.values()] as [Point, Point];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (this._pinch.dist > 0) {
        // Pan by the midpoint's travel, then zoom around it.
        this._x += mid.x - this._pinch.mid.x;
        this._y += mid.y - this._pinch.mid.y;
        const next = Math.min(ZOOM_MAX, Math.max(0.5, (this._scale * dist) / this._pinch.dist));
        const ratio = next / this._scale;
        const px = mid.x - rect.left;
        const py = mid.y - rect.top;
        this._x = px - (px - this._x) * ratio;
        this._y = py - (py - this._y) * ratio;
        this._scale = next;
        this._apply(false);
      }
      this._pinch = { dist, mid };
      return;
    }
    if (this._drag !== null && this._scale > ZOOM_MIN + 0.001) {
      const dx = e.clientX - this._drag.start.x;
      const dy = e.clientY - this._drag.start.y;
      if (Math.hypot(dx, dy) > TAP_MAX_MOVE_PX) this._drag.moved = true;
      this._x = this._drag.x + dx;
      this._y = this._drag.y + dy;
      this._el.classList.add('wd-zoom--grabbing');
      this._apply(false);
    } else if (this._drag !== null) {
      if (Math.hypot(e.clientX - this._drag.start.x, e.clientY - this._drag.start.y) > TAP_MAX_MOVE_PX) {
        this._drag.moved = true;
      }
    }
  };

  private _onPointerUp = (e: PointerEvent): void => {
    const wasPinching = this._pointers.size >= 2;
    this._pointers.delete(e.pointerId);
    this._el.classList.remove('wd-zoom--grabbing');
    if (this._pointers.size < 2) this._pinch = null;
    if (wasPinching) {
      // Pinch released under fit snaps back (Q4).
      if (this._scale < ZOOM_MIN) this._fit(true);
      this._drag = null;
      return;
    }
    const drag = this._drag;
    this._drag = null;
    if (drag === null || drag.moved) return;
    // A tap. On the backdrop it closes; on the image a second
    // tap within the window toggles zoom (Q3/Q7). Geometry,
    // not e.target: pointer capture retargets pointerup to
    // the overlay, so the target never names the image.
    const box = this._el.getBoundingClientRect();
    const px = e.clientX - box.left;
    const py = e.clientY - box.top;
    const onImage =
      px >= this._x && px <= this._x + this._baseW * this._scale &&
      py >= this._y && py <= this._y + this._baseH * this._scale;
    if (!onImage) {
      this.close();
      return;
    }
    const now = performance.now();
    const last = this._lastTap;
    if (
      last !== null &&
      now - last.time <= DOUBLE_TAP_MS &&
      Math.hypot(e.clientX - last.x, e.clientY - last.y) <= DOUBLE_TAP_PX
    ) {
      this._lastTap = null;
      this._lastPointerAction = { time: now, x: e.clientX, y: e.clientY };
      const rect = this._el.getBoundingClientRect();
      this._toggleAt(e.clientX - rect.left, e.clientY - rect.top);
      return;
    }
    this._lastTap = { time: now, x: e.clientX, y: e.clientY };
  };

  private _onDblClick = (e: MouseEvent): void => {
    if (this._isPointerEcho(e)) return;
    if ((e.target as Element).closest('.wd-zoom-controls') !== null) return;
    e.preventDefault();
    const rect = this._el.getBoundingClientRect();
    this._toggleAt(e.clientX - rect.left, e.clientY - rect.top);
  };

  private _onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const rect = this._el.getBoundingClientRect();
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    const factor = Math.exp(-delta * 0.0015);
    this._zoomAt(this._scale * factor, e.clientX - rect.left, e.clientY - rect.top, false);
  };

  /**
   * Keys while open (routed by the element, which owns the
   * deck keydown): Escape closes; +/- zoom; arrows pan when
   * zoomed and close when at fit (navigation closes first,
   * Q7); Tab cycles the controls; everything else is
   * swallowed so no deck shortcut fires underneath.
   */
  handleKeyDown(e: KeyboardEvent): void {
    const target = e.composedPath()[0];
    const onButton = target instanceof Element && target.closest('.wd-zoom-controls') !== null;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.close();
      return;
    }
    if (e.key === 'Tab') {
      const buttons = this._buttons().filter((b) => !b.disabled);
      if (buttons.length === 0) return;
      e.preventDefault();
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      // Focus lives in the shadow root; activeElement there is
      // the host from outside, so track via the event target.
      const fromTarget = buttons.findIndex((b) => b === target);
      const at = fromTarget >= 0 ? fromTarget : current;
      const next = e.shiftKey
        ? buttons[(at - 1 + buttons.length) % buttons.length]
        : buttons[(at + 1) % buttons.length];
      next?.focus();
      return;
    }
    if (onButton && (e.key === 'Enter' || e.key === ' ')) return; // native activation
    if (e.key === '+' || e.key === '=' || e.key === 'Add') {
      e.preventDefault();
      this._zoomCentre(ZOOM_STEP);
      return;
    }
    if (e.key === '-' || e.key === '_' || e.key === 'Subtract') {
      e.preventDefault();
      this._zoomCentre(1 / ZOOM_STEP);
      return;
    }
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      if (this._scale <= ZOOM_MIN + 0.001) {
        this.close();
        return;
      }
      if (e.key === 'ArrowLeft') this._x += PAN_KEY_PX;
      else if (e.key === 'ArrowRight') this._x -= PAN_KEY_PX;
      else if (e.key === 'ArrowUp') this._y += PAN_KEY_PX;
      else if (e.key === 'ArrowDown') this._y -= PAN_KEY_PX;
      this._apply(true);
      return;
    }
    e.preventDefault();
  }
}
