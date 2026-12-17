/**
 * Panel enter animations (§8).
 *
 * The panel's own effect (§4.1) wins over the screen's; its own
 * duration wins over the screen's. `zoom-in` is first-class,
 * like `slide-in` — never a fallback. `none` plays nothing.
 */
import type { Panel, RevealUnit, Screen } from '@walkdown/core';
import { prefersReducedMotion } from './scroll.js';

/**
 * Play a panel's enter animation. `forward` picks the slide
 * direction. Precedence (§4.1): the panel's own marker, then
 * its column marker (carried on the reveal unit, §2.9), then
 * the screen's.
 */
export function animatePanelIn(
  el: HTMLElement,
  panel: Panel,
  screen: Screen,
  forward: boolean,
  unit?: RevealUnit,
): void {
  const effect = panel.effect ?? unit?.effect ?? screen.reveal.effect;
  if (effect === 'none') return;
  // Reduced motion (§7.5, §8): never add the enter class. Under reduced
  // motion the enter animations are not applied at all (they opt in
  // under no-preference), so `animationend` never fires and a class
  // added here would linger forever — replaying the enter animation
  // if the user toggles reduced motion off mid-session.
  if (prefersReducedMotion()) return;
  const cls =
    effect === 'slide-in'
      ? forward
        ? 'wd-enter--slide-in-forward'
        : 'wd-enter--slide-in-backward'
      : effect === 'zoom-in'
        ? 'wd-enter--zoom-in'
        : 'wd-enter--fade-in';
  el.style.setProperty(
    '--wd-anim-duration',
    `${panel.durationMs ?? unit?.durationMs ?? screen.reveal.durationMs}ms`,
  );
  el.classList.add(cls);
  el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
}
