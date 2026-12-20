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
import { expect, test, type Page } from '@playwright/test';
import { deck, expectUniformMenu, gotoDeck, grid, hardBreakGap, markdown, markdownCodeBtn, markdownEditor, markdownExit, markdownModeBtn, markdownSchemeBtn, markdownView, menu, menuItems, pill, screen, tiles, title } from './helpers';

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
    await expect(pill(page)).toHaveText('24 / 31');
    await expect(title(page)).toHaveText('Three palettes, settled');
    await expect(page).toHaveURL(/#\/24\/1$/);
  });

  test('tapping First screen and Last screen go to the deck ends', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).tap();
    await menuItems(page).filter({ hasText: 'Last screen' }).tap();
    await expect(pill(page)).toHaveText('31 / 31');
    await expect(title(page)).toHaveText('Markdown, embedded');

    await pill(page).tap();
    await menuItems(page).filter({ hasText: 'First screen' }).tap();
    await expect(pill(page)).toHaveText('1 / 31');
    await expect(title(page)).toHaveText('Walkdown');
  });

  test('menu order at 390px: View markdown (M) first, All screens (O) second; tapping the first enters Markdown mode (issue #359)', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).tap();
    await expect(menu(page)).toBeVisible();
    const labels = await menuItems(page).allTextContents();
    expect(labels[0]).toBe('View markdown (M)');
    expect(labels[1]).toBe('All screens (O)');
    expect(labels.at(-1)).toBe('Last screen (End)');
    const firstBox = await menuItems(page).nth(0).boundingBox();
    const secondBox = await menuItems(page).nth(1).boundingBox();
    expect(firstBox).not.toBeNull();
    expect(secondBox).not.toBeNull();
    expect(firstBox!.y).toBeLessThan(secondBox!.y);
    await menuItems(page).nth(0).tap();
    await expect(menu(page)).toBeHidden();
    await expect(markdown(page)).toBeVisible();
    await markdownExit(page).tap();
    await expect(markdown(page)).toBeHidden();
  });

  test('menu items are uniform at 390px: same height, centred labels, divider after All screens (issue #368)', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).tap();
    await expect(menu(page)).toBeVisible();
    const m = await expectUniformMenu(page);
    // The 48px touch floor holds at phone width.
    expect(m.items[0]!.height).toBeGreaterThanOrEqual(48);
  });

  test('tapping All screens (O) opens the overview grid; tapping a tile navigates (issue #328)', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).tap();
    await expect(menu(page)).toBeVisible();
    await menuItems(page).filter({ hasText: 'All screens (O)' }).tap();

    await expect(menu(page)).toBeHidden();
    await expect(grid(page)).toBeVisible();
    await expect(tiles(page)).toHaveCount(31);
    // Opening the grid does not move the walk.
    await expect(pill(page)).toHaveText('1 / 31');

    await tiles(page).nth(23).tap();

    await expect(grid(page)).toBeHidden();
    await expect(pill(page)).toHaveText('24 / 31');
    await expect(title(page)).toHaveText('Three palettes, settled');
    await expect(page).toHaveURL(/#\/24\/1$/);
  });
});

test.describe('Markdown mode (mobile, touch, issue #329)', () => {
  test('tapping View markdown (M) opens the editor; editing and tapping Walkdown returns to the edited deck at the same place', async ({ page }) => {
    await gotoDeck(page);
    // Start mid-deck, so "same place" is provable.
    await pill(page).tap();
    await menuItems(page).filter({ hasText: 'Themes' }).tap();
    await expect(pill(page)).toHaveText('24 / 31');
    await expect(title(page)).toHaveText('Three palettes, settled');

    await pill(page).tap();
    await expect(menu(page)).toBeVisible();
    await menuItems(page).filter({ hasText: 'View markdown (M)' }).tap();

    await expect(menu(page)).toBeHidden();
    await expect(markdown(page)).toBeVisible();
    await expect(markdownExit(page)).toBeVisible();
    await expect(markdownExit(page)).toHaveText('Walkdown (M)');
    // The mode opens in View (a read-only rendered preview);
    // editing needs the Edit toggle first (issue #344).
    await expect(markdownView(page)).toBeVisible();
    await expect(markdownView(page)).toContainText('Three palettes, settled');
    // At 390px the standard padding is the 16px end of the fluid clamp.
    const padding = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as { shadowRoot: ShadowRoot };
      const surface = el.shadowRoot.querySelector('.wd-markdown') as HTMLElement;
      return window.getComputedStyle(surface).paddingLeft;
    });
    expect(padding).toBe('16px');
    await markdownModeBtn(page).tap();
    await expect(markdownModeBtn(page)).toHaveText('Edit');
    const source = await markdownEditor(page).inputValue();
    expect(source).toContain('Three palettes, settled');

    await markdownEditor(page).fill(source.replace('Three palettes, settled', 'Three palettes, edited'));
    await markdownExit(page).tap();

    await expect(markdown(page)).toBeHidden();
    await expect(pill(page)).toHaveText('24 / 31');
    await expect(title(page)).toHaveText('Three palettes, edited');
    await expect(page).toHaveURL(/#\/24\/1$/);
  });

  test('the bar fits one row at 320/360/390px; the Code button shows its short label with the full accessible name (issue #347)', async ({
    page,
  }) => {
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await gotoDeck(page);
      await pill(page).tap();
      await expect(menu(page)).toBeVisible();
      await menuItems(page).filter({ hasText: 'View markdown (M)' }).tap();

      await expect(markdown(page)).toBeVisible();
      // The Code button is hidden in View, so check the bar
      // in Edit, where all four buttons show.
      await markdownModeBtn(page).tap();
      await expect(markdownModeBtn(page)).toHaveText('Edit');
      // Below 480px the Code button shows "Code Off"; the
      // accessible name keeps the full label.
      await expect(markdownCodeBtn(page)).toHaveText('Code Off');
      await expect(markdownCodeBtn(page)).toHaveAttribute('aria-label', 'Walkdown Code Off');
      const bar = await page.evaluate(() => {
        const el = document.querySelector('walkdown-deck');
        const bar = el?.shadowRoot?.querySelector('.wd-markdown-bar') as HTMLElement;
        return { scrollWidth: bar.scrollWidth, clientWidth: bar.clientWidth };
      });
      expect(bar.scrollWidth).toBe(bar.clientWidth);
      // Every button is fully on screen and a 40px tap target.
      for (const btn of [markdownModeBtn(page), markdownCodeBtn(page), markdownSchemeBtn(page), markdownExit(page)]) {
        await expect(btn).toBeVisible();
        const box = await btn.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.height).toBeGreaterThanOrEqual(40);
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      }
      await expect(markdownExit(page)).toHaveText('Walkdown (M)');
      await markdownExit(page).tap();
      await expect(markdown(page)).toBeHidden();
    }
  });

  test('folded Edit has one leading blank line, not four, at 390px (issue #348)', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).tap();
    await expect(menu(page)).toBeVisible();
    await menuItems(page).filter({ hasText: 'View markdown (M)' }).tap();
    await expect(markdown(page)).toBeVisible();
    await expect(markdownView(page)).toBeVisible();
    // Switch to Edit: the textarea holds the folded
    // projection with Code Off. Same rule as desktop:
    // the blank lines between two folds are not rows,
    // so only the one blank line next to content
    // survives at the head of the textarea.
    await markdownModeBtn(page).tap();
    await expect(markdownModeBtn(page)).toHaveText('Edit');
    await expect(markdownEditor(page)).toBeVisible();
    const folded = await markdownEditor(page).inputValue();
    const lines = folded.split('\n');
    expect(lines[0]).toBe('');
    expect(lines[1]).toBe('# Walkdown');
    expect(folded).not.toContain('title: Walkdown');
  });
});

test.describe('tables (mobile, touch, 390px, issue #338)', () => {
  const table = (page: Page) => deck(page).locator('.wd-table');
  const tableEl = (page: Page) => deck(page).locator('.wd-table table');

  test('the demo shortcuts screen renders a semantic table with a caption', async ({ page }) => {
    await page.goto('./#/10/1');
    await expect(pill(page)).toHaveText('10 / 31');
    await expect(title(page)).toHaveText('Shortcuts at a glance');
    // Two tables since issue #358: the original shortcuts
    // table, then the wide sample revealed at step 2.
    await expect(table(page)).toHaveCount(2);
    await expect(tableEl(page).first().locator('caption')).toHaveText('Shortcuts at a glance');
    await expect(tableEl(page).first().locator('thead th')).toHaveCount(3);
    for (const th of await tableEl(page).first().locator('thead th').all()) {
      await expect(th).toHaveAttribute('scope', 'col');
    }
    await expect(tableEl(page).first().locator('tbody tr')).toHaveCount(4);
    // The demo table fits a 390px panel: no horizontal scroll
    // is needed, and the wrapper still declares the scroll
    // behaviour a wider table would use.
    const overflow = await table(page).first().evaluate((el) => getComputedStyle(el).overflowX);
    expect(overflow).toBe('auto');
    const widths = await table(page).first().evaluate((el) => ({ client: el.clientWidth, scroll: el.scrollWidth }));
    expect(widths.scroll).toBe(widths.client);
    // Issue #355: the hero table panel spans the content width
    // exactly — before the fix the auto margins sized it to the
    // table's fit-content (405px in a 351px column at 390px),
    // overflowing the screen edge.
    const panelWidths = await deck(page).evaluate((el) => {
      const root = el.shadowRoot!;
      return {
        panels: (root.querySelector('.wd-panels') as HTMLElement).getBoundingClientRect().width,
        panel: (root.querySelector('.wd-panel') as HTMLElement).getBoundingClientRect().width,
      };
    });
    expect(Math.abs(panelWidths.panel - panelWidths.panels)).toBeLessThan(2);
  });

  test('a tap on the table does not navigate; a tap beside it does', async ({ page }) => {
    await page.goto('./#/10/1');
    await expect(pill(page)).toHaveText('10 / 31');
    const box = await table(page).first().boundingBox();
    expect(box).not.toBeNull();
    await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await expect(pill(page)).toHaveText('10 / 31');
    await expect(page).toHaveURL(/#\/10\/1$/);
    // Tap the screen above the table (the title area): that is
    // a plain tap, and it advances one step — to the wide
    // table sample (issue #358), still screen 10.
    const screenBox = await screen(page).boundingBox();
    expect(screenBox).not.toBeNull();
    await page.touchscreen.tap(screenBox!.x + screenBox!.width * 0.8, screenBox!.y + 30);
    await expect(page).toHaveURL(/#\/10\/2$/);
    await expect(pill(page)).toHaveText('10 / 31');
  });

  test('the wide table sample is ~2x the panel and drag-scrolls sideways (issue #358)', async ({ page }) => {
    await page.goto('./#/10/2');
    await expect(pill(page)).toHaveText('10 / 31');
    const wide = table(page).nth(1);
    await expect(wide).toBeVisible();
    await expect(tableEl(page).nth(1).locator('thead th')).toHaveCount(7);
    // Roughly twice as wide as its panel at 390px: it genuinely
    // cannot fit, so it scrolls — while the first table fits.
    const widths = await wide.evaluate((el) => ({ client: el.clientWidth, scroll: el.scrollWidth }));
    expect(widths.scroll).toBeGreaterThan(widths.client * 1.8);
    expect(widths.scroll).toBeLessThan(widths.client * 2.6);
    const first = await table(page).first().evaluate((el) => ({ client: el.clientWidth, scroll: el.scrollWidth }));
    expect(first.scroll).toBe(first.client);
    // A horizontal drag scrolls the table, not the deck.
    await wide.scrollIntoViewIfNeeded();
    const box = await wide.boundingBox();
    expect(box).not.toBeNull();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + Math.min(60, box!.height / 2);
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 120, cy, { steps: 12 });
    await page.mouse.up();
    expect(await wide.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await expect(page).toHaveURL(/#\/10\/2$/);
    await expect(pill(page)).toHaveText('10 / 31');
    // A tap on the wide table does not navigate either.
    await page.touchscreen.tap(cx, cy);
    await expect(page).toHaveURL(/#\/10\/2$/);
  });

  test('a wide table scrolls horizontally under a drag and does not advance', async ({ page }) => {
    await gotoDeck(page);
    // Genuinely un-fittable (issue #355): six columns of long
    // unbreakable words — the minimum content cannot fit a
    // 390px panel even at the type floor, so the table keeps
    // the fitted size and scrolls. (The old three-column
    // fixture now fits by wrapping plus shrink-to-fit, which
    // is the new rule working, not a scroll case.)
    const wide =
      '# Wide\n\n| ' +
      'Supercalifragilistic | '.repeat(6) +
      '\n| --- | --- | --- | --- | --- | --- |\n| ' +
      'Supercalifragilistic | '.repeat(6) +
      '\n';
    await page.evaluate((md) => {
      (document.querySelector('walkdown-deck') as { markdown: string }).markdown = md;
    }, wide);
    await expect(pill(page)).toHaveText('1 / 1');
    await expect(table(page)).toHaveCount(1);
    const widths = await table(page).evaluate((el) => ({ client: el.clientWidth, scroll: el.scrollWidth }));
    expect(widths.scroll).toBeGreaterThan(widths.client);
    const box = await table(page).boundingBox();
    expect(box).not.toBeNull();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 100, cy, { steps: 10 });
    await page.mouse.up();
    const scrolled = await table(page).evaluate((el) => el.scrollLeft);
    expect(scrolled).toBeGreaterThan(0);
    await expect(pill(page)).toHaveText('1 / 1');
  });

  test('a tall table makes the screen scroll vertically, not the panel', async ({ page }) => {
    await gotoDeck(page);
    const rows = Array.from({ length: 40 }, (_, i) => `| Row ${i + 1} | Some content here | Always |`).join('\n');
    const tall = '# Tall\n\n| Key | Action | When |\n| --- | --- | --- |\n' + rows + '\n';
    await page.evaluate((md) => {
      (document.querySelector('walkdown-deck') as { markdown: string }).markdown = md;
    }, tall);
    await expect(pill(page)).toHaveText('1 / 1');
    const heights = await screen(page).evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
    expect(heights.scroll).toBeGreaterThan(heights.client);
    // No internal vertical scroll on the table wrapper: the
    // wrapper's height is its content height.
    const wrapperHeights = await table(page).evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
    expect(wrapperHeights.scroll).toBe(wrapperHeights.client);
    // The wheel has to land on the screen to scroll it: move
    // the mouse to the screen centre first (a wheel at 0,0
    // hits the chrome, not the scroll container).
    const screenBox = await screen(page).boundingBox();
    expect(screenBox).not.toBeNull();
    await page.mouse.move(screenBox!.x + screenBox!.width / 2, screenBox!.y + screenBox!.height / 2);
    await page.mouse.wheel(0, 400);
    // The wheel scroll is compositor-async: poll until the
    // scroll lands instead of reading the pre-scroll value.
    await expect.poll(() => screen(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(pill(page)).toHaveText('1 / 1');
  });
});

test.describe('hard-break blank line (issue #341)', () => {
  test('a hard break leaves one blank line between sentences at 390px', async ({ page }) => {
    // Same panel as the desktop test, on Samir's iPhone width:
    // the blank line survives the narrow fit, and the first
    // sentence may wrap — the helper measures across the
    // lines either side of the break.
    await page.goto('./#/2/3');
    await expect(pill(page)).toHaveText('2 / 31');
    await expect(deck(page).locator('.wd-panel--current')).toContainText(
      'A deck is a plain Markdown file.',
    );
    const { gap, lineHeight } = await hardBreakGap(page);
    expect(gap).toBeGreaterThan(lineHeight * 0.8);
    expect(gap).toBeLessThan(lineHeight * 1.3);
  });
});

test.describe('direct image (issue #361)', () => {
  test('screen-level image is full width, uncropped, no padding at 390px', async ({ page }) => {
    const IMG =
      'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22800%22%20height=%22400%22%3E%3Crect%20width=%22800%22%20height=%22400%22%20fill=%22%23336699%22/%3E%3C/svg%3E';
    await gotoDeck(page);
    await page.evaluate((md) => {
      (document.querySelector('walkdown-deck') as { markdown: string }).markdown = md;
    }, `# T\n\n![Alt](${IMG} "Cap")\n`);
    await expect(pill(page)).toHaveText('1 / 1');
    const m = await deck(page).evaluate((el) => {
      const root = el.shadowRoot!;
      const direct = root.querySelector('.wd-panel--direct') as HTMLElement;
      const panels = root.querySelector('.wd-panels') as HTMLElement;
      const img = direct.querySelector('img') as HTMLImageElement;
      return {
        directWidth: direct.getBoundingClientRect().width,
        panelsWidth: panels.getBoundingClientRect().width,
        padding: getComputedStyle(direct).padding,
        objectFit: getComputedStyle(img).objectFit,
        imgRatio: img.getBoundingClientRect().width / img.getBoundingClientRect().height,
      };
    });
    expect(Math.abs(m.directWidth - m.panelsWidth)).toBeLessThan(2);
    expect(m.padding).toBe('0px');
    expect(m.objectFit).toBe('contain');
    expect(m.imgRatio).toBeCloseTo(2, 1);
  });
});

test.describe('image zoom (issue #360)', () => {
  const IMG =
    'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22800%22%20height=%22400%22%3E%3Crect%20width=%22800%22%20height=%22400%22%20fill=%22%23336699%22/%3E%3C/svg%3E';

  test('double-tap opens, pinch zooms, double-tap returns to fit at 390px', async ({ page }) => {
    await gotoDeck(page);
    await page.evaluate((md) => {
      (document.querySelector('walkdown-deck') as { markdown: string }).markdown = md;
    }, `# T\n\n![Alt](${IMG})\n\n***\n\n# Two\n\n* Next\n`);
    await expect(pill(page)).toHaveText('1 / 2');
    const img = deck(page).locator('.wd-panel img');
    await img.tap();
    await img.tap();
    const zoom = deck(page).locator('.wd-zoom');
    await expect(zoom).toBeVisible();
    await expect(pill(page)).toHaveText('1 / 2');
    const scaleOf = () =>
      deck(page).locator('.wd-zoom-img').evaluate((el) => {
        const m = /scale\(([\d.]+)\)/.exec((el as HTMLElement).style.transform);
        return m ? Number(m[1]) : 0;
      });
    expect(await scaleOf()).toBeCloseTo(1, 2);
    // Pinch: two synthetic pointers moving apart around the centre.
    await zoom.evaluate((el) => {
      const fire = (type: string, id: number, x: number, y: number) =>
        el.dispatchEvent(
          new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true, composed: true, pointerType: 'touch' }),
        );
      fire('pointerdown', 1, 145, 330);
      fire('pointerdown', 2, 245, 330);
      fire('pointermove', 1, 95, 330);
      fire('pointermove', 2, 295, 330);
      fire('pointerup', 1, 95, 330);
      fire('pointerup', 2, 295, 330);
    });
    await expect.poll(scaleOf).toBeGreaterThan(1.5);
    await expect(pill(page)).toHaveText('1 / 2');
    // Double-tap on the zoomed image returns to fit.
    const zoomImg = deck(page).locator('.wd-zoom-img');
    await zoomImg.tap({ position: { x: 195, y: 200 } });
    await zoomImg.tap({ position: { x: 195, y: 200 } });
    await expect.poll(scaleOf).toBeCloseTo(1, 1);
    await deck(page).locator('[data-zoom-action="close"]').tap();
    await expect(zoom).toBeHidden();
  });
});
