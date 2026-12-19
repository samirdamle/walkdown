/**
 * The `stack` reveal effect (spec §4.2): a screen's panels form a
 * pile — a card deck — instead of a grid. The front card is in flow
 * and sets the pile height; the cards behind are absolute over it,
 * peeking at the top edge, scaled down and shaded darker per level.
 * Advancing a step dismisses the front card (it flies away in the
 * screen's `direction`) and the next card rises to the front; going
 * back re-deals the dismissed card. The pile is a pure function of
 * (screen, stepIndex): entering a stack screen or deep-linking to a
 * step renders the pile with the first `stepIndex` cards already
 * dismissed, with no animation. Animation only ever happens on a
 * genuine step forward/back, choreographed here with the Web
 * Animations API (see `animateStackStep`).
 */
import { revealUnits, visiblePanelIndexes } from '@walkdown/core';
import {
  STACK_OFFSET_PX,
  STACK_SCALE_STEP,
  STACK_SHADE_STEP,
  STACK_VISIBLE_BEHIND,
} from '@walkdown/core/theme';
import type { RevealDirection, Screen } from '@walkdown/core';
import { panelHtml } from './render.js';

/** How far a dismissed card travels, as a share of its own size (§4.2). */
export const STACK_DISMISS_DISTANCE = '130%';
/** The slight rotation a dismissed card carries as it flies away (§4.2). */
export const STACK_DISMISS_ROTATE_DEG = 6;
/**
 * The stack step runs at twice the reveal duration's speed
 * (§8, issue #147): the choreography's duration is the
 * screen's `durationMs` divided by this. The dismiss and the
 * promote are one coordinated handoff — the next card arrives
 * as the front card leaves — so the whole step shares the
 * halved duration: halving only the dismiss would leave the
 * pile empty mid-step while the promote was still rising.
 * The re-deal (a step back) shares it too, so forward and
 * backward steps are symmetric.
 */
export const STACK_STEP_SPEED = 2;

/** A screen uses the pile layout when its resolved effect is `stack`. */
export function isStackScreen(screen: Screen): boolean {
  return screen.reveal.effect === 'stack';
}

/**
 * A panel's pile level at a step: -1 = already dismissed, 0 = front,
 * 1/2 = peeking behind. Levels deeper than the visible cap share the
 * deepest visible level, so an 8-panel screen does not spread the
 * pile. The pile order follows the reveal order (§4.2): the first
 * panel in sequence order is on top.
 */
export function stackLevelFor(screen: Screen, stepIndex: number, panelIndex: number): number {
  const position = screen.reveal.sequence.indexOf(panelIndex);
  if (position < 0) return STACK_VISIBLE_BEHIND;
  // The front card is the current panel — the last visible
  // one. Deriving levels from the visible set (not the step
  // count) keeps this true when a step reveals a whole
  // column unit (§2.9): unit panels behind the front card
  // are dismissed, hidden panels peek in sequence order.
  if (screen.reveal.mode === 'all') {
    return Math.max(-1, Math.min(position - stepIndex, STACK_VISIBLE_BEHIND));
  }
  const visible = visiblePanelIndexes(screen, stepIndex);
  const current = visible[visible.length - 1];
  if (panelIndex === current) return 0;
  if (visible.includes(panelIndex)) return -1;
  const hiddenBefore = screen.reveal.sequence
    .slice(0, position)
    .filter((panel) => !visible.includes(panel)).length;
  return Math.min(hiddenBefore + 1, STACK_VISIBLE_BEHIND);
}

/** The rest transform of a pile level: lifted by the peek offset, scaled down (§4.2). The scale is rounded to two decimals, like the brightness (binary floating point would otherwise print 0.9699999999999999 for deeper levels). */
export function stackLevelTransform(level: number): string {
  const scale = Math.round((1 - level * STACK_SCALE_STEP) * 100) / 100;
  return `translateY(${-level * STACK_OFFSET_PX}px) scale(${scale})`;
}

/** The rest brightness of a pile level: shaded darker the further back (§4.2). Rounded to two decimals: 1 − 0.07 is 0.9299999999999999 in binary floating point, and the keyframes must read 0.93. */
export function stackLevelBrightness(level: number): number {
  return Math.round((1 - level * STACK_SHADE_STEP) * 100) / 100;
}

/** The dismiss transform: the front card flies `direction` and rotates slightly (§4.2). */
export function stackDismissTransform(direction: RevealDirection): string {
  const distance = STACK_DISMISS_DISTANCE;
  const rotate = STACK_DISMISS_ROTATE_DEG;
  switch (direction) {
    case 'left':
      return `translateX(-${distance}) rotate(-${rotate}deg)`;
    case 'right':
      return `translateX(${distance}) rotate(${rotate}deg)`;
    case 'up':
      return `translateY(-${distance}) rotate(-${rotate}deg)`;
    case 'down':
      return `translateY(${distance}) rotate(${rotate}deg)`;
  }
}

/**
 * The pile's HTML for a screen at a step. Every panel is in the DOM:
 * dismissed cards are `visibility: hidden` + `aria-hidden` (never the
 * `hidden` attribute, so they can fly back in on a step back), the
 * front card is in flow, the cards behind are absolute. The pile
 * height is the front card's height; the container's top padding
 * absorbs the peek (§7.2).
 */
export function stackPanelsHtml(screen: Screen, stepIndex: number): string {
  // The current panel (§5) is the most recently revealed one —
  // the front card: the last visible panel in reveal order.
  const visibleIndexes = visiblePanelIndexes(screen, stepIndex);
  const current = visibleIndexes[visibleIndexes.length - 1] ?? null;
  return screen.panels
    .map((panel, i) => {
      const level = stackLevelFor(screen, stepIndex, i);
      const dismissed = level < 0;
      const shown = Math.max(level, 0);
      // The front card paints above the cards behind it: z-index
      // counts down from the front, so DOM order never decides the
      // pile order.
      const zIndex = dismissed ? 0 : STACK_VISIBLE_BEHIND + 1 - shown;
      const extraClasses = ['wd-panel--stack'];
      if (dismissed) extraClasses.push('wd-panel--stack-dismissed');
      if (i === current) extraClasses.push('wd-panel--current');
      if (dismissed) {
        return panelHtml(
          panel,
          i,
          extraClasses,
          ` data-stack-level="-1" style="visibility: hidden; z-index: 0;" aria-hidden="true"`,
        );
      }
      return panelHtml(
        panel,
        i,
        extraClasses,
        ` data-stack-level="${shown}" style="--wd-stack-level: ${shown}; z-index: ${zIndex};"`,
      );
    })
    .join('');
}

/** The running choreography of one stack step: the animations, and a promise for their end. */
export interface StackStepAnimation {
  animations: Animation[];
  finished: Promise<void>;
}

function panelEl(panelsEl: HTMLElement, panelIndex: number): HTMLElement | null {
  const el = panelsEl.querySelector(`[data-panel="${panelIndex}"]`);
  return el instanceof HTMLElement ? el : null;
}

function keyframes(
  fromTransform: string,
  toTransform: string,
  fromBrightness: number,
  toBrightness: number,
  fromOpacity: number,
  toOpacity: number,
): Keyframe[] {
  return [
    { transform: fromTransform, filter: `brightness(${fromBrightness})`, opacity: String(fromOpacity) },
    { transform: toTransform, filter: `brightness(${toBrightness})`, opacity: String(toOpacity) },
  ];
}

/**
 * Choreographs one stack step on the current DOM — which must still
 * show the pile at `fromStep` (the caller re-renders to `toStep`
 * when `finished` resolves). Forward dismisses the front card and
 * promotes the next one; backward re-deals the dismissed card and
 * demotes the front one. The dismiss eases in (it leaves), the
 * promote eases out (it arrives), the level shifts ease in-out.
 *
 * Returns null when there is nothing to animate (WAAPI unavailable,
 * zero duration, or a panel element is missing): the caller then
 * re-renders synchronously to the new rest state. The `finished`
 * promise never rejects — it resolves on completion, cancellation,
 * or a timeout failsafe (duration + 500ms), so the caller is never
 * left waiting on an animation that never ends (notably under
 * reduced motion, where the caller does not call this at all, but
 * also if `finished` never settles).
 */
export function animateStackStep(
  panelsEl: HTMLElement,
  screen: Screen,
  fromStep: number,
  toStep: number,
  forward: boolean,
): StackStepAnimation | null {
  // The step runs at twice the reveal duration's speed
  // (§8, issue #147): the dismiss, the promote, and the level
  // shift all share the halved duration, so the next card
  // arrives as the front card leaves. A zero duration still
  // means no animation (the check below is unchanged: halving
  // preserves zero).
  const durationMs = screen.reveal.durationMs / STACK_STEP_SPEED;
  if (durationMs <= 0) return null;
  // A step that reveals/hides a whole column unit (§2.9)
  // dismisses several cards at once; the one-card handoff
  // below cannot choreograph it, so the caller renders the
  // rest state directly. Single-panel steps on the same
  // screen still animate: only the unit arriving (forward)
  // or leaving (backward) in this step matters.
  if (Math.abs(toStep - fromStep) !== 1) return null;
  const units = revealUnits(screen);
  const changing = units[Math.max(fromStep, toStep)];
  if (changing === undefined || changing.panels.length > 1) return null;
  const direction = screen.reveal.direction;
  const order = screen.reveal.sequence;
  // Front cards derive from the visible sets, not step
  // indices: after a multi-panel unit, step and sequence
  // positions no longer coincide.
  const visibleFrom = visiblePanelIndexes(screen, fromStep);
  const visibleTo = visiblePanelIndexes(screen, toStep);
  const frontFrom = visibleFrom[visibleFrom.length - 1];
  const frontTo = visibleTo[visibleTo.length - 1];
  if (frontFrom === undefined || frontTo === undefined || frontFrom === frontTo) return null;
  const animations: Animation[] = [];

  const animate = (el: HTMLElement, frames: Keyframe[], easing: string): boolean => {
    if (typeof el.animate !== 'function') return false;
    const a = el.animate(frames, { duration: durationMs, easing, fill: 'forwards' });
    animations.push(a);
    return true;
  };

  // Cards behind the front whose pile level changes shift
  // between their rest levels (normally the one card behind
  // the promoted/demoted card, 2 -> 1 forward, 1 -> 2 back).
  const animateShifters = (exclude: number[]): void => {
    for (const panel of order) {
      if (exclude.includes(panel)) continue;
      const fromLevel = stackLevelFor(screen, fromStep, panel);
      const toLevel = stackLevelFor(screen, toStep, panel);
      if (fromLevel < 0 || toLevel < 0 || fromLevel === toLevel) continue;
      const shiftEl = panelEl(panelsEl, panel);
      if (shiftEl !== null) {
        animate(
          shiftEl,
          keyframes(
            stackLevelTransform(fromLevel),
            stackLevelTransform(toLevel),
            stackLevelBrightness(fromLevel),
            stackLevelBrightness(toLevel),
            1,
            1,
          ),
          'ease-in-out',
        );
      }
    }
  };

  if (forward) {
    // Dismiss the front card: it flies away in `direction`.
    const dismissing = frontFrom;
    const promoting = frontTo;
    const dismissEl = panelEl(panelsEl, dismissing);
    const promoteEl = panelEl(panelsEl, promoting);
    if (dismissEl === null || promoteEl === null) return null;
    if (
      !animate(
        dismissEl,
        keyframes(
          stackLevelTransform(0),
          stackDismissTransform(direction),
          stackLevelBrightness(0),
          stackLevelBrightness(0),
          1,
          0,
        ),
        'ease-in',
      )
    ) {
      return null;
    }
    const promoteFromLevel = Math.max(stackLevelFor(screen, fromStep, promoting), 0);
    animate(
      promoteEl,
      keyframes(
        stackLevelTransform(promoteFromLevel),
        stackLevelTransform(0),
        stackLevelBrightness(promoteFromLevel),
        stackLevelBrightness(0),
        1,
        1,
      ),
      'ease-out',
    );
    animateShifters([dismissing, promoting]);
  } else {
    // Re-deal the dismissed card: it flies back in from `direction`.
    const redealing = frontTo;
    const demoting = frontFrom;
    const redealEl = panelEl(panelsEl, redealing);
    const demoteEl = panelEl(panelsEl, demoting);
    if (redealEl === null || demoteEl === null) return null;
    // The dismissed card is `visibility: hidden` in its rest state;
    // make it visible at the dismissed transform (off the pile, so
    // nothing flashes) and put it on top for the flight in.
    redealEl.style.visibility = '';
    redealEl.removeAttribute('aria-hidden');
    redealEl.style.zIndex = String(STACK_VISIBLE_BEHIND + 1);
    if (
      !animate(
        redealEl,
        keyframes(
          stackDismissTransform(direction),
          stackLevelTransform(0),
          stackLevelBrightness(0),
          stackLevelBrightness(0),
          0,
          1,
        ),
        'ease-out',
      )
    ) {
      return null;
    }
    const demoteToLevel = Math.max(stackLevelFor(screen, toStep, demoting), 0);
    animate(
      demoteEl,
      keyframes(
        stackLevelTransform(0),
        stackLevelTransform(demoteToLevel),
        stackLevelBrightness(0),
        stackLevelBrightness(demoteToLevel),
        1,
        1,
      ),
      'ease-in-out',
    );
    animateShifters([redealing, demoting]);
  }

  const finished = Promise.allSettled(animations.map((a) => a.finished)).then(() => undefined);
  const failsafe = new Promise<void>((resolve) => {
    setTimeout(resolve, durationMs + 500);
  });
  return { animations, finished: Promise.race([finished, failsafe]) };
}
