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

function renderStaticPanel(panel: Panel, index: number): string {
  const classes = [
    'wd-static-panel',
    `wd-static-panel--${panel.kind}`,
    ...(panel.directImage ? ['wd-static-panel--direct'] : []),
    ...(panel.plainList ? ['wd-static-panel--plain'] : []),
    ...panel.classNames,
  ].join(' ');
  const inner = panel.blocks.map((b) => b.html).join('');
  return `<article class="${classes}" data-panel="${index}">${inner}</article>`;
}

function renderStaticScreen(screen: Screen, index: number): string {
  const title =
    screen.title !== undefined ? `<h2 class="wd-static-screen-title">${escapeHtml(screen.title)}</h2>` : '';
  const panels = screen.panels.map((panel, i) => renderStaticPanel(panel, i)).join('\n');
  return `<section class="wd-static-screen" data-screen="${index}">\n${title}\n${panels}\n</section>`;
}

function renderStaticSection(section: Section, sectionIndex: number, firstScreen: number): string {
  const label =
    section.title !== undefined ? `<p class="wd-static-section-title">${escapeHtml(section.title)}</p>` : '';
  const screens = section.screens
    .map((screen, i) => renderStaticScreen(screen, firstScreen + i))
    .join('\n');
  return `<section class="wd-static-section" data-section="${sectionIndex}">\n${label}\n${screens}\n</section>`;
}

/**
 * Render a whole deck as a linear document: the deck title as
 * the only `<h1>`, each screen as a `<section>` with its title
 * as an `<h2>` (the title was removed from the panel flow at
 * parse time, §2.3 — without this it would be lost), each
 * panel as an `<article>`. Screens are numbered flat across
 * the deck (`data-screen`), in document order.
 */
export function renderStatic(deck: Deck): string {
  const title =
    deck.title !== undefined ? `<h1 class="wd-static-deck-title">${escapeHtml(deck.title)}</h1>` : '';
  let firstScreen = 0;
  const sections = deck.sections.map((section, i) => {
    const html = renderStaticSection(section, i, firstScreen);
    firstScreen += section.screens.length;
    return html;
  });
  return `<div class="wd-static-deck">\n${title}\n${sections.join('\n')}\n</div>`;
}
