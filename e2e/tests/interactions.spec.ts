// Interaction tests — the paths jsdom cannot see (issue #277).
// These run in a real Chromium against the locally built demo:
// real pointerdown → mousedown → focus-move → focusout → click,
// real focus moves, real Tab order. The pill-menu bug (issue
// #278) is the reason this file exists: the menu-click wiring
// was pinned in jsdom while the real click path was never
// exercised in a browser before PR #274 merged. The #278
// mechanism (iOS WebKit fires focusout with a null
// relatedTarget on tap) is NOT testable in Chromium — the
// Chromium tap path is pinned here, and the null-relatedTarget
// regression test belongs to the #278 fix PR, not this suite.
import { expect, test } from '@playwright/test';
import {
  focusDeck,
  gotoDeck,
  grid,
  help,
  menu,
  menuItems,
  pill,
  screen,
  shadowActiveClass,
  tiles,
  title,
} from './helpers';

test.describe('pill menu (desktop, mouse)', () => {
  test('clicking a Section item navigates and closes the menu', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).click();
    await expect(menu(page)).toBeVisible();
    await expect(menuItems(page).filter({ hasText: 'Themes' })).toHaveCount(1);

    await menuItems(page).filter({ hasText: 'Themes' }).click();

    await expect(menu(page)).toBeHidden();
    await expect(pill(page)).toHaveText('74 / 85');
    await expect(title(page)).toHaveText('Three palettes, settled');
    await expect(pill(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(page).toHaveURL(/#\/23\/1$/);
  });

  test('clicking a Section item navigates when the menu was opened from the keyboard', async ({
    page,
  }) => {
    await gotoDeck(page);
    // Focus the pill, open with Enter: focus starts on the pill,
    // not on a menu item, so the mouse click that follows moves
    // focus from the trigger to the item — the focusout race in
    // miniature. The click must still navigate.
    await pill(page).focus();
    await page.keyboard.press('Enter');
    await expect(menu(page)).toBeVisible();
    expect(await shadowActiveClass(page)).toMatch(/wd-nav-menu-item/);

    await menuItems(page).filter({ hasText: 'Walking' }).click();

    await expect(menu(page)).toBeHidden();
    await expect(title(page)).toHaveText('Next and Previous');
    // "Walking" starts at screen 7, whose first step is step 27
    // of 85 (the earlier screens hold 26 steps between them).
    await expect(pill(page)).toHaveText('27 / 85');
  });

  test('First screen and Last screen go to the deck ends', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).click();
    await menuItems(page).filter({ hasText: 'Last screen' }).click();
    await expect(pill(page)).toHaveText('85 / 85');
    await expect(title(page)).toHaveText('Terracotta');

    await pill(page).click();
    await menuItems(page).filter({ hasText: 'First screen' }).click();
    await expect(pill(page)).toHaveText('1 / 85');
    await expect(title(page)).toHaveText('Walkdown');
  });
});

test.describe('overview grid (desktop, mouse)', () => {
  test('clicking a tile navigates and closes the grid', async ({ page }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('o');
    await expect(grid(page)).toBeVisible();
    await expect(tiles(page).filter({ hasText: 'Three palettes, settled' })).toHaveCount(1);

    await tiles(page).filter({ hasText: 'Three palettes, settled' }).click();

    await expect(grid(page)).toBeHidden();
    await expect(pill(page)).toHaveText('74 / 85');
    await expect(title(page)).toHaveText('Three palettes, settled');
  });
});

test.describe('help overlay (desktop)', () => {
  test('opens with ? and closes on click, without navigating', async ({ page }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('?');
    await expect(help(page)).toBeVisible();

    await help(page).locator('.wd-help-title').click();

    await expect(help(page)).toBeHidden();
    await expect(pill(page)).toHaveText('1 / 85');
    await expect(title(page)).toHaveText('Walkdown');
  });
});

test.describe('focusout races (desktop)', () => {
  test('Tab out of an open menu closes it and returns focus to the pill', async ({
    page,
  }) => {
    await gotoDeck(page);
    await pill(page).click();
    await expect(menu(page)).toBeVisible();
    expect(await shadowActiveClass(page)).toMatch(/wd-nav-menu-item/);

    // Tab through the remaining items and past the last one:
    // focus leaving the menu (for the controls) closes it, and
    // the close yanks focus back to the pill. The loop breaks
    // as soon as the menu hides, so the exact item count the
    // deck ships does not matter.
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press('Tab');
      if (await menu(page).isHidden()) break;
    }

    await expect(menu(page)).toBeHidden();
    expect(await shadowActiveClass(page)).toMatch(/wd-progress-text/);
    await expect(pill(page)).toHaveText('1 / 85');
  });

  test('clicking outside the menu (on the screen) closes it without navigating', async ({
    page,
  }) => {
    await gotoDeck(page);
    await pill(page).click();
    await expect(menu(page)).toBeVisible();

    // Left half of the screen: "previous", which clamps at the
    // first step — the click must close the menu and nothing
    // else must happen.
    await screen(page).click({ position: { x: 100, y: 200 } });

    await expect(menu(page)).toBeHidden();
    expect(await shadowActiveClass(page)).toMatch(/wd-progress-text/);
    await expect(pill(page)).toHaveText('1 / 85');
    await expect(title(page)).toHaveText('Walkdown');
  });
});
