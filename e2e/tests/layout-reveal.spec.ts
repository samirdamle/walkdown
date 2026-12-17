// Reveal/step semantics for layout regions (issue #380, spec
// §2.9/§5): real Chromium stepping — a `reveal: all` column
// arrives in one step, hidden rows take no space, the
// neighbouring column does not move as rows arrive, RTL
// reveals the first-authored (rightmost) column first (D13).
import { expect, test, type Page } from '@playwright/test';
import { gotoDeck } from './helpers';

const DECK = [
  '<!-- reveal: step -->',
  '',
  '# Layout',
  '',
  '* Full width above',
  '',
  ':::: 2:1',
  '<!-- reveal: all -->',
  '* Left top panel',
  '',
  '**',
  '',
  '* Left bottom panel',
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

async function loadDeck(page: Page, dir?: 'rtl'): Promise<void> {
  await gotoDeck(page);
  await page.evaluate(
    ([md, d]) => {
      const el = document.querySelector('walkdown-deck') as HTMLElement & { markdown: string };
      if (d) el.setAttribute('dir', d);
      el.markdown = md;
    },
    [DECK, dir ?? ''] as const,
  );
  // Step 0 shows only the full-width panel; the region's
  // panels are all hidden, so the region takes no space yet.
  await expect(page.locator('walkdown-deck .wd-panel').first()).toBeVisible();
  await expect(page.locator('walkdown-deck .wd-layout-region')).toBeAttached();
}

const visible = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector('walkdown-deck')!;
    return [...el.shadowRoot!.querySelectorAll('.wd-panel')]
      .filter((n) => !(n as HTMLElement).hasAttribute('hidden'))
      .map((n) => n.textContent?.trim());
  });

const boxOf = (page: Page, text: string) =>
  page.evaluate(async (t) => {
    const el = document.querySelector('walkdown-deck')!;
    const node = [...el.shadowRoot!.querySelectorAll('.wd-panel')].find(
      (n) => n.textContent?.trim() === t,
    ) as HTMLElement;
    // Measure the rest box, not the enter animation's transform.
    await Promise.allSettled(node.getAnimations().map((a) => a.finished));
    const r = node.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, text);

const next = async (page: Page) => {
  await page.evaluate(() => {
    (document.querySelector('walkdown-deck') as HTMLElement & { next(): void }).next();
  });
};

test.describe('layout reveal units (issue #380)', () => {
  test('1440px: unit arrives in one step, neighbour column does not move', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadDeck(page);
    expect(await visible(page)).toEqual(['Full width above']);
    await next(page);
    // Whole left column in one step.
    expect(await visible(page)).toEqual(['Full width above', 'Left top panel', 'Left bottom panel']);
    const leftTop = await boxOf(page, 'Left top panel');
    await next(page);
    expect(await visible(page)).toContain('Right top panel');
    const rightTop = await boxOf(page, 'Right top panel');
    // Left column unchanged by the right column arriving.
    expect(await boxOf(page, 'Left top panel')).toEqual(leftTop);
    await next(page);
    expect(await visible(page)).toContain('Right bottom panel');
    // Right top does not move as its sibling row arrives below.
    expect(await boxOf(page, 'Right top panel')).toEqual(rightTop);
    await next(page);
    expect(await visible(page)).toHaveLength(6);
    expect(page.url()).toContain('#/1/5');
  });

  test('390px: stacked, same unit step sequence', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loadDeck(page);
    await next(page);
    await expect(page.locator('walkdown-deck .wd-layout-region--stacked')).toBeVisible();
    expect(await visible(page)).toEqual(['Full width above', 'Left top panel', 'Left bottom panel']);
    const leftTop = await boxOf(page, 'Left top panel');
    const leftBottom = await boxOf(page, 'Left bottom panel');
    expect(leftBottom.y).toBeGreaterThan(leftTop.y + leftTop.height);
    await next(page);
    expect(await visible(page)).toContain('Right top panel');
  });

  test('RTL: first-authored column rightmost and reveals first (D13)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadDeck(page, 'rtl');
    await next(page);
    expect(await visible(page)).toEqual(['Full width above', 'Left top panel', 'Left bottom panel']);
    const first = await boxOf(page, 'Left top panel');
    await next(page);
    const second = await boxOf(page, 'Right top panel');
    expect(first.x).toBeGreaterThan(second.x);
    expect(first.width / second.width).toBeCloseTo(2, 1);
  });
});
