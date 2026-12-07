// Interaction tests — the paths jsdom cannot see (issue #277).
// These run in a real Chromium against the locally built demo:
// real pointerdown → mousedown → focus-move → focusout → click,
// real focus moves, real Tab order. The pill-menu bug (issue
// #278) is the reason this file exists: the menu-click wiring
// was pinned in jsdom while the real click path was never
// exercised in a browser before PR #274 merged. The menu is
// now real anchors (issue #287): no item handler exists to
// swallow a tap, so the null-relatedTarget focusout the old
// design fought cannot close it — the iOS-ordering scenario
// below passes by construction, and the grid keeps the
// suppression the menu used to share.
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
  // so the tap's focusout carries a null destination. The
  // menu used to close on that focusout and swallow the click
  // (issue #278); since the restart (issue #287) the menu has
  // no focusout close at all, so the menu tests for this
  // scenario live in the anchors block below. The grid keeps
  // the old suppression, so its two tests stay here — and the
  // keyboard-selection test stays too (arrows + Enter in the
  // menu still navigate, now by following the anchor).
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

test.describe('nav menu anchors (issue #287)', () => {
  // The menu is real anchors now: no item carries any
  // handler, so the tap's focusout — null destination or
  // otherwise — has nothing to close the menu before the
  // click. The iOS-ordering scenario below is the exact
  // event order that killed both suppression fixes on real
  // iOS Safari; here it passes by construction.
  test('a null-destination focusout after pointerup (iOS order) does not close the menu before the click', async ({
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
    // Playwright evaluate() runs in a later task, and a real
    // mouse.up() already fires the click — so the focusout is
    // injected from inside the pointerup itself: a one-shot
    // listener on the shadow root dispatches it synchronously
    // and records whether the menu was still open at that
    // instant.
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
    // the menu was still open at that instant — nothing closed
    // it — and the click then navigated.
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

  test('tapping the current-screen item closes the menu without navigating', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).click();
    await expect(menu(page)).toBeVisible();

    // "Intro" is the current Section on load: its anchor is
    // the hash already in the URL, so the click closes the
    // menu and navigates nowhere.
    await menuItems(page).filter({ hasText: 'Intro' }).click();

    await expect(menu(page)).toBeHidden();
    await expect(pill(page)).toHaveText('1 / 26');
    await expect(title(page)).toHaveText('Walkdown');
  });

  test('Tab inside the menu closes it and focus moves on', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).click();
    await expect(menu(page)).toBeVisible();
    expect(await shadowActiveClass(page)).toMatch(/wd-nav-menu-item/);

    // One Tab — not fifteen: the keydown itself closes the
    // menu, and the default moves focus on from the item to
    // the next tab stop after the menu. On the first screen
    // Previous is disabled, so that stop is the pill.
    await page.keyboard.press('Tab');

    await expect(menu(page)).toBeHidden();
    expect(await shadowActiveClass(page)).toMatch(/wd-progress-text/);

    // Shift+Tab moves the other way: back to the screen
    // region, the stop before the menu.
    await pill(page).click();
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press('Shift+Tab');
    await expect(menu(page)).toBeHidden();
    expect(await shadowActiveClass(page)).toMatch(/wd-screen/);
  });

  test('Escape closes the menu and returns focus to the pill', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).click();
    await expect(menu(page)).toBeVisible();
    expect(await shadowActiveClass(page)).toMatch(/wd-nav-menu-item/);

    await page.keyboard.press('Escape');

    await expect(menu(page)).toBeHidden();
    expect(await shadowActiveClass(page)).toMatch(/wd-progress-text/);
  });
});

test.describe('focusout races (desktop)', () => {
  // The old Tab test lived here: Tab out of an open menu used
  // to close it via the shadow root's focusout (issue #268)
  // and return focus to the pill. Since the restart (issue
  // #287) Tab closes the menu on the keydown instead, and
  // focus moves on naturally — that behaviour is pinned in
  // the anchors block above.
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
