// Touch tests — the path the pill-menu bug (issue #278) broke on
// real iOS. These run in Chromium with iPhone 14 emulation
// (390px, touch, mobile): taps navigate here, because Chromium
// delivers the tapped button as the focusout destination. The
// iOS WebKit behaviour — focusout with a null relatedTarget on
// tap — cannot be produced in Chromium at all, so this file pins
// the behaviour, not the mechanism: if the tap path ever regresses
// in Chromium, this fails. Since the restart (issue #287) the
// menu items are real anchors with no handlers, so there is no
// focusout close left to swallow a tap — the iOS-ordering
// scenario is pinned in interactions.spec.ts instead.
import { expect, test } from '@playwright/test';
import { gotoDeck, grid, menu, menuItems, pill, tiles, title } from './helpers';

test.describe('pill menu (mobile, touch, 390px)', () => {
  test('tapping a Section item navigates and closes the menu', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).tap();
    await expect(menu(page)).toBeVisible();

    // The menu must fit the viewport: a menu wider than the
    // phone is the other way a tap can land on the wrong item.
    const box = await menu(page).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeLessThanOrEqual(390);

    await menuItems(page).filter({ hasText: 'Themes' }).tap();

    await expect(menu(page)).toBeHidden();
    await expect(pill(page)).toHaveText('23 / 26');
    await expect(title(page)).toHaveText('Three palettes, settled');
    await expect(page).toHaveURL(/#\/23\/1$/);
  });

  test('tapping First screen and Last screen go to the deck ends', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).tap();
    await menuItems(page).filter({ hasText: 'Last screen' }).tap();
    await expect(pill(page)).toHaveText('26 / 26');
    await expect(title(page)).toHaveText('Terracotta');

    await pill(page).tap();
    await menuItems(page).filter({ hasText: 'First screen' }).tap();
    await expect(pill(page)).toHaveText('1 / 26');
    await expect(title(page)).toHaveText('Walkdown');
  });

  test('tapping All screens (O) opens the overview grid; tapping a tile navigates (issue #328)', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).tap();
    await expect(menu(page)).toBeVisible();
    await menuItems(page).filter({ hasText: 'All screens (O)' }).tap();

    await expect(menu(page)).toBeHidden();
    await expect(grid(page)).toBeVisible();
    await expect(tiles(page)).toHaveCount(26);
    // Opening the grid does not move the walk.
    await expect(pill(page)).toHaveText('1 / 26');

    await tiles(page).nth(22).tap();

    await expect(grid(page)).toBeHidden();
    await expect(pill(page)).toHaveText('23 / 26');
    await expect(title(page)).toHaveText('Three palettes, settled');
    await expect(page).toHaveURL(/#\/23\/1$/);
  });
});
