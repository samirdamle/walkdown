// Theme gradient backgrounds (issue #394): ocean/rose/terracotta
// paint a subtle circular radial gradient (lighter centre,
// darker border) over the flat base colour; light/dark stay
// flat. Computed styles in real Chromium, central themes via
// ?theme= and the demo's pinned wd-theme--* screens.
import { expect, test, type Page } from '@playwright/test';
import { gotoDeck, pill } from './helpers';

const EXPECTED: Record<string, { centre: string; base: string; edge: string }> = {
  ocean: { centre: 'rgb(191, 229, 226)', base: 'rgb(169, 220, 216)', edge: 'rgb(156, 215, 210)' },
  rose: { centre: 'rgb(255, 255, 255)', base: 'rgb(252, 238, 241)', edge: 'rgb(250, 225, 230)' },
  terracotta: { centre: 'rgb(81, 50, 27)', base: 'rgb(58, 36, 19)', edge: 'rgb(45, 28, 15)' },
};

const bgOf = (page: Page, sel: string) =>
  page.evaluate((s) => {
    const el = document.querySelector('walkdown-deck')!;
    const node = el.shadowRoot!.querySelector(s) as HTMLElement;
    const cs = getComputedStyle(node);
    return { image: cs.backgroundImage, color: cs.backgroundColor };
  }, sel);

const luminance = (rgb: string): number => {
  const parts = rgb.match(/\d+/g)!.map(Number);
  const [r, g, b] = parts.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

test.describe('theme gradient backgrounds (issue #394)', () => {
  for (const width of [1440, 390]) {
    test(`${width}px: central ocean/rose/terracotta gradients, light/dark flat`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
      for (const [theme, stops] of Object.entries(EXPECTED)) {
        await page.goto(`./?theme=${theme}`);
        await expect(pill(page)).toHaveText('1 / 29');
        const deck = await bgOf(page, '.wd-deck');
        expect(deck.color, `${theme} base colour`).toBe(stops.base);
        expect(deck.image, `${theme} gradient`).toContain('radial-gradient(circle');
        expect(deck.image).toContain(`${stops.centre} 0%`);
        expect(deck.image).toContain(`${stops.base} 55%`);
        expect(deck.image).toContain(`${stops.edge} 100%`);
        expect(luminance(stops.centre)).toBeGreaterThan(luminance(stops.base));
        expect(luminance(stops.edge)).toBeLessThan(luminance(stops.base));
      }
      for (const theme of ['light', 'dark']) {
        await page.goto(`./?theme=${theme}`);
        await expect(pill(page)).toHaveText('1 / 29');
        const deck = await bgOf(page, '.wd-deck');
        expect(deck.image, `${theme} stays flat`).toBe('none');
      }
    });
  }

  test('pinned wd-theme--* screens carry their gradient under a flat central theme', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./?theme=light');
    await expect(pill(page)).toHaveText('1 / 29');
    // Demo screens 25/26/27 are pinned ocean/rose/terracotta.
    const pinned: Array<[number, string]> = [
      [25, 'ocean'],
      [26, 'rose'],
      [27, 'terracotta'],
    ];
    for (const [screenNo, theme] of pinned) {
      await page.evaluate((n) => {
        window.location.hash = `#/${n}/1`;
      }, screenNo);
      await expect(page.locator(`walkdown-deck .wd-screen.wd-theme--${theme}`)).toBeVisible();
      const screenBg = await bgOf(page, '.wd-screen');
      const stops = EXPECTED[theme]!;
      expect(screenBg.color, `${theme} pinned base`).toBe(stops.base);
      expect(screenBg.image, `${theme} pinned gradient`).toContain(
        `radial-gradient(circle, ${stops.centre} 0%`,
      );
      expect(screenBg.image).toContain(`${stops.edge} 100%`);
    }
    await gotoDeck(page);
  });
});
