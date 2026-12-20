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
  expectUniformMenu,
  focusDeck,
  gotoDeck,
  grid,
  hardBreakGap,
  help,
  markdown,
  markdownCodeBtn,
  markdownEditor,
  markdownExit,
  markdownModeBtn,
  markdownSchemeBtn,
  markdownView,
  menu,
  menuItems,
  pill,
  screen,
  shadowActiveClass,
  tiles,
  title,
} from './helpers';

test.describe('pill menu (desktop, mouse)', () => {
  test('the pill shows the count with a decorative up caret (issue #332)', async ({ page }) => {
    await gotoDeck(page);
    await expect(pill(page)).toHaveText('1 / 31');
    const caret = pill(page).locator('.wd-progress-caret');
    await expect(caret).toBeVisible();
    await expect(caret).toHaveAttribute('aria-hidden', 'true');
    // Caret sits after the count, vertically centred on it.
    const countBox = await pill(page).locator('.wd-progress-count').boundingBox();
    const caretBox = await caret.boundingBox();
    expect(countBox).not.toBeNull();
    expect(caretBox).not.toBeNull();
    if (countBox && caretBox) {
      expect(caretBox.x).toBeGreaterThanOrEqual(countBox.x + countBox.width);
      const countMid = countBox.y + countBox.height / 2;
      const caretMid = caretBox.y + caretBox.height / 2;
      expect(Math.abs(caretMid - countMid)).toBeLessThanOrEqual(1);
    }
  });

  test('menu order: View markdown (M) first, All screens (O) second, Last screen (End) last (issue #359)', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).click();
    await expect(menu(page)).toBeVisible();
    const labels = await menuItems(page).allTextContents();
    expect(labels[0]).toBe('View markdown (M)');
    expect(labels[1]).toBe('All screens (O)');
    expect(labels[2]).toBe('First screen (Home)');
    expect(labels.at(-1)).toBe('Last screen (End)');
    // Visual order follows DOM order: the first item sits
    // above the second on screen.
    const firstBox = await menuItems(page).nth(0).boundingBox();
    const secondBox = await menuItems(page).nth(1).boundingBox();
    expect(firstBox).not.toBeNull();
    expect(secondBox).not.toBeNull();
    expect(firstBox!.y).toBeLessThan(secondBox!.y);
    // Clicking the first item enters Markdown mode.
    await menuItems(page).nth(0).click();
    await expect(menu(page)).toBeHidden();
    await expect(markdown(page)).toBeVisible();
    await markdownExit(page).click();
    await expect(markdown(page)).toBeHidden();
  });

  test('menu items are uniform: same height, centred labels, flush gaps, divider after All screens (issue #368)', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).click();
    await expect(menu(page)).toBeVisible();
    await expectUniformMenu(page);
    // Dark theme: the divider follows the theme border colour
    // and the geometry is unchanged.
    await page.goto('./?theme=dark');
    await expect(pill(page)).toHaveText('1 / 31');
    await pill(page).click();
    await expect(menu(page)).toBeVisible();
    await expectUniformMenu(page);
    const dividerBg = await page.evaluate(() => {
      const root = document.querySelector('walkdown-deck')?.shadowRoot;
      const divider = root?.querySelector('.wd-nav-menu-divider') as HTMLElement | null;
      return divider ? getComputedStyle(divider).backgroundColor : null;
    });
    expect(dividerBg).not.toBeNull();
    expect(dividerBg).not.toBe('rgba(0, 0, 0, 0)');
  });

  test('clicking a Section item navigates and closes the menu', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).click();
    await expect(menu(page)).toBeVisible();
    await expect(menuItems(page).filter({ hasText: 'Themes' })).toHaveCount(1);

    await menuItems(page).filter({ hasText: 'Themes' }).click();

    await expect(menu(page)).toBeHidden();
    await expect(pill(page)).toHaveText('24 / 31');
    await expect(title(page)).toHaveText('Three palettes, settled');
    await expect(pill(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(page).toHaveURL(/#\/24\/1$/);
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
    // of 87 (the earlier screens hold 26 steps between them; the pill shows the screen count, so this reads 8 / 27).
    await expect(pill(page)).toHaveText('8 / 31');
  });

  test('First screen and Last screen go to the deck ends', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).click();
    await menuItems(page).filter({ hasText: 'Last screen' }).click();
    await expect(pill(page)).toHaveText('31 / 31');
    await expect(title(page)).toHaveText('Markdown, embedded');

    await pill(page).click();
    await menuItems(page).filter({ hasText: 'First screen' }).click();
    await expect(pill(page)).toHaveText('1 / 31');
    await expect(title(page)).toHaveText('Walkdown');
  });
});

test.describe('overview grid from the pill menu (desktop, keyboard, issue #328)', () => {
  test('Home lands on View markdown (M); ArrowDown to All screens (O); Enter opens the grid; Escape closes it (issue #359)', async ({ page }) => {
    await gotoDeck(page);
    await pill(page).click();
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press('Home');
    const focusedText = () =>
      page.evaluate(() => {
        const el = document.querySelector('walkdown-deck');
        return el?.shadowRoot?.activeElement?.textContent ?? '';
      });
    expect(await focusedText()).toBe('View markdown (M)');
    await page.keyboard.press('ArrowDown');
    expect(await focusedText()).toBe('All screens (O)');

    await page.keyboard.press('Enter');
    await expect(menu(page)).toBeHidden();
    await expect(grid(page)).toBeVisible();
    await expect(tiles(page)).toHaveCount(31);
    await expect(pill(page)).toHaveText('1 / 31');

    await page.keyboard.press('Escape');
    await expect(grid(page)).toBeHidden();
    await expect(pill(page)).toHaveText('1 / 31');
    await expect(title(page)).toHaveText('Walkdown');
  });
});

test.describe('Markdown mode (desktop, keyboard, issues #329, #344)', () => {
  test('M enters in View with focus in the read-only view; Edit types; Escape exits; Walkdown button exits', async ({
    page,
  }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('m');
    await expect(markdown(page)).toBeVisible();
    expect(await shadowActiveClass(page)).toContain('wd-markdown-view');
    await expect(markdownView(page)).toBeVisible();
    await expect(markdownEditor(page)).toBeHidden();
    // View is a rendered preview: the deck title is a heading,
    // no raw source lines and no fold placeholders show, and
    // the Code button is hidden until Edit.
    await expect(markdownView(page).locator('h1')).toHaveText('Walkdown');
    await expect(markdownView(page)).not.toContainText('title: Walkdown');
    await expect(markdownView(page)).not.toContainText('# Walkdown');
    await expect(markdown(page).locator('.wd-markdown-fold')).toHaveCount(0);
    await expect(markdownModeBtn(page)).toHaveText('View');
    await expect(markdownCodeBtn(page)).toBeHidden();
    // The demo deck is ocean (light scheme): the mode opens Light.
    await expect(markdownSchemeBtn(page)).toHaveText('Light');

    // Switch to Edit: the textarea takes focus and shows
    // the folded projection, Code still Off.
    await markdownModeBtn(page).click();
    expect(await shadowActiveClass(page)).toContain('wd-markdown-editor');
    const folded = await markdownEditor(page).inputValue();
    expect(folded).toContain('# Walkdown');
    expect(folded).not.toContain('title: Walkdown');
    await expect(markdownCodeBtn(page)).toHaveText('Walkdown Code Off');
    // Code On in Edit stays in Edit and shows the full source.
    await markdownCodeBtn(page).click();
    await expect(markdownCodeBtn(page)).toHaveText('Walkdown Code On');
    const source = await markdownEditor(page).inputValue();
    expect(source).toContain('# Walkdown');
    expect(source).toContain('title: Walkdown');
    // Clicking the toggle moved focus to the button; back in
    // the editor before typing, or `m` would exit the mode.
    await markdownEditor(page).click();

    // Inside the editor, deck shortcuts are text: m types and
    // the mode stays open; arrows move the caret, not the deck.
    await page.keyboard.press('m');
    await page.keyboard.press('ArrowRight');
    await expect(markdown(page)).toBeVisible();
    // Restore the source, so the typed character is not an edit.
    await markdownEditor(page).fill(source);

    await page.keyboard.press('Escape');
    await expect(markdown(page)).toBeHidden();
    await expect(pill(page)).toHaveText('1 / 31');
    expect(await shadowActiveClass(page)).toContain('wd-screen');

    await page.keyboard.press('m');
    await expect(markdown(page)).toBeVisible();
    await markdownExit(page).click();
    await expect(markdown(page)).toBeHidden();
    await expect(title(page)).toHaveText('Walkdown');
  });

  test('the bar fits one row at desktop and the Code button keeps its full label and accessible name (issue #347)', async ({
    page,
  }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('m');
    await expect(markdown(page)).toBeVisible();
    // The Code button is hidden in View, so check the bar
    // in Edit, where all four buttons show.
    await markdownModeBtn(page).click();
    await expect(markdownModeBtn(page)).toHaveText('Edit');
    // At desktop width the long label shows, and the
    // accessible name is the same full label.
    await expect(markdownCodeBtn(page)).toHaveText('Walkdown Code Off');
    await expect(markdownCodeBtn(page)).toHaveAttribute('aria-label', 'Walkdown Code Off');
    const bar = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck');
      const bar = el?.shadowRoot?.querySelector('.wd-markdown-bar') as HTMLElement;
      return { scrollWidth: bar.scrollWidth, clientWidth: bar.clientWidth };
    });
    expect(bar.scrollWidth).toBe(bar.clientWidth);
    await markdownExit(page).click();
    await expect(markdown(page)).toBeHidden();
  });

  test('folded Edit has one leading blank line, not four: blank lines between folds are not rows (issue #348)', async ({
    page,
  }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('m');
    await expect(markdown(page)).toBeVisible();
    // Switch to Edit: the textarea holds the folded
    // projection with Code Off. The demo deck's head is
    // four folds in a row (frontmatter, then three
    // whole-line comments, blank lines between). The
    // blank lines between two folds are not rows in the
    // projection, so only the one blank line next to
    // content survives: the textarea starts with exactly
    // one blank line, then the first content line — the
    // lines either side of the folded head are
    // consecutive lines, one line-height apart.
    await markdownModeBtn(page).click();
    await expect(markdownEditor(page)).toBeVisible();
    const folded = await markdownEditor(page).inputValue();
    const lines = folded.split('\n');
    expect(lines[0]).toBe('');
    expect(lines[1]).toBe('# Walkdown');
    expect(folded).not.toContain('title: Walkdown');
  });

  test('Walkdown Code is hidden in View and toggles the folds in Edit; the source round-trips byte-identical', async ({
    page,
  }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('m');
    const source = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as { markdown: string };
      return el.markdown;
    });
    // In View the Code button is hidden: plumbing never shows
    // in the preview, so there is nothing to toggle.
    await expect(markdownCodeBtn(page)).toBeHidden();
    await expect(markdownView(page)).not.toContainText('title: Walkdown');
    await expect(markdown(page).locator('.wd-markdown-fold')).toHaveCount(0);
    // Edit shows the Code button; flipping Code On in Edit
    // stays in Edit with the full source, and flipping Off
    // again folds it away, byte-identical.
    await markdownModeBtn(page).click();
    await expect(markdownModeBtn(page)).toHaveText('Edit');
    await expect(markdownCodeBtn(page)).toHaveText('Walkdown Code Off');
    const folded = await markdownEditor(page).inputValue();
    expect(folded).not.toContain('title: Walkdown');
    expect(folded).toContain('# Walkdown');
    await markdownCodeBtn(page).click();
    await expect(markdownCodeBtn(page)).toHaveText('Walkdown Code On');
    await expect(markdownEditor(page)).toBeVisible();
    const full = await markdownEditor(page).inputValue();
    expect(full).toContain('title: Walkdown');
    await markdownCodeBtn(page).click();
    await expect(markdownCodeBtn(page)).toHaveText('Walkdown Code Off');
    const foldedAgain = await markdownEditor(page).inputValue();
    expect(foldedAgain).toBe(folded);
    // Nothing above touched the source: the round-trip is exact.
    const after = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as { markdown: string };
      return el.markdown;
    });
    expect(after).toBe(source);
    // Back in View, the preview is still rendered, Code hidden.
    await markdownModeBtn(page).click();
    await expect(markdownModeBtn(page)).toHaveText('View');
    await expect(markdownCodeBtn(page)).toBeHidden();
    await expect(markdownView(page).locator('h1')).toHaveText('Walkdown');
  });

  test('adversarial: Backspace, Delete, and paste in View cannot touch the source', async ({
    page,
  }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('m');
    const before = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as { markdown: string };
      return el.markdown;
    });
    expect(before).toContain('<!-- reveal: step -->');
    // Focus the preview heading and hammer it: the preview is
    // rendered, not editable, so nothing can eat the source.
    await markdownView(page).locator('h1').click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Delete');
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('ControlOrMeta+v');
    await page.keyboard.press('m');
    // M from the view exits; the source is byte-identical and
    // the preview still renders the deck.
    await expect(markdown(page)).toBeHidden();
    const after = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as { markdown: string };
      return el.markdown;
    });
    expect(after).toBe(before);
    await page.keyboard.press('m');
    await expect(markdown(page)).toBeVisible();
    await expect(markdownView(page).locator('h1')).toHaveText('Walkdown');
  });

  test('editing while folded: real typing edits visible lines, Backspace at a fold moves the caret, plumbing survives', async ({
    page,
  }) => {
    await gotoDeck(page);
    await focusDeck(page);
    const md = '# One\n* A\n<!-- reveal: step -->\n# Two\n* B\n';
    await page.evaluate((text) => {
      (document.querySelector('walkdown-deck') as { markdown: string }).markdown = text;
    }, md);
    // Setting the deck may drop focus; focus the deck again
    // (it is a 1-screen deck now, so no pill assertion here).
    await page.evaluate(() => {
      (document.querySelector('walkdown-deck') as HTMLElement).focus();
    });
    await page.keyboard.press('m');
    await markdownModeBtn(page).click();
    await expect(markdownModeBtn(page)).toHaveText('Edit');
    await expect(markdownCodeBtn(page)).toHaveText('Walkdown Code Off');
    // The folded editor shows the projection, not the marker.
    const folded = await markdownEditor(page).inputValue();
    expect(folded).toBe('# One\n* A\n# Two\n* B\n');
    // Two edits in one fill (two hunks) apply, and the
    // marker survives both (polled: the apply is debounced).
    await markdownEditor(page).fill('# One\n* A edited\n# Two\n* B edited\n');
    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const el = document.querySelector('walkdown-deck') as unknown as { markdown: string };
          return el.markdown;
        });
      })
      .toBe('# One\n* A edited\n<!-- reveal: step -->\n# Two\n* B edited\n');
    // Real typing: caret to the end of '* A edited', type more.
    await markdownEditor(page).evaluate((el) => {
      const value = (el as HTMLTextAreaElement).value;
      const at = value.indexOf('\n# Two');
      (el as HTMLTextAreaElement).setSelectionRange(at, at);
    });
    await page.keyboard.type('!');
    // Real Backspace at the start of '# Two': the keydown
    // guard moves the caret to the end of the previous
    // visible line instead of merging across the fold.
    await markdownEditor(page).evaluate((el) => {
      const value = (el as HTMLTextAreaElement).value;
      const at = value.indexOf('# Two');
      (el as HTMLTextAreaElement).setSelectionRange(at, at);
    });
    await page.keyboard.press('Backspace');
    const afterKeys = await markdownEditor(page).inputValue();
    expect(afterKeys).toBe('# One\n* A edited!\n# Two\n* B edited\n');
    const caret = await markdownEditor(page).evaluate((el) => (el as HTMLTextAreaElement).selectionStart);
    expect(caret).toBe(afterKeys.indexOf('\n# Two'));
    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const el = document.querySelector('walkdown-deck') as unknown as { markdown: string };
          return el.markdown;
        });
      })
      .toBe('# One\n* A edited!\n<!-- reveal: step -->\n# Two\n* B edited\n');
  });

  test('the Dark / Light toggle flips the neutral scheme and persists across re-entry', async ({
    page,
  }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('m');
    await expect(markdownSchemeBtn(page)).toHaveText('Light');
    await expect(markdown(page)).not.toHaveClass(/wd-markdown--dark/);
    await markdownSchemeBtn(page).click();
    await expect(markdownSchemeBtn(page)).toHaveText('Dark');
    await expect(markdown(page)).toHaveClass(/wd-markdown--dark/);
    await markdownExit(page).click();
    await page.keyboard.press('m');
    // The stored choice survives the re-entry.
    await expect(markdownSchemeBtn(page)).toHaveText('Dark');
    await expect(markdown(page)).toHaveClass(/wd-markdown--dark/);
    await markdownSchemeBtn(page).click();
    await expect(markdownSchemeBtn(page)).toHaveText('Light');
  });

  test('table grid editor: caret entry opens, Save writes back, Cancel discards, 390px scrolls (issue #417)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoDeck(page);
    const source = [
      '# T',
      '',
      '| Key | Action | When |',
      '| --- | :---: | ---: |',
      '| O | All screens | Always |',
      '',
      'tail',
    ].join('\n');
    await page.evaluate((text) => {
      const el = document.querySelector('walkdown-deck') as unknown as { markdown: string };
      el.markdown = text;
    }, source);
    await screen(page).click({ position: { x: 100, y: 200 } });
    await page.keyboard.press('m');
    await markdownModeBtn(page).click();
    await expect(markdownEditor(page)).toBeVisible();
    // Caret to the top, then keyboard down into the table:
    // entry opens the grid on the header cell.
    await markdownEditor(page).evaluate((el) => (el as HTMLTextAreaElement).setSelectionRange(0, 0));
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    const overlay = deck(page).locator('.wd-table-editor');
    await expect(overlay).toBeVisible();
    const cell = (row: number, col: number) =>
      overlay.locator(`input[data-row="${row}"][data-col="${col}"]`);
    await expect(cell(-1, 0)).toHaveValue('Key');
    await expect(cell(0, 1)).toHaveValue('All screens');
    // The overlay fits the phone; the grid region scrolls.
    const metrics = await overlay.evaluate((el) => {
      const scroll = el.querySelector('.wd-table-editor-scroll') as HTMLElement;
      return {
        overlayWidth: (el as HTMLElement).clientWidth,
        scrollWidth: scroll.scrollWidth,
        clientWidth: scroll.clientWidth,
      };
    });
    expect(metrics.overlayWidth).toBeLessThanOrEqual(390);
    expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);

    // Edit a cell, add a row, Save: only the table lines change.
    await cell(0, 1).fill('Every screen');
    await overlay.getByRole('button', { name: 'Add row' }).click();
    await cell(1, 0).fill('M');
    await cell(1, 1).fill('Markdown mode');
    await cell(1, 2).fill('Always');
    await overlay.getByRole('button', { name: 'Save' }).click();
    await expect(overlay).toBeHidden();
    const saved = await markdownEditor(page).inputValue();
    expect(saved).toContain('| O | Every screen | Always |');
    expect(saved).toContain('| M | Markdown mode | Always |');
    expect(saved).toContain('| --- | :---: | ---: |');
    expect(saved.startsWith('# T\n')).toBe(true);
    expect(saved.endsWith('\ntail')).toBe(true);
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const el = document.querySelector('walkdown-deck') as unknown as { markdown: string };
          return el.markdown;
        }),
      )
      .toContain('Every screen');

    // Re-enter after leaving: Cancel discards the edit.
    await markdownEditor(page).evaluate((el) => {
      const editor = el as HTMLTextAreaElement;
      const at = editor.value.indexOf('tail');
      editor.focus();
      editor.setSelectionRange(at, at);
      editor.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const row = editor.value.indexOf('| M');
      editor.setSelectionRange(row, row);
      editor.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await expect(overlay).toBeVisible();
    await cell(0, 1).fill('Discarded');
    await overlay.getByRole('button', { name: 'Cancel' }).click();
    await expect(overlay).toBeHidden();
    expect(await markdownEditor(page).inputValue()).toBe(saved);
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
    await expect(pill(page)).toHaveText('24 / 31');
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
    await expect(pill(page)).toHaveText('1 / 31');
    await expect(title(page)).toHaveText('Walkdown');
  });
});

test.describe('simulated Safari (desktop)', () => {
  // Safari does not move focus to a <button> on mousedown/tap,
  // so the tap's focusout carries a null destination. The
  // menu used to close on that focusout and swallow the click
  // (issue #278); since the restart (issue #287) the menu has
  // no focusout close at all, so the menu tests for this
  // scenario live in the anchors block below. The grid's two
  // tests lived here too — since the grid restart (issue
  // #290) the grid has no focusout close either, so they live
  // in the grid anchors block below. The keyboard-selection
  // test stays here (arrows + Enter in the menu still
  // navigate, now by following the anchor).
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
    await expect(pill(page)).toHaveText('4 / 31');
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
    // Since issue #359 the item sits one row lower, past the
    // menu's capped height: scroll it into the menu's visible
    // box first, or the mouse point lands on the screen behind
    // the menu and the tap closes it before pointerup.
    await item.scrollIntoViewIfNeeded();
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
    await expect(pill(page)).toHaveText('24 / 31');
    await expect(title(page)).toHaveText('Three palettes, settled');
    await expect(page).toHaveURL(/#\/24\/1$/);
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
    await expect(pill(page)).toHaveText('1 / 31');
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
    await expect(pill(page)).toHaveText('1 / 31');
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
    await expect(pill(page)).toHaveText('1 / 31');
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
    // Screen 17 ("Links in the text") carries panel links;
    // step 2 reveals the first link panel.
    await page.goto('./#/17/2');
    await expect(pill(page)).toHaveText('17 / 31');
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

test.describe('overview grid anchors (issue #290)', () => {
  // The grid is real anchors now: no tile carries any
  // handler, so the tap's focusout — null destination or
  // otherwise — has nothing to close the grid before the
  // click. The iOS-ordering scenario below is the exact
  // event order that killed both suppression fixes on real
  // iOS Safari; here it passes by construction.
  test('a null-destination focusout after pointerup (iOS order) does not close the grid before the click', async ({
    page,
  }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('o');
    await expect(grid(page)).toBeVisible();

    const tile = tiles(page).filter({ hasText: 'Three palettes, settled' });
    const box = await tile.boundingBox();
    expect(box).not.toBeNull();
    // iOS WebKit dispatches the compatibility mousedown — and
    // the blur with it — AFTER pointerup, so the tap's null
    // focusout arrives when the pointer is already up. A
    // Playwright evaluate() runs in a later task, and a real
    // mouse.up() already fires the click — so the focusout is
    // injected from inside the pointerup itself: a one-shot
    // listener on the shadow root dispatches it synchronously
    // and records whether the grid was still open at that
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
          (window as unknown as { __iosGridHiddenAfterFocusout?: boolean }).__iosGridHiddenAfterFocusout =
            (root.querySelector('.wd-overview') as HTMLElement | null)?.hidden ?? true;
        },
        { once: true },
      );
    });
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.up();

    // The focusout landed after pointerup, before the click:
    // the grid was still open at that instant — nothing closed
    // it — and the click then navigated.
    const stillOpen = await page.evaluate(
      () =>
        (window as unknown as { __iosGridHiddenAfterFocusout?: boolean })
          .__iosGridHiddenAfterFocusout,
    );
    expect(stillOpen).toBe(false);
    await expect(grid(page)).toBeHidden();
    await expect(pill(page)).toHaveText('24 / 31');
    await expect(title(page)).toHaveText('Three palettes, settled');
    await expect(page).toHaveURL(/#\/24\/1$/);
  });

  test('tapping the current-screen tile closes the grid without navigating', async ({ page }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('o');
    await expect(grid(page)).toBeVisible();

    // Tile 1 is the current screen on load: its anchor is the
    // hash already in the URL, so the click closes the grid
    // and navigates nowhere.
    await tiles(page).filter({ hasText: 'Walkdown' }).click();

    await expect(grid(page)).toBeHidden();
    await expect(pill(page)).toHaveText('1 / 31');
    await expect(title(page)).toHaveText('Walkdown');
  });

  test('Tab inside the grid closes it and focus moves on', async ({ page }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('o');
    await expect(grid(page)).toBeVisible();
    expect(await shadowActiveClass(page)).toMatch(/wd-overview-tile/);

    // One Tab — not twenty-six: the keydown itself closes the
    // grid, and the default moves focus on from the tile. The
    // grid is the last element in the shadow DOM, so there is
    // no tab stop after it inside the deck: focus leaves the
    // shadow root entirely, to the page body (probed in real
    // Chromium). The old focusout-close returned focus to the
    // screen region instead — the native model does not.
    await page.keyboard.press('Tab');

    await expect(grid(page)).toBeHidden();
    expect(await shadowActiveClass(page)).toBe('');
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');

    // Shift+Tab moves the other way: back to the Next button,
    // the last tabbable control before the grid.
    await focusDeck(page);
    await page.keyboard.press('o');
    await expect(grid(page)).toBeVisible();
    await page.keyboard.press('Shift+Tab');
    await expect(grid(page)).toBeHidden();
    expect(await shadowActiveClass(page)).toMatch(/wd-next/);
  });

  test('Escape closes the grid and returns focus to the screen region', async ({ page }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('o');
    await expect(grid(page)).toBeVisible();
    expect(await shadowActiveClass(page)).toMatch(/wd-overview-tile/);

    await page.keyboard.press('Escape');

    await expect(grid(page)).toBeHidden();
    expect(await shadowActiveClass(page)).toMatch(/wd-screen/);
  });

  test('a backdrop click closes the grid without navigating', async ({ page }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('o');
    await expect(grid(page)).toBeVisible();

    // The dialog covers the deck; its top-left corner is
    // backdrop, well outside the centred tile grid.
    await grid(page).click({ position: { x: 5, y: 5 } });

    await expect(grid(page)).toBeHidden();
    await expect(pill(page)).toHaveText('1 / 31');
    await expect(title(page)).toHaveText('Walkdown');
  });

  test('First and Last tiles navigate to the deck ends', async ({ page }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('o');
    await expect(grid(page)).toBeVisible();

    await tiles(page).last().click();

    await expect(grid(page)).toBeHidden();
    await expect(pill(page)).toHaveText('31 / 31');
    await expect(title(page)).toHaveText('Markdown, embedded');

    await page.keyboard.press('o');
    await expect(grid(page)).toBeVisible();
    await tiles(page).first().click();

    await expect(grid(page)).toBeHidden();
    await expect(pill(page)).toHaveText('1 / 31');
    await expect(title(page)).toHaveText('Walkdown');
  });

  test('spatial arrows move selection and Space jumps to the selected tile', async ({ page }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('o');
    await expect(grid(page)).toBeVisible();
    expect(await shadowActiveClass(page)).toMatch(/wd-overview-tile/);

    // ArrowDown moves one visual row (7 columns at this
    // viewport): tile 1 to tile 8, the first tile of the
    // second row.
    await page.keyboard.press('ArrowDown');
    expect(await focusedTileNumber(page)).toBe('8');

    // Space does not natively activate a link — the grid
    // clicks the selected tile's anchor for it.
    await page.keyboard.press(' ');

    await expect(grid(page)).toBeHidden();
    await expect(pill(page)).toHaveText('8 / 31');
  });

  test('Enter on a focused tile follows the anchor', async ({ page }) => {
    await gotoDeck(page);
    await focusDeck(page);
    await page.keyboard.press('o');
    await expect(grid(page)).toBeVisible();

    await page.keyboard.press('ArrowDown');
    expect(await focusedTileNumber(page)).toBe('8');
    await page.keyboard.press('Enter');

    await expect(grid(page)).toBeHidden();
    await expect(pill(page)).toHaveText('8 / 31');
    await expect(page).toHaveURL(/#\/8\/1$/);
  });
});

async function focusedTileNumber(page: import('@playwright/test').Page): Promise<string | null> {
  return page.evaluate(() => {
    const el = document.querySelector('walkdown-deck');
    const active = el?.shadowRoot?.activeElement as HTMLElement | null;
    return active?.querySelector('.wd-overview-tile-number')?.textContent ?? null;
  });
}

test.describe('pinned theme screens (issue #316)', () => {
  const rgb = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
  };
  const palettes = {
    light: { bg: '#FAFAF7', panel: '#FFFFFF', ink: '#1B1B18', muted: '#5C5C57', border: '#E5E5DF', accent: '#2E7D6B' },
    dark: { bg: '#18181C', panel: '#202024', ink: '#F5F5F0', muted: '#A9A9A0', border: '#2E2E33', accent: '#7FC8B8' },
    ocean: { bg: '#A9DCD8', panel: '#FBF8F0', ink: '#003B52', muted: '#2C5057', border: '#8CCBC5', accent: '#005270' },
    rose: { bg: '#FCEEF1', panel: '#FFFFFF', ink: '#6E2440', muted: '#714A58', border: '#A8576F', accent: '#9E294B' },
    terracotta: { bg: '#4B200C', panel: '#5B2B15', ink: '#FFF3E0', muted: '#D8BFA6', border: '#864527', accent: '#ECB185' },
  } as const;
  const pinned = [
    { screen: 25, name: 'Ocean', theme: 'ocean', scheme: 'light', borderWidth: '1px', font: 'Inter' },
    { screen: 26, name: 'Rose', theme: 'rose', scheme: 'light', borderWidth: '2px', font: 'Inter' },
    { screen: 27, name: 'Terracotta', theme: 'terracotta', scheme: 'dark', borderWidth: '1px', font: 'Inter' },
  ] as const;

  for (const central of Object.keys(palettes) as Array<keyof typeof palettes>) {
    test(`Ocean/Rose/Terracotta screens keep their themes under central ${central}`, async ({ page }) => {
      await page.goto(`./?theme=${central}#/24/1`);
      await expect(pill(page)).toHaveText('24 / 31');
      await expect(title(page)).toHaveText('Three palettes, settled');
      // Non-pinned screen: deck background follows the central theme.
      const deckBg = await page.evaluate(() => {
        const root = document.querySelector('walkdown-deck')?.shadowRoot;
        return getComputedStyle(root?.querySelector('.wd-deck') as Element).backgroundColor;
      });
      expect(deckBg).toBe(rgb(palettes[central].bg));

      for (const pin of pinned) {
        await page.evaluate((hash) => { window.location.hash = hash; }, `#/${pin.screen}/1`);
        await expect(title(page)).toHaveText(pin.name);
        const got = await page.evaluate(() => {
          const root = document.querySelector('walkdown-deck')?.shadowRoot as ShadowRoot;
          const cs = (sel: string) => getComputedStyle(root.querySelector(sel) as Element);
          const screenCs = cs('.wd-screen');
          const panelCs = cs('.wd-panel');
          return {
            screenClass: (root.querySelector('.wd-screen') as Element).className,
            screenBg: screenCs.backgroundColor,
            screenColor: screenCs.color,
            screenFont: screenCs.fontFamily,
            colorScheme: screenCs.colorScheme,
            panelBg: panelCs.backgroundColor,
            panelColor: panelCs.color,
            panelBorderWidth: panelCs.borderTopWidth,
            panelBorderColor: panelCs.borderTopColor,
            titleFont: cs('.wd-title').fontFamily,
            labelColor: cs('.wd-section-label').color,
            linkColor: cs('.wd-panel a').color,
            nextBg: cs('.wd-next').backgroundColor,
          };
        });
        const want = palettes[pin.theme];
        expect(got.screenClass).toContain(`wd-theme--${pin.theme}`);
        expect(got.screenBg).toBe(rgb(want.bg));
        expect(got.screenColor).toBe(rgb(want.ink));
        expect(got.panelBg).toBe(rgb(want.panel));
        expect(got.panelColor).toBe(rgb(want.ink));
        expect(got.panelBorderWidth).toBe(pin.borderWidth);
        expect(got.panelBorderColor).toBe(rgb(want.border));
        expect(got.labelColor).toBe(rgb(want.muted));
        expect(got.linkColor).toBe(rgb(want.accent));
        expect(got.colorScheme).toBe(pin.scheme);
        // Inter body, Merriweather headings, every theme (#397).
        expect(got.screenFont).toContain(pin.font);
        expect(got.titleFont).toContain('Merriweather');
        // Chrome outside the screen stays on the central theme.
        expect(got.nextBg).toBe(rgb(palettes[central].panel));
      }
    });
  }
});

test.describe('deck variables live updates (issue #306)', () => {
  const TEMPLATE = `---
theme: "{{brand.theme}}"
variables:
  revenue:
    type: number
    default: 10
---
# {{customer.name}}
* Revenue {{revenue}}
* [Open]({{customer.url}})
***
<!-- reveal: step; class: {{brand.class}} -->
# Metrics
* Revenue is {{revenue}}
* Owner {{customer.name}}
***
<!-- reveal: step; class: wd-theme--terracotta -->
# Pinned
* Pinned {{revenue}}
\`\`\`css
.wd-screen.accent { --wd-color-accent: {{brand.accent}}; }
.wd-panel a { color: var(--wd-color-accent); }
\`\`\`
`;

  async function loadTemplate(page: import('@playwright/test').Page): Promise<void> {
    await gotoDeck(page);
    await page.evaluate((markdown) => {
      const el = document.querySelector('walkdown-deck') as unknown as {
        variables: Record<string, unknown>;
        markdown: string;
      };
      el.variables = {
        customer: { name: 'Acme', url: 'https://example.com/acme' },
        brand: { theme: 'ocean', class: 'accent', accent: '#005a7a' },
      };
      el.markdown = markdown;
    }, TEMPLATE);
    await expect(pill(page)).toHaveText('1 / 3');
    await expect(title(page)).toHaveText('Acme');
  }

  test('metric update while presenting preserves position, hash, focus, and keyboard navigation', async ({
    page,
  }) => {
    await loadTemplate(page);
    await page.evaluate(() => {
      window.location.hash = '#/2/2';
    });
    await expect(title(page)).toHaveText('Metrics');
    await expect(deck(page).locator('.wd-panels')).toContainText('Revenue is 10');
    const before = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as {
        state: unknown;
        shadowRoot: ShadowRoot;
      };
      (el.shadowRoot.querySelector('.wd-screen') as HTMLElement).focus();
      return { state: el.state, hash: window.location.hash };
    });
    await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as {
        setVariable(path: string, value: unknown): void;
      };
      el.setVariable('revenue', 42);
    });
    await expect(deck(page).locator('.wd-panels')).toContainText('Revenue is 42');
    const after = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as {
        state: unknown;
        shadowRoot: ShadowRoot;
      };
      return {
        state: el.state,
        hash: window.location.hash,
        activeClass: (el.shadowRoot.activeElement as HTMLElement | null)?.className ?? '',
      };
    });
    expect(after.state).toEqual(before.state);
    expect(after.hash).toBe(before.hash);
    expect(after.activeClass).toContain('wd-screen');
    await page.keyboard.press('ArrowRight');
    await expect(title(page)).toHaveText('Pinned');
  });

  test('theme, class, and CSS value updates re-render live; pinned screen stays pinned', async ({ page }) => {
    await loadTemplate(page);
    await page.evaluate(() => {
      window.location.hash = '#/2/1';
    });
    await expect(title(page)).toHaveText('Metrics');
    await expect(screen(page)).toHaveClass(/accent/);
    await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as {
        updateVariables(values: Record<string, unknown>): void;
      };
      el.updateVariables({ brand: { theme: 'rose', class: 'highlight', accent: '#a62b4f' } });
    });
    await expect(screen(page)).toHaveClass(/highlight/);
    await expect(screen(page)).not.toHaveClass(/accent/);
    const theme = await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as { theme: string };
      return el.theme;
    });
    expect(theme).toBe('rose');
    await page.evaluate(() => {
      window.location.hash = '#/3/1';
    });
    await expect(title(page)).toHaveText('Pinned');
    await expect(screen(page)).toHaveClass(/wd-theme--terracotta/);
    const pinnedBg = await page.evaluate(() => {
      const root = document.querySelector('walkdown-deck')?.shadowRoot as ShadowRoot;
      return getComputedStyle(root.querySelector('.wd-screen') as Element).backgroundColor;
    });
    expect(pinnedBg).toBe('rgb(75, 32, 12)');
  });

  test('stylesheet swap while presenting is sanitised and preserves position, hash, focus, keyboard (issue #307)', async ({
    page,
  }) => {
    await page.route('https://example.com/*.css', async (route) => {
      const url = route.request().url();
      const css = url.includes('hostile')
        ? '.wd-panel { display: none; color: rgb(1, 2, 3); }'
        : '.wd-panel { color: rgb(4, 5, 6); }';
      await route.fulfill({ contentType: 'text/css', body: css });
    });
    await gotoDeck(page);
    await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as {
        variables: Record<string, unknown>;
        markdown: string;
      };
      el.variables = { brand: { sheets: ['https://example.com/brand.css'] } };
      el.markdown = `---
stylesheets: "{{brand.sheets}}"
---
# One
* First
***
<!-- reveal: step -->
# Two
* Alpha
* Beta
`;
    });
    await expect(pill(page)).toHaveText('1 / 2');
    await page.evaluate(() => {
      window.location.hash = '#/2/1';
      const root = document.querySelector('walkdown-deck')?.shadowRoot as ShadowRoot;
      (root.querySelector('.wd-screen') as HTMLElement).focus();
    });
    await expect(title(page)).toHaveText('Two');
    const panelColor = () =>
      page.evaluate(() => {
        const root = document.querySelector('walkdown-deck')?.shadowRoot as ShadowRoot;
        const panel = root.querySelector('.wd-panel') as Element;
        const style = getComputedStyle(panel);
        return { color: style.color, display: style.display };
      });
    await expect.poll(async () => (await panelColor()).color).toBe('rgb(4, 5, 6)');
    const hashBefore = await page.evaluate(() => window.location.hash);
    await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as {
        setVariable(path: string, value: unknown): void;
      };
      el.setVariable('brand.sheets', ['https://example.com/hostile.css']);
    });
    // New sheet applies, but its hiding rule was sanitised away.
    await expect.poll(async () => (await panelColor()).color).toBe('rgb(1, 2, 3)');
    expect((await panelColor()).display).not.toBe('none');
    await expect(title(page)).toHaveText('Two');
    expect(await page.evaluate(() => window.location.hash)).toBe(hashBefore);
    const activeClass = await page.evaluate(() => {
      const root = document.querySelector('walkdown-deck')?.shadowRoot as ShadowRoot;
      return (root.activeElement as HTMLElement | null)?.className ?? '';
    });
    expect(activeClass).toContain('wd-screen');
    await page.keyboard.press('ArrowRight');
    await expect(deck(page).locator('.wd-panels')).toContainText('Beta');
  });

  test('structural fragment insertion before/after current screen preserves place (issue #308)', async ({
    page,
  }) => {
    await gotoDeck(page);
    await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as {
        variables: Record<string, unknown>;
        markdown: string;
        shadowRoot: ShadowRoot;
      };
      el.variables = { extra: '' };
      el.markdown = '# One\n* a\n***\n\n{{{extra}}}\n\n***\n# Three\n* z\n';
      (el.shadowRoot.querySelector('.wd-screen') as HTMLElement).focus();
    });
    await expect(title(page)).toHaveText('One');
    await page.keyboard.press('ArrowRight');
    await expect(title(page)).toHaveText('Three');
    await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('#/2/1');
    // Insert a screen before the current one: place follows identity.
    await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as {
        setVariable(path: string, value: unknown): void;
      };
      el.setVariable('extra', '# Two\n* inserted');
    });
    await expect(title(page)).toHaveText('Three');
    await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('#/3/1');
    const activeClass = await page.evaluate(() => {
      const root = document.querySelector('walkdown-deck')?.shadowRoot as ShadowRoot;
      return (root.activeElement as HTMLElement | null)?.className ?? '';
    });
    expect(activeClass).toContain('wd-screen');
    expect(activeClass).not.toContain('wd-screen-enter');
    await page.keyboard.press('ArrowLeft');
    await expect(title(page)).toHaveText('Two');
    await page.keyboard.press('ArrowLeft');
    await expect(title(page)).toHaveText('One');
    // Insertion after the current screen does not move place.
    await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as {
        setVariable(path: string, value: unknown): void;
      };
      el.setVariable('extra', '# Two\n* inserted\n***\n# Two B\n* more');
    });
    await expect(title(page)).toHaveText('One');
    await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('#/1/1');
    await page.keyboard.press('ArrowRight');
    await expect(title(page)).toHaveText('Two');
    // Removing the current screen falls back to the previous surviving screen.
    await page.evaluate(() => {
      const el = document.querySelector('walkdown-deck') as unknown as {
        setVariable(path: string, value: unknown): void;
      };
      el.setVariable('extra', '');
    });
    await expect(title(page)).toHaveText('One');
    await page.keyboard.press('ArrowRight');
    await expect(title(page)).toHaveText('Three');
  });
});

test.describe('hard-break blank line (issue #341)', () => {
  test('a hard break leaves one blank line between sentences in real layout', async ({ page }) => {
    // Screen 2 ("What it is"), third panel: "A deck is a plain
    // Markdown file." + break + "Read it as a document…".
    await page.goto('./#/2/3');
    await expect(pill(page)).toHaveText('2 / 31');
    await expect(deck(page).locator('.wd-panel--current')).toContainText(
      'A deck is a plain Markdown file.',
    );
    const { gap, lineHeight } = await hardBreakGap(page);
    // One blank line: the gap is one line-height — not zero
    // (a lone <br>) and not two. The fit counts the same
    // blank line, so the panel never overflows its estimate.
    expect(gap).toBeGreaterThan(lineHeight * 0.8);
    expect(gap).toBeLessThan(lineHeight * 1.3);
  });
});

test.describe('table panel width (desktop, issue #355)', () => {
  async function tableGeometry(page: import('@playwright/test').Page) {
    return page.evaluate(() => {
      const root = document.querySelector('walkdown-deck')!.shadowRoot!;
      const q = (s: string) => root.querySelector(s) as HTMLElement;
      const panels = q('.wd-panels').getBoundingClientRect();
      const panel = q('.wd-panel').getBoundingClientRect();
      const wrap = q('.wd-table');
      const ths = [...wrap.querySelectorAll('thead th')];
      const last = ths[ths.length - 1].getBoundingClientRect();
      return {
        panelsW: panels.width,
        panelW: panel.width,
        panelRight: panel.right,
        wrapClient: wrap.clientWidth,
        wrapScroll: wrap.scrollWidth,
        lastColRight: last.right,
        lastColText: ths[ths.length - 1].textContent,
      };
    });
  }

  for (const width of [1440, 1920]) {
    test(`the shortcuts table panel spans the content width at ${width}px, nothing clipped`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('./#/10/1');
      await expect(pill(page)).toHaveText('10 / 31');
      const g = await tableGeometry(page);
      // The hero cap no longer applies: the panel is the whole
      // content width (within rounding), not ~40% of it.
      expect(Math.abs(g.panelW - g.panelsW)).toBeLessThan(2);
      // The table fits the panel: no horizontal scroll, and the
      // last column ("When") ends inside the panel.
      expect(g.wrapScroll).toBe(g.wrapClient);
      expect(g.lastColText).toBe('When');
      expect(g.lastColRight).toBeLessThanOrEqual(g.panelRight + 1);
    });
  }

  test('the wide table sample fits the full width at 1440px, no scroll (issue #358)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./#/10/2');
    await expect(pill(page)).toHaveText('10 / 31');
    const g = await page.evaluate(() => {
      const root = document.querySelector('walkdown-deck')!.shadowRoot!;
      const panelsW = (root.querySelector('.wd-panels') as HTMLElement).getBoundingClientRect().width;
      const panels = [...root.querySelectorAll('.wd-panel')] as HTMLElement[];
      const wraps = [...root.querySelectorAll('.wd-table')] as HTMLElement[];
      const wide = wraps[1];
      const ths = [...wide.querySelectorAll('thead th')];
      return {
        panelsW,
        panelWidths: panels.map((p) => p.getBoundingClientRect().width),
        wrapClient: wide.clientWidth,
        wrapScroll: wide.scrollWidth,
        cols: ths.length,
        lastColText: ths[ths.length - 1].textContent,
        lastColRight: ths[ths.length - 1].getBoundingClientRect().right,
        panelRight: panels[1].getBoundingClientRect().right,
      };
    });
    // One column: both panels span the content width, and the
    // seven-column table fits it with every column visible.
    for (const w of g.panelWidths) expect(Math.abs(w - g.panelsW)).toBeLessThan(2);
    expect(g.cols).toBe(7);
    expect(g.wrapScroll).toBe(g.wrapClient);
    expect(g.lastColText).toBe('Remember');
    expect(g.lastColRight).toBeLessThanOrEqual(g.panelRight + 1);
  });

  test('a table inside a bullet panel takes its column width and fits', async ({ page }) => {
    await gotoDeck(page);
    const md =
      '# Two panels\n\n* First panel with a table\n\n  | Key | Action | When |\n  | --- | --- | --- |\n  | Right arrow | Next step | Always |\n  | M | Markdown mode | Not blanked |\n\n* Second panel, plain text to force a second column.\n';
    await page.evaluate((m) => {
      (document.querySelector('walkdown-deck') as { markdown: string }).markdown = m;
    }, md);
    await expect(pill(page)).toHaveText('1 / 1');
    const g = await page.evaluate(() => {
      const root = document.querySelector('walkdown-deck')!.shadowRoot!;
      const panels = [...root.querySelectorAll('.wd-panel')] as HTMLElement[];
      const wrap = root.querySelector('.wd-table') as HTMLElement;
      return {
        panelWidths: panels.map((p) => Math.round(p.getBoundingClientRect().width)),
        wrapClient: wrap.clientWidth,
        wrapScroll: wrap.scrollWidth,
      };
    });
    // Both columns equal: the table panel takes its full column.
    expect(g.panelWidths).toHaveLength(2);
    expect(Math.abs(g.panelWidths[0] - g.panelWidths[1])).toBeLessThan(2);
    expect(g.wrapScroll).toBe(g.wrapClient);
  });
});

test.describe('direct image (issue #361)', () => {
  const IMG =
    'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22800%22%20height=%22400%22%3E%3Crect%20width=%22800%22%20height=%22400%22%20fill=%22%23336699%22/%3E%3C/svg%3E';

  test('screen-level image is direct at 1440px; bullet image stays a card', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoDeck(page);
    await page.evaluate((md) => {
      (document.querySelector('walkdown-deck') as { markdown: string }).markdown = md;
    }, `# Mixed\n\n* ![Bullet alt](${IMG})\n\n![Direct alt](${IMG} "Direct caption")\n`);
    await expect(pill(page)).toHaveText('1 / 1');
    const m = await deck(page).evaluate((el) => {
      const root = el.shadowRoot!;
      const direct = root.querySelector('.wd-panel--direct') as HTMLElement;
      const bullet = root.querySelector('.wd-panel:not(.wd-panel--direct)') as HTMLElement;
      const panels = root.querySelector('.wd-panels') as HTMLElement;
      const img = direct.querySelector('img') as HTMLImageElement;
      const cs = getComputedStyle(direct);
      return {
        directWidth: direct.getBoundingClientRect().width,
        panelsWidth: panels.getBoundingClientRect().width,
        padding: cs.padding,
        background: cs.backgroundColor,
        borderWidth: cs.borderTopWidth,
        objectFit: getComputedStyle(img).objectFit,
        imgRatio: img.getBoundingClientRect().width / img.getBoundingClientRect().height,
        naturalRatio: img.naturalWidth / img.naturalHeight,
        caption: direct.querySelector('figcaption')?.textContent,
        alt: img.alt,
        bulletPadding: getComputedStyle(bullet).padding,
        bulletObjectFit: getComputedStyle(bullet.querySelector('img')!).objectFit,
      };
    });
    expect(Math.abs(m.directWidth - m.panelsWidth)).toBeLessThan(2);
    expect(m.padding).toBe('0px');
    expect(m.borderWidth).toBe('0px');
    expect(m.objectFit).toBe('contain');
    expect(m.imgRatio).toBeCloseTo(m.naturalRatio, 1);
    expect(m.caption).toBe('Direct caption');
    expect(m.alt).toBe('Direct alt');
    expect(m.bulletPadding).not.toBe('0px');
    expect(m.bulletObjectFit).toBe('cover');
  });

  test('a single direct image fills the hero content width beyond 720px', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoDeck(page);
    await page.evaluate((md) => {
      (document.querySelector('walkdown-deck') as { markdown: string }).markdown = md;
    }, `# Hero\n\n![Alt](${IMG})\n`);
    await expect(pill(page)).toHaveText('1 / 1');
    const width = await deck(page).evaluate((el) => {
      const direct = el.shadowRoot!.querySelector('.wd-panel--direct') as HTMLElement;
      return direct.getBoundingClientRect().width;
    });
    expect(width).toBeGreaterThan(720);
  });
});

test.describe('image zoom (issue #360)', () => {
  const IMG =
    'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22800%22%20height=%22400%22%3E%3Crect%20width=%22800%22%20height=%22400%22%20fill=%22%23336699%22/%3E%3C/svg%3E';
  async function openDeck(page: import('@playwright/test').Page): Promise<void> {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoDeck(page);
    await page.evaluate((md) => {
      (document.querySelector('walkdown-deck') as { markdown: string }).markdown = md;
    }, `# T\n\n![Alt](${IMG} "Cap")\n\n***\n\n# Two\n\n* Next\n`);
    await expect(pill(page)).toHaveText('1 / 2');
  }
  const zoom = (page: import('@playwright/test').Page) => deck(page).locator('.wd-zoom');
  const zoomImg = (page: import('@playwright/test').Page) => deck(page).locator('.wd-zoom-img');
  async function scaleOf(page: import('@playwright/test').Page): Promise<number> {
    return zoomImg(page).evaluate((el) => {
      const m = /scale\(([\d.]+)\)/.exec((el as HTMLElement).style.transform);
      return m ? Number(m[1]) : 0;
    });
  }

  test('double-click opens at fit, double-click toggles 2.5x and back, Escape closes', async ({ page }) => {
    await openDeck(page);
    await deck(page).locator('.wd-panel img').dblclick();
    await expect(zoom(page)).toBeVisible();
    expect(await scaleOf(page)).toBeCloseTo(1, 2);
    await expect(pill(page)).toHaveText('1 / 2');
    await zoomImg(page).dblclick({ position: { x: 200, y: 150 } });
    await expect.poll(() => scaleOf(page)).toBeCloseTo(2.5, 1);
    await zoomImg(page).dblclick({ position: { x: 400, y: 300 } });
    await expect.poll(() => scaleOf(page)).toBeCloseTo(1, 1);
    await page.keyboard.press('Escape');
    await expect(zoom(page)).toBeHidden();
    await expect(pill(page)).toHaveText('1 / 2');
  });

  test('wheel zooms to cursor, drag pans clamped, buttons step and reset', async ({ page }) => {
    await openDeck(page);
    await deck(page).locator('.wd-panel img').dblclick();
    await expect(zoom(page)).toBeVisible();
    await page.mouse.move(720, 450);
    await page.mouse.wheel(0, -600);
    await expect.poll(() => scaleOf(page)).toBeGreaterThan(1.5);
    const before = await zoomImg(page).evaluate((el) => (el as HTMLElement).style.transform);
    await page.mouse.move(720, 450);
    await page.mouse.down();
    await page.mouse.move(520, 350, { steps: 10 });
    await page.mouse.up();
    const after = await zoomImg(page).evaluate((el) => (el as HTMLElement).style.transform);
    expect(after).not.toBe(before);
    await expect(pill(page)).toHaveText('1 / 2');
    await deck(page).locator('[data-zoom-action="reset"]').click();
    await expect.poll(() => scaleOf(page)).toBeCloseTo(1, 1);
    await expect(deck(page).locator('[data-zoom-action="out"]')).toBeDisabled();
    await deck(page).locator('[data-zoom-action="in"]').click();
    await expect.poll(() => scaleOf(page)).toBeCloseTo(1.5, 1);
    await deck(page).locator('[data-zoom-action="close"]').click();
    await expect(zoom(page)).toBeHidden();
  });

  test('backdrop tap closes; keyboard opens and +/- zoom without navigating', async ({ page }) => {
    await openDeck(page);
    await deck(page).locator('.wd-panel img').focus();
    await page.keyboard.press('Enter');
    await expect(zoom(page)).toBeVisible();
    await page.keyboard.press('+');
    await expect.poll(() => scaleOf(page)).toBeCloseTo(1.5, 1);
    await page.keyboard.press('-');
    await expect.poll(() => scaleOf(page)).toBeCloseTo(1, 1);
    await expect(pill(page)).toHaveText('1 / 2');
    // Backdrop: the fit image is 800x400 centred in 1440x900,
    // so the top-left corner is backdrop.
    await page.mouse.click(30, 30);
    await expect(zoom(page)).toBeHidden();
    await expect(pill(page)).toHaveText('1 / 2');
  });
});
