import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Read the demo page. Under the jsdom environment import.meta.url
 * is not a file: URL, so fall back to cwd (same pattern as the
 * fixture reader in element.test.ts).
 */
function demoPage(): string {
  try {
    return readFileSync(fileURLToPath(new URL('../../../demo/index.html', import.meta.url)), 'utf8');
  } catch {
    return readFileSync(resolve(process.cwd(), '../../demo/index.html'), 'utf8');
  }
}

describe('demo page', () => {
  it('declares both colour schemes (§11.2, issue #85)', () => {
    // The meta tells the browser the page supports light and
    // dark, so its canvas and root scrollbars are themed before
    // the deck loads — and it avoids a flash of un-themed
    // content. Exactly one meta: a second one would not change
    // behaviour, but it would be a copy to drift.
    const html = demoPage();
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html.split('name="color-scheme"').length - 1).toBe(1);
  });

  it('opts the demo into per-screen tab titles (§6.2, issue #86)', () => {
    // The demo owns its tab title, so the tab reads
    // "Screen title — Walkdown" as the deck walks. Without the
    // attribute the element never touches the page title; that
    // is the default for embeds.
    expect(demoPage()).toContain('<walkdown-deck src="../examples/walkdown-itself.md" document-title>');
  });

  it('loads Inter for the default theme (issue #112)', () => {
    // The default theme font is a webfont, so the host page
    // loads it: document-level @font-face rules apply inside
    // the shadow DOM, and the renderer itself never fetches
    // fonts. 400 for body/UI, 700 for headings; display=swap
    // keeps text visible while the font loads. Exactly one
    // stylesheet link: a second one would not change behaviour,
    // but it would be a copy to drift.
    const html = demoPage();
    expect(html).toContain(
      '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap" rel="stylesheet">',
    );
    expect(html.split('family=Inter').length - 1).toBe(1);
    expect(html).toContain('<link rel="preconnect" href="https://fonts.googleapis.com">');
    expect(html).toContain('<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>');
  });

  it('previews any built-in theme via ?theme= (issue #215)', () => {
    // Demo-only override, so the Proposal palettes can be
    // judged on the live demo: the module script reads the
    // query param, validates it against the built-in list, and
    // sets the element's `theme` attribute — which wins over
    // the deck's frontmatter `theme:`. An unknown value is
    // ignored, never set: the renderer would fall back to
    // `light` for an unknown attribute value, so setting it
    // blindly would override the deck's ocean with light.
    // This is NOT a theme-switcher UI (spec §2.1: none in
    // v0.1) — there is no control here, only a URL.
    const html = demoPage();
    expect(html).toContain(`import { THEMES } from '@walkdown/core';`);
    expect(html).toContain(`new URLSearchParams(window.location.search).get('theme')`);
    expect(html).toContain('THEMES.includes(theme)');
    expect(html).toContain(`document.querySelector('walkdown-deck')?.setAttribute('theme', theme);`);
  });
});

describe('presenter view button (§6.7, issue #162; removed, issue #190)', () => {
  it('the demo page has no Presenter view button (removed, issue #190)', () => {
    // The button was the demo chrome's way to open the presenter
    // window; Samir parked the presenter view for now (issue
    // #190), so the button, its CSS rule and its click wiring
    // are gone. `P` no longer opens the presenter either — #190
    // rebound it to Pause (the same latched pause as the
    // auto-advance control); the presenter itself stays in the
    // repo, unreachable, until Samir rethinks it.
    const html = demoPage();
    expect(html).not.toContain('wd-presenter-btn');
    expect(html).not.toContain('Presenter view');
    expect(html).not.toContain('openPresenter()');
  });
});

describe('presenter page', () => {
  function presenterPage(): string {
    try {
      return readFileSync(fileURLToPath(new URL('../../../demo/presenter.html', import.meta.url)), 'utf8');
    } catch {
      return readFileSync(resolve(process.cwd(), '../../demo/presenter.html'), 'utf8');
    }
  }

  it('hosts a deck element for the current screen and joins the channel from ?channel=', () => {
    const html = presenterPage();
    expect(html).toContain('<walkdown-deck id="wd-presenter-current"></walkdown-deck>');
    expect(html).toContain("params.get('channel')");
    expect(html).toContain('joinPresenterChannel(channelId)');
    // The deck arrives over the channel, never by fetching a
    // deck URL itself: no src on the element, no fetch of a .md.
    expect(html).not.toContain('src="../examples');
    expect(html).not.toContain('.md');
  });

  it('shows the next-screen preview, the notes, and both timers', () => {
    const html = presenterPage();
    expect(html).toContain('presenterPreviewHtml');
    expect(html).toContain('renderBlocks(screen.notes)');
    expect(html).toContain('formatElapsed');
    expect(html).toContain('wd-presenter-elapsed');
    expect(html).toContain('wd-presenter-screen-time');
    expect(html).toContain('wd-presenter-position');
  });

  it('says it is waiting when there is no channel to join', () => {
    const html = presenterPage();
    expect(html).toContain('Waiting for a deck window to open this presenter view.');
  });
});
