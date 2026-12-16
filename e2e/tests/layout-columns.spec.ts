// Authored layout regions (issue #379, spec §2.9): real
// Chromium geometry jsdom cannot see — column widths follow
// shares, stacking at phone/portrait widths, RTL mirroring
// with shares bound to authored order (D13).
import { expect, test, type Page } from '@playwright/test';
import { gotoDeck } from './helpers';

const DECK = [
  '# Layout',
  '',
  '* Full width above',
  '',
  ':::: 2:1',
  '* Left column panel with enough text to read',
  '',
  ':::',
  '* Right top panel',
  '',
  '**',
  '',
  '* Right bottom panel',
  '::::',
  '',
  '* Full width below',
].join('\n');

async function loadRegionDeck(page: Page, dir?: 'rtl'): Promise<void> {
  await gotoDeck(page);
  await page.evaluate(
    ([md, d]) => {
      const el = document.querySelector('walkdown-deck') as HTMLElement & { markdown: string };
      if (d) el.setAttribute('dir', d);
      el.markdown = md;
    },
    [DECK, dir ?? ''] as const,
  );
  await expect(page.locator('walkdown-deck .wd-layout-region')).toBeVisible();
}

const boxes = (page: Page, sel: string) =>
  page.evaluate((s) => {
    const el = document.querySelector('walkdown-deck')!;
    return [...el.shadowRoot!.querySelectorAll(s)].map((n) => {
      const r = (n as HTMLElement).getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
  }, sel);

test.describe('authored columns (issue #379)', () => {
  test('1440px: column widths match 2:1 shares, full-width panels span content', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadRegionDeck(page);
    const [left, right] = await boxes(page, '.wd-layout-column');
    const panels = await boxes(page, '.wd-panels > .wd-panel');
    expect(left!.width / right!.width).toBeCloseTo(2, 1);
    expect(right!.x).toBeGreaterThan(left!.x + left!.width);
    expect(Math.abs(left!.y - right!.y)).toBeLessThan(2);
    // Full-width above/below span the whole content width.
    expect(panels[0]!.width).toBeCloseTo(left!.width + right!.width + (right!.x - left!.x - left!.width), 0);
    expect(panels[0]!.y + panels[0]!.height).toBeLessThan(left!.y);
    expect(panels[1]!.y).toBeGreaterThan(left!.y);
    // No horizontal scroll.
    const overflow = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck')!;
      const screen = el.shadowRoot!.querySelector('.wd-screen') as HTMLElement;
      return screen.scrollWidth - screen.clientWidth;
    });
    expect(overflow).toBeLessThanOrEqual(4);
  });

  test('390px: columns stack in document order at full width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loadRegionDeck(page);
    await expect(page.locator('walkdown-deck .wd-layout-region--stacked')).toBeVisible();
    const [left, right] = await boxes(page, '.wd-layout-column');
    expect(Math.abs(left!.x - right!.x)).toBeLessThan(2);
    expect(Math.abs(left!.width - right!.width)).toBeLessThan(2);
    expect(right!.y).toBeGreaterThan(left!.y + left!.height);
  });

  test('1024px portrait stacks, landscape holds', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 1180 });
    await loadRegionDeck(page);
    await expect(page.locator('walkdown-deck .wd-layout-region--stacked')).toBeVisible();
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(page.locator('walkdown-deck .wd-layout-region:not(.wd-layout-region--stacked)')).toBeVisible();
    const [left, right] = await boxes(page, '.wd-layout-column');
    expect(right!.x).toBeGreaterThan(left!.x);
  });

  test('RTL: first-authored column rightmost, share travels with it (D13)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadRegionDeck(page, 'rtl');
    const [first, second] = await boxes(page, '.wd-layout-column');
    expect(first!.x).toBeGreaterThan(second!.x);
    expect(first!.width / second!.width).toBeCloseTo(2, 1);
  });
});
