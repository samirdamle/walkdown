// Demo showcase (issue #382, D12): the Layout section of the
// real demo deck — symbols screen, then authored columns.
import { expect, test, type Page } from '@playwright/test';
import { gotoDeck } from './helpers';

const boxes = (page: Page, sel: string) =>
  page.evaluate((s) => {
    const el = document.querySelector('walkdown-deck')!;
    return [...el.shadowRoot!.querySelectorAll(s)].map((n) => {
      const r = (n as HTMLElement).getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
  }, sel);

test.describe('demo delimiter showcase (issue #382)', () => {
  test('1440px: symbols screen steps, then 2:1 columns with reveal-all', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoDeck(page);
    await page.evaluate(() => { window.location.hash = '#/28/7'; });
    await expect(page.locator('walkdown-deck .wd-panel--plain')).toBeVisible();
    await expect(page.locator('walkdown-deck .wd-panel--hr hr')).toBeVisible();
    await page.evaluate(() => { window.location.hash = '#/29/1'; });
    await expect(page.locator('walkdown-deck .wd-layout-region')).toBeVisible();
    const [wide, narrow] = await boxes(page, '.wd-layout-column');
    expect(wide!.width / narrow!.width).toBeCloseTo(2, 1);
    expect(Math.abs(wide!.y - narrow!.y)).toBeLessThan(2);
    // Step 2 reveals the whole narrow column at once.
    await page.evaluate(() => { window.location.hash = '#/29/2'; });
    const narrowPanels = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck')!;
      const cols = el.shadowRoot!.querySelectorAll('.wd-layout-column');
      return [...cols[1]!.querySelectorAll('.wd-panel')].map((n) => !(n as HTMLElement).hidden);
    });
    expect(narrowPanels).toEqual([true, true]);
  });

  test('390px: showcase columns stack in document order', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoDeck(page);
    await page.evaluate(() => { window.location.hash = '#/29/3'; });
    await expect(page.locator('walkdown-deck .wd-layout-region--stacked')).toBeVisible();
    const [wide, narrow] = await boxes(page, '.wd-layout-column');
    expect(Math.abs(wide!.x - narrow!.x)).toBeLessThan(2);
    expect(Math.abs(wide!.width - narrow!.width)).toBeLessThan(2);
    expect(narrow!.y).toBeGreaterThan(wide!.y);
  });
});
