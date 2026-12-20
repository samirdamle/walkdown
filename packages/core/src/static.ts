/**
 * Static (no-JS) render (spec §7.5 rung 5, issue #246): a pure
 * function over the parsed model — a linear document, screens
 * as sections, panels as cards, all visible.
 *
 * Reveal markers are ignored (every panel renders — there is
 * no stepping without JS), speaker notes never appear (they
 * live on `Screen.notes`, not in panels — the static render
 * only walks panels), and the block HTML is reused verbatim
 * from the parser — so video embeds, code blocks, and the link
 * allowlist behave exactly as in the walking deck: a
 * `javascript:` URL is plain text, never a link (§3.2, issue
 * #83), and an allowlisted video marker is the same player
 * markup (`videoEmbedHtml`) — an iframe or a `<video>` with
 * controls, both of which play without JS.
 *
 * Screen backgrounds are not painted here: they are
 * presentation, not content (the hero's image background is
 * the cover's decoration, not its text). The demo page embeds
 * this output inside `<noscript>`; its own stylesheet lays
 * the document out.
 */

import { escapeHtml } from './markdown.js';
import type { Deck, Panel, Screen, Section } from './types.js';

/**
 * A scope chip (#416 Q9, discoverability): the active style
 * scope on one screen/panel, origins labelled outer to inner
 * (document / section / screen, region / column / panel), so
 * an invisible class comment carrying scope across screens is
 * visible where it lands. Preview-only — `renderStatic` emits
 * chips only when asked, so the noscript document and the
 * export stay clean. No chip when nothing is in scope.
 */
function scopeChip(scope: 'screen' | 'panel', origins: Array<[string, string[]]>): string {
  const parts = origins
    .filter(([, classes]) => classes.length > 0)
    .map(([level, classes]) => `${level}: ${classes.map(escapeHtml).join(' ')}`);
  if (parts.length === 0) return '';
  return `<p class="wd-scope-chip" data-scope="${scope}">scope — ${parts.join(' · ')}</p>\n`;
}

function renderStaticPanel(panel: Panel, index: number, chip = ''): string {
  const classes = [
    'wd-static-panel',
    `wd-static-panel--${panel.kind}`,
    ...(panel.directImage ? ['wd-static-panel--direct'] : []),
    ...(panel.plainList ? ['wd-static-panel--plain'] : []),
    ...panel.classNames,
  ].join(' ');
  const inner = panel.blocks.map((b) => b.html).join('');
  return `<article class="${classes}" data-panel="${index}">${chip}${inner}</article>`;
}

function renderStaticScreen(
  screen: Screen,
  index: number,
  deckClasses: string[],
  sectionClasses: string[],
  chips: boolean,
): string {
  const title =
    screen.title !== undefined ? `<h2 class="wd-static-screen-title">${escapeHtml(screen.title)}</h2>` : '';
  // Authored layout regions (§2.9, §7.5): the same grouping
  // the walking deck renders — region and column wrappers in
  // authored order, share tracks on the region — so the
  // linear document keeps the columns and their ratios, and
  // its reading order (DOM order, RTL included via logical
  // grid flow in the host stylesheet) is columns in authored
  // order, rows within. Full-width panels interleave in
  // document order. A screen with no region renders exactly
  // as before: flat panels, no wrappers.
  const indexOf = new Map(screen.panels.map((panel, i) => [panel, i]));
  const regionOf = new Map<number, number>();
  const chipOriginsOf = new Map<number, Array<[string, string[]]>>();
  (screen.layout ?? []).forEach((region, r) => {
    for (const column of region.columns) {
      for (const panel of column.panels) {
        regionOf.set(indexOf.get(panel)!, r);
        chipOriginsOf.set(indexOf.get(panel)!, [
          ['region', region.classNames],
          ['column', column.classNames],
        ]);
      }
    }
  });
  const panelChip = (panel: Panel, i: number): string =>
    chips
      ? scopeChip('panel', [...(chipOriginsOf.get(i) ?? []), ['panel', panel.classNames]])
      : '';
  const parts: string[] = [];
  const emitted = new Set<number>();
  for (let i = 0; i < screen.panels.length; i++) {
    const r = regionOf.get(i);
    if (r === undefined) {
      parts.push(renderStaticPanel(screen.panels[i]!, i, panelChip(screen.panels[i]!, i)));
    } else if (!emitted.has(r)) {
      emitted.add(r);
      const region = screen.layout![r]!;
      const tracks = region.shares.map((share) => `minmax(0, ${share}fr)`).join(' ');
      const columns = region.columns
        .map(
          (column, c) =>
            `<div class="wd-static-layout-column${column.classNames.length ? ` ${column.classNames.join(' ')}` : ''}" data-column="${c}">\n${column.panels
              .map((panel) =>
                renderStaticPanel(panel, indexOf.get(panel)!, panelChip(panel, indexOf.get(panel)!)),
              )
              .join('\n')}\n</div>`,
        )
        .join('\n');
      parts.push(
        `<div class="wd-static-layout-region${region.classNames.length ? ` ${region.classNames.join(' ')}` : ''}" data-region="${r}" style="--wd-static-region-cols: ${tracks}">\n${columns}\n</div>`,
      );
    }
  }
  // Screen chip origins: screen classes are already resolved
  // outer to inner, so a class the deck carries opened at
  // document level, one only the section carries at section
  // level, and the rest on this screen (#416 Q9).
  const chip = chips
    ? scopeChip('screen', [
        ['document', screen.classNames.filter((c) => deckClasses.includes(c))],
        [
          'section',
          screen.classNames.filter((c) => !deckClasses.includes(c) && sectionClasses.includes(c)),
        ],
        [
          'screen',
          screen.classNames.filter((c) => !deckClasses.includes(c) && !sectionClasses.includes(c)),
        ],
      ])
    : '';
  return `<section class="wd-static-screen${screen.classNames.length ? ` ${screen.classNames.join(' ')}` : ''}" data-screen="${index}">\n${chip}${title}\n${parts.join('\n')}\n</section>`;
}

function renderStaticSection(
  section: Section,
  sectionIndex: number,
  firstScreen: number,
  deckClasses: string[],
  chips: boolean,
): string {
  const label =
    section.title !== undefined ? `<p class="wd-static-section-title">${escapeHtml(section.title)}</p>` : '';
  const screens = section.screens
    .map((screen, i) =>
      renderStaticScreen(screen, firstScreen + i, deckClasses, section.classNames, chips),
    )
    .join('\n');
  return `<section class="wd-static-section${section.classNames.length ? ` ${section.classNames.join(' ')}` : ''}" data-section="${sectionIndex}">\n${label}\n${screens}\n</section>`;
}

/**
 * Render a whole deck as a linear document: the deck title as
 * the only `<h1>`, each screen as a `<section>` with its title
 * as an `<h2>` (the title was removed from the panel flow at
 * parse time, §2.3 — without this it would be lost), each
 * panel as an `<article>`. Screens are numbered flat across
 * the deck (`data-screen`), in document order.
 */
export function renderStatic(deck: Deck, options?: { scopeChips?: boolean }): string {
  const title =
    deck.title !== undefined ? `<h1 class="wd-static-deck-title">${escapeHtml(deck.title)}</h1>` : '';
  let firstScreen = 0;
  const sections = deck.sections.map((section, i) => {
    const html = renderStaticSection(
      section,
      i,
      firstScreen,
      deck.classNames,
      options?.scopeChips === true,
    );
    firstScreen += section.screens.length;
    return html;
  });
  return `<div class="wd-static-deck${deck.classNames.length ? ` ${deck.classNames.join(' ')}` : ''}">\n${title}\n${sections.join('\n')}\n</div>`;
}
