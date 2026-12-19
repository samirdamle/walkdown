import { expect, type Page } from '@playwright/test';

// Shared locators and waits for the interaction suite. Every
// selector pierces the deck's open shadow root — Playwright does
// that for plain CSS selectors, so no shadow-piercing syntax is
// needed. The demo deck is examples/walkdown-itself.md: 31
// screens, 104 steps, pill "1 / 31" on load.

export const deck = (page: Page) => page.locator('walkdown-deck');
export const pill = (page: Page) => deck(page).locator('.wd-progress-text');
export const title = (page: Page) => deck(page).locator('.wd-title');
export const screen = (page: Page) => deck(page).locator('.wd-screen');
export const menu = (page: Page) => deck(page).locator('.wd-nav-menu');
export const menuItems = (page: Page) => deck(page).locator('.wd-nav-menu-item');
export const grid = (page: Page) => deck(page).locator('.wd-overview');
export const tiles = (page: Page) => deck(page).locator('.wd-overview-tile');
export const help = (page: Page) => deck(page).locator('.wd-help');
export const markdown = (page: Page) => deck(page).locator('.wd-markdown');
export const markdownEditor = (page: Page) => deck(page).locator('.wd-markdown-editor');
export const markdownView = (page: Page) => deck(page).locator('.wd-markdown-view');
export const markdownModeBtn = (page: Page) => deck(page).locator('.wd-markdown-mode');
export const markdownCodeBtn = (page: Page) => deck(page).locator('.wd-markdown-code');
export const markdownSchemeBtn = (page: Page) => deck(page).locator('.wd-markdown-scheme');
export const markdownExit = (page: Page) => deck(page).locator('.wd-markdown-exit');

/** Load the demo and wait for the deck to render (pill "1 / 31"). */
export async function gotoDeck(page: Page): Promise<void> {
  await page.goto('./');
  await expect(pill(page)).toHaveText('1 / 31');
  await expect(title(page)).toHaveText('Walkdown');
}

/**
 * The class of the element focused inside the shadow root
 * (document.activeElement stops at the host). Empty string when
 * focus is not inside the deck.
 */
export async function shadowActiveClass(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.querySelector('walkdown-deck');
    const active = el?.shadowRoot?.activeElement as HTMLElement | null;
    return active?.className ?? '';
  });
}

/**
 * The rendered gap between the two sentences of the current
 * panel's hard break (issue #341), in real Chromium layout:
 * the vertical distance between the bottom of the first
 * sentence's last line box and the top of the second
 * sentence's first line box, plus the panel's computed
 * line-height for scale. One `<br>` would leave no gap; the
 * `<br><br>` blank line leaves exactly one line-height. The
 * last/first rects are used so a sentence that wraps to
 * several lines still measures the gap between the lines
 * either side of the break.
 */
export async function hardBreakGap(page: Page): Promise<{ gap: number; lineHeight: number }> {
  return page.evaluate(() => {
    const el = document.querySelector('walkdown-deck');
    const panel = el?.shadowRoot?.querySelector('.wd-panel--current') as HTMLElement | null;
    if (!panel) throw new Error('no current panel');
    const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    let node: Node | null;
    while ((node = walker.nextNode())) {
      if (node.textContent?.trim()) texts.push(node as Text);
    }
    if (texts.length < 2) throw new Error(`expected two sentences, got ${texts.length}`);
    const range = document.createRange();
    const rects = (text: Text): DOMRect[] => {
      range.selectNodeContents(text);
      return [...range.getClientRects()];
    };
    const first = rects(texts[0]!);
    const second = rects(texts[1]!);
    const lineHeight = parseFloat(getComputedStyle(panel).lineHeight);
    return { gap: second[0]!.top - first[first.length - 1]!.bottom, lineHeight };
  });
}

export interface MenuItemMetric {
  text: string;
  tag: string;
  top: number;
  height: number;
  /** Label's distance from the item's top / bottom edge. */
  textTopGap: number;
  textBottomGap: number;
}

export interface MenuMetrics {
  items: MenuItemMetric[];
  /** Index in the menu's children of each item, and of the divider (-1 when absent). */
  childOrder: string[];
  divider: { top: number; height: number } | null;
}

/**
 * Measured pill-menu geometry in real layout (issue #368):
 * every item's height and where its label sits inside it, plus
 * the divider's place among the menu's children. The menu must
 * already be open.
 */
export async function menuMetrics(page: Page): Promise<MenuMetrics> {
  return page.evaluate(() => {
    const root = document.querySelector('walkdown-deck')?.shadowRoot;
    const menuEl = root?.querySelector('.wd-nav-menu') as HTMLElement | null;
    if (!menuEl) throw new Error('no nav menu');
    const range = document.createRange();
    const items = [...menuEl.querySelectorAll('.wd-nav-menu-item')].map((el) => {
      const r = el.getBoundingClientRect();
      range.selectNodeContents(el);
      const tr = range.getBoundingClientRect();
      return {
        text: el.textContent ?? '',
        tag: el.tagName,
        top: r.top,
        height: r.height,
        textTopGap: tr.top - r.top,
        textBottomGap: r.bottom - tr.bottom,
      };
    });
    const dividerEl = menuEl.querySelector('.wd-nav-menu-divider') as HTMLElement | null;
    const dr = dividerEl?.getBoundingClientRect();
    return {
      items,
      childOrder: [...menuEl.children].map((el) =>
        el.classList.contains('wd-nav-menu-divider') ? 'divider' : (el.textContent ?? ''),
      ),
      divider: dr ? { top: dr.top, height: dr.height } : null,
    };
  });
}

/**
 * The issue #368 contract, measured: every item the same
 * height, its label centred (equal space above and below),
 * consecutive items flush (uniform zero gap) except across
 * the divider, and the divider sitting between All screens
 * and First screen. Returns the metrics for reporting.
 */
export async function expectUniformMenu(page: Page): Promise<MenuMetrics> {
  const m = await menuMetrics(page);
  expect(m.items.length).toBeGreaterThan(3);
  expect(m.items[0]?.tag).toBe('BUTTON');
  expect(m.items[2]?.tag).toBe('A');
  const height = m.items[0]!.height;
  for (const item of m.items) {
    expect(Math.abs(item.height - height), `${item.text} height`).toBeLessThanOrEqual(0.5);
    expect(
      Math.abs(item.textTopGap - item.textBottomGap),
      `${item.text} label centred`,
    ).toBeLessThanOrEqual(1.5);
  }
  // Gaps between consecutive items: flush everywhere except
  // All screens -> First screen, where the divider sits.
  for (let i = 1; i < m.items.length; i++) {
    const gap = m.items[i]!.top - (m.items[i - 1]!.top + m.items[i - 1]!.height);
    if (i === 2) {
      expect(gap, 'divider gap').toBeGreaterThan(1);
    } else {
      expect(Math.abs(gap), `gap before ${m.items[i]!.text}`).toBeLessThanOrEqual(0.5);
    }
  }
  expect(m.childOrder[0]).toBe('View markdown (M)');
  expect(m.childOrder[1]).toBe('All screens (O)');
  expect(m.childOrder[2]).toBe('divider');
  expect(m.childOrder[3]).toBe('First screen (Home)');
  expect(m.divider).not.toBeNull();
  expect(m.divider!.height).toBe(1);
  expect(m.divider!.top).toBeGreaterThan(m.items[1]!.top + m.items[1]!.height);
  expect(m.divider!.top).toBeLessThan(m.items[2]!.top);
  return m;
}

/**
 * Click the left half of the screen region: a tap there is
 * "previous", which clamps at the first step, so it focuses the
 * deck for keyboard input without navigating anywhere. (The
 * title is centred, so clicking it would land on the
 * left/right boundary and could advance.)
 */
export async function focusDeck(page: Page): Promise<void> {
  await screen(page).click({ position: { x: 100, y: 200 } });
  await expect(pill(page)).toHaveText('1 / 31');
}
