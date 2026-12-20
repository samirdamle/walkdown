/**
 * Panel markup (§5): one `.wd-panel` per panel of a screen.
 * Hidden panels (not yet revealed) are inert — `hidden` plus
 * `aria-hidden` — and take no space.
 */
import type { Panel, Screen } from '@walkdown/core';

/**
 * One panel's HTML. `extraClasses` and `extraAttrs` let a layout
 * (e.g. the stack pile) add state without duplicating the frame:
 * the frame — kind class, author classes, inner blocks — is the
 * same for every layout.
 */
export function panelHtml(panel: Panel, index: number, extraClasses: string[], extraAttrs: string): string {
  const classes = [
    'wd-panel',
    `wd-panel--${panel.kind}`,
    ...(panel.directImage ? ['wd-panel--direct'] : []),
    ...(panel.plainList ? ['wd-panel--plain'] : []),
    ...panel.classNames,
    ...extraClasses,
  ].join(' ');
  const inner = panel.blocks.map((b) => b.html).join('');
  return `<div class="${classes}" data-panel="${index}"${extraAttrs}>${inner}</div>`;
}

/**
 * The panels' HTML for a screen, given the set of visible panel
 * indexes. `current` is the most recently revealed panel (§5) —
 * the last visible panel in reveal order — or null when no panel
 * is visible; it carries `wd-panel--current`, a hook with no
 * default styling, so authors can highlight it.
 */
export function panelsHtml(panels: Panel[], visible: Set<number>, current: number | null): string {
  return panels
    .map((panel, i) =>
      panelHtml(
        panel,
        i,
        i === current ? ['wd-panel--current'] : [],
        visible.has(i) ? '' : ' hidden aria-hidden="true"',
      ),
    )
    .join('');
}

/**
 * A screen's panels HTML (§2.9, issue #379): a screen without
 * authored regions is exactly `panelsHtml` — the engine grid.
 * With regions, full-width panels and region boxes interleave
 * in document order; a region is a grid whose tracks are the
 * authored shares (`minmax(0, Nfr)` in authored order, so
 * logical flow mirrors it in RTL — D13), each column a flex
 * stack of its panels (rows content-sized, D11). `stacked`
 * carries the layout pass's per-region stacking verdict, so a
 * re-render on step change keeps the arrangement the layout
 * pass chose; the layout pass also toggles the class live on
 * resize.
 */
export function screenPanelsHtml(
  screen: Screen,
  visible: Set<number>,
  current: number | null,
  stacked: boolean[] = [],
): string {
  if (!screen.layout || screen.layout.length === 0) {
    return panelsHtml(screen.panels, visible, current);
  }
  const indexOf = new Map<Panel, number>(screen.panels.map((p, i) => [p, i]));
  const regionOf = new Map<number, number>();
  screen.layout.forEach((region, r) => {
    for (const column of region.columns) {
      for (const panel of column.panels) regionOf.set(indexOf.get(panel)!, r);
    }
  });
  const one = (i: number): string =>
    panelHtml(
      screen.panels[i]!,
      i,
      i === current ? ['wd-panel--current'] : [],
      visible.has(i) ? '' : ' hidden aria-hidden="true"',
    );
  const parts: string[] = [];
  const emitted = new Set<number>();
  for (let i = 0; i < screen.panels.length; i++) {
    const r = regionOf.get(i);
    if (r === undefined) {
      parts.push(one(i));
    } else if (!emitted.has(r)) {
      emitted.add(r);
      const region = screen.layout[r]!;
      const tracks = region.shares.map((share) => `minmax(0, ${share}fr)`).join(' ');
      const columns = region.columns
        .map(
          (column, c) =>
            `<div class="wd-layout-column${column.classNames.length ? ` ${column.classNames.join(' ')}` : ''}" data-column="${c}">${column.panels
              .map((panel) => one(indexOf.get(panel)!))
              .join('')}</div>`,
        )
        .join('');
      parts.push(
        `<div class="wd-layout-region${stacked[r] ? ' wd-layout-region--stacked' : ''}${region.classNames.length ? ` ${region.classNames.join(' ')}` : ''}" data-region="${r}" style="--wd-region-cols: ${tracks}">${columns}</div>`,
      );
    }
  }
  return parts.join('');
}
