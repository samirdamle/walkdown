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
  deck,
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
    await expect(pill(page)).toHaveText('23 / 26');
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
    // "Walking" starts at screen 8, whose first step is step 27
    // of 85 (the earlier screens hold 26 steps between them; the pill shows the screen count, so this reads 8 / 26).
    await expect(pill(page)).toHaveText('8 / 26');
  });

  test('First screen and Last screen go to the deck ends', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).click();
    await menuItems(page).filter({ hasText: 'Last screen' }).click();
    await expect(pill(page)).toHaveText('26 / 26');
    await expect(title(page)).toHaveText('Terracotta');

    await pill(page).click();
    await menuItems(page).filter({ hasText: 'First screen' }).click();
    await expect(pill(page)).toHaveText('1 / 26');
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
    await expect(pill(page)).toHaveText('23 / 26');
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
    await expect(pill(page)).toHaveText('1 / 26');
    await expect(title(page)).toHaveText('Walkdown');
  });
});

test.describe('simulated Safari (desktop)', () => {
  // Safari does not move focus to a <button> on mousedown/tap,
  // so the tap's focusout carries a null destination — and
  // #274's focusout close hides the menu before the click
  // fires, swallowing the navigation (issue #278, confirmed
  // Safari-only on desktop macOS and iPhone iOS; Chrome/Edge
  // work). Chromium moves focus to the button, so the Safari
  // event is delivered explicitly between mousedown and
  // mouseup; the real Safari condition is only the null
  // destination, not the delivery path.
  test('a null-destination focusout mid-click does not swallow a menu navigation (issue #278)', async ({
    page,
  }) => {
    await gotoDeck(page);
    await pill(page).click();
    await expect(menu(page)).toBeVisible();

    const item = menuItems(page).filter({ hasText: 'Themes' });
    const box = await item.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck');
      const active = el?.shadowRoot?.activeElement as HTMLElement | null;
      active?.dispatchEvent(
        new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: null }),
      );
    });
    // The tap is in progress and the click has not fired yet:
    // the menu must still be open.
    await expect(menu(page)).toBeVisible();
    await page.mouse.up();

    await expect(menu(page)).toBeHidden();
    await expect(pill(page)).toHaveText('23 / 26');
    await expect(title(page)).toHaveText('Three palettes, settled');
    await expect(page).toHaveURL(/#\/23\/1$/);
  });

  test('a null-destination focusout after pointerup (iOS order) does not swallow a menu navigation (issue #278)', async ({
    page,
  }) => {
    await gotoDeck(page);
    await pill(page).click();
    await expect(menu(page)).toBeVisible();

    const item = menuItems(page).filter({ hasText: 'Themes' });
    const box = await item.boundingBox();
    expect(box).not.toBeNull();
    // iOS WebKit dispatches the compatibility mousedown — and
    // the blur with it — AFTER pointerup, so the tap's null
    // focusout arrives when the pointer is already up. A
    // Playwright evaluate() runs in a later task, after the
    // macrotask disarm, and a real mouse.up() already fires
    // the click — so the focusout is injected from inside the
    // pointerup itself: a one-shot listener on the shadow root
    // dispatches it synchronously and records whether the menu
    // was still open at that instant.
    await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck');
      const root = el?.shadowRoot;
      if (!root) return;
      root.addEventListener(
        'pointerup',
        () => {
          const active = root.activeElement as HTMLElement | null;
          active?.dispatchEvent(
            new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: null }),
          );
          (window as unknown as { __iosMenuHiddenAfterFocusout?: boolean }).__iosMenuHiddenAfterFocusout =
            (root.querySelector('.wd-nav-menu') as HTMLElement | null)?.hidden ?? true;
        },
        { once: true },
      );
    });
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.up();

    // The focusout landed after pointerup, before the click:
    // the menu was still open at that instant, and the click
    // then navigated.
    const stillOpen = await page.evaluate(
      () =>
        (window as unknown as { __iosMenuHiddenAfterFocusout?: boolean })
          .__iosMenuHiddenAfterFocusout,
    );
    expect(stillOpen).toBe(false);
    await expect(menu(page)).toBeHidden();
    await expect(pill(page)).toHaveText('23 / 26');
    await expect(title(page)).toHaveText('Three palettes, settled');
    await expect(page).toHaveURL(/#\/23\/1$/);
  });

  test('a null-destination focusout mid-click does not swallow a grid-tile navigation (issue #278)', async ({
    page,
  }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('o');
    await expect(grid(page)).toBeVisible();

    const tile = tiles(page).filter({ hasText: 'Three palettes, settled' });
    const box = await tile.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck');
      const active = el?.shadowRoot?.activeElement as HTMLElement | null;
      active?.dispatchEvent(
        new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: null }),
      );
    });
    await expect(grid(page)).toBeVisible();
    await page.mouse.up();

    await expect(grid(page)).toBeHidden();
    await expect(pill(page)).toHaveText('23 / 26');
    await expect(title(page)).toHaveText('Three palettes, settled');
  });

  test('a null-destination focusout after pointerup (iOS order) does not swallow a grid-tile navigation (issue #278)', async ({
    page,
  }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('o');
    await expect(grid(page)).toBeVisible();

    const tile = tiles(page).filter({ hasText: 'Three palettes, settled' });
    const box = await tile.boundingBox();
    expect(box).not.toBeNull();
    // iOS order: the tap's null focusout arrives after
    // pointerup — injected from inside the pointerup itself
    // (same-task, before the click), as in the menu test
    // above; a later-task evaluate() would arrive after the
    // macrotask disarm.
    await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck');
      const root = el?.shadowRoot;
      if (!root) return;
      root.addEventListener(
        'pointerup',
        () => {
          const active = root.activeElement as HTMLElement | null;
          active?.dispatchEvent(
            new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: null }),
          );
          (window as unknown as { __iosGridHiddenAfterFocusout?: boolean }).__iosGridHiddenAfterFocusout =
            (root.querySelector('.wd-overview') as HTMLElement | null)?.hidden ?? true;
        },
        { once: true },
      );
    });
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.up();

    const stillOpen = await page.evaluate(
      () =>
        (window as unknown as { __iosGridHiddenAfterFocusout?: boolean })
          .__iosGridHiddenAfterFocusout,
    );
    expect(stillOpen).toBe(false);
    await expect(grid(page)).toBeHidden();
    await expect(pill(page)).toHaveText('23 / 26');
    await expect(title(page)).toHaveText('Three palettes, settled');
  });

  test('keyboard selection still navigates: arrows + Enter in the menu (issue #278)', async ({
    page,
  }) => {
    await gotoDeck(page);
    await pill(page).click();
    await expect(menu(page)).toBeVisible();
    expect(await shadowActiveClass(page)).toMatch(/wd-nav-menu-item/);

    // Current item is "Intro"; ArrowDown moves to "How it works".
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');

    await expect(menu(page)).toBeHidden();
    await expect(pill(page)).toHaveText('4 / 26');
    await expect(title(page)).toHaveText('Bullets become panels');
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
    await expect(pill(page)).toHaveText('1 / 26');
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
    await expect(pill(page)).toHaveText('1 / 26');
    await expect(title(page)).toHaveText('Walkdown');
  });
});

test.describe('keyboard shortcuts from any focus spot (issue #278 follow-up)', () => {
  test('ArrowRight navigates from pill focus, ArrowLeft returns', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).focus();
    const before = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as {
        state: { screenIndex: number; stepIndex: number };
      };
      return el.state;
    });

    await page.keyboard.press('ArrowRight');
    const afterRight = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as {
        state: { screenIndex: number; stepIndex: number };
      };
      return el.state;
    });
    expect(afterRight).not.toEqual(before);

    await page.keyboard.press('ArrowLeft');
    const afterLeft = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as {
        state: { screenIndex: number; stepIndex: number };
      };
      return el.state;
    });
    expect(afterLeft).toEqual(before);
    await expect(pill(page)).toHaveText('1 / 26');
  });

  test('/ opens the menu from pill focus', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).focus();
    await page.keyboard.press('/');
    await expect(menu(page)).toBeVisible();
    await expect(pill(page)).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(menu(page)).toBeHidden();
  });

  test('/ opens the menu from a panel-link focus', async ({ page }) => {
    // Screen 16 ("Links in the text") carries panel links;
    // step 2 reveals the first link panel.
    await page.goto('./#/16/2');
    await expect(pill(page)).toHaveText('16 / 26');
    const link = deck(page).locator('.wd-screen a').first();
    await expect(link).toBeVisible();
    await link.focus();
    await page.keyboard.press('/');
    await expect(menu(page)).toBeVisible();
    await expect(pill(page)).toHaveAttribute('aria-expanded', 'true');
  });

  test('/ opens the menu from a nav-button focus', async ({ page }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await deck(page).locator('.wd-next').focus();
    await page.keyboard.press('/');
    await expect(menu(page)).toBeVisible();
    await expect(pill(page)).toHaveAttribute('aria-expanded', 'true');
  });

  test('menu-open + focus on the pill + ArrowDown moves focus into the menu', async ({
    page,
  }) => {
    await gotoDeck(page);
    await pill(page).click();
    await expect(menu(page)).toBeVisible();
    expect(await shadowActiveClass(page)).toMatch(/wd-nav-menu-item/);
    // Focus back on the pill while the menu stays open: the
    // ArrowDown must move focus into the menu, not die as a
    // dead key.
    await pill(page).focus();
    expect(await shadowActiveClass(page)).toMatch(/wd-progress-text/);
    await page.keyboard.press('ArrowDown');
    expect(await shadowActiveClass(page)).toMatch(/wd-nav-menu-item/);
    await expect(menu(page)).toBeVisible();
  });
});
