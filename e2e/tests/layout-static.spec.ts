// Static/no-JS + preview parity for layout regions (#381):
// the linear document keeps authored columns at shares and
// stacks narrow; the Markdown preview reads in the same order.
import { expect, test, type Page } from '@playwright/test';
import { gotoDeck, markdownView, menuItems, pill } from './helpers';

const DECK = [
  '# Offer',
  '',
  '* Before',
  '',
  ':::: 2:1',
  '* Left column',
  '',
  ':::',
  '* Right column',
  '::::',
  '',
  '* After',
].join('\n');

async function injectStatic(page: Page, dir?: 'rtl'): Promise<void> {
  await gotoDeck(page);
  await page.evaluate(
    async ([md, d]) => {
      const core = await import('/packages/core/dist/index.js');
      const demo = await (await fetch('/demo/index.html')).text();
      const style = demo.match(/<style>([\s\S]*?)<\/style>/)![1]!;
      document.head.insertAdjacentHTML('beforeend', `<style>${style}</style>`);
      document.body.innerHTML = core.renderStatic(core.parseDeck(md));
      if (d) document.documentElement.dir = d;
    },
    [DECK, dir ?? ''] as const,
  );
  await expect(page.locator('.wd-static-layout-region')).toBeVisible();
}

const colBoxes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.wd-static-layout-column')].map((n) => {
      const r = n.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  );

test.describe('static layout regions (issue #381)', () => {
  test('1440px: static columns match 2:1 shares', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await injectStatic(page);
    const [left, right] = await colBoxes(page);
    expect(left!.width / right!.width).toBeCloseTo(2, 1);
    expect(right!.x).toBeGreaterThan(left!.x + left!.width);
    expect(Math.abs(left!.y - right!.y)).toBeLessThan(2);
  });

  test('390px: static columns stack in document order', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await injectStatic(page);
    const [left, right] = await colBoxes(page);
    expect(Math.abs(left!.x - right!.x)).toBeLessThan(2);
    expect(right!.y).toBeGreaterThan(left!.y + left!.height - 2);
  });

  test('RTL: first-authored static column sits right with its share', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await injectStatic(page, 'rtl');
    const [first, second] = await colBoxes(page);
    expect(first!.width / second!.width).toBeCloseTo(2, 1);
    expect(first!.x).toBeGreaterThan(second!.x + second!.width);
  });

  test('preview reads region content in document order at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoDeck(page);
    await page.evaluate((md) => {
      const el = document.querySelector('walkdown-deck') as HTMLElement & { markdown: string };
      el.markdown = md;
    }, DECK);
    await pill(page).click();
    await menuItems(page).first().click();
    await expect(markdownView(page)).toBeVisible();
    const text = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck')!;
      return el.shadowRoot!.querySelector('.wd-markdown-view')!.textContent ?? '';
    });
    const order = ['Before', 'Left column', 'Right column', 'After'].map((t) => text.indexOf(t));
    expect(order.every((pos) => pos >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});
