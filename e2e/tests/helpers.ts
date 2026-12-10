import { expect, type Page } from '@playwright/test';

// Shared locators and waits for the interaction suite. Every
// selector pierces the deck's open shadow root — Playwright does
// that for plain CSS selectors, so no shadow-piercing syntax is
// needed. The demo deck is examples/walkdown-itself.md: 26
// screens, 85 steps, pill "1 / 26" on load.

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
export const markdownExit = (page: Page) => deck(page).locator('.wd-markdown-exit');

/** Load the demo and wait for the deck to render (pill "1 / 26"). */
export async function gotoDeck(page: Page): Promise<void> {
  await page.goto('./');
  await expect(pill(page)).toHaveText('1 / 26');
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
 * Click the left half of the screen region: a tap there is
 * "previous", which clamps at the first step, so it focuses the
 * deck for keyboard input without navigating anywhere. (The
 * title is centred, so clicking it would land on the
 * left/right boundary and could advance.)
 */
export async function focusDeck(page: Page): Promise<void> {
  await screen(page).click({ position: { x: 100, y: 200 } });
  await expect(pill(page)).toHaveText('1 / 26');
}
