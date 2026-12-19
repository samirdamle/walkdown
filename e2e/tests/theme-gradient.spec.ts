// Theme gradient backgrounds (issue #394): ocean/rose/terracotta
// paint a subtle circular radial gradient (lighter centre,
// darker border) over the flat base colour; light/dark stay
// flat. Computed styles in real Chromium, central themes via
// ?theme= and the demo's pinned wd-theme--* screens.
import { expect, test, type Page } from '@playwright/test';
import { gotoDeck, pill } from './helpers';

const EXPECTED: Record<string, { centre: string; base: string; edge: string }> = {
  ocean: { centre: 'rgb(212, 238, 236)', base: 'rgb(169, 220, 216)', edge: 'rgb(133, 205, 200)' },
  rose: { centre: 'rgb(255, 255, 255)', base: 'rgb(252, 238, 241)', edge: 'rgb(244, 195, 205)' },
  terracotta: { centre: 'rgb(127, 54, 21)', base: 'rgb(75, 32, 12)', edge: 'rgb(31, 13, 5)' },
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
        expect(deck.image).toContain(`${stops.base} 45%`);
        expect(deck.image).toContain(`${stops.edge} 80%`);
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
      expect(screenBg.image).toContain(`${stops.edge} 80%`);
    }
    await gotoDeck(page);
  });

  test('every ocean screen paints the gradient, centre lighter than corner (issue #397)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(pill(page)).toHaveText('1 / 29');
    const corners = new Map<number, number[]>();
    for (const n of [1, 2, 5, 10, 25, 28]) {
      await page.evaluate((screenNo) => { window.location.hash = `#/${screenNo}/1`; }, n);
      await page.waitForTimeout(500);
      const screenBg = await bgOf(page, '.wd-screen');
      expect(screenBg.image, `screen ${n} gradient`).toContain('radial-gradient(circle');
      const shot = await page.screenshot();
      const pixels = await page.evaluate(async (b64) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width; canvas.height = img.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        const at = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3));
        return { centreTop: at(Math.floor(img.width / 2), 8), corner: at(4, 4) };
      }, shot.toString('base64'));
      const sum = (rgb: number[]) => rgb.reduce((a, b) => a + b, 0);
      expect(sum(pixels.centreTop), `screen ${n} centre lighter than corner`).toBeGreaterThan(sum(pixels.corner) + 30);
      corners.set(n, pixels.corner);
    }
    // Issue #400: the home screen wears the same Ocean gradient
    // as every other Ocean screen — corner pixels identical.
    expect(corners.get(1), 'home corner = ocean corner').toEqual(corners.get(2));
    expect(corners.get(1)).toEqual([133, 205, 200]);
  });
});
