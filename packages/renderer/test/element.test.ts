import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHADOW_BLUR_MAX_PX, SHADOW_BLUR_MIN_PX, SHADOW_BLUR_PX, SHADOW_BLUR_VW } from '@walkdown/core';
import '../src/index.js';
import type { WalkdownDeckElement } from '../src/element.js';
import { LayoutController } from '../src/layout.js';
import { PresenterChannel } from '../src/presenter.js';
import { DEFAULT_CSS } from '../src/styles.js';

/** Read a repo fixture. Cwd first: Vite rewrites `new URL('*.css', import.meta.url)` to the importing file itself, which silently made THEME_CSS this test file's own source (exposed by #307 sanitisation). */
function fixture(name: string): string {
  try {
    return readFileSync(resolve(process.cwd(), '../../examples', name), 'utf8');
  } catch {
    return readFileSync(fileURLToPath(new URL(`../../../examples/${name}`, import.meta.url)), 'utf8');
  }
}

const SAMPLE_DECK = fixture('walkdown-itself.md');
const THEME_CSS = fixture('walkdown-theme.css');

function screenEl(el: WalkdownDeckElement): HTMLElement {
  return el.shadowRoot?.querySelector('.wd-screen') as HTMLElement;
}
function deckEl(el: WalkdownDeckElement): HTMLElement {
  return el.shadowRoot?.querySelector('.wd-deck') as HTMLElement;
}
function panels(el: WalkdownDeckElement): HTMLElement[] {
  return [...(el.shadowRoot?.querySelectorAll('.wd-panel') as NodeListOf<HTMLElement>)];
}
function panelVisible(el: WalkdownDeckElement, i: number): boolean {
  const p = panels(el)[i];
  return p !== undefined && !p.hidden;
}
function varOf(el: WalkdownDeckElement, name: string): string {
  return deckEl(el).style.getPropertyValue(name).trim();
}
/** The ten theme vars (core themeVars) — the ones that must never be inline style (§11.2). */
const THEME_VAR_NAMES = [
  '--wd-font-family-body',
  '--wd-font-family-title',
  '--wd-font-family-code',
  '--wd-panel-border-width',
  '--wd-color-bg',
  '--wd-color-panel',
  '--wd-color-ink',
  '--wd-color-muted',
  '--wd-color-border',
  '--wd-color-accent',
];
/**
 * The theme default for a theme var: the fallback in the
 * `#wd-theme` stylesheet layer's private alias. (jsdom does not
 * compute shadow-DOM stylesheet rules, so the layer's text —
 * not computed style — is what a test can see.)
 */
function themeVarOf(el: WalkdownDeckElement, name: string): string {
  const css = (el.shadowRoot?.querySelector('#wd-theme') as HTMLStyleElement)?.textContent ?? '';
  const prefix = `--_${name.slice(2)}: var(${name}, `;
  const line = css.split('\n').find((l) => l.trim().startsWith(prefix));
  return line === undefined ? '' : line.trim().slice(prefix.length, -2).trim();
}
function progressText(el: WalkdownDeckElement): string {
  return (el.shadowRoot?.querySelector('.wd-progress-text') as HTMLElement).textContent ?? '';
}

function stubScreenRect(el: WalkdownDeckElement): void {
  const screen = screenEl(el);
  screen.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
}

function pointer(el: WalkdownDeckElement, type: string, x: number, y = 300): void {
  screenEl(el).dispatchEvent(new window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
}

function key(el: WalkdownDeckElement, keyName: string): void {
  el.dispatchEvent(new window.KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true }));
}

function createDeck(markdown: string): WalkdownDeckElement {
  const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
  el.setContainerSize(1440, 900);
  el.markdown = markdown;
  document.body.appendChild(el);
  stubScreenRect(el);
  return el;
}

beforeEach(() => {
  window.location.hash = '';
  // The sample deck lists ./walkdown-theme.css; serve its real content so the
  // external-stylesheet path is exercised. Anything else 404s (degradation).
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (String(url).includes('walkdown-theme.css')) {
        return new Response(THEME_CSS, { status: 200 });
      }
      return new Response('not found', { status: 404 });
    }),
  );
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  document.body.innerHTML = '';
  window.location.hash = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('<walkdown-deck> with the sample deck', () => {
  it('renders 29 screens / 97 steps, starting at the hero', () => {
    const el = createDeck(SAMPLE_DECK);
    expect(el.screens).toHaveLength(29);
    expect(el.stepsTotal).toBe(97);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Walkdown');
    expect(screenEl(el).classList.contains('wd-screen--hero')).toBe(true);
    expect(progressText(el)).toBe('1 / 29');
  });

  it('the smallest deck screen is not hero-centred (3 panels, code block full width)', () => {
    const el = createDeck(SAMPLE_DECK);
    const idx = el.screens.findIndex((s) => s.title === 'The smallest deck');
    expect(idx).toBe(14);
    el.jumpTo(idx);
    // Three panels, so the single-panel hero rule does not apply:
    // the code block is not squeezed into the 720px hero box.
    expect(screenEl(el).classList.contains('wd-screen--hero')).toBe(false);
    expect(panels(el)).toHaveLength(3);
  });

  it('Customize screens carry the dark class on the screen element (§11.3)', () => {
    const el = createDeck(SAMPLE_DECK);
    // Screens 10–15 are the Customize section: the dark class lands
    // on the screen element itself (there is no section element).
    for (const idx of [10, 11, 12, 13, 14, 15]) {
      el.jumpTo(idx);
      expect(screenEl(el).classList.contains('dark')).toBe(true);
    }
    // Everywhere else it is absent — including the hero, which
    // carries only its own class.
    for (const idx of [1, 5, 8]) {
      el.jumpTo(idx);
      expect(screenEl(el).classList.contains('dark')).toBe(false);
    }
    el.jumpTo(0);
    expect(screenEl(el).classList.contains('dark')).toBe(false);
    expect(screenEl(el).classList.contains('hero')).toBe(true);
  });

  it('the per-panel demo screen dims every panel and highlights exactly one, on the element (issue #165)', () => {
    const el = createDeck(SAMPLE_DECK);
    const idx = el.screens.findIndex((s) => s.title === 'One panel, standing out');
    expect(idx).toBe(22);
    el.jumpTo(idx);
    // Reveal all three steps, so all three cards are visible.
    el.next();
    el.next();
    const cards = panels(el);
    expect(cards).toHaveLength(3);
    // The screen's `panel-class: dimmed` is on every card; the
    // middle card's own `class: highlight` composes after it —
    // and only there. The neighbours carry no trace of it.
    expect(cards[0]?.classList.contains('dimmed')).toBe(true);
    expect(cards[0]?.classList.contains('highlight')).toBe(false);
    expect(cards[1]?.classList.contains('dimmed')).toBe(true);
    expect(cards[1]?.classList.contains('highlight')).toBe(true);
    expect(cards[2]?.classList.contains('dimmed')).toBe(true);
    expect(cards[2]?.classList.contains('highlight')).toBe(false);
  });

  it('a section class lands on the screen element and leaves when the walk leaves the Section', () => {
    const el = createDeck(
      '<!-- section: Dark; class: dark -->\n\n# A\n\n* One\n\n***\n\n<!-- section: Plain -->\n\n# B\n\n* Two\n',
    );
    expect(screenEl(el).classList.contains('dark')).toBe(true);
    el.jumpTo(1);
    expect(screenEl(el).classList.contains('dark')).toBe(false);
  });

  it('the showcase screen carries its class on the screen element, and the next screen does not (§11.3, issue #155)', () => {
    const el = createDeck(SAMPLE_DECK);
    const idx = el.screens.findIndex((s) => s.title === 'A screen of its own');
    expect(idx).toBe(19);
    el.jumpTo(idx);
    expect(screenEl(el).classList.contains('showcase')).toBe(true);
    // The revert screen is the very next screen: no showcase, no
    // dark — the custom theme lives on one screen's class only.
    el.jumpTo(idx + 1);
    expect(el.screens[20]?.title).toBe('Back to default');
    expect(screenEl(el).classList.contains('showcase')).toBe(false);
    expect(screenEl(el).classList.contains('dark')).toBe(false);
    // And the Examples screens before the showcase have no class.
    for (const i of [16, 17, 18]) {
      el.jumpTo(i);
      expect(screenEl(el).classList.contains('showcase')).toBe(false);
    }
  });

  it('paints the deck background the incoming screen’s colour on a screen change (issue #159)', () => {
    const el = createDeck(SAMPLE_DECK);
    // jsdom does not compute shadow-DOM stylesheet rules, so the
    // deck CSS that paints a dark screen (.dark → #18181c) is
    // invisible here: stub the computed background a real browser
    // returns for a dark screen. The stub delegates to the real
    // implementation for every other element (the layout engine
    // reads the root font size through the same function).
    const real = window.getComputedStyle.bind(window);
    const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation((elt, pseudo) => {
      if (elt === screenEl(el)) return { backgroundColor: 'rgb(24, 24, 28)' } as CSSStyleDeclaration;
      return real(elt, pseudo);
    });
    // Screen 11 is the first Customize screen (dark class).
    el.jumpTo(10);
    expect(deckEl(el).style.background).toBe('rgb(24, 24, 28)');
    // A step change on the same screen does not re-sync: change
    // what the stub returns, step forward, and the deck keeps the
    // dark colour it synced on the screen change.
    spy.mockImplementation((elt, pseudo) => {
      if (elt === screenEl(el)) return { backgroundColor: 'rgb(255, 0, 0)' } as CSSStyleDeclaration;
      return real(elt, pseudo);
    });
    el.next();
    expect(deckEl(el).style.background).toBe('rgb(24, 24, 28)');
  });

  it('clears the deck background on a light screen after a dark one (issue #159)', () => {
    const el = createDeck(SAMPLE_DECK);
    const real = window.getComputedStyle.bind(window);
    const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation((elt, pseudo) => {
      if (elt === screenEl(el)) return { backgroundColor: 'rgb(24, 24, 28)' } as CSSStyleDeclaration;
      return real(elt, pseudo);
    });
    el.jumpTo(10);
    expect(deckEl(el).style.background).toBe('rgb(24, 24, 28)');
    // Screen 9 is light: its computed background is transparent,
    // so the inline background is cleared and the deck falls back
    // to its theme background.
    spy.mockImplementation((elt, pseudo) => {
      if (elt === screenEl(el)) return { backgroundColor: 'rgba(0, 0, 0, 0)' } as CSSStyleDeclaration;
      return real(elt, pseudo);
    });
    el.jumpTo(8);
    expect(deckEl(el).style.background).toBe('');
  });

  it('paints the deck background the showcase screen’s colour too (issue #159)', () => {
    const el = createDeck(SAMPLE_DECK);
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((elt, pseudo) => {
      if (elt === screenEl(el)) return { backgroundColor: 'rgb(11, 37, 69)' } as CSSStyleDeclaration;
      return real(elt, pseudo);
    });
    const idx = el.screens.findIndex((s) => s.title === 'A screen of its own');
    expect(idx).toBe(19);
    el.jumpTo(idx);
    expect(deckEl(el).style.background).toBe('rgb(11, 37, 69)');
  });

  it('the screen enter animation still plays on a screen change (issue #159)', () => {
    const el = createDeck(SAMPLE_DECK);
    // The fix matches the backdrop behind the fade; it does not
    // remove the fade itself — crossing a screen boundary with
    // Next still adds the forward enter class.
    el.next();
    expect(el.state.screenIndex).toBe(1);
    expect(screenEl(el).classList.contains('wd-screen-enter--forward')).toBe(true);
  });

  it('paints a background image on the screen element, full-bleed cover centred (issue #166)', () => {
    const el = createDeck('<!-- reveal: step; background: ./images/title-bg.svg -->\n\n# T\n\n* One\n');
    const style = screenEl(el).style;
    expect(style.backgroundImage).toContain('title-bg.svg');
    expect(style.backgroundSize).toBe('cover');
    expect(style.backgroundPosition).toBe('center');
    expect(style.backgroundRepeat).toBe('no-repeat');
  });

  it('paints a background colour on the screen element (issue #166)', () => {
    const el = createDeck('<!-- reveal: step; background: #0B2545 -->\n\n# T\n\n* One\n');
    expect(screenEl(el).style.backgroundColor).toBe('rgb(11, 37, 69)');
    expect(screenEl(el).style.backgroundImage).toBe('');
  });

  it('clears the background when leaving a background screen for a plain one (issue #166)', () => {
    const el = createDeck(
      '<!-- reveal: step; background: ./images/title-bg.svg -->\n\n# First\n\n* One\n\n***\n\n# Second\n\n* Two\n',
    );
    expect(screenEl(el).style.backgroundImage).toContain('title-bg.svg');
    el.jumpTo(1);
    expect(screenEl(el).style.backgroundImage).toBe('');
    expect(screenEl(el).style.backgroundColor).toBe('');
    expect(screenEl(el).style.backgroundSize).toBe('');
  });

  it('paints the deck with the screen’s background image on entry, and clears it on exit (issue #166, #159)', () => {
    const el = createDeck(
      '<!-- reveal: step; background: ./images/title-bg.svg -->\n\n# First\n\n* One\n\n***\n\n# Second\n\n* Two\n',
    );
    // jsdom does not load the image, so the computed background
    // is stubbed the way the #159 tests stub the colour: the
    // image the sync reads is what a real browser returns for
    // the screen carrying this background.
    const real = window.getComputedStyle.bind(window);
    const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation((elt, pseudo) => {
      if (elt === screenEl(el)) {
        return {
          backgroundImage: 'url("./images/title-bg.svg")',
          backgroundColor: 'rgba(0, 0, 0, 0)',
        } as CSSStyleDeclaration;
      }
      return real(elt, pseudo);
    });
    // Re-enter the first screen so the sync runs with the stub.
    el.jumpTo(1);
    el.jumpTo(0);
    expect(deckEl(el).style.backgroundImage).toContain('title-bg.svg');
    expect(deckEl(el).style.backgroundSize).toBe('cover');
    expect(deckEl(el).style.backgroundPosition).toBe('center');
    // The second screen has no background: its computed style
    // is transparent with no image, so the deck's copy clears.
    spy.mockImplementation((elt, pseudo) => {
      if (elt === screenEl(el)) {
        return { backgroundImage: 'none', backgroundColor: 'rgba(0, 0, 0, 0)' } as CSSStyleDeclaration;
      }
      return real(elt, pseudo);
    });
    el.jumpTo(1);
    expect(deckEl(el).style.backgroundImage).toBe('');
    expect(deckEl(el).style.background).toBe('');
  });

  it('a background does not change the fit (issue #166)', () => {
    const withBg = createDeck('<!-- reveal: step; background: #0B2545 -->\n\n# Title\n\n* One two three four five\n* Six seven eight nine ten\n');
    const withoutBg = createDeck('<!-- reveal: step -->\n\n# Title\n\n* One two three four five\n* Six seven eight nine ten\n');
    expect(varOf(withBg, '--wd-font-body')).toBe(varOf(withoutBg, '--wd-font-body'));
    expect(varOf(withBg, '--wd-font-body')).not.toBe('');
  });

  it('a hero’s image background is not painted under a dark-scheme theme — the cover falls back to the theme background (issue #237)', () => {
    // The defect: the demo cover's pale title-bg.svg never changed
    // with the theme, while the hero title takes the theme ink —
    // under terracotta the cream title sat on pale aqua at ≈ 1:1
    // and vanished. The rule: a hero (single-panel) screen's
    // image background is not painted under a dark scheme; the
    // screen falls back to the theme background instead. Colour
    // backgrounds and non-hero images still paint — the author
    // owns those.
    const heroImage = (theme: string) =>
      createDeck(
        `---\ntheme: ${theme}\n---\n\n<!-- reveal: all; background: ./images/title-bg.svg -->\n\n# T\n\n* One panel.\n`,
      );
    // Light scheme: the image paints, exactly as before.
    const ocean = heroImage('ocean');
    expect(screenEl(ocean).style.backgroundImage).toContain('title-bg.svg');
    // Dark scheme: no image on the screen, and none synced to
    // the deck either — the cover falls back to the theme bg.
    const terra = heroImage('terracotta');
    expect(screenEl(terra).style.backgroundImage).toBe('');
    expect(deckEl(terra).style.backgroundImage).toBe('');
    // Scope: a colour background still paints on a hero, and an
    // image still paints on a non-hero screen, under the same
    // dark theme.
    const colour = createDeck(
      '---\ntheme: terracotta\n---\n\n<!-- reveal: all; background: #0B2545 -->\n\n# T\n\n* One panel.\n',
    );
    expect(screenEl(colour).style.backgroundColor).toBe('rgb(11, 37, 69)');
    const nonHero = createDeck(
      '---\ntheme: terracotta\n---\n\n<!-- reveal: step; background: ./images/title-bg.svg -->\n\n# T\n\n* One\n\n* Two\n',
    );
    expect(screenEl(nonHero).style.backgroundImage).toContain('title-bg.svg');
    // Contrast, recomputed from the token values (the tokens
    // test's WCAG helper, kept local so this test stands alone):
    // the title ink on the theme background is AAA, while the
    // ink on the pale image it used to sit on is ≈ 1:1.
    const luminance = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
    };
    const ratio = (fg: string, bg: string): number => {
      const hi = Math.max(luminance(fg), luminance(bg));
      const lo = Math.min(luminance(fg), luminance(bg));
      return (hi + 0.05) / (lo + 0.05);
    };
    expect(ratio('#FFF3E0', '#3A2413')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('#FFF3E0', '#EEF5F2')).toBeLessThan(4.5);
    // And the theme layer still carries the terracotta
    // fallbacks — the fix is the background, not the theme.
    expect(themeVarOf(terra, '--wd-color-bg')).toBe('#3A2413');
    expect(themeVarOf(terra, '--wd-color-ink')).toBe('#FFF3E0');
    // A live theme change repaints the cover too (the ?theme=
    // preview sets the attribute before load, but the attribute
    // is public API): the sample deck's cover drops its image
    // under terracotta and regains it under ocean.
    const sample = createDeck(SAMPLE_DECK);
    expect(screenEl(sample).style.backgroundImage).toContain('title-bg.svg');
    sample.setAttribute('theme', 'terracotta');
    expect(screenEl(sample).style.backgroundImage).toBe('');
    sample.setAttribute('theme', 'ocean');
    expect(screenEl(sample).style.backgroundImage).toContain('title-bg.svg');
  });

  it('the showcase theme reaches the Shadow DOM as the deck stylesheet, sanitised (issue #155)', () => {
    const el = createDeck(SAMPLE_DECK);
    // _applyDeckStyles runs fire-and-forget, but the inline style
    // is assigned synchronously at its top — before any fetch —
    // so the deck CSS is readable right after createDeck.
    const css = el.shadowRoot?.querySelector('#wd-inline')?.textContent ?? '';
    expect(css).toContain('.wd-screen.showcase');
    expect(css).toContain('background: #0B2545;');
    expect(css).toContain('--wd-color-panel: #13315C;');
    expect(css).toContain('--wd-color-accent: lightseagreen;');
    expect(css).toContain("Georgia, 'Times New Roman', serif;");
    expect(css).toContain('.wd-screen.showcase .wd-title');
    // The sanitiser kept the rules whole: no hiding declarations
    // to drop, no external url() — so the showcase theme survives
    // verbatim. The rendered colours want a look on the live demo
    // (jsdom does not compute shadow-DOM stylesheet rules).
    expect(css).not.toContain('display: none');
  });

  it('dark screens re-theme the chrome: the label and cue sit on the dark screen (§7.4, issue #74)', () => {
    const el = createDeck(SAMPLE_DECK);
    // The dark-chrome rules in styles.ts key off the .dark class on the
    // screen element: the section label is the screen's descendant and
    // the scroll cue is a descendant of .wd-controls, which follows
    // the screen in the deck — so the .wd-screen.dark ~ .wd-controls
    // .wd-scroll-cue selector matches exactly when the screen is dark,
    // and only then. jsdom does not compute shadow-DOM stylesheet
    // rules (colour comes back `canvastext`), so this test pins the
    // structure the selectors need and styles.test.ts pins the rules
    // themselves; the rendered look wants a look on the live demo.
    const label = el.shadowRoot?.querySelector('.wd-section-label') as HTMLElement;
    const cue = el.shadowRoot?.querySelector('.wd-scroll-cue') as HTMLElement;
    const controls = el.shadowRoot?.querySelector('.wd-controls') as HTMLElement;
    expect(screenEl(el).contains(label)).toBe(true);
    expect(controls.contains(cue)).toBe(true);
    const deckKids = Array.from(deckEl(el).children);
    expect(deckKids.indexOf(controls)).toBeGreaterThan(deckKids.indexOf(screenEl(el)));
    for (const idx of [10, 11, 12, 13, 14, 15]) {
      el.jumpTo(idx);
      expect(screenEl(el).classList.contains('dark')).toBe(true);
    }
    el.jumpTo(1);
    expect(screenEl(el).classList.contains('dark')).toBe(false);
  });

  it('pinned theme screens fit type at the pinned theme font metrics (issue #316)', () => {
    const body = Array.from({ length: 36 }, () => 'word').join(' ');
    const deck = (theme: string, cls?: string) =>
      `---\ntheme: ${theme}\n---\n\n${cls === undefined ? '' : `<!-- reveal: step; class: ${cls} -->\n\n`}# T\n\n* ${body}\n\n* ${body}\n\n* ${body}\n`;
    const fitted = (theme: string, cls?: string) => {
      const el = createDeck(deck(theme, cls));
      return parseFloat(varOf(el, '--wd-font-body'));
    };
    const ocean = fitted('ocean');
    const terracotta = fitted('terracotta');
    // Monospace metrics fit smaller than proportional ones.
    expect(terracotta).toBeLessThan(ocean);
    // A terracotta-pinned screen in an ocean deck fits exactly
    // like a central-terracotta screen, not like ocean.
    expect(fitted('ocean', 'wd-theme--terracotta')).toBe(terracotta);
    // An ocean-pinned screen in a terracotta deck is not
    // over-shrunk by mono metrics.
    expect(fitted('terracotta', 'wd-theme--ocean')).toBe(ocean);
    // The class lands on the screen element; the central theme
    // layer is untouched by the pin.
    const el = createDeck(deck('ocean', 'wd-theme--terracotta'));
    expect(screenEl(el).classList.contains('wd-theme--terracotta')).toBe(true);
    expect(themeVarOf(el, '--wd-color-bg')).toBe('#A9DCD8');
  });

  it('author CSS can override a pinned screen: deck layer loads after renderer defaults (issue #316)', () => {
    const md =
      '---\ntheme: ocean\n---\n\n<!-- reveal: step; class: wd-theme--rose -->\n\n# T\n\n* One.\n\n```css\n.wd-screen.wd-theme--rose { --wd-color-panel: #123456; }\n```\n';
    const el = createDeck(md);
    const styles = [...(el.shadowRoot?.querySelectorAll('style') as NodeListOf<HTMLStyleElement>)];
    const ids = styles.map((st) => st.id);
    expect(ids.indexOf('wd-inline')).toBeGreaterThan(ids.indexOf('wd-default'));
    const inline = styles.find((st) => st.id === 'wd-inline')?.textContent ?? '';
    expect(inline).toContain('.wd-screen.wd-theme--rose');
    expect(inline).toContain('--wd-color-panel: #123456');
  });

  it('the hero panel holds a bold h2 Walkdown above its line, in one panel', () => {
    const el = createDeck(SAMPLE_DECK);
    const panel = panels(el)[0] as HTMLElement;
    expect(panels(el)).toHaveLength(1);
    const h2 = panel.querySelector('h2') as HTMLElement;
    expect(h2).not.toBeNull();
    expect(h2.textContent).toBe('Walkdown');
    // Bold from the browser default: no author rule sets a
    // weight on panel headings, so the h2 keeps its bold.
    // (jsdom reports the same 'bold' from its UA stylesheet.)
    expect(window.getComputedStyle(h2).fontWeight).toBe('bold');
    expect(panel.textContent).toContain('Simple, magical presentation from Markdown');
    // The added h2 line plus the wider panel padding from
    // #138 keep the hero fit just below the ceiling at
    // desktop: 77.9px, not 80px — the two-line hero is
    // height-bound at 1440px once the padding grows to 36.8px
    // and, after the scaling audit (#213), the title gap
    // grows to 42px and the screen padding to 61.6px.
    expect(varOf(el, '--wd-font-body')).toBe('77.9px');
  });

  it('reveals panels in sequence order on the sequence screen', () => {
    const el = createDeck(SAMPLE_DECK);
    const seqIndex = el.screens.findIndex((s) => s.title === 'The punchline first');
    expect(seqIndex).toBeGreaterThanOrEqual(0);
    el.jumpTo(seqIndex);
    // sequence: 3, 1, 2 — step 0 shows panel 3 (index 2) only.
    expect(panelVisible(el, 2)).toBe(true);
    expect(panelVisible(el, 0)).toBe(false);
    expect(panelVisible(el, 1)).toBe(false);
    el.next();
    expect(panelVisible(el, 0)).toBe(true);
    expect(panelVisible(el, 1)).toBe(false);
    el.next();
    expect(panelVisible(el, 1)).toBe(true);
  });

  it('walks Next / Previous / Start / End and clamps at both ends', () => {
    const el = createDeck(SAMPLE_DECK);
    el.prev();
    expect(el.state.screenIndex).toBe(0);
    expect(el.state.stepIndex).toBe(0);
    for (let i = 0; i < 98; i++) el.next();
    expect(el.state.screenIndex).toBe(28);
    expect(el.state.stepIndex).toBe(2); // last screen has 3 panels, all stepped
    el.next();
    expect(el.state.screenIndex).toBe(28);
    el.goToStart();
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    el.goToEnd();
    expect(el.state.screenIndex).toBe(28);
    expect(el.state.stepIndex).toBe(2);
    expect((el.shadowRoot?.querySelector('.wd-end-note') as HTMLElement).hidden).toBe(false);
  });

  it('navigates by keyboard and zooms with + / -', () => {
    const el = createDeck(SAMPLE_DECK);
    // Screen 0 is a hero (reveal: all, one step): Next moves to screen 1.
    key(el, 'ArrowRight');
    expect(el.state.screenIndex).toBe(1);
    expect(el.state.stepIndex).toBe(0);
    key(el, 'ArrowLeft');
    expect(el.state.screenIndex).toBe(0);
    key(el, ' ');
    expect(el.state.screenIndex).toBe(1);
    key(el, 'End');
    expect(el.state.screenIndex).toBe(28);
    key(el, 'Home');
    expect(el.state.screenIndex).toBe(0);
    key(el, '+');
    expect(el.state.zoom).toBe(1);
    key(el, '-');
    expect(el.state.zoom).toBe(0);
  });

  it('restores a deep link on load and updates the hash on navigation', () => {
    window.location.hash = '#/3/2';
    const el = createDeck(SAMPLE_DECK);
    expect(el.state.screenIndex).toBe(2);
    expect(el.state.stepIndex).toBe(1);
    el.next();
    expect(window.location.hash).toBe('#/3/3');
  });

  it('clamps an out-of-range deep link to the last step', () => {
    window.location.hash = '#/99/99';
    const el = createDeck(SAMPLE_DECK);
    expect(el.state.screenIndex).toBe(28);
    expect(el.state.stepIndex).toBe(2);
  });

  it('navigates by click halves and ignores drags', () => {
    const el = createDeck(SAMPLE_DECK);
    pointer(el, 'pointerdown', 700);
    pointer(el, 'pointerup', 700);
    expect(el.state.screenIndex).toBe(1);
    pointer(el, 'pointerdown', 100);
    pointer(el, 'pointerup', 100);
    expect(el.state.screenIndex).toBe(0);
    // A drag (movement > 8px) is not a tap.
    pointer(el, 'pointerdown', 400);
    pointer(el, 'pointerup', 450);
    expect(el.state.screenIndex).toBe(0);
  });

  it('swipes left to advance and right to retreat', () => {
    const el = createDeck(SAMPLE_DECK);
    pointer(el, 'pointerdown', 400);
    pointer(el, 'pointermove', 300); // dx -100, past the 48px threshold
    pointer(el, 'pointerup', 300);
    expect(el.state.screenIndex).toBe(1);
    pointer(el, 'pointerdown', 300);
    pointer(el, 'pointermove', 400);
    pointer(el, 'pointerup', 400);
    expect(el.state.screenIndex).toBe(0);
  });

  it('does not navigate when the tap starts on a link', () => {
    const el = createDeck('# Links\n\n* See [the docs](https://example.com) for more.\n');
    const link = screenEl(el).querySelector('a') as HTMLElement;
    expect(link).not.toBeNull();
    link.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 700, clientY: 300 }));
    link.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: 700, clientY: 300 }));
    expect(el.state.stepIndex).toBe(0);
  });
});

describe('Start over button and zoom-in effect', () => {
  it('shows a Start over button only at the end, and it returns to the start', () => {
    const el = createDeck(SAMPLE_DECK);
    const restart = el.shadowRoot?.querySelector('.wd-restart') as HTMLButtonElement;
    expect(restart.tagName).toBe('BUTTON');
    expect(restart.type).toBe('button');
    expect(restart.textContent).toBe('Start over');
    // No label text: the end note holds only the button.
    expect((el.shadowRoot?.querySelector('.wd-end-note') as HTMLElement).textContent).toBe('Start over');
    // Hidden mid-deck: the end note is hidden until the last step.
    expect((el.shadowRoot?.querySelector('.wd-end-note') as HTMLElement).hidden).toBe(true);
    el.goToEnd();
    expect((el.shadowRoot?.querySelector('.wd-end-note') as HTMLElement).hidden).toBe(false);
    restart.click();
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    expect((el.shadowRoot?.querySelector('.wd-end-note') as HTMLElement).hidden).toBe(true);
    expect(progressText(el)).toBe('1 / 29');
  });

  it('the Start over button is a native keyboard-operable button', () => {
    const el = createDeck(SAMPLE_DECK);
    const restart = el.shadowRoot?.querySelector('.wd-restart') as HTMLButtonElement;
    // A native <button> is focusable and fires click on Enter/Space
    // with no extra wiring; tabIndex is the default 0.
    expect(restart.tabIndex).toBe(0);
    expect(restart.disabled).toBe(false);
  });

  it('the end note carries no border of its own: the button is the single pill', () => {
    // The note used to be a pill too (border + background +
    // padding) around the button's own pill border — a double
    // border. Now it is unstyled positioning only; the button
    // carries the one border, and its dead margin-left from the
    // label era is gone, so it sits centred in the note.
    const rule = (selector: string): string => {
      const m = new RegExp(`${selector} \\{([^}]*)\\}`).exec(DEFAULT_CSS);
      expect(m).not.toBeNull();
      return m?.[1] ?? '';
    };
    const note = rule('\\.wd-end-note');
    expect(note).not.toContain('border');
    expect(note).not.toContain('background');
    expect(note).not.toContain('padding');
    expect(note).toContain('position: absolute;');
    expect(note).toContain('left: 50%;');
    expect(note).toContain('transform: translateX(-50%);');
    const button = rule('\\.wd-end-note button');
    expect(button).toContain('border: 1px solid var(--_wd-color-border);');
    expect(button).toContain('border-radius: 999px;');
    expect(button).not.toContain('margin-left');
    // And the button is still centred and clickable at the end.
    const el = createDeck(SAMPLE_DECK);
    el.goToEnd();
    const restart = el.shadowRoot?.querySelector('.wd-restart') as HTMLButtonElement;
    expect(restart.textContent).toBe('Start over');
    restart.click();
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
  });

  it('the end note sits at the measured bottom reserve, not a fixed height', () => {
    // The fallback is defined once on .wd-deck now (see the
    // single-definition test in the #38 block below); the note
    // only reads the var.
    expect(DEFAULT_CSS).toContain('bottom: var(--wd-reserve-bottom);');
  });

  it('a panel with a zoom-in marker enters with the zoom-in animation', () => {
    const el = createDeck(`# One\n\n* A\n\n***\n\n<!-- reveal: step; effect: slide-in -->\n\n# Two\n\n<!-- reveal: effect: zoom-in -->\n* Big\n\n* Plain\n`);
    expect(DEFAULT_CSS).toContain('@keyframes wd-zoom-in');
    el.next(); // screen 1, step 0: panel 0 enters with its own zoom-in, not the screen's slide-in
    expect(panels(el)[0]?.classList.contains('wd-enter--zoom-in')).toBe(true);
    expect(panels(el)[0]?.classList.contains('wd-enter--slide-in-forward')).toBe(false);
    el.next(); // panel 1 inherits the screen's slide-in
    expect(panels(el)[1]?.classList.contains('wd-enter--slide-in-forward')).toBe(true);
  });

  it('the Make it move screen reveals each panel with its own effect', () => {
    const el = createDeck(SAMPLE_DECK);
    const idx = el.screens.findIndex((s) => s.title === 'Make it move');
    expect(idx).toBe(12);
    const screen = el.screens[idx];
    expect(screen?.panels.map((p) => p.effect)).toEqual(['fade-in', 'slide-in', 'zoom-in', undefined]);
    el.jumpTo(idx);
    el.next(); // panel 1: slide-in, at the Section's 250ms
    expect(panels(el)[1]?.classList.contains('wd-enter--slide-in-forward')).toBe(true);
    el.next(); // panel 2: zoom-in, duration inherited from the screen
    expect(panels(el)[2]?.classList.contains('wd-enter--zoom-in')).toBe(true);
    expect(panels(el)[2]?.style.getPropertyValue('--wd-anim-duration')).toBe('250ms');
    el.next(); // panel 3: no marker, inherits the Section's slide-in
    expect(panels(el)[3]?.classList.contains('wd-enter--slide-in-forward')).toBe(true);
  });
});

describe('zoom and layout', () => {
  it('never renders body type below the 14px floor, even zoomed fully out on a phone', () => {
    const el = createDeck(SAMPLE_DECK);
    el.setContainerSize(360, 640);
    for (let i = 0; i < 4; i++) el.zoomOutStep();
    expect(el.state.zoom).toBe(-4);
    const bodyPx = parseFloat(varOf(el, '--wd-font-body'));
    expect(bodyPx).toBeGreaterThanOrEqual(14);
  });

  it('zooms in and out within ±4 steps', () => {
    const el = createDeck(SAMPLE_DECK);
    for (let i = 0; i < 6; i++) el.zoomInStep();
    expect(el.state.zoom).toBe(4);
    for (let i = 0; i < 9; i++) el.zoomOutStep();
    expect(el.state.zoom).toBe(-4);
  });

  it('zooming in never shrinks the body: zoom-caused overflow scrolls instead (issue #269)', () => {
    // Screen 7 ("When a screen is too tall") fits at 17.9px
    // at zoom 0; before the fix the measurement pass shrank
    // it to 17.7px at +1 and 16.6px at +4, because the zoomed
    // title eats the height budget the fit solved against.
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(6);
    expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('When a screen is too tall');
    const base = parseFloat(varOf(el, '--wd-font-body'));
    const baseTitle = parseFloat(varOf(el, '--wd-font-title'));
    // Mock the screen overflowing vertically — the real
    // measurement the pass sees in the browser at zoom > 0.
    const screen = screenEl(el);
    Object.defineProperty(screen, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(screen, 'clientHeight', { value: 900, configurable: true });
    el.zoomInStep();
    expect(el.state.zoom).toBe(1);
    // The body grows by exactly one zoom step instead of
    // shrinking back below its unzoomed size, and the title
    // grows too.
    expect(parseFloat(varOf(el, '--wd-font-body'))).toBe(Math.floor(base * 1.1 * 10) / 10);
    expect(parseFloat(varOf(el, '--wd-font-title'))).toBeGreaterThan(baseTitle);
    // And the screen degrades to scroll, with its cue: the
    // overflow is still there, reachable, not hidden.
    expect((el.shadowRoot?.querySelector('.wd-scroll-cue') as HTMLElement).classList.contains('wd-scroll-cue--visible')).toBe(true);
  });

  it('the measurement pass still shrinks genuine overflow at zoom 0 (issue #269)', () => {
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(6);
    const screen = screenEl(el);
    Object.defineProperty(screen, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(screen, 'clientHeight', { value: 900, configurable: true });
    // Zoom in (no shrink — the test above) and back out: the
    // zoom-0 pass sees the same mocked overflow, and the
    // estimate says the fitted size should fit, so it shrinks
    // the type to the floor, as before.
    el.zoomInStep();
    el.zoomOutStep();
    expect(el.state.zoom).toBe(0);
    expect(parseFloat(varOf(el, '--wd-font-body'))).toBe(14);
  });

  it('the panel-width backstop still shrinks for a clipping word at zoom (issue #269)', () => {
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(6);
    const base = parseFloat(varOf(el, '--wd-font-body'));
    const zoomed = Math.floor(base * 1.1 * 10) / 10;
    // Zoom first: the zoom step re-renders the panels, so the
    // overflow mocks go on AFTER it — and the pass is then
    // triggered by setContainerSize, which re-runs layout
    // without rebuilding the panels (the #178 test's trick).
    el.zoomInStep();
    expect(parseFloat(varOf(el, '--wd-font-body'))).toBe(zoomed);
    const screen = screenEl(el);
    Object.defineProperty(screen, 'scrollHeight', { value: 900, configurable: true });
    Object.defineProperty(screen, 'clientHeight', { value: 900, configurable: true });
    // A panel whose word spills past its card while the body
    // is above 18.9px: the word cannot scroll away, so the
    // pass still shrinks for it even though the vertical
    // overflow is zoom-caused — but only to the word-fit
    // size, never to the floor. (The 18.9 threshold follows
    // the fitted size: it was 19.9 when this screen fitted
    // at 18.3px and zoomed to 20.1px; the screen's 7 hard
    // breaks now count in the fit (§7.2, issue #341), so it
    // fits at 17.4px and zooms to 19.1px — the threshold
    // moves down with it so the pass still shrinks exactly
    // once.)
    const panel = panels(el)[0] as HTMLElement;
    Object.defineProperty(panel, 'clientWidth', { value: 400, configurable: true });
    Object.defineProperty(panel, 'scrollWidth', {
      get() {
        return parseFloat(varOf(el, '--wd-font-body')) > 18.9 ? 500 : 0;
      },
      configurable: true,
    });
    el.setContainerSize(1440, 900);
    expect(parseFloat(varOf(el, '--wd-font-body'))).toBe(zoomed - 1);
    expect(parseFloat(varOf(el, '--wd-font-body'))).toBeGreaterThan(base);
  });

  it('applies the layout columns for the current screen', () => {
    const el = createDeck(SAMPLE_DECK);
    el.setContainerSize(1440, 900);
    el.jumpTo(3); // 6-panel screen
    expect(varOf(el, '--wd-cols')).toBe('3');
    el.setContainerSize(360, 640);
    expect(varOf(el, '--wd-cols')).toBe('1');
  });

  it('applies the author column cap from frontmatter (issue #154)', () => {
    const el = createDeck(`---\ncolumns: 2\n---\n\n# Six\n\n* One\n* Two\n* Three\n* Four\n* Five\n* Six\n`);
    el.setContainerSize(1440, 900);
    expect(varOf(el, '--wd-cols')).toBe('2');
    // The cap is a maximum, not an exact count: a phone still
    // falls back to one column.
    el.setContainerSize(360, 640);
    expect(varOf(el, '--wd-cols')).toBe('1');
  });

  it('a screen marker columns: 1 beats the deck default (issue #154)', () => {
    const el = createDeck(`---\ncolumns: 2\n---\n\n# Six\n\n* One\n* Two\n* Three\n* Four\n* Five\n* Six\n\n***\n\n<!-- reveal: step; columns: 1 -->\n\n# List\n\n* A\n* B\n* C\n`);
    el.setContainerSize(1440, 900);
    expect(varOf(el, '--wd-cols')).toBe('2');
    el.jumpTo(1);
    expect(varOf(el, '--wd-cols')).toBe('1');
  });
});

describe('themes and stylesheets', () => {
  it('the sample deck renders in its ocean theme (issues #164, #223, #227)', () => {
    // The demo deck's frontmatter is `theme: ocean`: the whole
    // deck renders in the ocean palette — pale aqua shallows
    // and white sand since #227, with a deep ocean-navy font
    // and the deep ocean-blue accent. The background is what
    // tells it apart from light.
    const el = createDeck(SAMPLE_DECK);
    expect(themeVarOf(el, '--wd-color-bg')).toBe('#A9DCD8');
    expect(themeVarOf(el, '--wd-color-panel')).toBe('#FBF8F0');
    expect(themeVarOf(el, '--wd-color-ink')).toBe('#003B52');
    expect(themeVarOf(el, '--wd-color-accent')).toBe('#005A7A');
    expect(themeVarOf(el, '--wd-font-family-title')).toContain('Inter');
    expect(themeVarOf(el, '--wd-font-family-body')).toContain('Inter');
  });

  it('a deck with no theme still gets the settled light palette', () => {
    const el = createDeck('# Plain\n\n* One panel.\n');
    expect(themeVarOf(el, '--wd-color-bg')).toBe('#FAFAF7');
    expect(themeVarOf(el, '--wd-color-ink')).toBe('#1B1B18');
    expect(themeVarOf(el, '--wd-color-accent')).toBe('#2E7D6B');
  });

  it('the sample deck overrides its fonts to Open Sans via its inline CSS', async () => {
    const el = createDeck(SAMPLE_DECK);
    // The Google Fonts stylesheet 404s under the test fetch
    // stub, so the deck degrades to the system stack — but the
    // inline override itself must survive sanitising and land
    // in the shadow DOM, ready for when the font does load.
    const inline = el.shadowRoot?.querySelector('#wd-inline') as HTMLStyleElement;
    // Scoped off terracotta (issue #226): the deck's Open Sans
    // would mask terracotta's monospace voice, so under
    // terracotta this rule does not apply — the scope is on the
    // host, whose `theme` attribute carries the preview theme
    // too. Under every other theme the deck font wins.
    expect(inline.textContent).toContain(':host(:not([theme="terracotta"])) .wd-deck');
    expect(inline.textContent).toContain("--wd-font-family-body: 'Open Sans'");
    expect(inline.textContent).toContain("--wd-font-family-title: 'Open Sans'");
    expect(inline.textContent).toContain('!important');
    // The hero text is left-aligned by the same block.
    expect(inline.textContent).toContain('.hero');
    expect(inline.textContent).toContain('text-align: left;');
    expect(inline.textContent).not.toContain('text-align: center;');
    // The deck still renders with the default theme underneath.
    // (The !important in the deck file stays by design: the
    // theme layer no longer sets inline style, so a plain rule
    // would win over the theme default — the !important keeps
    // the deck font ahead of any other font rule in this block.)
    expect(themeVarOf(el, '--wd-font-family-title')).toContain('Inter');
    expect(panelVisible(el, 0)).toBe(true);
  });

  it('a terracotta deck renders monospace in a dark scheme, a rose deck gets 2px panel borders (issue #226)', () => {
    // Terracotta's voice is monospace (body AND title) on a
    // dark scheme — the theme layer carries the mono stack as
    // the fallback, and color-scheme: dark themes the UA
    // surfaces to match. Rose keeps Inter but its panel
    // border width is 2px; the sample deck (ocean) is still
    // Inter with 1px borders. jsdom does not compute
    // shadow-DOM stylesheet rules, so the rendered type itself
    // wants a live-demo check; what a test can pin is the layer.
    const mono = 'ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace';
    const terra = createDeck('---\ntheme: terracotta\n---\n\n# T\n\n* One panel.\n');
    expect(themeVarOf(terra, '--wd-font-family-body')).toBe(mono);
    expect(themeVarOf(terra, '--wd-font-family-title')).toBe(mono);
    expect(themeVarOf(terra, '--wd-font-family-code')).toBe(mono);
    expect(themeVarOf(terra, '--wd-color-bg')).toBe('#3A2413');
    expect(themeVarOf(terra, '--wd-panel-border-width')).toBe('1px');
    const theme = terra.shadowRoot?.querySelector('#wd-theme') as HTMLStyleElement;
    expect(theme.textContent).toContain('color-scheme: dark;');
    const rose = createDeck('---\ntheme: rose\n---\n\n# T\n\n* One panel.\n');
    expect(themeVarOf(rose, '--wd-font-family-body')).toContain('Inter');
    expect(themeVarOf(rose, '--wd-panel-border-width')).toBe('2px');
    const ocean = createDeck(SAMPLE_DECK);
    expect(themeVarOf(ocean, '--wd-font-family-body')).toContain('Inter');
    expect(themeVarOf(ocean, '--wd-panel-border-width')).toBe('1px');
    // And the deck's own Open Sans override yields under
    // terracotta: the sample deck in terracotta carries the
    // mono theme fallbacks, not the Inter ones the ocean deck
    // has — the scoped rule does not apply there.
    const sampleTerra = createDeck(SAMPLE_DECK);
    sampleTerra.setAttribute('theme', 'terracotta');
    expect(themeVarOf(sampleTerra, '--wd-font-family-body')).toBe(mono);
    const inline = sampleTerra.shadowRoot?.querySelector('#wd-inline') as HTMLStyleElement;
    expect(inline.textContent).toContain(':host(:not([theme="terracotta"])) .wd-deck');
  });

  it('sets no theme var as inline style — the theme lives in the #wd-theme layer (§11.2)', () => {
    const el = createDeck(SAMPLE_DECK);
    for (const name of THEME_VAR_NAMES) expect(varOf(el, name)).toBe('');
    // …and not after a layout pass, a step, or a theme change either.
    el.setContainerSize(800, 600);
    el.next();
    el.setAttribute('theme', 'dark');
    for (const name of THEME_VAR_NAMES) expect(varOf(el, name)).toBe('');
    // Layout vars still go inline on every pass — that half is unchanged.
    expect(varOf(el, '--wd-font-body')).not.toBe('');
    expect(varOf(el, '--wd-reserve-bottom')).not.toBe('');
  });

  it('the theme layer is present from construction and follows the theme', () => {
    const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
    document.body.appendChild(el);
    const theme = el.shadowRoot?.querySelector('#wd-theme') as HTMLStyleElement;
    expect(theme.textContent).toContain('--_wd-color-bg: var(--wd-color-bg, #FAFAF7);');
    expect(theme.textContent).toContain('--_wd-color-accent: var(--wd-color-accent, #2E7D6B);');
    el.setAttribute('theme', 'dark');
    expect(theme.textContent).toContain('--_wd-color-bg: var(--wd-color-bg, #18181C);');
    expect(theme.textContent).toContain('--_wd-color-accent: var(--wd-color-accent, #7FC8B8);');
    el.setAttribute('theme', 'light');
    expect(theme.textContent).toContain('--_wd-color-bg: var(--wd-color-bg, #FAFAF7);');
  });

  it('the theme layer sets color-scheme on .wd-deck per theme (§11.2, issue #85)', () => {
    // The declaration lives in the theme layer, so it tracks
    // the theme exactly like the aliases do — including when
    // the theme changes after construction.
    const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
    document.body.appendChild(el);
    const theme = el.shadowRoot?.querySelector('#wd-theme') as HTMLStyleElement;
    expect(theme.textContent).toContain('color-scheme: light;');
    expect(theme.textContent).not.toContain('color-scheme: dark;');
    el.setAttribute('theme', 'dark');
    expect(theme.textContent).toContain('color-scheme: dark;');
    expect(theme.textContent).not.toContain('color-scheme: light;');
    el.setAttribute('theme', 'light');
    expect(theme.textContent).toContain('color-scheme: light;');
  });

  it('a deck stylesheet can override a theme var without !important (§11.2)', () => {
    const el = createDeck('# Tinted\n\n* Panel.\n\n```css\n.wd-deck { --wd-color-accent: #B00020; }\n```\n');
    const inline = el.shadowRoot?.querySelector('#wd-inline') as HTMLStyleElement;
    expect(inline.textContent).toContain('--wd-color-accent: #B00020');
    expect(inline.textContent).not.toContain('!important');
    // The theme layer's alias reads the public var, so the
    // deck's value is what the chrome resolves — and nothing
    // inline (which would beat any stylesheet rule) sets it
    // instead. jsdom does not compute shadow-DOM stylesheet
    // rules, so the rendered win itself wants a live-demo
    // check; what a test can pin is the mechanism.
    const theme = el.shadowRoot?.querySelector('#wd-theme') as HTMLStyleElement;
    expect(theme.textContent).toContain('--_wd-color-accent: var(--wd-color-accent, #2E7D6B);');
    expect(varOf(el, '--wd-color-accent')).toBe('');
    expect(panelVisible(el, 0)).toBe(true);
  });

  it('a deck stylesheet can re-theme one screen without !important (§11.2)', () => {
    const el = createDeck('# Tinted\n\n* Panel.\n\n```css\n.wd-screen { --wd-color-muted: #B00020; }\n```\n');
    const inline = el.shadowRoot?.querySelector('#wd-inline') as HTMLStyleElement;
    expect(inline.textContent).toContain('.wd-screen');
    expect(inline.textContent).toContain('--wd-color-muted: #B00020');
    expect(inline.textContent).not.toContain('!important');
    // The alias is defined on every element inside .wd-deck, so
    // it re-resolves on the screen from the screen's own public
    // var — the per-screen override reaches the chrome.
    const theme = el.shadowRoot?.querySelector('#wd-theme') as HTMLStyleElement;
    expect(theme.textContent).toContain('.wd-deck, .wd-deck * {');
    expect(panelVisible(el, 0)).toBe(true);
  });

  it('switches to the dark palette from frontmatter theme:', () => {
    const el = createDeck('---\ntheme: dark\n---\n\n# Dark deck\n\n* One panel.\n');
    expect(themeVarOf(el, '--wd-color-bg')).toBe('#18181C');
    expect(themeVarOf(el, '--wd-color-ink')).toBe('#F5F5F0');
    expect(themeVarOf(el, '--wd-color-accent')).toBe('#7FC8B8');
  });

  it('lets the theme attribute override the deck theme', () => {
    const el = createDeck(SAMPLE_DECK);
    el.setAttribute('theme', 'dark');
    expect(themeVarOf(el, '--wd-color-bg')).toBe('#18181C');
  });

  it('switches to each built-in theme from frontmatter theme: (issues #164, #223, #226, #227)', () => {
    // Reworked in #223: ocean went dark (dark panels, very
    // light blue ink), forest became rose, sunset was renamed
    // terracotta (brown ink). Refined in #226: terracotta went
    // dark (dark panels, light cream ink) and monospaced.
    // Reworked in #227: ocean went light again (pale aqua
    // background, sand panels, deep navy ink), from Samir's photo.
    const palettes = {
      ocean: { bg: '#A9DCD8', panel: '#FBF8F0', ink: '#003B52', accent: '#005A7A' },
      rose: { bg: '#FCEEF1', panel: '#FFFFFF', ink: '#6E2440', accent: '#A62B4F' },
      terracotta: { bg: '#3A2413', panel: '#4A2C16', ink: '#FFF3E0', accent: '#E8A06B' },
    } as const;
    for (const [theme, { bg, panel, ink, accent }] of Object.entries(palettes)) {
      const el = createDeck(`---\ntheme: ${theme}\n---\n\n# T\n\n* One panel.\n`);
      expect(themeVarOf(el, '--wd-color-bg')).toBe(bg);
      expect(themeVarOf(el, '--wd-color-panel')).toBe(panel);
      expect(themeVarOf(el, '--wd-color-ink')).toBe(ink);
      expect(themeVarOf(el, '--wd-color-accent')).toBe(accent);
    }
  });

  it('the theme attribute accepts the built-in themes and rejects unknown values (issue #164)', () => {
    const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
    document.body.appendChild(el);
    const theme = el.shadowRoot?.querySelector('#wd-theme') as HTMLStyleElement;
    el.setAttribute('theme', 'rose');
    expect(theme.textContent).toContain('--_wd-color-bg: var(--wd-color-bg, #FCEEF1);');
    expect(theme.textContent).toContain('--_wd-color-accent: var(--wd-color-accent, #A62B4F);');
    el.setAttribute('theme', 'terracotta');
    expect(theme.textContent).toContain('--_wd-color-bg: var(--wd-color-bg, #3A2413);');
    expect(theme.textContent).toContain('--_wd-color-accent: var(--wd-color-accent, #E8A06B);');
    // Unknown → light, never a half-themed layer: the old
    // validation fell back to light too, and the new themes do
    // not change that contract.
    el.setAttribute('theme', 'midnight');
    expect(theme.textContent).toContain('--_wd-color-bg: var(--wd-color-bg, #FAFAF7);');
    expect(theme.textContent).toContain('color-scheme: light;');
  });

  it('a dark screen keeps the dark palette under an ocean deck — class: dark is not the deck theme (issue #164, F3)', () => {
    // The Customize section carries `class: dark`. Under the
    // ocean deck theme the screen still gets the dark class, the
    // deck theme layer still carries the ocean fallbacks, and the
    // static dark-panel rule still pins the dark literals — the
    // class is not the deck theme, even now that ocean itself
    // is light again (issue #227): the wiring is what this pins,
    // not the palettes coinciding — and since ocean is light, a
    // dark screen under it is visibly distinct.
    // jsdom does not compute shadow-DOM stylesheet rules, so the
    // rendered dark panels themselves want a live-demo check;
    // what a test can pin is the wiring.
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(10);
    expect(screenEl(el).classList.contains('dark')).toBe(true);
    expect(themeVarOf(el, '--wd-color-bg')).toBe('#A9DCD8');
    expect(themeVarOf(el, '--wd-color-accent')).toBe('#005A7A');
  });

  it('loads the external stylesheet into the Shadow DOM, in order', async () => {
    const el = createDeck(SAMPLE_DECK);
    await vi.waitFor(() => {
      const ext = el.shadowRoot?.querySelector('#wd-external') as HTMLStyleElement;
      expect(ext.textContent).toContain('.dark');
    });
    // Nothing leaks to the document: no <style> outside the shadow root.
    expect(document.querySelector('style')).toBeNull();
  });

  it('degrades gracefully when a stylesheet cannot be fetched', async () => {
    const el = createDeck('---\nstylesheets:\n  - https://example.com/missing.css\n---\n\n# Still here\n\n* One panel.\n');
    await vi.waitFor(() => {
      expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Still here');
    });
    expect(panelVisible(el, 0)).toBe(true);
    expect(themeVarOf(el, '--wd-color-bg')).toBe('#FAFAF7');
  });

  it('ignores an http: stylesheet and still renders', async () => {
    const el = createDeck('---\nstylesheets:\n  - http://example.com/theme.css\n---\n\n# Still here\n\n* One panel.\n');
    await vi.waitFor(() => {
      expect(screenEl(el).querySelector('.wd-title')?.textContent).toBe('Still here');
    });
    expect(panelVisible(el, 0)).toBe(true);
  });

  it('scopes the inline CSS block to the deck and sanitises it', async () => {
    const el = createDeck('# Styled\n\n* Panel.\n\n```css\n@import url("evil.css");\n.hero { color: red; }\n.wd-panel { display: none; }\n```\n');
    const inline = el.shadowRoot?.querySelector('#wd-inline') as HTMLStyleElement;
    expect(inline.textContent).toContain('.hero');
    expect(inline.textContent).not.toContain('@import');
    expect(inline.textContent).not.toContain('display: none');
    // The panel still renders: the hiding rule was dropped.
    expect(panelVisible(el, 0)).toBe(true);
    // And nothing leaked to the host document.
    expect(document.querySelector('style')).toBeNull();
  });
});

describe('empty deck and scroll cue', () => {
  it('surfaces an empty deck as a state, not a blank page', () => {
    const el = createDeck('');
    expect((el.shadowRoot?.querySelector('.wd-empty') as HTMLElement).hidden).toBe(false);
    expect(screenEl(el).style.display).toBe('none');
  });

  it('shows the scroll cue only when the screen is scrollable and not at the bottom', () => {
    const el = createDeck(SAMPLE_DECK);
    const screen = screenEl(el);
    Object.defineProperty(screen, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(screen, 'clientHeight', { value: 900, configurable: true });
    Object.defineProperty(screen, 'scrollTop', { value: 0, configurable: true });
    screen.dispatchEvent(new window.Event('scroll'));
    expect((el.shadowRoot?.querySelector('.wd-scroll-cue') as HTMLElement).classList.contains('wd-scroll-cue--visible')).toBe(true);
    Object.defineProperty(screen, 'scrollTop', { value: 1100, configurable: true });
    screen.dispatchEvent(new window.Event('scroll'));
    expect((el.shadowRoot?.querySelector('.wd-scroll-cue') as HTMLElement).classList.contains('wd-scroll-cue--visible')).toBe(false);
  });
});

describe('scroll cue next to the pill (§7.4, issue #208)', () => {
  function cueEl(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-scroll-cue') as HTMLElement;
  }

  function cssOf(el: WalkdownDeckElement): string {
    return (el.shadowRoot?.querySelector('#wd-default') as HTMLStyleElement).textContent ?? '';
  }

  it('the cue lives in the controls band, immediately right of the screen-count pill', () => {
    const el = createDeck('# T\n\n* One.\n');
    const controls = el.shadowRoot?.querySelector('.wd-controls') as HTMLElement;
    const center = el.shadowRoot?.querySelector('.wd-controls-center') as HTMLElement;
    const pill = el.shadowRoot?.querySelector('.wd-progress-text') as HTMLElement;
    const cue = cueEl(el);
    // The centre slot is the middle flex item of the row: Prev,
    // then the wrapper, then the visually-hidden description,
    // then Next.
    expect(center.parentElement).toBe(controls);
    expect(center.previousElementSibling?.classList.contains('wd-prev')).toBe(true);
    expect(center.nextElementSibling?.id).toBe('wd-progress-desc');
    // The pill is the wrapper's first child; the cue follows it.
    expect(center.children[0]).toBe(pill);
    expect(pill.nextElementSibling).toBe(cue);
  });

  it('the label is "Scroll" with an inline SVG down chevron', () => {
    const el = createDeck('# T\n\n* One.\n');
    const cue = cueEl(el);
    expect(cue.querySelector('span')?.textContent).toBe('Scroll');
    expect(cue.textContent).not.toContain('for more');
    expect(cue.textContent).not.toContain('↓');
    const svg = cue.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg?.getAttribute('stroke')).toBe('currentColor');
    expect(svg?.querySelector('path')?.getAttribute('d')).toBe('M6 9l6 6 6-6');
    // No trace of the old strip text anywhere in the shipped CSS.
    expect(DEFAULT_CSS).not.toContain('Scroll for more');
  });

  it('the pill stays centred: the cue hangs off the pill, out of the flex flow', () => {
    // jsdom does not lay out, so the centring is pinned at the
    // level it can be: the cue is absolutely positioned off the
    // centre wrapper, whose only in-flow child is the pill — so
    // the wrapper is exactly pill-wide and stays the centred
    // middle slot, and the cue cannot push the pill left.
    const el = createDeck('# T\n\n* One.\n');
    const css = cssOf(el);
    const cueRule = css.slice(css.indexOf('.wd-scroll-cue {'), css.indexOf('.wd-scroll-cue--visible'));
    expect(cueRule).toContain('position: absolute;');
    expect(cueRule).toContain('left: calc(100% + var(--wd-space) * 0.5);');
    expect(cueRule).toContain('top: 50%;');
    const centerRule = css.slice(css.indexOf('.wd-controls-center {'), css.indexOf('.wd-scroll-cue {'));
    expect(centerRule).toContain('position: relative;');
    // The cue is the wrapper's second child, after the pill —
    // and the pill is the wrapper's only in-flow child, because
    // the cue is absolute (above).
    const center = el.shadowRoot?.querySelector('.wd-controls-center') as HTMLElement;
    expect(center.children).toHaveLength(2);
    expect(center.children[0].classList.contains('wd-progress-text')).toBe(true);
    expect(center.children[1]).toBe(cueEl(el));
  });

  it("the cue is the pill's height: the same vertical box, token for token", () => {
    const el = createDeck('# T\n\n* One.\n');
    const css = cssOf(el);
    const cueRule = css.slice(css.indexOf('.wd-scroll-cue {'), css.indexOf('.wd-scroll-cue--visible'));
    // Both pill rules together carry the pill's vertical box: the
    // base rule has the font size, padding and border; the
    // .wd-controls override adds the line-height.
    const pillRules = css.slice(
      css.indexOf('.wd-progress-text {'),
      css.indexOf('.wd-progress-text[aria-expanded="true"]'),
    );
    // Same font size and line-height, same vertical padding, same
    // 1px border — so under the shared border-box the two boxes
    // are the same height at every width and zoom. The cue's
    // border is transparent: bare text, not a second chip.
    for (const decl of [
      'font-size: var(--wd-font-small);',
      'line-height: 1;',
      'padding: calc(var(--wd-space) * 0.25)',
    ]) {
      expect(cueRule).toContain(decl);
      expect(pillRules).toContain(decl);
    }
    expect(cueRule).toContain('border: 1px solid transparent;');
    expect(pillRules).toContain('border: 1px solid var(--_wd-color-border);');
    // And the cue carries no chip of its own: no background, no radius.
    expect(cueRule).not.toContain('background:');
    expect(cueRule).not.toContain('border-radius');
  });

  it('the strip is gone: no full-width cue, no fade, no end-note lift', () => {
    const css = DEFAULT_CSS;
    expect(css).not.toContain('.wd-deck--end .wd-scroll-cue');
    expect(css).not.toContain('wd-deck--end');
    expect(css).not.toContain('linear-gradient(to bottom, transparent, var(--_wd-color-bg) 80%)');
    expect(css).not.toContain('linear-gradient(to bottom, transparent, #18181C 80%)');
    const el = createDeck('# T\n\n* One.\n');
    const cueRule = cssOf(el).slice(cssOf(el).indexOf('.wd-scroll-cue {'), cssOf(el).indexOf('.wd-scroll-cue--visible'));
    expect(cueRule).not.toContain('bottom: var(--wd-reserve-bottom);');
    expect(cueRule).not.toContain('left: 0;');
    expect(cueRule).not.toContain('right: 0;');
  });

  it('at the end of a long last screen the cue and the end note are both visible, with no lift', () => {
    const long = 'word '.repeat(60);
    // The last screen reveals stepwise (without a marker it would
    // be a single step, and there would be no long last screen to
    // scroll — totalSteps would be 2, not 5).
    const el = createDeck(`# First\n\n* One.\n\n***\n\n<!-- reveal: step -->\n\n# Last\n\n* ${long}\n* ${long}\n* ${long}\n* ${long}\n`);
    el.goToEnd();
    expect(progressText(el)).toBe('2 / 2');
    const screen = screenEl(el);
    Object.defineProperty(screen, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(screen, 'clientHeight', { value: 600, configurable: true });
    Object.defineProperty(screen, 'scrollTop', { value: 0, configurable: true });
    screen.dispatchEvent(new window.Event('scroll'));
    // The end note shows (last step) and the cue shows (scrollable,
    // not at the bottom). They cannot overlap any more: the note
    // sits above the controls band and the cue sits inside it, so
    // the lift — and the wd-deck--end class that drove it — are gone.
    expect((el.shadowRoot?.querySelector('.wd-end-note') as HTMLElement).hidden).toBe(false);
    expect(cueEl(el).classList.contains('wd-scroll-cue--visible')).toBe(true);
    expect(deckEl(el).classList.contains('wd-deck--end')).toBe(false);
  });

  it('the cue stays visible with the pill while the bar is idle', () => {
    const el = createDeck(SAMPLE_DECK);
    // The deck starts idle under `auto` (issue #169): the bar is
    // hidden from the first paint.
    expect(deckEl(el).classList.contains('wd-deck--idle')).toBe(true);
    const screen = screenEl(el);
    Object.defineProperty(screen, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(screen, 'clientHeight', { value: 900, configurable: true });
    Object.defineProperty(screen, 'scrollTop', { value: 0, configurable: true });
    screen.dispatchEvent(new window.Event('scroll'));
    expect(cueEl(el).classList.contains('wd-scroll-cue--visible')).toBe(true);
    // The idle-hide rule names only the three buttons — the cue
    // is not in it, so it stays with the pill while idle.
    expect(DEFAULT_CSS).not.toContain('.wd-deck--idle .wd-controls .wd-scroll-cue');
    expect(DEFAULT_CSS).not.toContain('.wd-deck--idle .wd-scroll-cue');
  });

  it('the cue is not a tap target, and the pill still opens the menu', () => {
    const el = createDeck(SAMPLE_DECK);
    const cue = cueEl(el);
    expect(cue.getAttribute('aria-hidden')).toBe('true');
    const css = cssOf(el);
    const cueRule = css.slice(css.indexOf('.wd-scroll-cue {'), css.indexOf('.wd-scroll-cue--visible'));
    expect(cueRule).toContain('pointer-events: none;');
    const pill = el.shadowRoot?.querySelector('.wd-progress-text') as HTMLButtonElement;
    pill.click();
    expect(deckEl(el).classList.contains('wd-deck--nav-open')).toBe(true);
    expect(pill.getAttribute('aria-expanded')).toBe('true');
  });
});

describe('top-left alignment and content-fit (design-policies §2.2)', () => {
  it('panels, title and section label are top- and left-aligned', () => {
    const el = createDeck('# Title\n\n* One.\n* Two.\n');
    // jsdom does not apply Shadow DOM stylesheets to computed
    // style, so the rules are asserted on the text of the
    // <style> the element actually renders with — the shipped
    // CSS, not a copy of it.
    const styleEl = el.shadowRoot?.querySelector('#wd-default') as HTMLStyleElement;
    const css = styleEl.textContent ?? '';
    expect(css).toContain('.wd-panels {');
    expect(css).toContain('margin: 0;\n  align-content: start;');
    expect(css).toContain('.wd-title {');
    expect(css).not.toContain('margin: 0 auto var(--wd-gap-title);');
    expect(css).not.toContain('align-content: center;');
    expect(css).not.toContain('.wd-screen--scrolling .wd-panels');
    expect(DEFAULT_CSS).toContain('align-content: start;');
  });

  it('the hero keeps its centred title treatment', () => {
    const el = createDeck('# Hero\n\n* Only panel.\n');
    expect(screenEl(el).classList.contains('wd-screen--hero')).toBe(true);
    expect(DEFAULT_CSS).toContain('.wd-screen--hero .wd-title');
    expect(DEFAULT_CSS).toContain('.wd-screen--hero .wd-panel');
  });

  it('the measurement pass shrinks overflowing content to the floor and shows the scroll cue', () => {
    const long = 'word '.repeat(400);
    const el = createDeck(`# Long\n\n* ${long}\n`);
    const screen = screenEl(el);
    // jsdom reports no layout: pretend the screen overflows at any size.
    Object.defineProperty(screen, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(screen, 'clientHeight', { value: 600, configurable: true });
    Object.defineProperty(screen, 'scrollTop', { value: 0, configurable: true });
    el.setContainerSize(1440, 900);
    expect(varOf(el, '--wd-font-body')).toBe('14px');
    // Code shrinks with the body to the floor (§7.3, #136).
    expect(varOf(el, '--wd-font-code')).toBe('14px');
    expect(screen.classList.contains('wd-screen--scrolling')).toBe(true);
    expect((el.shadowRoot?.querySelector('.wd-scroll-cue') as HTMLElement).classList.contains('wd-scroll-cue--visible')).toBe(true);
    // The measuring class is removed again after the pass — it
    // must never leak into the rendered screen.
    expect(screen.classList.contains('wd-screen--measuring')).toBe(false);
  });

  it('the measurement pass shrinks code in lockstep with the body', () => {
    const el = createDeck('# Short\n\n* One short bullet.\n');
    const screen = screenEl(el);
    // jsdom reports no layout: pretend the screen overflows
    // while the body is above 26px, then fits — the pass
    // stops mid-way instead of running to the floor.
    Object.defineProperty(screen, 'scrollHeight', {
      get() {
        const body = parseFloat(varOf(el, '--wd-font-body')) || 80;
        return body > 26 ? 2000 : 400;
      },
      configurable: true,
    });
    Object.defineProperty(screen, 'clientHeight', { value: 600, configurable: true });
    Object.defineProperty(screen, 'scrollTop', { value: 0, configurable: true });
    el.setContainerSize(1440, 900);
    // Body shrinks 80 → 26 one pixel at a time; code follows
    // at 0.85× instead of staying at its fitted 68px — code
    // must never end up larger than the body it sits in.
    expect(varOf(el, '--wd-font-body')).toBe('26px');
    expect(varOf(el, '--wd-font-code')).toBe('22.1px');
    expect(screen.classList.contains('wd-screen--measuring')).toBe(false);
  });

  it('the measurement pass shrinks a screen that overflows horizontally only (issue #143)', () => {
    const el = createDeck('# Short\n\n* One short bullet.\n');
    const screen = screenEl(el);
    // Vertically the screen fits — but horizontally it does
    // not: a word wider than the panel clips sideways, and
    // the old pass only checked vertical overflow, so it never
    // shrank (the hero's "Walkdown" at 92px did exactly that).
    // Pretend the screen is horizontally overflowing while
    // the body is above 50px, then fits — the pass stops
    // mid-way instead of running to the floor.
    Object.defineProperty(screen, 'scrollHeight', { value: 400, configurable: true });
    Object.defineProperty(screen, 'clientHeight', { value: 600, configurable: true });
    Object.defineProperty(screen, 'scrollWidth', {
      get() {
        const body = parseFloat(varOf(el, '--wd-font-body')) || 80;
        return body > 50 ? 2000 : 300;
      },
      configurable: true,
    });
    Object.defineProperty(screen, 'clientWidth', { value: 600, configurable: true });
    Object.defineProperty(screen, 'scrollTop', { value: 0, configurable: true });
    el.setContainerSize(1440, 900);
    // Body shrinks 80 → 50 one pixel at a time on the
    // horizontal overflow alone; code follows at 0.85×.
    expect(varOf(el, '--wd-font-body')).toBe('50px');
    expect(varOf(el, '--wd-font-code')).toBe('42.5px');
    expect(screen.classList.contains('wd-screen--measuring')).toBe(false);
  });

  it('the measurement pass shrinks a panel that overflows while the screen does not (issue #178)', () => {
    const el = createDeck('# Short\n\n* One short bullet.\n');
    const screen = screenEl(el);
    const panel = panels(el)[0] as HTMLElement;
    // The screen fits — vertically and horizontally — but
    // the panel does not: a word wider than the card spills
    // past it while staying inside the viewport (the grid is
    // minmax(0, 1fr) and the panel is min-width: 0, so the
    // panel never pushes the screen wide), and the old pass
    // only checked the screen, so it never shrank — the
    // hero's "Walkdown" spilling off its card did exactly
    // that. Pretend the panel overflows while the body is
    // above 50px, then fits — the pass stops mid-way instead
    // of running to the floor.
    Object.defineProperty(screen, 'scrollHeight', { value: 400, configurable: true });
    Object.defineProperty(screen, 'clientHeight', { value: 600, configurable: true });
    Object.defineProperty(screen, 'scrollWidth', { value: 300, configurable: true });
    Object.defineProperty(screen, 'clientWidth', { value: 600, configurable: true });
    Object.defineProperty(panel, 'scrollWidth', {
      get() {
        const body = parseFloat(varOf(el, '--wd-font-body')) || 80;
        return body > 50 ? 2000 : 300;
      },
      configurable: true,
    });
    Object.defineProperty(panel, 'clientWidth', { value: 300, configurable: true });
    Object.defineProperty(screen, 'scrollTop', { value: 0, configurable: true });
    el.setContainerSize(1440, 900);
    // Body shrinks 80 → 50 one pixel at a time on the panel
    // overflow alone; code follows at 0.85×.
    expect(varOf(el, '--wd-font-body')).toBe('50px');
    expect(varOf(el, '--wd-font-code')).toBe('42.5px');
    expect(screen.classList.contains('wd-screen--measuring')).toBe(false);
  });

  it('the sample deck hero fits its heading at 42.6px on a 390px phone (issue #178)', () => {
    // The live defect, on the real deck: the hero's h2
    // "Walkdown" (8 chars at 1.25em bold) is the binding
    // word, not "presentation" (12 chars at body size) —
    // 10 effective chars at the 0.65em bold advance beats
    // 12 at 0.5em. At 42.6px the panel renders at 49px and
    // the h2 at 61.2px, where "Walkdown" is 303.7px in Inter
    // Bold and 297.5px in Open Sans Bold — inside the
    // 318.8px content width either way.
    const el = createDeck(SAMPLE_DECK);
    el.setContainerSize(390, 844);
    expect(varOf(el, '--wd-font-body')).toBe('42.6px');
    expect(progressText(el)).toBe('1 / 29');
  });

  it('a heading caps the fit on a generic screen, not just a hero (issue #178)', () => {
    // Three panels at 1440px. Without the heading the fit
    // is 42.9px — the 16-char body word bounds it. With the
    // same 16-char word as an h2, it is 20 effective chars
    // at the bold advance and the fit is 26.4px. (Both are
    // lower than the #178 values, 45.6px / 28.1px, because
    // the wider panel padding from #138 narrows the content
    // width the word caps are computed against, 365.3px →
    // 352.5px — and the scaling audit (#213) narrows it
    // further, to 343.5px, by letting the screen padding
    // grow past 48px.)
    const withHeading = createDeck(
      '# Mixed\n\n## A verylongwordhere\n\nSome body text here.\n\n* Second panel here.\n\n* Third panel here.\n',
    );
    expect(varOf(withHeading, '--wd-font-body')).toBe('26.4px');
    const withoutHeading = createDeck(
      '# Mixed\n\nA verylongwordhere\n\nSome body text here.\n\n* Second panel here.\n\n* Third panel here.\n',
    );
    expect(varOf(withoutHeading, '--wd-font-body')).toBe('42.9px');
  });

  it('the layout re-runs when the webfonts settle (issue #143)', async () => {
    // The first layout can run before Inter (display=swap)
    // loads, so the fit and the measurement pass run against
    // the fallback font's metrics — and nothing re-checked
    // them once Inter arrived. When document.fonts.ready
    // resolves, the layout re-runs from scratch. jsdom has
    // no document.fonts, so stub it with a controllable
    // promise — and prove the re-run by changing the root
    // font size after the first layout (nothing else re-runs
    // it: jsdom fires no ResizeObserver): the fit must pick
    // up the new root only after the fonts settle.
    let resolveFonts!: () => void;
    const ready = new Promise<void>((resolve) => {
      resolveFonts = resolve;
    });
    Object.defineProperty(document, 'fonts', { value: { ready }, configurable: true });
    try {
      const el = createDeck('# Short\n\n* One short bullet.\n');
      expect(varOf(el, '--wd-font-body')).toBe('80px');
      document.documentElement.style.fontSize = '20px';
      // The root changed but no layout re-ran yet.
      expect(varOf(el, '--wd-font-body')).toBe('80px');
      resolveFonts();
      await ready;
      await new Promise((r) => setTimeout(r, 0));
      // The fonts settled, so the layout re-ran and the fit
      // picked up the 20px root: 100px, not 80px.
      expect(varOf(el, '--wd-font-body')).toBe('100px');
    } finally {
      document.documentElement.style.fontSize = '';
      // jsdom has no document.fonts of its own: remove the stub.
      delete (document as unknown as Record<string, unknown>).fonts;
    }
  });

  it('the measurement pass leaves a fitting screen at its fitted size', () => {
    const el = createDeck('# Short\n\n* One short bullet.\n');
    const screen = screenEl(el);
    Object.defineProperty(screen, 'scrollHeight', { value: 400, configurable: true });
    Object.defineProperty(screen, 'clientHeight', { value: 600, configurable: true });
    el.setContainerSize(1440, 900);
    // One short panel fits at the 80px ceiling.
    expect(varOf(el, '--wd-font-body')).toBe('80px');
    expect(varOf(el, '--wd-font-code')).toBe('68px');
  });

  it('the fitted size is fixed for the screen: total content sets it from the first step', () => {
    const long = 'word '.repeat(120);
    // The reveal marker goes at the top of the screen, before
    // the title (spec §4.1: top-of-screen markers only).
    const el = createDeck(`<!-- reveal: step -->\n\n# Mixed\n\n* Short.\n\n* ${long}\n`);
    // The fit is computed from the TOTAL content (short + long),
    // once, at the first step — 25.7px, not the 80px ceiling
    // the first panel alone would allow. (The wider columns
    // from the removed 1200px cap — 655.6px here, not 586px —
    // lift the fit; 25.7px, not the 26.2px from before the
    // scaling audit (#213): the audit lets the title gap grow
    // to 42px and the bottom reserve to 97.2px, which together
    // shrink the available height by 12px. 25.7px, not the
    // 27.9px from before #143: the honest estimator counts
    // the content width inside the panel padding — 582px, not
    // 655.6px — so the long panel needs more lines. The
    // width-aware reserve fallback — the jsdom reserve is
    // 97.2px, not 68px — is already in that number.)
    // Revealing the long panel must not change it.
    expect(varOf(el, '--wd-font-body')).toBe('25.7px');
    expect(panelVisible(el, 0)).toBe(true);
    expect(panelVisible(el, 1)).toBe(false);
    el.next();
    expect(varOf(el, '--wd-font-body')).toBe('25.7px');
    expect(panelVisible(el, 0)).toBe(true);
    expect(panelVisible(el, 1)).toBe(true);
  });

  it('the fit reserves the bottom controls: a screen that fits the full viewport fits smaller with the reserve', () => {
    // ~950 characters in one panel fits the 900px viewport at
    // 20.5px without the reserve — but the fit shrinks once the
    // controls' height + clearance is reserved (97.2px in
    // jsdom, where the controls have no layout to measure:
    // the width-aware fallback height, 88px at the 1440px
    // fallback width, + 9.2px half-space — 83.2px + 8px before
    // the scaling audit, #213, let the space unit grow past
    // 16px). (18.7px with the
    // reserve, 20.5px without — not the 31px / 33.5px from
    // before #143: a one-panel screen is a hero, so the fit
    // now runs against the 720px hero box at the 1.15×
    // rendered size instead of the 1344px column at 1×.)
    const el = createDeck(`# One\n\n* ${'word '.repeat(190)}\n`);
    expect(varOf(el, '--wd-reserve-bottom')).toBe('97.2px');
    const size = parseFloat(varOf(el, '--wd-font-body'));
    expect(size).toBeCloseTo(18.7, 1);
    expect(size).toBeLessThan(20.5);
    expect(size).toBeGreaterThan(14);
  });

  it('the screen clears the bottom controls and the measurement sees the full screen', () => {
    const el = createDeck('# Short\n\n* One short bullet.\n');
    const styleEl = el.shadowRoot?.querySelector('#wd-default') as HTMLStyleElement;
    const css = styleEl.textContent ?? '';
    // The clearance is a trailing in-flow spacer, not bottom
    // padding on the screen (issue #38: Safari does not count
    // end padding toward a flex container's scrollable
    // overflow, so padding let the last panel sit under the
    // controls at max scroll).
    expect(css).toContain('height: calc(var(--wd-space-screen-y) + var(--wd-reserve-bottom));');
    expect(css).not.toContain('var(--wd-reserve-bottom, 64px)');
    expect(css).toContain('.wd-screen--measuring .wd-panel[hidden]');
    expect(css).toContain('display: block; visibility: hidden;');
  });
});

describe('root font size scaling (§7.3, issue #76)', () => {
  // The root font size is global test state: restore it after
  // every test in this block so no other test sees a 20px root.
  afterEach(() => {
    document.documentElement.style.fontSize = '';
  });

  it('a larger root scales the fitted deck type proportionally', () => {
    document.documentElement.style.fontSize = '20px';
    const el = createDeck('# Short\n\n* One short bullet.\n');
    // One short panel fits at the ceiling at both roots:
    // 80px at the 16px default, 100px at the 20px root.
    expect(varOf(el, '--wd-font-body')).toBe('100px');
    expect(varOf(el, '--wd-font-floor')).toBe('17.5px');
    expect(varOf(el, '--wd-font-small')).toBe('17.5px');
  });

  it('the default root is unchanged', () => {
    const el = createDeck('# Short\n\n* One short bullet.\n');
    expect(varOf(el, '--wd-font-body')).toBe('80px');
    expect(varOf(el, '--wd-font-floor')).toBe('14px');
  });

  it('a smaller root is clamped to the default sizes', () => {
    document.documentElement.style.fontSize = '12px';
    const el = createDeck('# Short\n\n* One short bullet.\n');
    expect(varOf(el, '--wd-font-body')).toBe('80px');
    expect(varOf(el, '--wd-font-floor')).toBe('14px');
  });

  it('the measurement pass stops at the scaled floor', () => {
    document.documentElement.style.fontSize = '20px';
    const el = createDeck('# Short\n\n* One short bullet.\n');
    const screen = screenEl(el);
    // jsdom reports no layout: pretend the screen overflows at any size.
    Object.defineProperty(screen, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(screen, 'clientHeight', { value: 600, configurable: true });
    Object.defineProperty(screen, 'scrollTop', { value: 0, configurable: true });
    el.setContainerSize(1440, 900);
    // The pass shrinks 1px at a time but never below the
    // scaled 17.5px floor.
    expect(varOf(el, '--wd-font-body')).toBe('17.5px');
    expect(screen.classList.contains('wd-screen--measuring')).toBe(false);
  });
});

describe('viewport-relative chrome (audit C1–C12)', () => {
  // jsdom does not apply Shadow DOM stylesheets to computed
  // style, so the rules are asserted on the text of the
  // <style> the element actually renders with — the shipped
  // CSS, not a copy of it (same approach as the alignment tests).
  function cssOf(el: WalkdownDeckElement): string {
    const styleEl = el.shadowRoot?.querySelector('#wd-default') as HTMLStyleElement;
    return styleEl.textContent ?? '';
  }

  it('host min-height never exceeds the container (C1)', () => {
    const el = createDeck('# T\n\n* One.\n');
    expect(cssOf(el)).toContain('min-height: min(240px, 100%);');
    expect(cssOf(el)).not.toMatch(/min-height: 240px;/);
  });

  it('panel shadow follows the §4.1 clamp formula (C2)', () => {
    // The blur is the --wd-shadow-blur token (issue #213):
    // the stylesheet interpolates the generated constants,
    // so the shipped clamp is pinned to them, not to a
    // hand-written literal — the old hardcoded 16px cap
    // stopped the shadow growing at 1200px.
    const el = createDeck('# T\n\n* One.\n');
    expect(cssOf(el)).toContain(
      `box-shadow: 0 0 clamp(${SHADOW_BLUR_MIN_PX}px, ${SHADOW_BLUR_VW}vw + ${SHADOW_BLUR_PX}px, ${SHADOW_BLUR_MAX_PX}px) rgb(0 0 0 / 0.06);`,
    );
    expect(SHADOW_BLUR_MAX_PX).toBe(44);
    expect(cssOf(el)).not.toContain('box-shadow: 0 1px 2px');
  });

  it('the half-radius element is half the panel radius (issue #135)', () => {
    // Panels read the computed var; the half-radius element
    // derives from it, so the relationship survives the new
    // radius function unchanged.
    expect(DEFAULT_CSS).toContain('border-radius: var(--wd-radius-panel);');
    expect(DEFAULT_CSS).toContain('border-radius: calc(var(--wd-radius-panel) / 2);');
  });

  it('inline code radius is em-based (C3)', () => {
    expect(DEFAULT_CSS).toContain('border-radius: 0.25em;');
    expect(DEFAULT_CSS).not.toContain('border-radius: 4px;');
  });

  it('enter-animation travel is em-based (C4)', () => {
    // Issue #168 doubled the travel (panels 1em -> 2em, screens
    // 0.75em -> 1.5em); the em basis and the no-px rule are unchanged.
    expect(DEFAULT_CSS).toContain('translateY(0.5em)');
    expect(DEFAULT_CSS).toContain('translateX(2em)');
    expect(DEFAULT_CSS).toContain('translateX(-2em)');
    expect(DEFAULT_CSS).toContain('translateX(1.5em)');
    expect(DEFAULT_CSS).toContain('translateX(-1.5em)');
    expect(DEFAULT_CSS).not.toContain('translateY(10px)');
    expect(DEFAULT_CSS).not.toContain('translateX(24px)');
    expect(DEFAULT_CSS).not.toContain('translateX(-24px)');
    expect(DEFAULT_CSS).not.toContain('translateX(16px)');
    expect(DEFAULT_CSS).not.toContain('translateX(-16px)');
  });

  it('scroll cue height and padding derive from tokens (C5, C6)', () => {
    const el = createDeck('# T\n\n* One.\n');
    const css = cssOf(el);
    const cueRule = css.slice(css.indexOf('.wd-scroll-cue {'), css.indexOf('.wd-scroll-cue--visible'));
    // The strip's fixed height is gone with the strip (issue #208):
    // the cue's height now comes from the same tokens as the pill —
    // small font, quarter-space vertical padding, 1px border — so it
    // matches the pill at every width and zoom without a number.
    expect(cueRule).toContain('font-size: var(--wd-font-small);');
    expect(cueRule).toContain('padding: calc(var(--wd-space) * 0.25) 0;');
    expect(cueRule).toContain('border: 1px solid transparent;');
    expect(cueRule).not.toContain('height: 24px;');
    expect(cueRule).not.toContain('padding: 4px');
    expect(css).not.toContain('height: calc(var(--wd-font-small) * 2 + var(--wd-space));');
  });

  it('control buttons derive from the clamp, with a 44px touch floor (C7, C8)', () => {
    const el = createDeck('# T\n\n* One.\n');
    const css = cssOf(el);
    expect(css).toContain('--wd-control-size: clamp(44px, 3vw + 8px, 56px);');
    expect(css).toContain('width: var(--wd-control-size);');
    expect(css).toContain('height: var(--wd-control-size);');
    // The chevron SVG sizes off the same clamp (issue #145):
    // 0.4x the button, constant across screens — the old
    // 1.25em glyph sizing (100px in a 44px button on the hero
    // screen) is gone. The assertion is scoped to the button
    // rule: `font-size: 1.25em` now legitimately lives on
    // `.wd-panel h2` (issue #178), so a whole-stylesheet
    // absence check would be wrong.
    expect(css).toContain('width: calc(var(--wd-control-size) * 0.4);');
    const buttonRule = /\.wd-controls button \{[^}]*\}/.exec(css);
    expect(buttonRule).not.toBeNull();
    expect(buttonRule![0]).not.toContain('font-size');
    expect(css).not.toContain('font-size: 20px;');
    expect(css).not.toContain('width: 40px;');
    expect(css).not.toContain('height: 40px;');
  });

  it('progress pill padding derives from the space token (C9)', () => {
    expect(DEFAULT_CSS).toContain('padding: calc(var(--wd-space) * 0.25) var(--wd-space);');
    expect(DEFAULT_CSS).not.toContain('padding: 2px 10px;');
  });

  it('end note clears the controls band; the button keeps token-based padding (C10, C11)', () => {
    const el = createDeck('# T\n\n* One.\n');
    const css = cssOf(el);
    // The note sits at the bottom reserve; the fallback is the
    // single definition on .wd-deck (control size + 2.5× space),
    // and the note only reads the var.
    expect(css).toContain('bottom: var(--wd-reserve-bottom);');
    expect(varOf(el, '--wd-reserve-bottom')).not.toBe('');
    expect(css).not.toContain('bottom: 56px;');
    // The note itself is unstyled positioning only — no pill
    // padding of its own — while the button keeps its
    // token-based padding (a quarter space unit vertically).
    const note = /\.wd-end-note \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(note).not.toContain('padding');
    expect(css).toContain('padding: calc(var(--wd-space) * 0.25) var(--wd-space);');
    expect(css).not.toContain('padding: 4px 12px;');
  });

  it('bottom-controls clearance is half the space unit (C12)', () => {
    // jsdom has no layout, so the controls measure 0 and the
    // reserve is the width-aware fallback controls height +
    // clearance: 60px + 4px at phone width (space 8px),
    // 88px + 9.2px at desktop (space 18.4px — 83.2px + 8px
    // before the scaling audit, #213, let the space unit
    // grow past 16px). The clearance is
    // space/2 at both widths — it scales with the screen
    // instead of a fixed 8px — and the reserve clears the
    // fallback controls height at each width (the old flat
    // 60px fallback under-cleared above 400px; the width-aware
    // fallback is the same formula as the CSS one).
    for (const [w, h, reserve, controlsHeight] of [
      [360, 640, 64, 60],
      [1440, 900, 97.2, 88],
    ] as const) {
      const el = createDeck('# T\n\n* One.\n');
      el.setContainerSize(w, h);
      const space = parseFloat(varOf(el, '--wd-space'));
      const got = parseFloat(varOf(el, '--wd-reserve-bottom'));
      expect(got).toBe(reserve);
      expect(got - controlsHeight).toBeCloseTo(space / 2, 5);
      expect(got).toBeGreaterThanOrEqual(controlsHeight);
    }
  });

  it('end-note clearance beats the controls height at phone and desktop widths (C8, C10, C12)', () => {
    // Evaluate the shipped formulas: --wd-space comes from the
    // layout engine for the container (the deck fills the window
    // in the demo, so container width is the viewport width);
    // --wd-control-size is the clamp in the shipped CSS.
    const m = /--wd-control-size: clamp\(([\d.]+)px, ([\d.]+)vw \+ ([\d.]+)px, ([\d.]+)px\);/.exec(DEFAULT_CSS);
    expect(m).not.toBeNull();
    const [cMin, cVw, cAdd, cMax] = [m![1], m![2], m![3], m![4]].map(Number);
    const clampPx = (w: number): number =>
      Math.min(cMax, Math.max(cMin, (cVw * w) / 100 + cAdd));
    for (const w of [360, 1440, 1920]) {
      const el = createDeck('# T\n\n* One.\n');
      el.setContainerSize(w, 900);
      const space = parseFloat(varOf(el, '--wd-space'));
      const btn = clampPx(w);
      // Controls height = button + top/bottom padding (both --wd-space);
      // end-note bottom = button + 2.5× space, i.e. half a space unit
      // of clearance (C12) above the controls band.
      const controls = btn + 2 * space;
      const bottom = btn + 2.5 * space;
      expect(btn).toBeGreaterThanOrEqual(44);
      expect(bottom).toBeGreaterThan(controls);
      expect(bottom - controls).toBeCloseTo(0.5 * space, 5);
    }
  });
});

describe('chevron buttons (issue #145)', () => {
  function chevronButton(el: WalkdownDeckElement, cls: string): HTMLButtonElement {
    return el.shadowRoot?.querySelector(`.${cls}`) as HTMLButtonElement;
  }

  it('the chevrons are inline SVGs, not text glyphs, and the buttons keep their accessible names', () => {
    // The ‹ › text glyphs sat low in their circles: a glyph's
    // vertical position depends on the font's metrics, and the
    // glyph was sized 1.25em of the fitted body — 100px in a
    // 44px button on the hero screen. The chevron is now an
    // inline SVG (precise geometry, no font metrics), sized
    // off the button (see styles.test.ts).
    const el = createDeck('# T\n\n* One.\n');
    for (const [cls, label, d] of [
      ['wd-prev', 'Previous step', 'M15 5 8 12l7 7'],
      ['wd-next', 'Next step', 'M9 5l7 7-7 7'],
    ] as const) {
      const btn = chevronButton(el, cls);
      expect(btn.getAttribute('aria-label')).toBe(label);
      // No text at all — the accessible name is exactly the
      // label, with nothing else for a screen reader to read.
      expect(btn.textContent?.trim()).toBe('');
      const svg = btn.querySelector('svg');
      expect(svg).not.toBeNull();
      // Decorative: hidden from assistive technology (the
      // icons guide: mark decorative SVGs aria-hidden and give
      // the containing control its own accessible name).
      expect(svg!.getAttribute('aria-hidden')).toBe('true');
      expect(svg!.getAttribute('viewBox')).toBe('0 0 24 24');
      // The chevron points the right way: prev left, next right.
      expect(svg!.querySelector('path')?.getAttribute('d')).toBe(d);
      // currentColor, so the chevron follows the button's ink
      // (and its contrast) in both themes.
      expect(svg!.getAttribute('stroke')).toBe('currentColor');
    }
  });

  it('the chevron still navigates: clicking prev / next walks the deck', () => {
    // A stepwise screen: two panels, two steps.
    const el = createDeck('<!-- reveal: step -->\n\n# T\n\n* One.\n\n* Two.\n');
    expect(progressText(el)).toBe('1 / 1');
    chevronButton(el, 'wd-next').click();
    expect(progressText(el)).toBe('1 / 1');
    chevronButton(el, 'wd-prev').click();
    expect(progressText(el)).toBe('1 / 1');
  });
});

describe('navigation menu (§6.6)', () => {
  function indicator(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-progress-text') as HTMLButtonElement;
  }
  function menu(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-nav-menu') as HTMLElement;
  }
  function menuItems(el: WalkdownDeckElement): HTMLAnchorElement[] {
    return [...(el.shadowRoot?.querySelectorAll('.wd-nav-menu-item') as NodeListOf<HTMLAnchorElement>)];
  }
  function menuLabels(el: WalkdownDeckElement): string[] {
    return menuItems(el).map((b) => b.textContent ?? '');
  }
  function shadowActive(el: WalkdownDeckElement): Element | null {
    return el.shadowRoot?.activeElement ?? null;
  }
  function nextBtn(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-next') as HTMLButtonElement;
  }
  function focusIn(target: Element): void {
    // jsdom's .focus() does not dispatch focusin, so dispatch the
    // composed event the browser delivers (same pattern as the
    // F1/F6 tests: bubbles + composed, so it crosses the shadow
    // boundary and reaches the document listener).
    target.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true, composed: true }));
  }
  function focusOut(from: Element, relatedTarget: EventTarget | null): void {
    // jsdom's .focus() does not dispatch focusout either, so
    // dispatch the composed event the browser delivers on a
    // Tab-out: it bubbles to the shadow root, where the
    // overlays' exit handler reads the destination from
    // `relatedTarget` (issue #268).
    from.dispatchEvent(
      new window.FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: relatedTarget as EventTarget }),
    );
  }

  // Dispatch a keydown on the focused menu item (or the menu itself),
  // composed so the event crosses the shadow boundary to the host's walk
  // handler — exactly like a real keypress. Without `composed: true` the
  // host handler would never fire in jsdom and the "host skips the key"
  // assertions below would be vacuous.
  function menuKey(el: WalkdownDeckElement, keyName: string): void {
    const target = shadowActive(el) ?? menu(el);
    target.dispatchEvent(new window.KeyboardEvent('keydown', { key: keyName, bubbles: true, composed: true, cancelable: true }));
  }

  it('the screen count is a button with menu semantics; the menu is hidden by default', () => {
    const el = createDeck(SAMPLE_DECK);
    const btn = indicator(el);
    expect(btn.tagName).toBe('BUTTON');
    expect(btn.type).toBe('button');
    expect(btn.getAttribute('aria-haspopup')).toBe('menu');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.getAttribute('aria-controls')).toBe('wd-nav-menu');
    expect(menu(el).hidden).toBe(true);
    expect(menu(el).getAttribute('role')).toBe('menu');
  });

  it('clicking the indicator opens the menu with View markdown, All screens, First, every Section by name, Last — and focuses the current Section (issue #359)', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('true');
    expect(menuLabels(el)).toEqual([
      'View markdown (M)',
      'All screens (O)',
      'First screen (Home)',
      'Intro',
      'How it works',
      'Walking',
      'Customize',
      'Examples',
      'Themes',
      'Layout',
      'Last screen (End)',
    ]);
    // "View markdown (M)" (first, issue #359) and "All
    // screens (O)" (second) are real buttons (they enter
    // Markdown mode / open the grid, issues #329/#328);
    // every jump item after them is a real anchor.
    expect(menuItems(el)[0]?.tagName).toBe('BUTTON');
    expect(menuItems(el)[1]?.tagName).toBe('BUTTON');
    for (const item of menuItems(el).slice(2)) {
      expect(item.tagName).toBe('A');
    }
    for (const item of menuItems(el)) {
      expect(item.getAttribute('role')).toBe('menuitem');
    }
    // Jump items are real anchors to the deep link (§1.4): the
    // first step of each screen, the last screen's last step
    // for "Last screen" (the same as End, §6.2) — no handler
    // of any kind on an item (issue #287).
    expect(menuItems(el).slice(2).map((a) => a.getAttribute('href'))).toEqual([
      '#/1/1',
      '#/1/1',
      '#/4/1',
      '#/8/1',
      '#/11/1',
      '#/17/1',
      '#/24/1',
      '#/28/1',
      '#/29/3',
    ]);
    // At the start the current Section is "Intro", and focus moved to it.
    expect(shadowActive(el)?.textContent).toBe('Intro');
  });

  it('items are finger-sized, and the current item is a background highlight only — no border, ocean-green tint', () => {
    // Type clearly above the 14px small size (1rem = 16px at
    // the default root, 1.25rem = 20px max); at least 48px
    // tall, a touch above the settled 44px touch floor (C8).
    // The type clamp is rem + vw — font-relative, so it
    // follows the user's root font size (§7.3); the min-height
    // clamp is a dimension, not type, so it stays px/vw.
    expect(DEFAULT_CSS).toContain('font-size: clamp(1rem, 1.2vw + 0.625rem, 1.25rem);');
    expect(DEFAULT_CSS).toContain('min-height: clamp(48px, 3vw + 12px, 56px);');
    // The current item keeps its bold, but the old treatment —
    // amber left border, rounded corners, peach background —
    // is gone; only the ocean-green tint remains. The tint now
    // derives from the accent alias: when the whole theme went
    // ocean green, the accent BECAME the tint's green, so the
    // hardcoded value is gone and the tint follows the theme.
    // (The two negative assertions that used to sit here kept
    // the amber accent out of the tint; they are retired now
    // the accent IS the ocean green.)
    expect(DEFAULT_CSS).toContain('background: color-mix(in srgb, var(--_wd-color-accent) 20%, var(--_wd-color-panel));');
    // The light accent literal appears twice: in the generated
    // wd-theme--light rule (issue #316) and in the Markdown
    // mode's neutral light rule (issue #344) — never in the tint.
    expect(DEFAULT_CSS.split('#2E7D6B').length - 1).toBe(2);
    // No border or radius in the item rules themselves (a global
    // assertion cannot be used: border-radius appears on other
    // elements, and the item keeps its `border: none` reset).
    // Comments are stripped first — the rules' own comments
    // mention the removed border.
    const stripComments = (rule: string): string => rule.replace(/\/\*[\s\S]*?\*\//g, '');
    const itemRule = stripComments(/\.wd-nav-menu-item \{[^}]*\}/.exec(DEFAULT_CSS)?.[0] ?? '');
    const currentRule = stripComments(/\.wd-nav-menu-item--current \{[^}]*\}/.exec(DEFAULT_CSS)?.[0] ?? '');
    expect(itemRule).not.toContain('border-left');
    expect(itemRule).not.toContain('border-radius');
    expect(currentRule).not.toContain('border');
    expect(currentRule).not.toContain('border-radius');
  });

  it('clicking a Section closes the menu; its anchor href is the route to that screen (issue #287)', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    const walking = menuItems(el).find((b) => b.textContent === 'Walking');
    expect(walking).toBeDefined();
    expect(walking?.getAttribute('href')).toBe('#/8/1');
    walking?.click();
    // The click itself closes the menu (menu-level listener)
    // and returns focus to the indicator — in a real browser
    // the anchor's default action then changes the hash and
    // the router navigates (pinned in e2e; jsdom does not
    // navigate on an anchor click, so the router half is
    // driven explicitly below, as the browser would).
    expect(menu(el).hidden).toBe(true);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('false');
    expect(shadowActive(el)).toBe(indicator(el));
    // "Walking" starts at the "Next and Previous" screen (flat index 7).
    const firstOfSection = el.screens.findIndex((s) => s.title === 'Next and Previous');
    expect(firstOfSection).toBe(7);
    window.location.hash = '#/8/1';
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    expect(el.state).toEqual({ screenIndex: 7, stepIndex: 0, zoom: 0 });
  });

  it('First screen and Last screen anchors go to the deck ends (issue #287)', () => {
    const el = createDeck(SAMPLE_DECK);
    el.goToEnd();
    indicator(el).click();
    const first = menuItems(el).find((b) => b.textContent === 'First screen (Home)');
    expect(first?.getAttribute('href')).toBe('#/1/1');
    first?.click();
    expect(menu(el).hidden).toBe(true);
    window.location.hash = '#/1/1';
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    indicator(el).click();
    const last = menuItems(el).find((b) => b.textContent === 'Last screen (End)');
    expect(last?.getAttribute('href')).toBe('#/29/3');
    last?.click();
    expect(menu(el).hidden).toBe(true);
    window.location.hash = '#/29/3';
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    expect(el.state.screenIndex).toBe(28);
    expect(el.state.stepIndex).toBe(2);
  });

  it('"All screens (O)" is a button with a muted shortcut suffix; First/Last carry theirs (issue #328)', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    const items = menuItems(el);
    const all = items[1] as unknown as HTMLButtonElement;
    expect(all.tagName).toBe('BUTTON');
    expect(all.type).toBe('button');
    expect(all.getAttribute('role')).toBe('menuitem');
    expect(all.classList.contains('wd-nav-menu-item--all-screens')).toBe(true);
    expect(all.getAttribute('aria-keyshortcuts')).toBe('o');
    expect(all.getAttribute('href')).toBeNull();
    // The shortcut is visible text (so it is in the accessible
    // name), in its own muted span.
    expect(all.textContent).toBe('All screens (O)');
    expect(all.querySelector('.wd-nav-menu-item-shortcut')?.textContent).toBe('(O)');
    const first = items.find((b) => b.textContent === 'First screen (Home)');
    expect(first?.getAttribute('aria-keyshortcuts')).toBe('Home');
    expect(first?.querySelector('.wd-nav-menu-item-shortcut')?.textContent).toBe('(Home)');
    const last = items.find((b) => b.textContent === 'Last screen (End)');
    expect(last?.getAttribute('aria-keyshortcuts')).toBe('End');
    expect(last?.querySelector('.wd-nav-menu-item-shortcut')?.textContent).toBe('(End)');
    // Section items carry no shortcut suffix.
    const intro = items.find((b) => b.textContent === 'Intro');
    expect(intro?.getAttribute('aria-keyshortcuts')).toBeNull();
    expect(intro?.querySelector('.wd-nav-menu-item-shortcut')).toBeNull();
    // The suffix is muted, not hidden.
    expect(DEFAULT_CSS).toContain('.wd-nav-menu-item-shortcut { opacity: 0.55; }');
  });

  it('a decorative divider separates the two actions from the screen links (issue #368)', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    const children = [...menu(el).children] as HTMLElement[];
    // View markdown, All screens, divider, First screen, …
    expect(children[0]?.textContent).toBe('View markdown (M)');
    expect(children[1]?.textContent).toBe('All screens (O)');
    const divider = children[2] as HTMLElement;
    expect(divider.className).toBe('wd-nav-menu-divider');
    expect(children[3]?.textContent).toBe('First screen (Home)');
    // Decorative only: hidden from AT, no role, not an item,
    // not focusable, no handler surface.
    expect(divider.getAttribute('aria-hidden')).toBe('true');
    expect(divider.getAttribute('role')).toBeNull();
    expect(divider.classList.contains('wd-nav-menu-item')).toBe(false);
    expect(divider.tabIndex).toBe(-1);
    expect(divider.textContent).toBe('');
    // Exactly one divider, however many Sections follow.
    expect(menu(el).querySelectorAll('.wd-nav-menu-divider')).toHaveLength(1);
    // Keyboard steps over it: ArrowDown from All screens lands
    // on First screen, Home/End still hit the ends.
    const items = menuItems(el);
    items[1]?.focus();
    items[1]?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(shadowActive(el)).toBe(items[2]);
    expect(items[2]?.textContent).toBe('First screen (Home)');
    items[2]?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(shadowActive(el)).toBe(items[1]);
    items[1]?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(shadowActive(el)).toBe(items[0]);
    items[0]?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(shadowActive(el)).toBe(items.at(-1));
  });

  it('activating "All screens (O)" closes the menu and opens the grid on the current tile (issue #328)', () => {
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(7);
    const before = el.state;
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
    const overview = el.shadowRoot?.querySelector('.wd-overview') as HTMLElement;
    expect(overview.hidden).toBe(true);
    // Click the muted suffix span, not the button itself: the
    // menu-level listener must route by closest(), as a real
    // tap on the "(O)" text would land there.
    const suffix = menuItems(el).find((b) => b.textContent === 'All screens (O)')?.querySelector('.wd-nav-menu-item-shortcut') as HTMLElement;
    suffix.click();
    expect(menu(el).hidden).toBe(true);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('false');
    expect(overview.hidden).toBe(false);
    const tiles = [...(el.shadowRoot?.querySelectorAll('.wd-overview-tile') as NodeListOf<HTMLAnchorElement>)];
    expect(tiles).toHaveLength(29);
    // Focus lands on the current screen's tile, exactly as O does,
    // and opening the grid does not move the walk.
    expect(shadowActive(el)).toBe(tiles[7]);
    expect(el.state).toEqual(before);
    // A tile click then closes the grid (its anchor is the route).
    tiles[23]?.click();
    expect(overview.hidden).toBe(true);
    window.location.hash = '#/24/1';
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    expect(el.state).toEqual({ screenIndex: 23, stepIndex: 0, zoom: 0 });
  });

  it('keyboard: Home lands on "View markdown (M)", arrows walk through it and "All screens (O)" (issues #328, #359)', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    // Focus starts on the current Section, "Intro".
    expect(shadowActive(el)?.textContent).toBe('Intro');
    menuKey(el, 'Home');
    expect(shadowActive(el)?.textContent).toBe('View markdown (M)');
    menuKey(el, 'ArrowDown');
    expect(shadowActive(el)?.textContent).toBe('All screens (O)');
    menuKey(el, 'ArrowDown');
    expect(shadowActive(el)?.textContent).toBe('First screen (Home)');
    menuKey(el, 'ArrowUp');
    expect(shadowActive(el)?.textContent).toBe('All screens (O)');
    menuKey(el, 'ArrowUp');
    expect(shadowActive(el)?.textContent).toBe('View markdown (M)');
    menuKey(el, 'ArrowUp');
    expect(shadowActive(el)?.textContent).toBe('Last screen (End)');
    expect(menu(el).hidden).toBe(false);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
  });

  it('clicking the indicator again closes the menu', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
    indicator(el).click();
    expect(menu(el).hidden).toBe(true);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('false');
  });

  it('Escape closes the menu and returns focus to the indicator', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
    key(el, 'Escape');
    expect(menu(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(indicator(el));
  });

  it('ArrowDown moves to the next item, ArrowUp to the previous', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    // Focus starts on the current Section, "Intro".
    expect(shadowActive(el)?.textContent).toBe('Intro');
    menuKey(el, 'ArrowDown');
    expect(shadowActive(el)?.textContent).toBe('How it works');
    menuKey(el, 'ArrowDown');
    expect(shadowActive(el)?.textContent).toBe('Walking');
    menuKey(el, 'ArrowUp');
    expect(shadowActive(el)?.textContent).toBe('How it works');
    expect(menu(el).hidden).toBe(false);
  });

  it('ArrowDown wraps from the last item to the first, ArrowUp from the first to the last', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    menuKey(el, 'End');
    expect(shadowActive(el)?.textContent).toBe('Last screen (End)');
    menuKey(el, 'ArrowDown');
    expect(shadowActive(el)?.textContent).toBe('View markdown (M)');
    menuKey(el, 'ArrowUp');
    expect(shadowActive(el)?.textContent).toBe('Last screen (End)');
  });

  it('Home jumps to the first item, End to the last', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    menuKey(el, 'ArrowDown');
    menuKey(el, 'ArrowDown');
    expect(shadowActive(el)?.textContent).toBe('Walking');
    menuKey(el, 'Home');
    expect(shadowActive(el)?.textContent).toBe('View markdown (M)');
    menuKey(el, 'End');
    expect(shadowActive(el)?.textContent).toBe('Last screen (End)');
    expect(menu(el).hidden).toBe(false);
  });

  it('ArrowUp/Down/Home/End while the menu is open do not scroll the screen or jump the deck', () => {
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(7); // mid-deck, so Home/End would move if they reached the host
    indicator(el).click();
    const before = el.state;
    // jsdom has no Element.scrollBy; provide the browser's so the
    // "host did not scroll" assertion can observe the call. Without the
    // fix, ArrowDown reaches the host and calls scrollBy, and End calls
    // goToEnd (state changes and the menu closes on navigation).
    const scrollBy = vi.fn();
    screenEl(el).scrollBy = scrollBy as never;
    menuKey(el, 'ArrowDown');
    expect(el.state).toEqual(before);
    expect(scrollBy).not.toHaveBeenCalled();
    expect(menu(el).hidden).toBe(false);
    menuKey(el, 'End');
    expect(el.state).toEqual(before);
    expect(menu(el).hidden).toBe(false);
    menuKey(el, 'Home');
    expect(el.state).toEqual(before);
    expect(menu(el).hidden).toBe(false);
  });

  it('every item is reachable by keyboard alone — ArrowDown walks the whole menu', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    menuKey(el, 'Home');
    const seen: string[] = [];
    for (let i = 0; i < 11; i++) {
      seen.push(shadowActive(el)?.textContent ?? '');
      menuKey(el, 'ArrowDown');
    }
    expect(seen).toEqual(['View markdown (M)', 'All screens (O)', 'First screen (Home)', 'Intro', 'How it works', 'Walking', 'Customize', 'Examples', 'Themes', 'Layout', 'Last screen (End)']);
    // After the eleventh ArrowDown focus wrapped to the first item;
    // ArrowUp from there lands back on the last.
    expect(shadowActive(el)?.textContent).toBe('View markdown (M)');
    menuKey(el, 'ArrowUp');
    expect(shadowActive(el)?.textContent).toBe('Last screen (End)');
    // Focusing an item scrolls it into view in a real browser, so the
    // menu's own scroll (overflow-y: auto) is reachable by keyboard;
    // jsdom does no layout, so the focus walk above is the provable form.
  });

  it('clicking outside the deck closes the menu', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
    document.body.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }));
    expect(menu(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(indicator(el));
  });

  it('Tab inside the menu closes it without moving focus (issue #287)', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
    // Focus is on the current item, "Intro". Tab's keydown
    // closes the menu — and nothing moves focus: Tab's default
    // then moves focus on naturally from the item (the real
    // destination is pinned in e2e; jsdom has no Tab default).
    const focused = shadowActive(el);
    expect(focused?.textContent).toBe('Intro');
    menuKey(el, 'Tab');
    expect(menu(el).hidden).toBe(true);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('false');
    expect(shadowActive(el)).toBe(focused);
    // Shift+Tab closes the same way.
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
    const focusedAgain = shadowActive(el);
    (shadowActive(el) ?? menu(el)).dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, composed: true, cancelable: true }),
    );
    expect(menu(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(focusedAgain);
  });

  it('a focusout — to another element or to nowhere — does NOT close the menu (issue #287)', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
    const items = menuItems(el);
    // Focus moving between items keeps the menu open.
    focusOut(items[0] as HTMLAnchorElement, items[1] as HTMLAnchorElement);
    expect(menu(el).hidden).toBe(false);
    // Focus moving to a control outside the menu does not
    // close it either: there is no focus-based close at all —
    // a tap's blur, with any destination or none, can never
    // hide the menu before the click. Tab (keydown) is the
    // only focus-leaving close.
    focusOut(items[items.length - 1] as HTMLAnchorElement, nextBtn(el));
    expect(menu(el).hidden).toBe(false);
    // The iOS tap's null-destination focusout, delivered after
    // pointerup and before the click: by construction it
    // cannot close the menu — no handler exists for it.
    focusOut(shadowActive(el) as Element, null);
    expect(menu(el).hidden).toBe(false);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('true');
  });

  it('a tap on an item closes the menu even with the tap\'s null-destination focusout before the click (issue #287)', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
    const walking = menuItems(el).find((b) => b.textContent === 'Walking');
    expect(walking).toBeDefined();
    // The iOS tap order, replayed in jsdom: pointerdown, the
    // tap's null-destination focusout, pointerup, then the
    // click. There is no focusout close and no suppression to
    // arm — the focusout is simply ignored — so the menu is
    // still open when the click lands, and the click closes it.
    walking!.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, composed: true }));
    focusOut(shadowActive(el) as Element, null);
    expect(menu(el).hidden).toBe(false);
    walking!.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, composed: true }));
    focusOut(shadowActive(el) as Element, null);
    expect(menu(el).hidden).toBe(false);
    walking!.click();
    expect(menu(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(indicator(el));
    expect(walking?.getAttribute('href')).toBe('#/8/1');
  });

  it('a click on the menu background (not on an item) just closes it (issue #287)', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
    menu(el).dispatchEvent(new window.MouseEvent('click', { bubbles: true, composed: true }));
    expect(menu(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(indicator(el));
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
  });

  it('/ opens the menu from pill focus (issue #278 follow-up)', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).dispatchEvent(
      new window.KeyboardEvent('keydown', { key: '/', bubbles: true, composed: true, cancelable: true }),
    );
    expect(menu(el).hidden).toBe(false);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('true');
  });

  it('/ opens the menu from a nav-button focus (issue #278 follow-up)', () => {
    const el = createDeck(SAMPLE_DECK);
    nextBtn(el).dispatchEvent(
      new window.KeyboardEvent('keydown', { key: '/', bubbles: true, composed: true, cancelable: true }),
    );
    expect(menu(el).hidden).toBe(false);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('true');
  });

  it('ArrowRight navigates from pill focus (issue #278 follow-up)', () => {
    const el = createDeck(SAMPLE_DECK);
    const before = el.state;
    indicator(el).dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true, cancelable: true }),
    );
    expect(el.state).not.toEqual(before);
    expect(menu(el).hidden).toBe(true);
  });

  it('menu-open + focus on the pill + ArrowDown moves focus into the menu (issue #278 follow-up)', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
    // Focus back on the pill while the menu stays open: the
    // menu's own handler only moves focus when focus is
    // already on an item, so the host must route the key to
    // the menu instead of swallowing it as a dead key.
    indicator(el).focus();
    expect(shadowActive(el)).toBe(indicator(el));
    indicator(el).dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true, cancelable: true }),
    );
    expect(shadowActive(el)).toBe(menuItems(el)[0]);
    expect(menu(el).hidden).toBe(false);
  });

  it('a deck load while the menu is open does not close it (issue #287)', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
    // The rebuild replaces the items — there is no focusout
    // close to trip on it any more, so the menu simply stays
    // open with the new items (the grid's rule, §6.10).
    el.markdown = '# New\n\n* One\n\n***\n\n# Two\n\n* Two\n';
    expect(menu(el).hidden).toBe(false);
    expect(menuLabels(el)).toEqual(['View markdown (M)', 'All screens (O)', 'First screen (Home)', 'Section 1', 'Last screen (End)']);
    // And a genuine Tab after the load still closes it.
    menuKey(el, 'Tab');
    expect(menu(el).hidden).toBe(true);
  });

  it('focus landing outside the deck does NOT close the menu on its own (issue #287)', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    // Focus moving outside — by assistive tech, a script, or
    // any path that is not a Tab keydown or a click — has no
    // closer any more: the menu has no focus-based close, so
    // it stays open until Tab, Escape, a click, or a hash
    // change closes it.
    const outside = document.createElement('button');
    outside.textContent = 'Outside';
    document.body.appendChild(outside);
    focusIn(outside);
    expect(menu(el).hidden).toBe(false);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('true');
    outside.remove();
  });

  it('after closing with Tab, the indicator still opens the menu', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    menuKey(el, 'Tab');
    expect(menu(el).hidden).toBe(true);
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('true');
  });

  it('a tap on the screen while the menu is open only closes it — it does not navigate', () => {
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
    pointer(el, 'pointerdown', 600);
    pointer(el, 'pointerup', 600);
    expect(menu(el).hidden).toBe(true);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
  });

  it('the current Section is marked aria-current, and only it', () => {
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(7); // "Next and Previous", in the "Walking" Section
    indicator(el).click();
    const current = menuItems(el).filter((b) => b.getAttribute('aria-current') === 'true');
    expect(current.map((b) => b.textContent)).toEqual(['Walking']);
    expect(menuItems(el).find((b) => b.textContent === 'Walking')?.classList.contains('wd-nav-menu-item--current')).toBe(true);
  });

  it('a Section with no title is labelled Section N', () => {
    const el = createDeck(`# One\n\n* A\n\n***\n\n# Two\n\n* B\n`);
    indicator(el).click();
    expect(menuLabels(el)).toEqual(['View markdown (M)', 'All screens (O)', 'First screen (Home)', 'Section 1', 'Last screen (End)']);
  });

  it('the menu is capped in height and scrolls within itself, anchored one space above the controls', () => {
    expect(DEFAULT_CSS).toContain('--wd-nav-menu-max-height: min(50vh, 1125px)');
    expect(DEFAULT_CSS).toContain('max-height: var(--wd-nav-menu-max-height, min(50vh, 1125px))');
    expect(DEFAULT_CSS).toContain('overflow-y: auto');
    expect(DEFAULT_CSS).toContain(
      'bottom: calc(var(--wd-reserve-bottom) + var(--wd-space, 8px) / 2)',
    );
  });

  it('the menu is a plain element, not a popover (issue #92, ADR-0001)', () => {
    // The Popover API was considered and rejected (issue #92):
    // the menu stays a plain absolutely-positioned element inside
    // .wd-deck. No popover attribute anywhere in the shadow tree,
    // and no popover invoker on the trigger — neither the
    // popovertarget path nor the commandfor path.
    const el = createDeck(SAMPLE_DECK);
    expect(el.shadowRoot?.querySelector('[popover]')).toBeNull();
    expect(menu(el).getAttribute('popover')).toBeNull();
    expect(indicator(el).getAttribute('popovertarget')).toBeNull();
    expect(indicator(el).getAttribute('popovertargetaction')).toBeNull();
    expect(indicator(el).getAttribute('commandfor')).toBeNull();
    expect(indicator(el).getAttribute('command')).toBeNull();
    // Visibility is still the hidden attribute, not :popover-open.
    expect(menu(el).hidden).toBe(true);
    indicator(el).click();
    expect(menu(el).hidden).toBe(false);
  });

  it('the menu is anchored to the deck, not the viewport (issue #92, ADR-0001)', () => {
    // A popover in the top layer would resolve absolute
    // positioning against the viewport, not the deck — so the
    // deck-relative anchor is what the decision preserves: the
    // menu is absolutely positioned inside .wd-deck, which is
    // the positioned containing block.
    const menuRule = /\.wd-nav-menu \{[^}]*\}/.exec(DEFAULT_CSS)?.[0] ?? '';
    expect(menuRule).toContain('position: absolute;');
    expect(menuRule).toContain('left: 50%;');
    const deckRule = /\.wd-deck \{[^}]*\}/.exec(DEFAULT_CSS)?.[0] ?? '';
    expect(deckRule).toContain('position: relative;');
  });

  it('the menu keeps the controls visible while it is open', () => {
    // Visible AND focusable: opacity alone would leave the
    // buttons opaque but unfocusable while the menu is open —
    // including the indicator, which focus returns to on close
    // (§6.5, issue #77). The override targets the same three
    // buttons as the idle rule (§6.5, issue #201); the pill
    // never hides, so it needs no override.
    expect(DEFAULT_CSS).toContain(
      '.wd-deck--nav-open .wd-controls button.wd-prev,\n.wd-deck--nav-open .wd-controls button.wd-next,\n.wd-deck--nav-open .wd-controls button.wd-auto-advance { opacity: 1; visibility: visible; }',
    );
    const el = createDeck(SAMPLE_DECK);
    indicator(el).click();
    expect(deckEl(el).classList.contains('wd-deck--nav-open')).toBe(true);
    key(el, 'Escape');
    expect(deckEl(el).classList.contains('wd-deck--nav-open')).toBe(false);
  });
});

describe('screen-count indicator name (§6.6, issue #82)', () => {
  function indicator(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-progress-text') as HTMLButtonElement;
  }
  function description(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('#wd-progress-desc') as HTMLElement;
  }

  it('the accessible name is the visible text, with the context as a description', () => {
    const el = createDeck(SAMPLE_DECK);
    const btn = indicator(el);
    // No aria-label: the name comes from the button's content, so it
    // is exactly the visible text — a voice-control user saying
    // "click 1 / 27" matches it (WCAG 2.5.3 Label in Name).
    expect(btn.hasAttribute('aria-label')).toBe(false);
    expect(btn.textContent).toBe('1 / 29');
    // jsdom does not compute accessible names, so the name is pinned
    // at the mechanism level: no label override + content IS the
    // visible text. The computed name itself wants a live check
    // (Voice Control / screen reader on the demo).
    expect(btn.getAttribute('aria-describedby')).toBe('wd-progress-desc');
    const desc = description(el);
    expect(desc.classList.contains('wd-visually-hidden')).toBe(true);
    expect(desc.textContent).toBe('Screen 1 of 29. Activate to jump to a screen.');
  });

  it('the description follows the screen as the deck walks', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'ArrowRight');
    expect(progressText(el)).toBe('2 / 29');
    expect(description(el).textContent).toBe('Screen 2 of 29. Activate to jump to a screen.');
    el.jumpTo(14);
    expect(progressText(el)).toBe('15 / 29');
    expect(description(el).textContent).toBe('Screen 15 of 29. Activate to jump to a screen.');
  });

  it('the pill shows the screen count, not the step count (issue #282)', () => {
    const el = createDeck(SAMPLE_DECK);
    // Screen 1 of 29 on the cover.
    expect(progressText(el)).toBe('1 / 29');
    // Themes is screen 24: its first step is step 76 of 97, but
    // the pill reads the screen number, and so does its description.
    const themes = el.screens.findIndex((s) => s.title === 'Three palettes, settled');
    expect(themes).toBe(23);
    el.jumpTo(themes);
    expect(progressText(el)).toBe('24 / 29');
    expect(description(el).textContent).toBe('Screen 24 of 29. Activate to jump to a screen.');
    // Stepping within the same screen keeps the same number: the
    // pill no longer shows step progress within a screen.
    el.next();
    expect(el.state.screenIndex).toBe(23);
    expect(progressText(el)).toBe('24 / 29');
    el.next();
    expect(el.state.screenIndex).toBe(23);
    expect(progressText(el)).toBe('24 / 29');
    // The third step is the last on this screen: one more Next
    // enters screen 25.
    el.next();
    expect(el.state.screenIndex).toBe(24);
    expect(progressText(el)).toBe('25 / 29');
  });

  it('an empty deck clears the count and the description', () => {
    const el = createDeck('');
    expect(progressText(el)).toBe('');
    expect(description(el).textContent).toBe('');
    expect(indicator(el).hasAttribute('aria-label')).toBe(false);
    // No count, no caret beside it (issue #332).
    const caret = indicator(el).querySelector('.wd-progress-caret') as HTMLElement;
    expect(caret.hidden).toBe(true);
  });

  it('an up caret follows the count, decorative and text-free (issue #332)', () => {
    const el = createDeck(SAMPLE_DECK);
    const btn = indicator(el);
    const count = btn.querySelector('.wd-progress-count') as HTMLElement;
    const caret = btn.querySelector('.wd-progress-caret') as HTMLElement;
    expect(count.textContent).toBe('1 / 29');
    // Caret after the count, nothing else in the pill.
    expect(btn.children).toHaveLength(2);
    expect(btn.children[0]).toBe(count);
    expect(btn.children[1]).toBe(caret);
    expect(caret.tagName.toLowerCase()).toBe('svg');
    expect(caret.getAttribute('aria-hidden')).toBe('true');
    expect(caret.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(caret.getAttribute('stroke')).toBe('currentColor');
    expect(caret.querySelector('path')?.getAttribute('d')).toBe('M6 15l6-6 6 6');
    expect(caret.hidden).toBe(false);
    // No keyboard caret or glyph anywhere in the pill, and the
    // accessible name stays exactly the count.
    expect(btn.textContent).toBe('1 / 29');
    expect(btn.textContent).not.toContain('^');
    expect(btn.hasAttribute('aria-label')).toBe(false);
    expect(btn.getAttribute('aria-haspopup')).toBe('menu');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(description(el).textContent).toBe('Screen 1 of 29. Activate to jump to a screen.');
  });

  it('the caret survives navigation and menu toggling (issue #332)', () => {
    const el = createDeck(SAMPLE_DECK);
    const btn = indicator(el);
    const caret = btn.querySelector('.wd-progress-caret') as HTMLElement;
    el.jumpTo(2);
    expect(progressText(el)).toBe('3 / 29');
    expect(btn.querySelector('.wd-progress-caret')).toBe(caret);
    expect(caret.hidden).toBe(false);
    btn.click();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    btn.click();
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.querySelector('.wd-progress-caret')).toBe(caret);
    expect(progressText(el)).toBe('3 / 29');
  });
});

describe('reveal auto-scroll (§7.4)', () => {
  /**
   * jsdom has no layout, so the scroll geometry is mocked:
   * the screen reports a 600px viewport over 2000px of content,
   * panels sit at fixed content positions, and scrollTo is a stub
   * that actually moves the mocked scrollTop — so the scroll
   * arithmetic is exercised end to end, with real pixels only
   * in a browser.
   */
  function mockScrollingScreen(
    el: WalkdownDeckElement,
    panelTops: number[],
    opts: { clientHeight?: number; scrollHeight?: number; scrollTop?: number; panelHeight?: number } = {},
  ): { scrollTo: ReturnType<typeof vi.fn> } {
    const screen = screenEl(el);
    const clientHeight = opts.clientHeight ?? 600;
    const scrollHeight = opts.scrollHeight ?? 2000;
    const panelHeight = opts.panelHeight ?? 200;
    let top = opts.scrollTop ?? 0;
    Object.defineProperty(screen, 'clientHeight', { value: clientHeight, configurable: true });
    Object.defineProperty(screen, 'scrollHeight', { value: scrollHeight, configurable: true });
    Object.defineProperty(screen, 'scrollTop', {
      get: () => top,
      set: (v: number) => {
        top = v;
      },
      configurable: true,
    });
    const scrollTo = vi.fn((o: ScrollToOptions) => {
      top = o.top ?? top;
    });
    screen.scrollTo = scrollTo as unknown as typeof screen.scrollTo;
    // Panels are re-rendered on every step, so the rect mock
    // lives on the prototype and reads the panel's data-panel
    // index — viewport top is the content top minus the live
    // scroll, exactly as a browser reports it.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const idx = Number((this as HTMLElement).dataset?.panel ?? -1);
      const cTop = panelTops[idx];
      if (cTop === undefined) {
        return { top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      }
      const vTop = cTop - top;
      return {
        top: vTop,
        left: 0,
        width: 800,
        height: panelHeight,
        right: 800,
        bottom: vTop + panelHeight,
        x: 0,
        y: vTop,
        toJSON: () => ({}),
      } as DOMRect;
    });
    return { scrollTo };
  }

  const LONG_DECK = `<!-- reveal: step -->\n\n# Long\n\n* One\n\n* Two\n\n* Three\n\n* Four\n`;
  // Panel content tops (200px panels): 100 / 320 / 540 / 760.
  // The reserve is 97.2px in jsdom (88px width-aware fallback
  // controls height + 9.2px half-space at 1440px), so the visible
  // window ends at scrollTop + 502.8.
  const PANEL_TOPS = [100, 320, 540, 760];

  it('scrolls just enough to bring a newly revealed panel below the fold into view', () => {
    const el = createDeck(LONG_DECK);
    const { scrollTo } = mockScrollingScreen(el, PANEL_TOPS);
    el.next(); // panel 1: bottom 520, 17.2px past the window — nudges just enough
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 17.2, behavior: 'smooth' });
    expect(screenEl(el).scrollTop).toBe(17.2);
    el.next(); // panel 2: bottom 740 — scrolls so its bottom clears the controls
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 237.2, behavior: 'smooth' });
    expect(screenEl(el).scrollTop).toBe(237.2);
    el.next(); // panel 3: bottom 960 — scrolls again, from the new position
    expect(scrollTo).toHaveBeenCalledTimes(3);
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 457.2, behavior: 'smooth' });
    expect(screenEl(el).scrollTop).toBe(457.2);
  });

  it('does not move the scroll when the newly revealed panel is already fully visible', () => {
    const el = createDeck(LONG_DECK);
    // Panel 1 sits higher in this variant (top 300, bottom 500),
    // so it is fully inside the 502.8px window — the standard
    // tops put its bottom 17.2px past the fold.
    const { scrollTo } = mockScrollingScreen(el, [100, 300, 540, 760]);
    el.next(); // panel 1: bottom 500 ≤ 502.8 — fully visible
    expect(scrollTo).not.toHaveBeenCalled();
    expect(screenEl(el).scrollTop).toBe(0);
  });

  it('does not scroll during the font-fit measurement pass', () => {
    const el = createDeck(LONG_DECK);
    const { scrollTo } = mockScrollingScreen(el, PANEL_TOPS);
    screenEl(el).classList.add('wd-screen--measuring');
    el.next();
    el.next(); // panel 2 is below the fold — but measuring, so no scroll
    expect(scrollTo).not.toHaveBeenCalled();
    expect(screenEl(el).scrollTop).toBe(0);
    screenEl(el).classList.remove('wd-screen--measuring');
    el.next(); // panel 3, measuring over — scrolls normally
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 457.2, behavior: 'smooth' });
  });

  it('scrolls instantly under prefers-reduced-motion', () => {
    const el = createDeck(LONG_DECK);
    const { scrollTo } = mockScrollingScreen(el, PANEL_TOPS);
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(prefers-reduced-motion: reduce)',
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }) as MediaQueryList,
    );
    el.next();
    el.next(); // panel 2 below the fold — instant, not smooth
    expect(scrollTo).not.toHaveBeenCalled();
    expect(screenEl(el).scrollTop).toBe(237.2);
  });

  it('scrolls up to a newly revealed panel above the fold on a sequence screen', () => {
    const el = createDeck(`<!-- reveal: step; sequence: 3, 1, 2 -->\n\n# Seq\n\n* One\n\n* Two\n\n* Three\n`);
    // sequence: 3, 1, 2 — step 0 shows panel 2 only; the reader
    // has scrolled down to it (scrollTop 500).
    const { scrollTo } = mockScrollingScreen(el, PANEL_TOPS, { scrollTop: 500 });
    expect(panelVisible(el, 2)).toBe(true);
    el.next(); // reveals panel 0, above the fold — scrolls up to its top
    expect(panelVisible(el, 0)).toBe(true);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 100, behavior: 'smooth' });
  });

  it('does not scroll for the first panel of a newly entered screen', () => {
    const el = createDeck(`# One\n\n* Only.\n\n***\n\n<!-- reveal: step -->\n\n# Long\n\n* One\n\n* Two\n\n* Three\n\n* Four\n`);
    // Panel 1 sits higher in this variant (top 300, bottom 500),
    // so it is fully inside the 502.8px window — the standard
    // tops put its bottom 17.2px past the fold.
    const { scrollTo } = mockScrollingScreen(el, [100, 300, 540, 760]);
    el.next(); // enters screen 2 at step 0 — first panel is at the top
    expect(el.state.screenIndex).toBe(1);
    expect(scrollTo).not.toHaveBeenCalled();
    el.next(); // panel 1: bottom 500 — fully visible
    expect(scrollTo).not.toHaveBeenCalled();
    el.next(); // panel 2: below the fold — scrolls
    expect(scrollTo).toHaveBeenCalledWith({ top: 237.2, behavior: 'smooth' });
  });
});

describe('bottom clearance is scrollable (issue #38)', () => {
  // Safari/WebKit does not count end padding toward a flex
  // container's scrollable overflow (WebKit bug 318111), so a
  // padding-based bottom clearance let the last panel scroll
  // only as far as the container's bottom edge — underneath
  // the overlaid controls, as Samir's screenshot showed
  // ("Lists inside panels", step 18/68). The clearance must
  // therefore be an in-flow flex item (a trailing spacer), not
  // container padding. jsdom has no layout, so the mechanism
  // is pinned on the shipped CSS text and the clearance is
  // evaluated from the shipped formulas — the WebKit behaviour
  // itself can only be checked in a real browser.
  function cssOf(el: WalkdownDeckElement): string {
    const styleEl = el.shadowRoot?.querySelector('#wd-default') as HTMLStyleElement;
    return styleEl.textContent ?? '';
  }
  function ruleOf(css: string, selector: string): string {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`${escaped} \\{([^}]*)\\}`).exec(css);
    expect(m).not.toBeNull();
    return m![1];
  }

  it('the screen carries no reserve in its bottom padding', () => {
    const css = cssOf(createDeck('# T\n\n* One.\n'));
    const rule = ruleOf(css, '.wd-screen');
    expect(rule).not.toContain('--wd-reserve-bottom');
    expect(rule).not.toContain('padding-bottom');
    expect(rule).toContain('padding: var(--wd-space-screen-y) var(--wd-space-screen-x) 0;');
  });

  it('a trailing in-flow spacer carries the full clearance', () => {
    const css = cssOf(createDeck('# T\n\n* One.\n'));
    const rule = ruleOf(css, '.wd-screen::after');
    expect(rule).toContain("content: '';");
    expect(rule).toContain('flex: 0 0 auto;');
    expect(rule).toContain(
      'height: calc(var(--wd-space-screen-y) + var(--wd-reserve-bottom));',
    );
    expect(rule).not.toContain('var(--wd-reserve-bottom, 64px)');
  });

  it('the reserve fallback is defined once, on .wd-deck — the spacer, menu and end note only read the var', () => {
    const css = cssOf(createDeck('# T\n\n* One.\n'));
    const fallback = 'calc(var(--wd-control-size) + var(--wd-space, 8px) * 2.5)';
    // Exactly one fallback calc in the whole default stylesheet…
    expect(css.split(fallback).length - 1).toBe(1);
    // …and it is the default value of --wd-reserve-bottom on .wd-deck…
    expect(ruleOf(css, '.wd-deck')).toContain(`--wd-reserve-bottom: ${fallback};`);
    // …while the three consumers read the var with no fallback of their own.
    expect(ruleOf(css, '.wd-screen::after')).toContain(
      'height: calc(var(--wd-space-screen-y) + var(--wd-reserve-bottom));',
    );
    expect(ruleOf(css, '.wd-nav-menu')).toContain(
      'bottom: calc(var(--wd-reserve-bottom) + var(--wd-space, 8px) / 2);',
    );
    expect(ruleOf(css, '.wd-end-note')).toContain('bottom: var(--wd-reserve-bottom);');
  });

  it('the spacer clearance beats the controls height at phone and desktop widths', () => {
    // Evaluate the shipped formulas at each width: screen
    // padding Y is clamp(16, 3vh + 8, 48); the reserve is the
    // controls' height (button + 2× space) + half-space
    // clearance. The spacer must clear the controls band with
    // room to spare at every width, so the last panel's last
    // line can scroll fully above it.
    for (const [w, h] of [
      [360, 640],
      [1440, 900],
      [1920, 1080],
    ] as const) {
      const el = createDeck('# T\n\n* One.\n');
      el.setContainerSize(w, h);
      const space = parseFloat(varOf(el, '--wd-space'));
      const padY = parseFloat(varOf(el, '--wd-space-screen-y'));
      const reserve = parseFloat(varOf(el, '--wd-reserve-bottom'));
      const btn = Math.min(56, Math.max(44, (3 * w) / 100 + 8));
      const controls = btn + 2 * space;
      expect(padY + reserve).toBeGreaterThan(controls);
    }
  });
});

describe('Space activates the focused control (§6.1, issue #73)', () => {
  /** Dispatch a Space keydown on a shadow-DOM target, crossing the shadow boundary like a real keypress. */
  function spaceOn(target: Element): KeyboardEvent {
    const ev = new window.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true, composed: true });
    target.dispatchEvent(ev);
    return ev;
  }
  function prevBtn(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-prev') as HTMLButtonElement;
  }
  function indicatorBtn(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-progress-text') as HTMLButtonElement;
  }
  function restartBtn(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-restart') as HTMLButtonElement;
  }
  function menuEl(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-nav-menu') as HTMLElement;
  }
  function menuItems(el: WalkdownDeckElement): HTMLAnchorElement[] {
    return [...(el.shadowRoot?.querySelectorAll('.wd-nav-menu-item') as NodeListOf<HTMLAnchorElement>)];
  }

  // jsdom does not implement native Space→click activation on buttons,
  // so each control case pins the two halves the handler owns: the
  // keydown is NOT prevented (which is what lets the browser activate
  // the control on keyup) and the deck does NOT navigate; a click on
  // the control then proves the activation path itself works.

  it('Space on Prev does not go Next; clicking Prev goes back', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'ArrowRight'); // screen 1, where Prev is enabled
    expect(el.state.screenIndex).toBe(1);
    const btn = prevBtn(el);
    btn.focus();
    const ev = spaceOn(btn);
    expect(ev.defaultPrevented).toBe(false);
    expect(el.state.screenIndex).toBe(1);
    btn.click();
    expect(el.state.screenIndex).toBe(0);
  });

  it('Space on the step-count button does not go Next; clicking it opens the menu', () => {
    const el = createDeck(SAMPLE_DECK);
    const btn = indicatorBtn(el);
    btn.focus();
    const ev = spaceOn(btn);
    expect(ev.defaultPrevented).toBe(false);
    expect(menuEl(el).hidden).toBe(true);
    expect(el.state.screenIndex).toBe(0);
    btn.click();
    expect(menuEl(el).hidden).toBe(false);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
  });

  it('Space on Start over does not go Next; clicking it restarts', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'End');
    expect(el.state.screenIndex).toBe(28);
    const btn = restartBtn(el);
    btn.focus();
    const ev = spaceOn(btn);
    expect(ev.defaultPrevented).toBe(false);
    expect(el.state.screenIndex).toBe(28);
    btn.click();
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
  });

  it('Space on a menu item does not go Next or close the menu; clicking it navigates', () => {
    const el = createDeck(SAMPLE_DECK);
    indicatorBtn(el).click(); // open the menu
    const item = menuItems(el).find((b) => b.textContent === 'Walking');
    expect(item).toBeDefined();
    item!.focus();
    const ev = spaceOn(item!);
    expect(ev.defaultPrevented).toBe(false);
    expect(menuEl(el).hidden).toBe(false);
    expect(el.state.screenIndex).toBe(0);
    item!.click();
    expect(menuEl(el).hidden).toBe(true);
    // The click closes the menu; the anchor's href is the route
    // (jsdom does not navigate on an anchor click, so the router
    // half is driven explicitly, as the browser would).
    expect(item!.getAttribute('href')).toBe('#/8/1');
    window.location.hash = '#/8/1';
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    expect(el.screens[el.state.screenIndex].title).toBe('Next and Previous');
  });

  it('Space on a panel link does not go Next', () => {
    const el = createDeck('# Links\n\n* [Walkdown](https://example.com)\n');
    const link = screenEl(el).querySelector('a');
    expect(link).not.toBeNull();
    link!.focus();
    const ev = spaceOn(link!);
    expect(ev.defaultPrevented).toBe(false);
    expect(el.state.screenIndex).toBe(0);
    expect(el.state.stepIndex).toBe(0);
  });

  it('Space on a focused video does not go Next (issue #181)', () => {
    // A focused video's Space toggles play natively; the deck
    // must not preventDefault it away or advance on it.
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(18);
    el.next(); // reveal the local video panel (step 1)
    const video = screenEl(el).querySelector('video');
    expect(video).not.toBeNull();
    video!.focus();
    const ev = spaceOn(video!);
    expect(ev.defaultPrevented).toBe(false);
    expect(el.state).toMatchObject({ screenIndex: 18, stepIndex: 1 });
  });

  it('Space on the screen region and on the host still goes Next', () => {
    const el = createDeck(SAMPLE_DECK);
    const screen = screenEl(el);
    screen.focus();
    const ev1 = spaceOn(screen);
    expect(ev1.defaultPrevented).toBe(true);
    expect(el.state.screenIndex).toBe(1);
    key(el, ' '); // host itself — screen 1 has 3 steps, so Next advances the step, not the screen
    expect(el.state.screenIndex).toBe(1);
    expect(el.state.stepIndex).toBe(1);
  });
});

describe('idle auto-hide (§6.5, issue #77) and hidden by default (issue #169)', () => {
  // jsdom has no layout and does not compute shadow-DOM
  // stylesheet rules, so the not-focusable half is pinned on the
  // shipped CSS text (styles.test.ts) and these tests pin the
  // class + timer behaviour the CSS keys off. Under `auto` (the
  // default, issue #169) the deck starts idle — the bar is
  // hidden from the first paint — and pointer activity shows
  // it again; under `controls: always` it starts visible and
  // behaves as before (auto-hide after 2.5s idle on desktop,
  // never on touch).
  afterEach(() => {
    vi.useRealTimers();
  });

  function idleDeck(): WalkdownDeckElement {
    vi.useFakeTimers();
    return createDeck(SAMPLE_DECK);
  }

  /** A deck with `controls: always` in frontmatter — today's behaviour. */
  function alwaysDeck(): WalkdownDeckElement {
    vi.useFakeTimers();
    return createDeck(`---\ncontrols: always\n---\n\n# A\n\n* One\n* Two\n* Three\n`);
  }

  /** A deck with auto-advance, for the Pause-control test. */
  function aaIdleDeck(): WalkdownDeckElement {
    vi.useFakeTimers();
    return createDeck(`---\nauto-advance: 10\n---\n\n# A\n\n* One\n* Two\n`);
  }

  /** Pretend the primary pointer is coarse (touch); returns a restore function. */
  function stubCoarsePointer(): () => void {
    const origMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    return () => {
      window.matchMedia = origMatchMedia;
    };
  }

  function prevBtn(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-prev') as HTMLButtonElement;
  }

  function controlsEl(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-controls') as HTMLElement;
  }

  function autoAdvanceBtn(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-auto-advance') as HTMLButtonElement;
  }

  function navMenu(el: WalkdownDeckElement): HTMLDivElement {
    return el.shadowRoot?.querySelector('.wd-nav-menu') as HTMLDivElement;
  }

  function indicator(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-progress-text') as HTMLButtonElement;
  }

  function shadowActive(el: WalkdownDeckElement): Element | null {
    return el.shadowRoot?.activeElement ?? null;
  }

  function isIdle(el: WalkdownDeckElement): boolean {
    return deckEl(el).classList.contains('wd-deck--idle');
  }

  it('the bar is hidden on load under auto (the default)', () => {
    const el = idleDeck();
    expect(isIdle(el)).toBe(true);
    expect(deckEl(el).classList.contains('wd-deck--controls-always')).toBe(false);
  });

  it('pointer move shows it; it hides again 2.5s after the last pointer activity', () => {
    const el = idleDeck();
    el.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true }));
    expect(isIdle(el)).toBe(false);
    vi.advanceTimersByTime(2499);
    expect(isIdle(el)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(isIdle(el)).toBe(true);
  });

  it('a tap navigates without showing the bar', () => {
    // The split (§6.5, issue #201): a tap walks the deck and
    // the bar stays hidden while presenting — the pill is the
    // reveal path, not the tap. The pill itself stays populated
    // while idle: it shows the screen count the walk just landed on.
    const el = idleDeck();
    expect(el.state.screenIndex).toBe(0);
    pointer(el, 'pointerdown', 700);
    expect(isIdle(el)).toBe(true);
    pointer(el, 'pointerup', 700);
    // The hero has one step, so the tap walks to screen 2.
    expect(el.state.screenIndex).toBe(1);
    expect(isIdle(el)).toBe(true);
    expect(progressText(el)).toBe('2 / 29');
  });

  it('idle hide/show transitions never re-run layout (issue #203)', () => {
    const spy = vi.spyOn(LayoutController.prototype, 'applyLayout');
    const el = idleDeck();
    // Creation lays out once; everything after this is the test.
    expect(spy).toHaveBeenCalled();
    spy.mockClear();
    // Showing the bar is not a layout event: hiding only changes
    // opacity and visibility, so the reserve (§7.2) cannot
    // change — no re-check, and the fitted size stays put.
    el.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true }));
    expect(isIdle(el)).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    // Hiding it again is not one either.
    vi.advanceTimersByTime(2500);
    expect(isIdle(el)).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it('the fitted size is identical across an idle hide/show cycle (issue #203)', () => {
    const el = idleDeck();
    const before = varOf(el, '--wd-font-body');
    expect(before).not.toBe('');
    el.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true }));
    expect(isIdle(el)).toBe(false);
    vi.advanceTimersByTime(2500);
    expect(isIdle(el)).toBe(true);
    expect(varOf(el, '--wd-font-body')).toBe(before);
  });

  it('the fitted size is identical across a hide/show cycle after a navigation (issue #203)', () => {
    const el = idleDeck();
    // The first screen is a hero with one step, so Next is a
    // screen change: it re-lays out, legitimately, for the new screen.
    key(el, 'ArrowRight');
    expect(el.state.screenIndex).toBe(1);
    const afterNav = varOf(el, '--wd-font-body');
    expect(afterNav).not.toBe('');
    el.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true }));
    expect(isIdle(el)).toBe(false);
    vi.advanceTimersByTime(2500);
    expect(isIdle(el)).toBe(true);
    expect(varOf(el, '--wd-font-body')).toBe(afterNav);
  });

  it('Tab re-shows the controls and re-arms the timer', () => {
    const el = idleDeck();
    vi.advanceTimersByTime(2500);
    expect(isIdle(el)).toBe(true);
    key(el, 'Tab');
    expect(isIdle(el)).toBe(false);
    // The timer was re-armed, not just cleared: idle returns.
    vi.advanceTimersByTime(2500);
    expect(isIdle(el)).toBe(true);
  });

  it('an unhandled key does not re-arm the timer', () => {
    // The re-arm split (issue #169): only Tab and focus
    // re-arm. Issue #77's fix armed on every key, which the
    // old test pinned — but a key the switch ignores is
    // neither Tab nor navigation, so it leaves an idle deck
    // hidden, exactly like a navigation key.
    const el = idleDeck();
    expect(isIdle(el)).toBe(true);
    key(el, 'a');
    expect(isIdle(el)).toBe(true);
    expect(el.state.stepIndex).toBe(0);
  });

  it('arrow keys navigate without showing the bar', () => {
    const el = idleDeck();
    key(el, 'ArrowRight');
    // The hero has one step, so the walk lands on screen 2.
    expect(el.state.screenIndex).toBe(1);
    expect(isIdle(el)).toBe(true);
    key(el, 'ArrowLeft');
    expect(el.state.screenIndex).toBe(0);
    expect(isIdle(el)).toBe(true);
  });

  it('Space, PageDown and Home navigate without showing the bar', () => {
    const el = idleDeck();
    key(el, ' ');
    expect(el.state.screenIndex).toBe(1);
    expect(isIdle(el)).toBe(true);
    key(el, 'PageDown');
    // Screen 2 ("Your first deck") has three steps, so
    // PageDown advances a step within it, not to screen 3.
    expect(el.state).toEqual({ screenIndex: 1, stepIndex: 1, zoom: 0 });
    expect(isIdle(el)).toBe(true);
    key(el, 'Home');
    expect(el.state.screenIndex).toBe(0);
    expect(isIdle(el)).toBe(true);
  });

  it('focus entering the deck re-arms the timer', () => {
    const el = idleDeck();
    vi.advanceTimersByTime(2500);
    expect(isIdle(el)).toBe(true);
    // jsdom's .focus() does not dispatch focusin, so dispatch
    // the event the browser delivers: focusin is composed, and
    // the F1 tests use the same composed: true pattern for
    // events crossing the shadow boundary.
    prevBtn(el).dispatchEvent(new window.FocusEvent('focusin', { bubbles: true, composed: true }));
    expect(isIdle(el)).toBe(false);
  });

  it('the bottom reserve is unchanged while idle', () => {
    // Hiding changes opacity and visibility, never height: the
    // reserve the fit guarantees (§7.2) must be identical
    // before and after the controls hide.
    const el = idleDeck();
    const before = varOf(el, '--wd-reserve-bottom');
    expect(before).not.toBe('');
    vi.advanceTimersByTime(2500);
    expect(isIdle(el)).toBe(true);
    expect(varOf(el, '--wd-reserve-bottom')).toBe(before);
  });

  it('controls: always keeps the bar visible on load and auto-hides after idle on desktop', () => {
    const el = alwaysDeck();
    expect(isIdle(el)).toBe(false);
    expect(deckEl(el).classList.contains('wd-deck--controls-always')).toBe(true);
    vi.advanceTimersByTime(2499);
    expect(isIdle(el)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(isIdle(el)).toBe(true);
  });

  it('controls: always never auto-hides on touch', () => {
    const restore = stubCoarsePointer();
    try {
      const el = alwaysDeck();
      expect(isIdle(el)).toBe(false);
      vi.advanceTimersByTime(5000);
      expect(isIdle(el)).toBe(false);
    } finally {
      restore();
    }
  });

  it('under auto a tap on touch does not show the bar either', () => {
    // The coarse-pointer case of the same split (§6.5, issue
    // #201): under `auto` the timer runs on touch too, and a
    // tap navigates without revealing the bar — the pill is
    // the reveal path on touch, not the tap.
    const restore = stubCoarsePointer();
    try {
      const el = idleDeck();
      expect(isIdle(el)).toBe(true);
      pointer(el, 'pointerdown', 700);
      expect(isIdle(el)).toBe(true);
      vi.advanceTimersByTime(2500);
      expect(isIdle(el)).toBe(true);
    } finally {
      restore();
    }
  });

  it('/ opens the section menu from a hidden bar', () => {
    const el = idleDeck();
    expect(isIdle(el)).toBe(true);
    key(el, '/');
    expect(navMenu(el).hidden).toBe(false);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('true');
    expect(deckEl(el).classList.contains('wd-deck--nav-open')).toBe(true);
    // Keyboard open enters the menu (menu guide): focus lands
    // on the current Section's item, and the bar shows.
    expect(shadowActive(el)).not.toBeNull();
    expect((shadowActive(el) as HTMLElement).classList.contains('wd-nav-menu-item')).toBe(true);
    expect(isIdle(el)).toBe(false);
  });

  it('/ on a link opens the menu (issue #278 follow-up)', () => {
    // A link is an interactive target (§6.1, issue #73) for
    // Space and `p` — but `/` has no native behaviour on a
    // link, so the menu opens from a panel link just as from
    // the pill or a button. Only a text input keeps the
    // keystroke.
    const el = createDeck('# T\n\n* [Example](https://example.com)\n');
    vi.useFakeTimers();
    const link = panels(el)[0]?.querySelector('a') as HTMLElement;
    expect(link).toBeDefined();
    link.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: '/', bubbles: true, composed: true, cancelable: true }),
    );
    expect(navMenu(el).hidden).toBe(false);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('true');
  });

  it('/ on a text input does not open the menu (issue #278 follow-up)', () => {
    // A text input is the one target that keeps the
    // keystroke (§6.1): `/` must type there, not open the
    // menu.
    const el = createDeck(SAMPLE_DECK);
    const input = document.createElement('input');
    const area = document.createElement('textarea');
    el.shadowRoot?.appendChild(input);
    el.shadowRoot?.appendChild(area);
    input.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: '/', bubbles: true, composed: true, cancelable: true }),
    );
    expect(navMenu(el).hidden).toBe(true);
    area.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: '/', bubbles: true, composed: true, cancelable: true }),
    );
    expect(navMenu(el).hidden).toBe(true);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('false');
  });

  it('Escape closes the menu and the bar returns to hidden after the idle interval', () => {
    const el = idleDeck();
    key(el, '/');
    expect(navMenu(el).hidden).toBe(false);
    key(el, 'Escape');
    expect(navMenu(el).hidden).toBe(true);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('false');
    // Focus returns to the indicator (§6.6), and closing
    // re-arms the timer: the bar stays visible for the
    // interval, it does not snap hidden.
    expect(shadowActive(el)).toBe(indicator(el));
    expect(isIdle(el)).toBe(false);
    vi.advanceTimersByTime(2499);
    expect(isIdle(el)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(isIdle(el)).toBe(true);
  });

  it('the menu open never idles', () => {
    const el = idleDeck();
    indicator(el).click();
    expect(navMenu(el).hidden).toBe(false);
    // The timer fires, but the deck is not idle while its
    // menu is open (§6.6) — the cursor must stay visible over
    // it, and the bar must not hide under it.
    vi.advanceTimersByTime(2500);
    expect(isIdle(el)).toBe(false);
    key(el, 'Escape');
    vi.advanceTimersByTime(2500);
    expect(isIdle(el)).toBe(true);
  });

  it('tapping the pill while idle opens the menu and shows the bar', () => {
    // The pill is the reveal path (§6.5, issue #201): it stays
    // visible while idle, and tapping it opens the section
    // menu and brings the full bar back through the menu-open
    // path (onOpen re-arms the idle timer).
    const el = idleDeck();
    expect(isIdle(el)).toBe(true);
    indicator(el).click();
    expect(navMenu(el).hidden).toBe(false);
    expect(indicator(el).getAttribute('aria-expanded')).toBe('true');
    expect(isIdle(el)).toBe(false);
  });

  it('the Pause control hides with the bar', () => {
    // The auto-advance Pause / Resume button (§6.8) is part
    // of the nav bar unit: it lives inside .wd-controls, so
    // the idle rule hides it with the rest of the row. The
    // consequence is stated in the PR: a kiosk deck with its
    // bar hidden gives no visible pause control — a mouse move
    // (or Tab) reveals the bar and the control with it, and on
    // touch the pill is the reveal path: a tap does not bring
    // it back (§6.5, issue #201). No new keyboard shortcut for
    // pause is added here; that would be scope creep. `P`
    // still toggles the same latched pause while the bar is
    // hidden (issue #190), pinned by its own test.
    const el = aaIdleDeck();
    expect(controlsEl(el).contains(autoAdvanceBtn(el))).toBe(true);
    expect(autoAdvanceBtn(el).hidden).toBe(false);
    expect(isIdle(el)).toBe(true);
    el.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true }));
    expect(isIdle(el)).toBe(false);
    expect(autoAdvanceBtn(el).hidden).toBe(false);
    // It hides again — and a tap does not bring it back.
    vi.advanceTimersByTime(2500);
    expect(isIdle(el)).toBe(true);
    pointer(el, 'pointerdown', 700);
    expect(isIdle(el)).toBe(true);
  });
});

describe('auto-advance (§6.8, issue #167)', () => {
  // jsdom + fake timers pin the timer logic — the countdown,
  // the reset, the pause and its resume — not real-time
  // playback on a kiosk. The real 10s cadence on a lobby
  // display is a live check.
  afterEach(() => {
    vi.useRealTimers();
  });

  /** In-process BroadcastChannel stand-in (same as the presenter tests): same-name instances deliver to each other. */
  class FakeBroadcastChannel {
    static instances: FakeBroadcastChannel[] = [];
    name: string;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    closed = false;
    constructor(name: string) {
      this.name = name;
      FakeBroadcastChannel.instances.push(this);
    }
    postMessage(data: unknown): void {
      for (const inst of FakeBroadcastChannel.instances) {
        if (inst !== this && inst.name === this.name && !inst.closed) inst.onmessage?.({ data });
      }
    }
    close(): void {
      this.closed = true;
    }
  }

  const PRESENTER_PAGE = 'https://example.com/demo/presenter.html';
  let openSpy: ReturnType<typeof vi.spyOn>;
  let fakeWindow: { closed: boolean; focus: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    FakeBroadcastChannel.instances = [];
    vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
    fakeWindow = { closed: false, focus: vi.fn(), close: vi.fn() };
    openSpy = vi.spyOn(window, 'open').mockReturnValue(fakeWindow as unknown as Window);
  });

  // Three screens, six steps: 3 + 2 + 1. The deck default is
  // 2s; individual screens override it in the override test.
  const AA_DECK = `---
auto-advance: 2
---

<!-- reveal: step -->

# One

* Alpha
* Beta
* Gamma

***

<!-- reveal: step -->

# Two

* Delta
* Epsilon

***

# Three

* Zeta
`;

  function aaDeck(markdown = AA_DECK): WalkdownDeckElement {
    // A test that builds two decks must not install the fakes
    // twice — the second deck's timers start at the current
    // fake time, which is what those tests want.
    if (!vi.isFakeTimers()) vi.useFakeTimers();
    return createDeck(markdown);
  }

  function autoAdvanceBtn(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-auto-advance') as HTMLButtonElement;
  }

  it('advances one step after the deck delay', () => {
    const el = aaDeck();
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    vi.advanceTimersByTime(1999);
    expect(el.state.stepIndex).toBe(0);
    vi.advanceTimersByTime(1);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 1, zoom: 0 });
  });

  it('advances one step at a time, across screens', () => {
    const el = aaDeck();
    vi.advanceTimersByTime(2000);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 1, zoom: 0 });
    vi.advanceTimersByTime(2000);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 2, zoom: 0 });
    vi.advanceTimersByTime(2000);
    expect(el.state).toEqual({ screenIndex: 1, stepIndex: 0, zoom: 0 });
  });

  it('manual navigation resets the timer', () => {
    const el = aaDeck();
    vi.advanceTimersByTime(1500);
    el.next();
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 1, zoom: 0 });
    // The old countdown is gone: 2s from the manual step, not
    // 500ms from the load.
    vi.advanceTimersByTime(1999);
    expect(el.state.stepIndex).toBe(1);
    vi.advanceTimersByTime(1);
    expect(el.state.stepIndex).toBe(2);
  });

  it('a keyboard navigation resets the timer too', () => {
    const el = aaDeck();
    vi.advanceTimersByTime(1500);
    key(el, 'ArrowRight');
    expect(el.state.stepIndex).toBe(1);
    vi.advanceTimersByTime(1999);
    expect(el.state.stepIndex).toBe(1);
    vi.advanceTimersByTime(1);
    expect(el.state.stepIndex).toBe(2);
  });

  it('pointer activity pauses, and it resumes after the idle interval', () => {
    const el = aaDeck();
    vi.advanceTimersByTime(1500);
    // A pointer move is activity, not navigation: the countdown
    // pauses at once, and resumes 2.5s later with a fresh delay.
    el.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true }));
    vi.advanceTimersByTime(2000);
    expect(el.state.stepIndex).toBe(0);
    vi.advanceTimersByTime(500);
    // The resume fired at 1500 + 2500: a fresh 2s countdown.
    expect(el.state.stepIndex).toBe(0);
    vi.advanceTimersByTime(1999);
    expect(el.state.stepIndex).toBe(0);
    vi.advanceTimersByTime(1);
    expect(el.state.stepIndex).toBe(1);
  });

  it('a wheel turn pauses the countdown', () => {
    const el = aaDeck();
    vi.advanceTimersByTime(1500);
    screenEl(el).dispatchEvent(new window.WheelEvent('wheel', { bubbles: true }));
    vi.advanceTimersByTime(2000);
    expect(el.state.stepIndex).toBe(0);
  });

  it('stops at the last step and never loops', () => {
    const el = aaDeck();
    // Five advances cover all six steps.
    vi.advanceTimersByTime(2000 * 5);
    expect(el.state).toEqual({ screenIndex: 2, stepIndex: 0, zoom: 0 });
    vi.advanceTimersByTime(60_000);
    expect(el.state).toEqual({ screenIndex: 2, stepIndex: 0, zoom: 0 });
    // A deck jumped straight to the end never arms at all.
    const el2 = aaDeck();
    el2.jumpTo(2);
    vi.advanceTimersByTime(60_000);
    expect(el2.state).toEqual({ screenIndex: 2, stepIndex: 0, zoom: 0 });
  });

  it('per-screen override wins, and a screen can turn it off', () => {
    const deck = `---
auto-advance: 2
---

<!-- reveal: step -->

# One

* Alpha
* Beta

***

<!-- reveal: step; auto-advance: 1 -->

# Two

* Delta
* Epsilon

***

<!-- reveal: step; auto-advance: off -->

# Three

* Zeta
* Eta
`;
    const el = aaDeck(deck);
    // Screen 1: the deck default, 2s.
    vi.advanceTimersByTime(2000);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 1, zoom: 0 });
    vi.advanceTimersByTime(2000);
    expect(el.state).toEqual({ screenIndex: 1, stepIndex: 0, zoom: 0 });
    // Screen 2: its own 1s.
    vi.advanceTimersByTime(999);
    expect(el.state.stepIndex).toBe(0);
    vi.advanceTimersByTime(1);
    expect(el.state).toEqual({ screenIndex: 1, stepIndex: 1, zoom: 0 });
    vi.advanceTimersByTime(1000);
    expect(el.state).toEqual({ screenIndex: 2, stepIndex: 0, zoom: 0 });
    // Screen 3: off — the countdown never fires again.
    vi.advanceTimersByTime(60_000);
    expect(el.state).toEqual({ screenIndex: 2, stepIndex: 0, zoom: 0 });
  });

  it('the pause control shows only on auto-advance decks, and latches', () => {
    const el = aaDeck();
    const btn = autoAdvanceBtn(el);
    expect(btn.hidden).toBe(false);
    expect(btn.getAttribute('aria-label')).toBe('Pause auto-advance');
    // Latched pause: the countdown stops and stays stopped.
    btn.click();
    expect(btn.getAttribute('aria-label')).toBe('Resume auto-advance');
    vi.advanceTimersByTime(60_000);
    expect(el.state.stepIndex).toBe(0);
    // Manual navigation while latched moves but does not re-arm.
    el.next();
    expect(el.state.stepIndex).toBe(1);
    vi.advanceTimersByTime(60_000);
    expect(el.state.stepIndex).toBe(1);
    // Play re-arms with a fresh delay from the current screen.
    btn.click();
    expect(btn.getAttribute('aria-label')).toBe('Pause auto-advance');
    vi.advanceTimersByTime(2000);
    expect(el.state.stepIndex).toBe(2);
    // A deck without auto-advance has no control at all.
    const plain = aaDeck(`# A\n\n* One\n`);
    expect(autoAdvanceBtn(plain).hidden).toBe(true);
  });

  it('P toggles the same latched pause as the button, and stays in sync with it', () => {
    const el = aaDeck();
    const btn = autoAdvanceBtn(el);
    expect(btn.getAttribute('aria-label')).toBe('Pause auto-advance');
    // P pauses: the countdown stops and stays stopped, and the
    // button follows the latch.
    key(el, 'p');
    expect(btn.getAttribute('aria-label')).toBe('Resume auto-advance');
    vi.advanceTimersByTime(60_000);
    expect(el.state.stepIndex).toBe(0);
    // P again resumes: a fresh delay from the current screen.
    key(el, 'P');
    expect(btn.getAttribute('aria-label')).toBe('Pause auto-advance');
    vi.advanceTimersByTime(2000);
    expect(el.state.stepIndex).toBe(1);
    // And the button still toggles the same latch P just used.
    btn.click();
    expect(btn.getAttribute('aria-label')).toBe('Resume auto-advance');
    vi.advanceTimersByTime(60_000);
    expect(el.state.stepIndex).toBe(1);
  });

  it('P works while the bar is hidden and does not reveal it', () => {
    const el = aaDeck();
    const btn = autoAdvanceBtn(el);
    // The deck starts idle under `auto` (issue #169): the bar
    // is hidden from the first paint.
    expect(deckEl(el).classList.contains('wd-deck--idle')).toBe(true);
    key(el, 'p');
    expect(btn.getAttribute('aria-label')).toBe('Resume auto-advance');
    // The bar stays hidden — P is a presenting key, not Tab —
    // and the pause holds.
    expect(deckEl(el).classList.contains('wd-deck--idle')).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(el.state.stepIndex).toBe(0);
    // Resuming from the hidden bar works the same way.
    key(el, 'p');
    expect(btn.getAttribute('aria-label')).toBe('Pause auto-advance');
    expect(deckEl(el).classList.contains('wd-deck--idle')).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(el.state.stepIndex).toBe(1);
  });

  it('P while blanked is a no-op for pause state — blanking owns the pause', () => {
    const el = aaDeck();
    const btn = autoAdvanceBtn(el);
    key(el, 'b');
    expect(btn.getAttribute('aria-label')).toBe('Pause auto-advance');
    // P under the blank is swallowed (§6.9): the latch never
    // moves, so un-blanking resumes the countdown.
    key(el, 'p');
    expect(btn.getAttribute('aria-label')).toBe('Pause auto-advance');
    key(el, 'Escape');
    vi.advanceTimersByTime(2000);
    expect(el.state.stepIndex).toBe(1);
  });

  it('P is a no-op on a deck without auto-advance', () => {
    const el = aaDeck(`# A\n\n* One\n`);
    const btn = autoAdvanceBtn(el);
    expect(btn.hidden).toBe(true);
    // The old binding opened a presenter window here; the new
    // one must not — there is nothing to pause, and no window
    // to open.
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    try {
      key(el, 'p');
      expect(open).not.toHaveBeenCalled();
    } finally {
      open.mockRestore();
    }
    expect(btn.hidden).toBe(true);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    vi.advanceTimersByTime(60_000);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
  });

  it('P is a no-op under reduced motion, and the latch stays off', () => {
    const origMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    const el = aaDeck();
    try {
      expect(autoAdvanceBtn(el).hidden).toBe(true);
      // The old binding opened a presenter window here; the new
      // one must not.
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      try {
        key(el, 'p');
        expect(open).not.toHaveBeenCalled();
      } finally {
        open.mockRestore();
      }
      expect(autoAdvanceBtn(el).hidden).toBe(true);
      vi.advanceTimersByTime(60_000);
      expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    } finally {
      window.matchMedia = origMatchMedia;
    }
    // The P press must not have latched anything on this deck:
    // with the preference restored, a navigation shows the
    // control reading Pause, and the countdown runs from there.
    el.next();
    expect(autoAdvanceBtn(el).hidden).toBe(false);
    expect(autoAdvanceBtn(el).getAttribute('aria-label')).toBe('Pause auto-advance');
    vi.advanceTimersByTime(2000);
    expect(el.state.stepIndex).toBe(2);
  });

  it('P on a link types there — it does not pause', () => {
    const el = aaDeck(`---\nauto-advance: 2\n---\n\n<!-- reveal: step -->\n\n# T\n\n* [Example](https://example.com)\n* Two\n`);
    const btn = autoAdvanceBtn(el);
    expect(btn.getAttribute('aria-label')).toBe('Pause auto-advance');
    const link = panels(el)[0]?.querySelector('a') as HTMLElement;
    expect(link).toBeDefined();
    link.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'p', bubbles: true, composed: true, cancelable: true }),
    );
    expect(btn.getAttribute('aria-label')).toBe('Pause auto-advance');
    // The countdown was never latched: the interaction pause
    // resumes after the 2.5s idle interval, then the 2s delay
    // fires from the current screen.
    vi.advanceTimersByTime(4500);
    expect(el.state.stepIndex).toBe(1);
  });

  it('reduced motion disables it, and hides the control', () => {
    const origMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    try {
      const el = aaDeck();
      expect(autoAdvanceBtn(el).hidden).toBe(true);
      vi.advanceTimersByTime(60_000);
      expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });

  it('a hidden tab pauses; becoming visible re-arms with a fresh delay', () => {
    const el = aaDeck();
    vi.advanceTimersByTime(1500);
    try {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new window.Event('visibilitychange'));
      vi.advanceTimersByTime(60_000);
      expect(el.state.stepIndex).toBe(0);
      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      document.dispatchEvent(new window.Event('visibilitychange'));
      vi.advanceTimersByTime(1999);
      expect(el.state.stepIndex).toBe(0);
      vi.advanceTimersByTime(1);
      expect(el.state.stepIndex).toBe(1);
    } finally {
      // Remove the own property: the prototype getter (false
      // in jsdom) takes over again for the tests after this one.
      delete (document as unknown as Record<string, unknown>).hidden;
    }
  });

  it('a joined presenter window never advances; the owner keeps its countdown', () => {
    const joined = aaDeck();
    joined.joinPresenterChannel('test-channel');
    expect(autoAdvanceBtn(joined).hidden).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(joined.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    // The owner window — the one that opened the presenter —
    // keeps advancing: joining is not the owner's behaviour.
    const owner = aaDeck();
    owner.openPresenter(PRESENTER_PAGE);
    expect(openSpy).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    expect(owner.state.stepIndex).toBe(1);
  });

  it('a presenter navigation resets the countdown', () => {
    const el = aaDeck();
    el.openPresenter(PRESENTER_PAGE);
    vi.advanceTimersByTime(1500);
    // A state from the other window is a navigation (§6.7):
    // the countdown restarts from the new state.
    el.applyRemoteState({ screenIndex: 0, stepIndex: 1, zoom: 0 });
    vi.advanceTimersByTime(1999);
    expect(el.state.stepIndex).toBe(1);
    vi.advanceTimersByTime(1);
    expect(el.state.stepIndex).toBe(2);
  });

  it('the shipped demo deck does not configure auto-advance', () => {
    const el = createDeck(SAMPLE_DECK);
    expect(el.deck?.sections.every((s) => s.screens.every((screen) => screen.autoAdvanceMs === undefined))).toBe(true);
    expect(autoAdvanceBtn(el).hidden).toBe(true);
  });
});

describe('blank screen (§6.9, issue #170)', () => {
  // jsdom pins the overlay at DOM-structure + CSS-text level
  // and the state machine with fake timers — it cannot render
  // paint, so the felt experience (a clean black/white
  // full-screen blank, no flash on un-blank) is a live check.
  afterEach(() => {
    vi.useRealTimers();
  });

  function blankEl(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-blank') as HTMLElement;
  }

  function navMenu(el: WalkdownDeckElement): HTMLDivElement {
    return el.shadowRoot?.querySelector('.wd-nav-menu') as HTMLDivElement;
  }

  function overviewEl(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-overview') as HTMLElement;
  }

  /** The auto-advance deck from the §6.8 tests: 3 screens, 6 steps, 2s delay. */
  const AA_DECK = `---\nauto-advance: 2\n---\n\n<!-- reveal: step -->\n\n# One\n\n* Alpha\n* Beta\n* Gamma\n\n***\n\n<!-- reveal: step -->\n\n# Two\n\n* Delta\n* Epsilon\n\n***\n\n# Three\n\n* Zeta\n`;

  function aaDeck(): WalkdownDeckElement {
    if (!vi.isFakeTimers()) vi.useFakeTimers();
    return createDeck(AA_DECK);
  }

  it('B blanks to black, W blanks to white', () => {
    const el = createDeck(SAMPLE_DECK);
    expect(el.blank).toBeNull();
    expect(blankEl(el).hidden).toBe(true);
    key(el, 'b');
    expect(el.blank).toBe('black');
    expect(blankEl(el).hidden).toBe(false);
    expect(blankEl(el).classList.contains('wd-blank--white')).toBe(false);
    expect(blankEl(el).getAttribute('aria-hidden')).toBe('true');
    key(el, 'w');
    expect(el.blank).toBe('white');
    expect(blankEl(el).hidden).toBe(false);
    expect(blankEl(el).classList.contains('wd-blank--white')).toBe(true);
  });

  it('the same key dismisses, the other key switches colour', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'b');
    expect(el.blank).toBe('black');
    key(el, 'b');
    expect(el.blank).toBeNull();
    expect(blankEl(el).hidden).toBe(true);
    key(el, 'w');
    expect(el.blank).toBe('white');
    // The other key switches colour instead of dismissing:
    // the overlay stays up, now black.
    key(el, 'b');
    expect(el.blank).toBe('black');
    expect(blankEl(el).hidden).toBe(false);
    key(el, 'w');
    expect(el.blank).toBe('white');
    key(el, 'w');
    expect(el.blank).toBeNull();
  });

  it('Escape dismisses, and blanking closes the open menu first', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, '/');
    expect(navMenu(el).hidden).toBe(false);
    // Blanking closes the menu: an open menu under the overlay
    // would be invisible and unreachable.
    key(el, 'b');
    expect(el.blank).toBe('black');
    expect(navMenu(el).hidden).toBe(true);
    key(el, 'Escape');
    expect(el.blank).toBeNull();
    expect(navMenu(el).hidden).toBe(true);
  });

  it('a navigation key dismisses without navigating', () => {
    const el = createDeck(SAMPLE_DECK);
    el.next();
    el.next();
    const before = el.state;
    key(el, 'b');
    expect(el.state).toEqual(before);
    // The first press un-blanks only.
    key(el, 'ArrowRight');
    expect(el.blank).toBeNull();
    expect(el.state).toEqual(before);
    // The second press walks.
    key(el, 'ArrowRight');
    expect(el.state).not.toEqual(before);
    // Space and Home behave the same: dismiss only.
    const mid = el.state;
    key(el, 'w');
    key(el, ' ');
    expect(el.blank).toBeNull();
    expect(el.state).toEqual(mid);
    key(el, 'b');
    key(el, 'Home');
    expect(el.blank).toBeNull();
    expect(el.state).toEqual(mid);
  });

  it('a click on the overlay dismisses without navigating', () => {
    const el = createDeck(SAMPLE_DECK);
    el.next();
    el.next();
    const before = el.state;
    key(el, 'b');
    blankEl(el).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(el.blank).toBeNull();
    expect(el.state).toEqual(before);
  });

  it('B/W do nothing on an interactive target, blanked or not', () => {
    // A link is an interactive target (§6.1, issue #73): B/W
    // must type there, not blank or un-blank — same rule as
    // Space, `p` and `/`.
    const el = createDeck('# T\n\n* [Example](https://example.com)\n');
    const link = panels(el)[0]?.querySelector('a') as HTMLElement;
    expect(link).toBeDefined();
    link.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'b', bubbles: true, composed: true, cancelable: true }),
    );
    expect(el.blank).toBeNull();
    link.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'w', bubbles: true, composed: true, cancelable: true }),
    );
    expect(el.blank).toBeNull();
    // And while blanked, B on the link leaves the blank on.
    key(el, 'b');
    expect(el.blank).toBe('black');
    link.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'b', bubbles: true, composed: true, cancelable: true }),
    );
    expect(el.blank).toBe('black');
  });

  it('blanking never changes the screen/step', () => {
    const el = createDeck(SAMPLE_DECK);
    el.next();
    el.next();
    const before = el.state;
    key(el, 'b');
    expect(el.state).toEqual(before);
    key(el, 'w');
    expect(el.state).toEqual(before);
    key(el, 'Escape');
    expect(el.state).toEqual(before);
  });

  it('Tab un-blanks', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'b');
    expect(el.blank).toBe('black');
    key(el, 'Tab');
    expect(el.blank).toBeNull();
  });

  it('other keys are swallowed while blanked', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'b');
    const before = el.state;
    // Zoom would change the state if it fired.
    key(el, '+');
    expect(el.state).toEqual(before);
    expect(el.blank).toBe('black');
    // The menu cannot open under the overlay.
    key(el, '/');
    expect(navMenu(el).hidden).toBe(true);
    expect(el.blank).toBe('black');
  });

  it('B does nothing with no deck', () => {
    const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
    el.setContainerSize(1440, 900);
    document.body.appendChild(el);
    key(el, 'b');
    expect(el.blank).toBeNull();
    expect(blankEl(el).hidden).toBe(true);
    key(el, 'w');
    expect(el.blank).toBeNull();
  });

  it('a new deck clears the blank', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'b');
    expect(el.blank).toBe('black');
    el.markdown = '# Other\n\n* One\n';
    expect(el.blank).toBeNull();
    expect(blankEl(el).hidden).toBe(true);
  });

  it('auto-advance pauses while blanked and resumes on un-blank', () => {
    const el = aaDeck();
    // Partway through the 2s countdown.
    vi.advanceTimersByTime(1500);
    expect(el.state.stepIndex).toBe(0);
    key(el, 'b');
    expect(el.blank).toBe('black');
    // Ten seconds blanked: no advance — not at the 2s delay,
    // and not at the 2.5s resume interval either. The
    // countdown is cleared at once, and the delay gate keeps
    // the resume timer from firing underneath.
    vi.advanceTimersByTime(10_000);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    // Un-blanking re-arms with a fresh delay from the current
    // screen: 2s, not the time already spent.
    key(el, 'b');
    expect(el.blank).toBeNull();
    vi.advanceTimersByTime(1999);
    expect(el.state.stepIndex).toBe(0);
    vi.advanceTimersByTime(1);
    expect(el.state.stepIndex).toBe(1);
  });

  it('the overlay covers the nav bar (DOM structure)', () => {
    const el = createDeck(SAMPLE_DECK);
    // After the controls and the menu — so it paints over
    // them (z-index 5 over 4 over 3), and the screen-enter
    // animation (on the screen element) never moves it. The
    // image zoom lightbox (issue #360) is the deck's last
    // child now, above Markdown mode at z-index 9 (Markdown
    // mode, z-index 8, sits above the help, z-index 7, above
    // the overview, z-index 6, above the blank, z-index 5).
    const children = [...deckEl(el).children];
    expect(children.indexOf(blankEl(el))).toBeGreaterThan(children.indexOf(navMenu(el)));
    expect(children.indexOf(overviewEl(el))).toBeGreaterThan(children.indexOf(blankEl(el)));
    expect(deckEl(el).lastElementChild?.classList.contains('wd-zoom')).toBe(true);
    expect(blankEl(el).getAttribute('aria-hidden')).toBe('true');
  });
});

describe('overview grid (§6.10, issue #171)', () => {
  // jsdom pins the grid at DOM-structure + CSS-text level and
  // the state machine with fake timers — it cannot render
  // paint, so whether the grid reads at a glance (tile
  // content recognisable, layout clean) is a live check.
  afterEach(() => {
    vi.useRealTimers();
  });

  function overview(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-overview') as HTMLElement;
  }
  function tiles(el: WalkdownDeckElement): HTMLAnchorElement[] {
    return [...(el.shadowRoot?.querySelectorAll('.wd-overview-tile') as NodeListOf<HTMLAnchorElement>)];
  }
  function tileTitle(el: WalkdownDeckElement, i: number): string {
    return tiles(el)[i]?.querySelector('.wd-overview-tile-title')?.textContent ?? '';
  }
  function tileSection(el: WalkdownDeckElement, i: number): string {
    return tiles(el)[i]?.querySelector('.wd-overview-tile-section')?.textContent ?? '';
  }
  function shadowActive(el: WalkdownDeckElement): Element | null {
    return el.shadowRoot?.activeElement ?? null;
  }
  function focusOut(from: Element, relatedTarget: EventTarget | null): void {
    // jsdom's .focus() does not dispatch focusout either, so
    // dispatch the composed event the browser delivers on a
    // Tab-out: it bubbles to the shadow root, where the
    // overlays' exit handler reads the destination from
    // `relatedTarget` (issue #268) — for the grid there is no
    // such handler any more (issue #290), so a focusout must
    // leave it open.
    from.dispatchEvent(
      new window.FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: relatedTarget as EventTarget }),
    );
  }
  // Dispatch a keydown on the focused tile (or the grid itself),
  // composed so the event crosses the shadow boundary to the
  // host's walk handler — exactly like a real keypress.
  function gridKey(el: WalkdownDeckElement, keyName: string): void {
    const target = shadowActive(el) ?? overview(el);
    target.dispatchEvent(new window.KeyboardEvent('keydown', { key: keyName, bubbles: true, composed: true, cancelable: true }));
  }
  function navMenu(el: WalkdownDeckElement): HTMLDivElement {
    return el.shadowRoot?.querySelector('.wd-nav-menu') as HTMLDivElement;
  }
  function blankEl(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-blank') as HTMLElement;
  }

  /** The auto-advance deck from the §6.8 tests: 3 screens, 6 steps, 2s delay. */
  const AA_DECK = `---\nauto-advance: 2\n---\n\n<!-- reveal: step -->\n\n# One\n\n* Alpha\n* Beta\n* Gamma\n\n***\n\n<!-- reveal: step -->\n\n# Two\n\n* Delta\n* Epsilon\n\n***\n\n# Three\n\n* Zeta\n`;

  function aaDeck(): WalkdownDeckElement {
    if (!vi.isFakeTimers()) vi.useFakeTimers();
    return createDeck(AA_DECK);
  }

  it('O opens a grid of title tiles — one per screen, current highlighted — and does not move the deck', () => {
    const el = createDeck(SAMPLE_DECK);
    const ov = overview(el);
    expect(ov.hidden).toBe(true);
    expect(ov.getAttribute('role')).toBe('dialog');
    expect(ov.getAttribute('aria-modal')).toBe('true');
    expect(ov.getAttribute('aria-label')).toBe('Overview');
    key(el, 'o');
    expect(ov.hidden).toBe(false);
    expect(tiles(el)).toHaveLength(29);
    expect(tileTitle(el, 0)).toBe('Walkdown');
    expect(tileTitle(el, 3)).toBe('Bullets become panels');
    expect(tileTitle(el, 18)).toBe('A video, right here');
    expect(tileTitle(el, 22)).toBe('One panel, standing out');
    expect(tileTitle(el, 23)).toBe('Three palettes, settled');
    expect(tileTitle(el, 26)).toBe('Terracotta');
    expect(tileSection(el, 0)).toBe('Intro');
    expect(tileSection(el, 10)).toBe('Customize');
    expect(tileSection(el, 16)).toBe('Examples');
    expect(tileSection(el, 23)).toBe('Themes');
    // The number is the screen's 1-based position.
    expect(tiles(el)[0]?.querySelector('.wd-overview-tile-number')?.textContent).toBe('1');
    expect(tiles(el)[21]?.querySelector('.wd-overview-tile-number')?.textContent).toBe('22');
    // Tiles are real anchors to the deep link (§1.4): the
    // first step of each screen — no handler of any kind on
    // a tile (issue #290).
    expect(tiles(el).every((t) => t.tagName === 'A')).toBe(true);
    expect(tiles(el).map((t) => t.getAttribute('href'))).toEqual(
      Array.from({ length: 29 }, (_, i) => `#/${i + 1}/1`),
    );
    // The current screen's tile is highlighted, and only it.
    expect(tiles(el)[0]?.classList.contains('wd-overview-tile--current')).toBe(true);
    expect(tiles(el)[0]?.getAttribute('aria-current')).toBe('true');
    expect(tiles(el)[1]?.classList.contains('wd-overview-tile--current')).toBe(false);
    expect(tiles(el)[1]?.getAttribute('aria-current')).toBeNull();
    // Opening the grid does not change the deck state.
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
  });

  it('Escape and O close the grid', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'o');
    expect(overview(el).hidden).toBe(false);
    key(el, 'Escape');
    expect(overview(el).hidden).toBe(true);
    key(el, 'o');
    expect(overview(el).hidden).toBe(false);
    key(el, 'o');
    expect(overview(el).hidden).toBe(true);
  });

  it('clicking a tile closes the grid; its anchor href is the route to that screen (issue #290)', () => {
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(1);
    el.next();
    expect(el.state).toEqual({ screenIndex: 1, stepIndex: 1, zoom: 0 });
    key(el, 'o');
    expect(tiles(el)[5]?.getAttribute('href')).toBe('#/6/1');
    tiles(el)[5]?.click();
    // The click itself closes the grid (grid-level listener)
    // — in a real browser the anchor's default action then
    // changes the hash and the router navigates (pinned in
    // e2e; jsdom does not navigate on an anchor click, so the
    // router half is driven explicitly below, as the browser
    // would).
    expect(overview(el).hidden).toBe(true);
    expect(el.state).toEqual({ screenIndex: 1, stepIndex: 1, zoom: 0 });
    window.location.hash = '#/6/1';
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    expect(el.state).toEqual({ screenIndex: 5, stepIndex: 0, zoom: 0 });
    // A jump to the current screen just closes the grid.
    key(el, 'o');
    tiles(el)[5]?.click();
    expect(el.state).toEqual({ screenIndex: 5, stepIndex: 0, zoom: 0 });
    expect(overview(el).hidden).toBe(true);
  });

  it('a click on the backdrop closes the grid without jumping', () => {
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(4);
    key(el, 'o');
    overview(el).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(overview(el).hidden).toBe(true);
    expect(el.state).toEqual({ screenIndex: 4, stepIndex: 0, zoom: 0 });
  });

  it('arrow keys move the selection by visual position', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'o');
    // Opening focuses the current screen's tile.
    expect(shadowActive(el)).toBe(tiles(el)[0]);
    // jsdom has no layout, so the grid falls back to 4 columns:
    // Down moves one visual row (+4), Right stays in the row.
    gridKey(el, 'ArrowDown');
    expect(shadowActive(el)).toBe(tiles(el)[4]);
    gridKey(el, 'ArrowRight');
    expect(shadowActive(el)).toBe(tiles(el)[5]);
    gridKey(el, 'ArrowUp');
    expect(shadowActive(el)).toBe(tiles(el)[1]);
    gridKey(el, 'ArrowLeft');
    expect(shadowActive(el)).toBe(tiles(el)[0]);
    // Left/Right do not cross a row boundary: tile 3 is the
    // last in its row, so Right has no candidate and the
    // selection stays put (the grid scrolls natively instead).
    gridKey(el, 'ArrowRight');
    gridKey(el, 'ArrowRight');
    gridKey(el, 'ArrowRight');
    expect(shadowActive(el)).toBe(tiles(el)[3]);
    gridKey(el, 'ArrowRight');
    expect(shadowActive(el)).toBe(tiles(el)[3]);
    // Home/End jump to the first/last tile.
    gridKey(el, 'End');
    expect(shadowActive(el)).toBe(tiles(el)[28]);
    gridKey(el, 'Home');
    expect(shadowActive(el)).toBe(tiles(el)[0]);
    // PageDown/PageUp move one visible page (4 columns × 2
    // fallback rows = 8 tiles).
    gridKey(el, 'PageDown');
    expect(shadowActive(el)).toBe(tiles(el)[8]);
    gridKey(el, 'PageUp');
    expect(shadowActive(el)).toBe(tiles(el)[0]);
  });

  it('Enter on a focused tile does not jump by code — it activates natively in a real browser (issue #290)', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'o');
    gridKey(el, 'ArrowDown');
    expect(shadowActive(el)).toBe(tiles(el)[4]);
    gridKey(el, 'Enter');
    // No handler jumps on Enter: the browser follows the
    // anchor (pinned in e2e; jsdom does not do activation
    // behaviour). The grid stays open and the state is
    // unchanged — the old code jumped here.
    expect(overview(el).hidden).toBe(false);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    expect(tiles(el)[4]?.getAttribute('href')).toBe('#/5/1');
  });

  it('Enter with focus outside the grid jumps to the selected tile (issue #290)', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'o');
    gridKey(el, 'ArrowDown');
    expect(shadowActive(el)).toBe(tiles(el)[4]);
    // Enter dispatched on the host (focus outside the grid):
    // the host routes it to the grid, which activates the
    // selected tile's anchor. The click closes the grid; the
    // router half is driven explicitly, as the browser would.
    key(el, 'Enter');
    expect(overview(el).hidden).toBe(true);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    window.location.hash = '#/5/1';
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    expect(el.state).toEqual({ screenIndex: 4, stepIndex: 0, zoom: 0 });
  });

  it('Space activates the selected tile — it does not natively activate a link (issue #290)', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'o');
    gridKey(el, 'ArrowDown');
    expect(shadowActive(el)).toBe(tiles(el)[4]);
    gridKey(el, ' ');
    // Space clicks the selected tile's anchor: the click
    // closes the grid. jsdom does not navigate on an anchor
    // click, so the router half is driven explicitly, as the
    // browser would (pinned in e2e too).
    expect(overview(el).hidden).toBe(true);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    window.location.hash = '#/5/1';
    window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    expect(el.state).toEqual({ screenIndex: 4, stepIndex: 0, zoom: 0 });
  });

  it('arrow keys while open do not navigate the deck', () => {
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(2);
    key(el, 'o');
    const before = el.state;
    gridKey(el, 'ArrowDown');
    gridKey(el, 'ArrowRight');
    expect(el.state).toEqual(before);
    // The same holds for a key dispatched on the host (focus
    // outside the grid): it routes to the grid, not the walk.
    key(el, 'ArrowDown');
    expect(el.state).toEqual(before);
    expect(shadowActive(el)).toBe(tiles(el)[11]);
  });

  it('focus moves into the grid on open and back to the screen on close', () => {
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(5);
    key(el, 'o');
    expect(shadowActive(el)).toBe(tiles(el)[5]);
    key(el, 'Escape');
    expect(shadowActive(el)).toBe(screenEl(el));
  });

  it('Tab inside the grid closes it without moving focus (issue #290)', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'o');
    expect(overview(el).hidden).toBe(false);
    // Focus is on the current tile. Tab's keydown closes the
    // grid — and nothing moves focus: Tab's default then
    // moves focus on naturally from the tile (the real
    // destination is pinned in e2e; jsdom has no Tab default).
    const focused = shadowActive(el);
    expect(focused).toBe(tiles(el)[0]);
    gridKey(el, 'Tab');
    expect(overview(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(focused);
    // Shift+Tab closes the same way.
    key(el, 'o');
    expect(overview(el).hidden).toBe(false);
    const focusedAgain = shadowActive(el);
    (shadowActive(el) ?? overview(el)).dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, composed: true, cancelable: true }),
    );
    expect(overview(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(focusedAgain);
  });

  it('a focusout — to another element or to nowhere — does NOT close the grid (issue #290)', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'o');
    expect(overview(el).hidden).toBe(false);
    const nextBtn = el.shadowRoot?.querySelector('.wd-next') as HTMLElement;
    // Focus moving between tiles keeps the grid open.
    focusOut(tiles(el)[0] as HTMLAnchorElement, tiles(el)[1] as HTMLAnchorElement);
    expect(overview(el).hidden).toBe(false);
    // Focus moving to a control outside the grid does not
    // close it either: there is no focus-based close at all —
    // a tap's blur, with any destination or none, can never
    // hide the grid before the click. Tab (keydown) is the
    // only focus-leaving close.
    focusOut(shadowActive(el) as Element, nextBtn);
    expect(overview(el).hidden).toBe(false);
    // The iOS tap's null-destination focusout, delivered after
    // pointerup and before the click: by construction it
    // cannot close the grid — no handler exists for it.
    focusOut(shadowActive(el) as Element, null);
    expect(overview(el).hidden).toBe(false);
  });

  it('a tap on a tile closes the grid even with the tap\'s null-destination focusout before the click (issue #290)', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'o');
    expect(overview(el).hidden).toBe(false);
    const tile = tiles(el).find((t) => t.textContent?.includes('Three palettes, settled'));
    expect(tile).toBeDefined();
    // The iOS tap order, replayed in jsdom: pointerdown, the
    // tap's null-destination focusout, pointerup, then the
    // click. There is no focusout close and no suppression to
    // arm — the focusout is simply ignored — so the grid is
    // still open when the click lands, and the click closes it.
    tile!.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, composed: true }));
    focusOut(shadowActive(el) as Element, null);
    expect(overview(el).hidden).toBe(false);
    tile!.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, composed: true }));
    focusOut(shadowActive(el) as Element, null);
    expect(overview(el).hidden).toBe(false);
    tile!.click();
    expect(overview(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(screenEl(el));
    expect(tile?.getAttribute('href')).toBe('#/24/1');
  });

  it('O does nothing while focus is on a link', () => {
    const el = createDeck('# T\n\n* [Example](https://example.com)\n');
    const link = panels(el)[0]?.querySelector('a') as HTMLElement;
    expect(link).toBeDefined();
    link.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'o', bubbles: true, composed: true, cancelable: true }),
    );
    expect(overview(el).hidden).toBe(true);
  });

  it('auto-advance is suppressed while open and resumes with a fresh delay on close', () => {
    const el = aaDeck();
    vi.advanceTimersByTime(1500);
    key(el, 'o');
    expect(overview(el).hidden).toBe(false);
    // Past the 2s countdown and past the 2.5s resume interval:
    // nothing advances under the grid.
    vi.advanceTimersByTime(5000);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    key(el, 'Escape');
    expect(overview(el).hidden).toBe(true);
    // A fresh delay from the close, not the remainder.
    vi.advanceTimersByTime(1999);
    expect(el.state.stepIndex).toBe(0);
    vi.advanceTimersByTime(1);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 1, zoom: 0 });
  });

  it('opening the grid closes the menu; O is swallowed while blanked', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, '/');
    expect(navMenu(el).hidden).toBe(false);
    key(el, 'o');
    expect(navMenu(el).hidden).toBe(true);
    expect(overview(el).hidden).toBe(false);
    // O while blanked: the grid cannot open under the blank.
    key(el, 'Escape');
    key(el, 'b');
    expect(el.blank).toBe('black');
    key(el, 'o');
    expect(overview(el).hidden).toBe(true);
    expect(el.blank).toBe('black');
    key(el, 'Escape');
    expect(el.blank).toBeNull();
  });

  it('B/W while open close the grid and blank', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'o');
    expect(overview(el).hidden).toBe(false);
    key(el, 'b');
    expect(overview(el).hidden).toBe(true);
    expect(el.blank).toBe('black');
    // Escape while open closes only the grid — never the menu
    // or the blank underneath (there is nothing under it).
    key(el, 'Escape');
    expect(el.blank).toBeNull();
    key(el, 'o');
    key(el, 'w');
    expect(overview(el).hidden).toBe(true);
    expect(el.blank).toBe('white');
  });

  it('tile titles fall back to the first panel text, then the screen number', () => {
    const long = 'A'.repeat(100);
    const el = createDeck(`# One\n\n* Alpha\n\n***\n\n* ${long}\n\n***\n\n<!-- video: ./videos/walkdown-sample.mp4 -->\n`);
    key(el, 'o');
    expect(tiles(el)).toHaveLength(3);
    expect(tileTitle(el, 0)).toBe('One');
    // An untitled screen takes its first panel's text,
    // truncated to 80 characters with an ellipsis.
    expect(tileTitle(el, 1)).toBe(`${'A'.repeat(79)}…`);
    // A video-only screen has no text at all: the number.
    expect(tileTitle(el, 2)).toBe('Screen 3');
  });

  it('the grid survives a deck load, rebuilt for the new deck', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'o');
    expect(tiles(el)).toHaveLength(29);
    el.markdown = '# New\n\n* One\n\n***\n\n# Two\n\n* Two\n';
    expect(overview(el).hidden).toBe(false);
    expect(tiles(el)).toHaveLength(2);
    expect(tileTitle(el, 0)).toBe('New');
    expect(shadowActive(el)).toBe(tiles(el)[0]);
  });

  it('a deck load while the grid is open does not close it — the rebuild focusout is ignored (issue #290)', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'o');
    expect(overview(el).hidden).toBe(false);
    const focused = shadowActive(el) as Element;
    // Chromium fires a focusout with a null destination when
    // the focused tile is removed by the rebuild; jsdom fires
    // none, so simulate it: during the rebuild's
    // replaceChildren, dispatch the focusout the browser
    // would. There is no focusout close left to swallow it —
    // the grid survives a deck load (§6.10) — and sync() then
    // re-selects a tile for the new deck.
    const grid = el.shadowRoot?.querySelector('.wd-overview-grid') as HTMLElement;
    const orig = grid.replaceChildren.bind(grid);
    grid.replaceChildren = (...nodes: Node[]): void => {
      focusOut(focused, null);
      orig(...nodes);
    };
    try {
      el.markdown = '# New\n\n* One\n\n***\n\n# Two\n\n* Two\n';
    } finally {
      grid.replaceChildren = orig;
    }
    expect(overview(el).hidden).toBe(false);
    expect(tiles(el)).toHaveLength(2);
    expect(tileTitle(el, 0)).toBe('New');
    expect(shadowActive(el)).toBe(tiles(el)[0]);
    // And Tab after the load still closes it — on the
    // keydown, not the focusout.
    gridKey(el, 'Tab');
    expect(overview(el).hidden).toBe(true);
  });
});

describe('shortcut help (§6.12, issue #173)', () => {
  // jsdom pins the overlay at DOM-structure + CSS-text level
  // and the state machine with fake timers — it cannot render
  // paint, so whether the list reads clearly on a real phone
  // and desktop is a live check.
  afterEach(() => {
    vi.useRealTimers();
  });

  function helpEl(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-help') as HTMLElement;
  }
  function helpRows(el: WalkdownDeckElement): HTMLElement[] {
    return [...(el.shadowRoot?.querySelectorAll('.wd-help-row') as NodeListOf<HTMLElement>)];
  }
  function helpRow(el: WalkdownDeckElement, i: number): { key: string; action: string } {
    const row = helpRows(el)[i];
    return {
      key: row?.querySelector('.wd-help-key kbd')?.textContent ?? '',
      action: row?.querySelector('.wd-help-action')?.textContent ?? '',
    };
  }
  function shadowActive(el: WalkdownDeckElement): Element | null {
    return el.shadowRoot?.activeElement ?? null;
  }
  function focusIn(target: Element): void {
    // jsdom's .focus() does not dispatch focusin, so dispatch the
    // composed event the browser delivers (the menu's pattern).
    target.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true, composed: true }));
  }
  function focusOut(from: Element, relatedTarget: EventTarget | null): void {
    // jsdom's .focus() does not dispatch focusout either, so
    // dispatch the composed event the browser delivers on a
    // Tab-out: it bubbles to the shadow root, where the
    // overlays' exit handler reads the destination from
    // `relatedTarget` (issue #268).
    from.dispatchEvent(
      new window.FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: relatedTarget as EventTarget }),
    );
  }
  function navMenu(el: WalkdownDeckElement): HTMLDivElement {
    return el.shadowRoot?.querySelector('.wd-nav-menu') as HTMLDivElement;
  }
  function overview(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-overview') as HTMLElement;
  }
  function blankEl(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-blank') as HTMLElement;
  }
  function jumpEl(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-jump') as HTMLElement;
  }

  /** The auto-advance deck from the §6.8 tests: 3 screens, 6 steps, 2s delay. */
  const AA_DECK = `---\nauto-advance: 2\n---\n\n<!-- reveal: step -->\n\n# One\n\n* Alpha\n* Beta\n* Gamma\n\n***\n\n<!-- reveal: step -->\n\n# Two\n\n* Delta\n* Epsilon\n\n***\n\n# Three\n\n* Zeta\n`;

  function aaDeck(): WalkdownDeckElement {
    if (!vi.isFakeTimers()) vi.useFakeTimers();
    return createDeck(AA_DECK);
  }

  it('? opens an overlay listing every keyboard shortcut, and does not move the deck', () => {
    const el = createDeck(SAMPLE_DECK);
    const help = helpEl(el);
    expect(help.hidden).toBe(true);
    expect(help.getAttribute('role')).toBe('dialog');
    expect(help.getAttribute('aria-modal')).toBe('true');
    expect(help.getAttribute('aria-labelledby')).toBe('wd-help-title');
    expect(help.querySelector('#wd-help-title')?.textContent).toBe('Keyboard shortcuts');
    expect(help.getAttribute('tabindex')).toBe('-1');
    key(el, '?');
    expect(help.hidden).toBe(false);
    // One row per shortcut-table row (16), in table order.
    expect(helpRows(el)).toHaveLength(16);
    expect(helpRow(el, 0)).toEqual({ key: '→ / Space / PgDn', action: 'Next step' });
    expect(helpRow(el, 1)).toEqual({ key: '← / PgUp', action: 'Previous step' });
    expect(helpRow(el, 2)).toEqual({ key: '↑ / ↓', action: 'Scroll within the screen' });
    expect(helpRow(el, 3)).toEqual({ key: 'Home', action: 'First screen' });
    expect(helpRow(el, 4)).toEqual({ key: 'End', action: 'Last screen' });
    expect(helpRow(el, 5)).toEqual({ key: '0–9, then Enter', action: 'Jump to a screen by number' });
    expect(helpRow(el, 6)).toEqual({ key: '/', action: 'Open the navigation menu' });
    expect(helpRow(el, 7)).toEqual({ key: 'O', action: 'Open the overview grid' });
    expect(helpRow(el, 8)).toEqual({ key: 'M', action: 'View / edit the Markdown source' });
    expect(helpRow(el, 9)).toEqual({ key: '?', action: 'Open or close this shortcut help' });
    expect(helpRow(el, 10)).toEqual({ key: 'B', action: 'Blank the screen to black' });
    expect(helpRow(el, 11)).toEqual({ key: 'W', action: 'Blank the screen to white' });
    expect(helpRow(el, 12)).toEqual({ key: 'P', action: 'Pause / resume auto-advance' });
    expect(helpRow(el, 13)).toEqual({ key: '+ / =', action: 'Zoom in (text, or the image in image zoom)' });
    expect(helpRow(el, 14)).toEqual({ key: '- / _', action: 'Zoom out (text, or the image in image zoom)' });
    expect(helpRow(el, 15)).toEqual({
      key: 'Esc',
      action: 'Close the menu, overview, help or image zoom; exit Markdown mode; un-blank the screen; cancel a pending number',
    });
    // Opening the help does not change the deck state.
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
  });

  it('Escape and ? close the help', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, '?');
    expect(helpEl(el).hidden).toBe(false);
    key(el, 'Escape');
    expect(helpEl(el).hidden).toBe(true);
    key(el, '?');
    expect(helpEl(el).hidden).toBe(false);
    key(el, '?');
    expect(helpEl(el).hidden).toBe(true);
  });

  it('? does nothing on an interactive target', () => {
    // A link is an interactive target (§6.1, issue #73): ?
    // must type there, not open the help — same rule as
    // Space, `p` and `/`.
    const el = createDeck('# T\n\n* [Example](https://example.com)\n');
    const link = panels(el)[0]?.querySelector('a') as HTMLElement;
    expect(link).toBeDefined();
    link.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: '?', bubbles: true, composed: true, cancelable: true }),
    );
    expect(helpEl(el).hidden).toBe(true);
  });

  it('? does nothing with no deck', () => {
    const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
    el.setContainerSize(1440, 900);
    document.body.appendChild(el);
    key(el, '?');
    expect(helpEl(el).hidden).toBe(true);
  });

  it('opening moves focus into the overlay and closing returns it to the screen region', () => {
    const el = createDeck(SAMPLE_DECK);
    // Focus the screen region first, so there is a "where it
    // was" to return to. (jsdom does not implement
    // delegatesFocus, so the host focus is placed directly —
    // the delegation itself is pinned in the §6.1 test.)
    screenEl(el).focus();
    expect(shadowActive(el)).toBe(screenEl(el));
    key(el, '?');
    expect(shadowActive(el)).toBe(helpEl(el));
    key(el, 'Escape');
    expect(helpEl(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(screenEl(el));
  });

  it('focus leaving the overlay closes it via focusin; focus inside it does not', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, '?');
    expect(helpEl(el).hidden).toBe(false);
    // Focus staying inside the overlay (on the container
    // itself) leaves the help open.
    focusIn(helpEl(el));
    expect(helpEl(el).hidden).toBe(false);
    // Focus moving to another deck element (the screen region)
    // closes it — the overlay owns the focus while open, the
    // same containment as the grid (§6.10).
    focusIn(screenEl(el));
    expect(helpEl(el).hidden).toBe(true);
    // And focus moving outside the deck (Tab out) closes it
    // too — the help must not stay up behind the user's back.
    key(el, '?');
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    focusIn(outside);
    expect(helpEl(el).hidden).toBe(true);
  });

  it('focus leaving the overlay closes it via focusout; focus inside it does not (issue #268)', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, '?');
    expect(helpEl(el).hidden).toBe(false);
    // Focus staying inside the overlay (on the container
    // itself) leaves the help open.
    focusOut(helpEl(el), helpEl(el));
    expect(helpEl(el).hidden).toBe(false);
    // Focus moving to another deck element (the screen region)
    // closes it — the overlay owns the focus while open, the
    // same containment as the grid (§6.10). (The document-level
    // focusin never fires for this move in a real browser:
    // the exit is the shadow root's focusout.)
    focusOut(helpEl(el), screenEl(el));
    expect(helpEl(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(screenEl(el));
  });

  it('focus leaving the overlay for <body> closes it (issue #268)', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, '?');
    expect(helpEl(el).hidden).toBe(false);
    // Tab past the last tab stop: focus falls to <body>, which
    // fires no focusin at all — the focusout's null destination
    // is the only signal, and it closes the help.
    focusOut(helpEl(el), null);
    expect(helpEl(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(screenEl(el));
  });

  it('a pointer press inside the overlay suppresses the null-destination focusout (issue #278)', () => {
    vi.useFakeTimers();
    const el = createDeck(SAMPLE_DECK);
    key(el, '?');
    expect(helpEl(el).hidden).toBe(false);
    // The help has no clickable navigation, so there is no
    // click to swallow — but the suppression is shared with
    // the menu and the grid, and a tap inside the overlay
    // must not close it out from under the pointer.
    helpEl(el).dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, composed: true }));
    focusOut(helpEl(el), null);
    expect(helpEl(el).hidden).toBe(false);
    helpEl(el).dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, composed: true }));
    // iOS order: the focusout after pointerup is still the
    // tap's own, so the overlay stays open.
    focusOut(helpEl(el), null);
    expect(helpEl(el).hidden).toBe(false);
    // Once the next macrotask runs, the Tab-out close works again.
    vi.advanceTimersByTime(0);
    focusOut(helpEl(el), null);
    expect(helpEl(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(screenEl(el));
  });

  it('a click anywhere on the overlay closes it without navigating', () => {
    const el = createDeck(SAMPLE_DECK);
    el.next();
    el.next();
    const before = el.state;
    key(el, '?');
    helpEl(el).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(helpEl(el).hidden).toBe(true);
    expect(el.state).toEqual(before);
  });

  it('? opens the help from the menu (closing it); ? is swallowed while the overview is open or blanked', () => {
    const el = createDeck(SAMPLE_DECK);
    // Menu open: ? opens the help and closes the menu (the
    // #171 precedent — opening an overlay closes the menu,
    // like O from the menu).
    key(el, '/');
    expect(navMenu(el).hidden).toBe(false);
    key(el, '?');
    expect(helpEl(el).hidden).toBe(false);
    expect(navMenu(el).hidden).toBe(true);
    key(el, 'Escape');
    // Overview open: ? is swallowed (the grid owns the keys).
    key(el, 'o');
    expect(overview(el).hidden).toBe(false);
    key(el, '?');
    expect(helpEl(el).hidden).toBe(true);
    expect(overview(el).hidden).toBe(false);
    key(el, 'Escape');
    // Blanked: ? is swallowed (the blank owns the keys).
    key(el, 'b');
    expect(el.blank).toBe('black');
    key(el, '?');
    expect(helpEl(el).hidden).toBe(true);
    expect(el.blank).toBe('black');
    key(el, 'Escape');
    expect(el.blank).toBeNull();
  });

  it('B/W close the help AND blank; Escape closes only the help', () => {
    const el = createDeck(SAMPLE_DECK);
    el.next();
    const before = el.state;
    key(el, '?');
    expect(helpEl(el).hidden).toBe(false);
    // B closes the help and blanks — and does not navigate.
    key(el, 'b');
    expect(helpEl(el).hidden).toBe(true);
    expect(el.blank).toBe('black');
    expect(el.state).toEqual(before);
    // W switches the colour, still blanked.
    key(el, 'w');
    expect(el.blank).toBe('white');
    // Escape un-blanks; the help stays closed.
    key(el, 'Escape');
    expect(el.blank).toBeNull();
    expect(helpEl(el).hidden).toBe(true);
    // And Escape while the help is open closes only the help:
    // the deck does not move.
    key(el, '?');
    key(el, 'Escape');
    expect(helpEl(el).hidden).toBe(true);
    expect(el.state).toEqual(before);
    expect(el.blank).toBeNull();
  });

  it('walk keys do not move the deck while the help is open', () => {
    const el = createDeck(SAMPLE_DECK);
    const before = el.state;
    key(el, '?');
    key(el, 'ArrowRight');
    key(el, 'ArrowDown');
    key(el, ' ');
    key(el, 'PageDown');
    key(el, 'Home');
    key(el, 'o');
    key(el, '/');
    expect(el.state).toEqual(before);
    expect(helpEl(el).hidden).toBe(false);
    expect(overview(el).hidden).toBe(true);
    expect(navMenu(el).hidden).toBe(true);
    key(el, 'Escape');
  });

  it('a pending jump number is cleared when help opens, and digits are swallowed while it is open', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, '2');
    expect(jumpEl(el).hidden).toBe(false);
    expect(jumpEl(el).textContent).toBe('2');
    // `?` cancels the pending number (a cancelling key
    // behaves normally, §6.11) and opens the help.
    key(el, '?');
    expect(helpEl(el).hidden).toBe(false);
    expect(jumpEl(el).hidden).toBe(true);
    // Digits do not start a jump under the help.
    key(el, '3');
    expect(jumpEl(el).hidden).toBe(true);
    expect(helpEl(el).hidden).toBe(false);
    key(el, 'Escape');
  });

  it('auto-advance is suppressed while open and resumes with a fresh delay on close', () => {
    const el = aaDeck();
    vi.advanceTimersByTime(1500);
    key(el, '?');
    expect(helpEl(el).hidden).toBe(false);
    // Past the 2s countdown and past the 2.5s resume interval:
    // nothing advances under the help.
    vi.advanceTimersByTime(5000);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    key(el, 'Escape');
    expect(helpEl(el).hidden).toBe(true);
    // A fresh delay from the close, not the remainder.
    vi.advanceTimersByTime(1999);
    expect(el.state.stepIndex).toBe(0);
    vi.advanceTimersByTime(1);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 1, zoom: 0 });
  });

  it('the help survives a deck load, its list unchanged', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, '?');
    expect(helpRows(el)).toHaveLength(16);
    el.markdown = '# New\n\n* One\n\n***\n\n# Two\n\n* Two\n';
    expect(helpEl(el).hidden).toBe(false);
    expect(helpRows(el)).toHaveLength(16);
    expect(helpRow(el, 12)).toEqual({ key: 'P', action: 'Pause / resume auto-advance' });
  });
});

describe('jump by number (§6.11, issue #172)', () => {
  // jsdom pins the pending-number state machine and the
  // indicator at DOM-structure + CSS-text level — it cannot
  // render paint, so whether the indicator reads clearly
  // while typing on a real phone and desktop is a live check.
  afterEach(() => {
    vi.useRealTimers();
  });

  function jumpEl(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-jump') as HTMLElement;
  }

  function navMenu(el: WalkdownDeckElement): HTMLDivElement {
    return el.shadowRoot?.querySelector('.wd-nav-menu') as HTMLDivElement;
  }

  function overview(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-overview') as HTMLElement;
  }

  /** A small deck with known steps: 3 screens, 6 steps. */
  const JUMP_DECK = `<!-- reveal: step -->\n\n# One\n\n* Alpha\n* Beta\n* Gamma\n\n***\n\n<!-- reveal: step -->\n\n# Two\n\n* Delta\n* Epsilon\n\n***\n\n# Three\n\n* Zeta\n`;

  /** The auto-advance deck from the §6.8 tests: 3 screens, 6 steps, 2s delay. */
  const AA_DECK = `---\nauto-advance: 2\n---\n\n<!-- reveal: step -->\n\n# One\n\n* Alpha\n* Beta\n* Gamma\n\n***\n\n<!-- reveal: step -->\n\n# Two\n\n* Delta\n* Epsilon\n\n***\n\n# Three\n\n* Zeta\n`;

  function aaDeck(): WalkdownDeckElement {
    if (!vi.isFakeTimers()) vi.useFakeTimers();
    return createDeck(AA_DECK);
  }

  function typeDigits(el: WalkdownDeckElement, digits: string): void {
    for (const d of digits) key(el, d);
  }

  it('typing digits shows the pending number; Enter jumps to that screen first step', () => {
    const el = createDeck(JUMP_DECK);
    // Mid-screen first: two steps into screen One (step 2).
    el.next();
    el.next();
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 2, zoom: 0 });
    typeDigits(el, '2');
    expect(el.pendingJump).toBe('2');
    expect(jumpEl(el).hidden).toBe(false);
    expect(jumpEl(el).textContent).toBe('2');
    expect(jumpEl(el).getAttribute('role')).toBe('status');
    key(el, 'Enter');
    // The jump goes to screen Two's FIRST step, not its last.
    expect(el.state.screenIndex).toBe(1);
    expect(el.state.stepIndex).toBe(0);
    expect(el.pendingJump).toBeNull();
    expect(jumpEl(el).hidden).toBe(true);
    expect(jumpEl(el).textContent).toBe('');
  });

  it('multiple digits accumulate; the jump uses the whole number', () => {
    const el = createDeck(SAMPLE_DECK);
    typeDigits(el, '14');
    expect(el.pendingJump).toBe('14');
    expect(jumpEl(el).textContent).toBe('14');
    key(el, 'Enter');
    expect(el.state.screenIndex).toBe(13);
    expect(el.state.stepIndex).toBe(0);
    expect(el.pendingJump).toBeNull();
  });

  it('Escape cancels without jumping', () => {
    const el = createDeck(JUMP_DECK);
    el.next();
    el.next();
    const before = el.state;
    typeDigits(el, '2');
    expect(el.pendingJump).toBe('2');
    key(el, 'Escape');
    expect(el.pendingJump).toBeNull();
    expect(jumpEl(el).hidden).toBe(true);
    expect(el.state).toEqual(before);
  });

  it('a non-digit key cancels AND behaves normally', () => {
    const el = createDeck(JUMP_DECK);
    el.next();
    el.next();
    typeDigits(el, '2');
    // An arrow cancels the pending number and navigates — the
    // key the presenter meant. Unlike the blank screen (§6.9),
    // where a resume key dismisses WITHOUT navigating: the
    // pending number is a prefix, not a mode.
    key(el, 'ArrowRight');
    expect(el.pendingJump).toBeNull();
    expect(jumpEl(el).hidden).toBe(true);
    expect(el.state.screenIndex).toBe(1);
    expect(el.state.stepIndex).toBe(0);
    // A non-navigation key behaves normally too: B blanks.
    typeDigits(el, '3');
    key(el, 'b');
    expect(el.pendingJump).toBeNull();
    expect(el.blank).toBe('black');
  });

  it('the pending number is visible while the nav bar is hidden', () => {
    const el = createDeck(SAMPLE_DECK);
    // The deck starts idle under `auto` (§6.5, issue #169):
    // the bar is hidden from the first paint.
    expect(deckEl(el).classList.contains('wd-deck--idle')).toBe(true);
    key(el, '1');
    expect(el.pendingJump).toBe('1');
    expect(jumpEl(el).hidden).toBe(false);
    expect(jumpEl(el).textContent).toBe('1');
    // The indicator lives OUTSIDE .wd-controls, so the idle
    // hide cannot take it with the bar — and typing a digit
    // does not reveal the bar either.
    expect(jumpEl(el).closest('.wd-controls')).toBeNull();
    expect(deckEl(el).classList.contains('wd-deck--idle')).toBe(true);
  });

  it('digits do nothing on an interactive target; Enter there does not jump', () => {
    // A link is an interactive target (§6.1, issue #73):
    // digits must type there, not start a jump — same rule as
    // Space, `p` and `/`.
    const el = createDeck('# T\n\n* [Example](https://example.com)\n');
    const link = panels(el)[0]?.querySelector('a') as HTMLElement;
    expect(link).toBeDefined();
    const onLink = (keyName: string): void => {
      link.dispatchEvent(
        new window.KeyboardEvent('keydown', { key: keyName, bubbles: true, composed: true, cancelable: true }),
      );
    };
    onLink('1');
    expect(el.pendingJump).toBeNull();
    expect(jumpEl(el).hidden).toBe(true);
    // A pending number set from the screen region survives a
    // digit on the link — the digit is the link's keystroke,
    // not the deck's — and Enter on the link activates the
    // link instead of jumping: the pending number stays, and
    // Escape cancels it.
    key(el, '1');
    expect(el.pendingJump).toBe('1');
    onLink('4');
    expect(el.pendingJump).toBe('1');
    expect(jumpEl(el).textContent).toBe('1');
    const before = el.state;
    onLink('Enter');
    expect(el.pendingJump).toBe('1');
    expect(el.state).toEqual(before);
    key(el, 'Escape');
    expect(el.pendingJump).toBeNull();
  });

  it('a digit with a modifier is the browser\'s key, not a jump', () => {
    // Ctrl+1 switches browser tabs: it must neither start a
    // jump nor extend (or cancel) a pending number.
    const el = createDeck(SAMPLE_DECK);
    const modifiedDigit = (keyName: string): void => {
      el.dispatchEvent(
        new window.KeyboardEvent('keydown', { key: keyName, ctrlKey: true, bubbles: true, composed: true, cancelable: true }),
      );
    };
    modifiedDigit('1');
    expect(el.pendingJump).toBeNull();
    expect(jumpEl(el).hidden).toBe(true);
    key(el, '1');
    expect(el.pendingJump).toBe('1');
    modifiedDigit('4');
    expect(el.pendingJump).toBe('1');
    expect(jumpEl(el).textContent).toBe('1');
    key(el, 'Enter');
    expect(el.state.screenIndex).toBe(0);
  });

  it('out-of-range numbers clamp to the last screen, and 0 clamps to the first', () => {
    const el = createDeck(SAMPLE_DECK);
    typeDigits(el, '99');
    key(el, 'Enter');
    expect(el.state.screenIndex).toBe(28);
    expect(el.state.stepIndex).toBe(0);
    typeDigits(el, '0');
    key(el, 'Enter');
    expect(el.state.screenIndex).toBe(0);
    expect(el.state.stepIndex).toBe(0);
  });

  it('leading zeros parse as the number', () => {
    const el = createDeck(SAMPLE_DECK);
    typeDigits(el, '05');
    expect(jumpEl(el).textContent).toBe('05');
    key(el, 'Enter');
    expect(el.state.screenIndex).toBe(4);
    expect(el.state.stepIndex).toBe(0);
  });

  it('Enter with no pending number does nothing', () => {
    const el = createDeck(SAMPLE_DECK);
    const before = el.state;
    key(el, 'Enter');
    expect(el.state).toEqual(before);
    expect(el.pendingJump).toBeNull();
  });

  it('opening an overlay clears the pending number', () => {
    const el = createDeck(SAMPLE_DECK);
    typeDigits(el, '1');
    key(el, '/');
    expect(navMenu(el).hidden).toBe(false);
    expect(el.pendingJump).toBeNull();
    expect(jumpEl(el).hidden).toBe(true);
    key(el, 'Escape');
    typeDigits(el, '1');
    key(el, 'o');
    expect(overview(el).hidden).toBe(false);
    expect(el.pendingJump).toBeNull();
    expect(jumpEl(el).hidden).toBe(true);
    key(el, 'Escape');
    typeDigits(el, '1');
    key(el, 'b');
    expect(el.blank).toBe('black');
    expect(el.pendingJump).toBeNull();
    expect(jumpEl(el).hidden).toBe(true);
  });

  it('digits are swallowed while an overlay is open', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, '/');
    expect(navMenu(el).hidden).toBe(false);
    key(el, '1');
    expect(el.pendingJump).toBeNull();
    expect(jumpEl(el).hidden).toBe(true);
    key(el, 'Escape');
    key(el, 'o');
    expect(overview(el).hidden).toBe(false);
    key(el, '1');
    expect(el.pendingJump).toBeNull();
    expect(jumpEl(el).hidden).toBe(true);
    key(el, 'Escape');
    key(el, 'b');
    expect(el.blank).toBe('black');
    key(el, '1');
    expect(el.pendingJump).toBeNull();
    expect(jumpEl(el).hidden).toBe(true);
  });

  it('a new deck clears the pending number', () => {
    const el = createDeck(SAMPLE_DECK);
    typeDigits(el, '1');
    expect(el.pendingJump).toBe('1');
    el.markdown = '# New\n\n* One\n';
    expect(el.pendingJump).toBeNull();
    expect(jumpEl(el).hidden).toBe(true);
  });

  it('the jump re-arms auto-advance from the new screen', () => {
    const el = aaDeck();
    typeDigits(el, '2');
    key(el, 'Enter');
    expect(el.state.screenIndex).toBe(1);
    expect(el.state.stepIndex).toBe(0);
    // The countdown re-arms from screen Two (2s): one step
    // after 2s, not from the old screen's timer.
    vi.advanceTimersByTime(2000);
    expect(el.state.screenIndex).toBe(1);
    expect(el.state.stepIndex).toBe(1);
  });
});

describe('panel re-render preserves focus (§5, issue #79)', () => {
  const LINKS_DECK = `<!-- reveal: step -->

# Links

* [First](https://example.com/a) and [second](https://example.com/b)

* [Third](https://example.com/c)
`;

  const TWO_SCREEN_DECK = `<!-- reveal: step -->

# One

* [Link](https://example.com)

***

# Two

* Plain panel
`;

  const STACK_LINKS_DECK = `<!-- reveal: step; effect: stack; direction: left -->

# Pile

* [One](https://example.com/1)
* [Two](https://example.com/2)
* [Three](https://example.com/3)
`;

  /** What the shadow tree thinks is focused (jsdom tracks this on .focus()). */
  function shadowActive(el: WalkdownDeckElement): Element | null {
    return el.shadowRoot?.activeElement ?? null;
  }
  /** A link inside a panel, by panel index and link position within it. */
  function panelLink(el: WalkdownDeckElement, panelIndex: number, linkIndex: number): HTMLElement {
    const panel = panels(el)[panelIndex] as HTMLElement;
    return panel.querySelectorAll('a')[linkIndex] as HTMLElement;
  }
  function nextButton(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-next') as HTMLButtonElement;
  }

  it('focus on a panel link survives advancing a step, restored to the same link', () => {
    const el = createDeck(LINKS_DECK);
    expect(panelVisible(el, 0)).toBe(true);
    // Focus the SECOND link: the restore matches by position
    // within the panel, not just "the panel's first focusable".
    const second = panelLink(el, 0, 1);
    second.focus();
    expect(shadowActive(el)).toBe(second);
    el.next();
    // The rebuild destroyed the old node; focus is on the new
    // node for the same link (same href, same position).
    const restored = panelLink(el, 0, 1);
    expect((restored as HTMLAnchorElement).getAttribute('href')).toBe('https://example.com/b');
    expect(shadowActive(el)).toBe(restored);
  });

  it('focus on a link in the panel hidden by Previous falls back to the screen region', () => {
    const el = createDeck(LINKS_DECK);
    el.next();
    expect(panelVisible(el, 1)).toBe(true);
    panelLink(el, 1, 0).focus();
    el.prev();
    expect(panelVisible(el, 1)).toBe(false);
    expect(shadowActive(el)).toBe(screenEl(el));
  });

  it('focus on a link survives a screen change by falling back to the screen region', () => {
    const el = createDeck(TWO_SCREEN_DECK);
    panelLink(el, 0, 0).focus();
    el.next();
    expect(el.state.screenIndex).toBe(1);
    expect(shadowActive(el)).toBe(screenEl(el));
  });

  it('focus on a control outside the panels is left alone by a step change', () => {
    const el = createDeck(LINKS_DECK);
    const next = nextButton(el);
    next.focus();
    expect(shadowActive(el)).toBe(next);
    el.next();
    expect(shadowActive(el)).toBe(next);
  });

  it('stack: focus on a behind-card link survives the step, restored to the promoted card', () => {
    const el = createDeck(STACK_LINKS_DECK);
    // Panel 1 is behind the front card but visible (peeking), so
    // its link is focusable; the step promotes it to the front.
    const behind = panelLink(el, 1, 0);
    behind.focus();
    el.next();
    const promoted = panelLink(el, 1, 0);
    expect((promoted as HTMLAnchorElement).getAttribute('href')).toBe('https://example.com/2');
    expect(shadowActive(el)).toBe(promoted);
  });

  it('stack: focus on the front-card link falls back to the screen region when the card is dismissed', () => {
    const el = createDeck(STACK_LINKS_DECK);
    // No WAAPI in jsdom, so the step renders synchronously: the
    // front card is dismissed in the same render.
    panelLink(el, 0, 0).focus();
    el.next();
    const dismissed = panels(el)[0] as HTMLElement;
    expect(dismissed.getAttribute('aria-hidden')).toBe('true');
    expect(shadowActive(el)).toBe(screenEl(el));
  });

  it('stack: the same fallback holds through the WAAPI choreography (stubbed)', async () => {
    Object.defineProperty(window.Element.prototype, 'animate', {
      value: vi.fn(function (this: HTMLElement) {
        return { finished: Promise.resolve(), cancel: vi.fn() };
      }),
      configurable: true,
      writable: true,
    });
    try {
      const el = createDeck(STACK_LINKS_DECK);
      panelLink(el, 0, 0).focus();
      el.next();
      // The swap is deferred until the choreography finishes:
      // focus is still on the (animated) front card's link.
      expect(shadowActive(el)).toBe(panelLink(el, 0, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(panels(el)[0]?.getAttribute('aria-hidden')).toBe('true');
      expect(shadowActive(el)).toBe(screenEl(el));
    } finally {
      delete (window.Element.prototype as unknown as Record<string, unknown>).animate;
    }
  });
});

describe('host focus delegates to the screen region (§6.1, issue #81)', () => {
  /** Dispatch a keydown on a shadow-DOM target, crossing the shadow boundary like a real keypress. */
  function keyOn(target: Element, keyName: string): void {
    target.dispatchEvent(new window.KeyboardEvent('keydown', { key: keyName, bubbles: true, composed: true, cancelable: true }));
  }
  /** The first focusable element inside the shadow tree, in DOM order, skipping hidden subtrees. */
  function firstFocusable(el: WalkdownDeckElement): Element | null {
    const all = [...(el.shadowRoot?.querySelectorAll('button, [tabindex]') ?? [])] as HTMLElement[];
    return (
      all.find((n) => {
        if (n.closest('[hidden]')) return false;
        if ((n as HTMLButtonElement).disabled) return false;
        return true;
      }) ?? null
    );
  }

  // jsdom 26 does not implement delegatesFocus delegation (probed:
  // host.focus() leaves shadowRoot.activeElement null even with
  // delegatesFocus: true, and shadowRoot.delegatesFocus is
  // undefined), so the delegation itself is pinned by the
  // attachShadow call below, and the "lands on the screen region"
  // half by the first-focusable test — in a real browser
  // delegatesFocus forwards host focus to the first focusable
  // child, and this proves that child is the screen region. The
  // rendered behaviour wants a live-demo check: Tab through the
  // deck and confirm Tab lands on the screen region, never on a
  // bare host stop.

  it('attaches the shadow root with delegatesFocus: true', () => {
    const spy = vi.spyOn(Element.prototype, 'attachShadow');
    const el = createDeck(SAMPLE_DECK);
    expect(el.shadowRoot).not.toBeNull();
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ mode: 'open', delegatesFocus: true }));
  });

  it('the host stays a tab stop — the delegating one, not a bare one', () => {
    const el = createDeck(SAMPLE_DECK);
    expect(el.tabIndex).toBe(0);
  });

  it('the first focusable inside is the screen region, labelled Screen N of M', () => {
    const el = createDeck(SAMPLE_DECK);
    const screen = screenEl(el);
    expect(firstFocusable(el)).toBe(screen);
    expect(screen.tabIndex).toBe(0);
    expect(screen.getAttribute('role')).toBe('region');
    expect(screen.getAttribute('aria-label')?.startsWith('Screen 1 of 29')).toBe(true);
  });

  it('the screen region carries no aria-roledescription — it announces as "region", never "presentation" (§6.1, issue #91)', () => {
    const el = createDeck(SAMPLE_DECK);
    const screen = screenEl(el);
    // The announced role is the region's own role: no roledescription
    // overrides it (jsdom does not compute accessible names, so the
    // mechanism — the attribute's absence — is what the test can see).
    expect(screen.hasAttribute('aria-roledescription')).toBe(false);
    expect(screen.getAttribute('role')).toBe('region');
    // And the word "presentation" appears nowhere in the shadow tree
    // as a roledescription, so no element can announce as one.
    const described = [...(el.shadowRoot?.querySelectorAll('[aria-roledescription]') as NodeListOf<HTMLElement>)];
    expect(described.map((d) => d.getAttribute('aria-roledescription'))).not.toContain('presentation');
  });

  it('keyboard navigation still works from focus inside the shadow tree', () => {
    const el = createDeck(SAMPLE_DECK);
    // What delegation does in a real browser: focus lands on the
    // screen region. ArrowRight from there advances a screen.
    screenEl(el).focus();
    keyOn(screenEl(el), 'ArrowRight');
    expect(el.state.screenIndex).toBe(1);
    // Space on the screen region advances a step (screen 2 has 3 steps).
    keyOn(screenEl(el), ' ');
    expect(el.state).toEqual({ screenIndex: 1, stepIndex: 1, zoom: 0 });
    // A keydown on a panel link also reaches the host listener
    // (ArrowRight is unconditional — only Space is target-sensitive,
    // §6.1, issue #73).
    const links = createDeck('<!-- reveal: step -->\n\n# Links\n\n* [Walkdown](https://example.com)\n* Plain\n');
    const link = screenEl(links).querySelector('a');
    expect(link).not.toBeNull();
    link!.focus();
    keyOn(link!, 'ArrowRight');
    expect(links.state).toEqual({ screenIndex: 0, stepIndex: 1, zoom: 0 });
  });
});

describe('document title follows the screen (§6.2, issue #86)', () => {
  let savedTitle: string;

  beforeEach(() => {
    savedTitle = document.title;
  });

  afterEach(() => {
    document.title = savedTitle;
  });

  function createDeckWithTitle(markdown: string): WalkdownDeckElement {
    const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
    el.setAttribute('document-title', '');
    el.setContainerSize(1440, 900);
    el.markdown = markdown;
    document.body.appendChild(el);
    stubScreenRect(el);
    return el;
  }

  it('sets "Screen — Deck" on load and follows the screen, not the step', () => {
    const el = createDeckWithTitle(SAMPLE_DECK);
    expect(document.title).toBe('Walkdown — Walkdown');
    el.next();
    expect(document.title).toBe('What it is — Walkdown');
    // A step change within screen 2 does not change the title:
    // it is per screen.
    el.next();
    expect(el.state).toEqual({ screenIndex: 1, stepIndex: 1, zoom: 0 });
    expect(document.title).toBe('What it is — Walkdown');
    el.jumpTo(4);
    expect(document.title).toBe('The punchline first — Walkdown');
  });

  it('leaves the title alone without the attribute', () => {
    document.title = 'Host page';
    const el = createDeck(SAMPLE_DECK);
    el.next();
    el.jumpTo(4);
    expect(document.title).toBe('Host page');
  });

  it('leaves the title alone on a screen with no title', () => {
    const el = createDeckWithTitle(
      '---\ntitle: Test Deck\n---\n\n# First\n\n* a\n\n***\n\n* no heading here\n\n***\n\n# Third\n\n* c\n',
    );
    expect(document.title).toBe('First — Test Deck');
    el.next();
    expect(el.state.screenIndex).toBe(1);
    expect(document.title).toBe('First — Test Deck');
    el.next();
    expect(document.title).toBe('Third — Test Deck');
  });

  it('uses the screen title alone when the deck has no title', () => {
    // No frontmatter title and no `#` heading anywhere, so the
    // parser has no deck title to fall back to (it falls back to
    // the first `#` heading, §2.1) — but the `##` heading still
    // titles the screen.
    createDeckWithTitle('## Only\n\n* a\n');
    expect(document.title).toBe('Only');
  });

  it('does nothing for an empty deck', () => {
    document.title = 'Host page';
    createDeckWithTitle('');
    expect(document.title).toBe('Host page');
  });

  it('applies the title at once when the attribute is added after load, and stops when removed', () => {
    document.title = 'Host page';
    const el = createDeck(SAMPLE_DECK);
    expect(document.title).toBe('Host page');
    el.setAttribute('document-title', '');
    expect(document.title).toBe('Walkdown — Walkdown');
    el.removeAttribute('document-title');
    el.next();
    expect(document.title).toBe('Walkdown — Walkdown');
  });

  it('exposes the opt-in as a documentTitle property', () => {
    const el = createDeck(SAMPLE_DECK);
    expect(el.documentTitle).toBe(false);
    el.documentTitle = true;
    expect(el.hasAttribute('document-title')).toBe(true);
    expect(document.title).toBe('Walkdown — Walkdown');
    el.documentTitle = false;
    expect(el.hasAttribute('document-title')).toBe(false);
  });

  it('navigation still works when the title cannot be written', () => {
    // jsdom lets the test shadow document.title with a throwing
    // setter; the guard in _applyDocumentTitle must swallow it.
    const descriptor = Object.getOwnPropertyDescriptor(document, 'title');
    Object.defineProperty(document, 'title', {
      configurable: true,
      get: () => 'Host page',
      set: () => {
        throw new Error('title is read-only here');
      },
    });
    try {
      const el = createDeckWithTitle(SAMPLE_DECK);
      expect(() => el.next()).not.toThrow();
      expect(el.state.screenIndex).toBe(1);
      expect(document.title).toBe('Host page');
    } finally {
      if (descriptor === undefined) delete (document as unknown as Record<string, unknown>).title;
      else Object.defineProperty(document, 'title', descriptor);
    }
  });
});

describe('screen title is the only <h1> (issue #90)', () => {
  it('a # heading inside a panel renders as <h2>; the screen has exactly one <h1>', () => {
    const el = createDeck('# Screen title\n\n# Panel heading\n\nBody text.\n');
    const h1s = screenEl(el).querySelectorAll('h1');
    expect(h1s).toHaveLength(1);
    expect(h1s[0]?.classList.contains('wd-title')).toBe(true);
    expect(h1s[0]?.textContent).toBe('Screen title');
    expect(panels(el)[0]?.querySelector('h2')?.textContent).toBe('Panel heading');
    expect(screenEl(el).querySelector('.wd-panel h1')).toBeNull();
  });
});

describe('presenter view (§6.7, issue #162)', () => {
  /** In-process BroadcastChannel stand-in (same as presenter.test.ts): same-name instances deliver to each other. */
  class FakeBroadcastChannel {
    static instances: FakeBroadcastChannel[] = [];
    name: string;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    closed = false;
    constructor(name: string) {
      this.name = name;
      FakeBroadcastChannel.instances.push(this);
    }
    postMessage(data: unknown): void {
      for (const inst of FakeBroadcastChannel.instances) {
        if (inst !== this && inst.name === this.name && !inst.closed) inst.onmessage?.({ data });
      }
    }
    close(): void {
      this.closed = true;
    }
  }

  const PRESENTER_PAGE = 'https://example.com/demo/presenter.html';
  let openSpy: ReturnType<typeof vi.spyOn>;
  let fakeWindow: { closed: boolean; focus: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    FakeBroadcastChannel.instances = [];
    vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
    fakeWindow = { closed: false, focus: vi.fn(), close: vi.fn() };
    openSpy = vi.spyOn(window, 'open').mockReturnValue(fakeWindow as unknown as Window);
  });

  /** A second channel on the element's presenter channel, collecting what the element posts. */
  function listenTo(el: WalkdownDeckElement): { received: unknown[]; post: (msg: unknown) => void } {
    const received: unknown[] = [];
    const name = el.presenterChannelName as string;
    const listener = new PresenterChannel(name);
    listener.onMessage((m) => received.push(m));
    return {
      received,
      post: (msg) => listener.post(msg as never),
    };
  }

  it('openPresenter opens presenter.html with a channel id and joins the channel', () => {
    const el = createDeck(SAMPLE_DECK);
    const win = el.openPresenter(PRESENTER_PAGE);
    expect(win).toBe(fakeWindow as unknown as Window);
    expect(openSpy).toHaveBeenCalledTimes(1);
    const url = openSpy.mock.calls[0]?.[0] as string;
    expect(url).toMatch(/^https:\/\/example\.com\/demo\/presenter\.html\?channel=/);
    expect(el.presenterChannelName).toBe(`walkdown-presenter:${new URL(url).searchParams.get('channel')}`);
    // A second call focuses the same window instead of opening another.
    expect(el.openPresenter(PRESENTER_PAGE)).toBe(fakeWindow as unknown as Window);
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(fakeWindow.focus).toHaveBeenCalledTimes(1);
  });

  it('openPresenter returns null when the popup is blocked, and the deck is unaffected', () => {
    openSpy.mockReturnValue(null);
    const el = createDeck(SAMPLE_DECK);
    expect(el.openPresenter(PRESENTER_PAGE)).toBeNull();
    expect(el.presenterChannelName).toBeNull();
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    expect(progressText(el)).toBe('1 / 29');
  });

  it('local navigation broadcasts a state message to the presenter window', () => {
    const el = createDeck(SAMPLE_DECK);
    el.openPresenter(PRESENTER_PAGE);
    const listener = listenTo(el);
    el.next();
    expect(el.state).toEqual({ screenIndex: 1, stepIndex: 0, zoom: 0 });
    expect(listener.received).toEqual([{ type: 'state', state: { screenIndex: 1, stepIndex: 0, zoom: 0 } }]);
  });

  it('a remote state applies as a jump and is never re-broadcast', () => {
    const el = createDeck(SAMPLE_DECK);
    el.openPresenter(PRESENTER_PAGE);
    const listener = listenTo(el);
    listener.post({ type: 'state', state: { screenIndex: 2, stepIndex: 0, zoom: 0 } });
    expect(el.state).toEqual({ screenIndex: 2, stepIndex: 0, zoom: 0 });
    // The listener hears nothing back: the element applied the
    // state without broadcasting it, so the windows cannot
    // ping-pong the same state forever.
    expect(listener.received).toEqual([]);
    // And the jump never animates: no enter class on the screen.
    expect(screenEl(el).classList.contains('wd-screen-enter--forward')).toBe(false);
    expect(screenEl(el).classList.contains('wd-screen-enter--backward')).toBe(false);
  });

  it('hello is answered with the deck, the state, and the presentation start time', () => {
    const el = createDeck(SAMPLE_DECK);
    el.openPresenter(PRESENTER_PAGE);
    const listener = listenTo(el);
    listener.post({ type: 'hello' });
    expect(listener.received).toHaveLength(1);
    const msg = listener.received[0] as { type: string; deck: { title?: string }; state: unknown; startedAt: unknown };
    expect(msg.type).toBe('deck');
    expect(msg.deck.title).toBe('Walkdown');
    expect(msg.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    expect(typeof msg.startedAt).toBe('number');
  });

  it('a joined element asks for the deck and receives it as a presenter-deck event', () => {
    const owner = createDeck(SAMPLE_DECK);
    owner.openPresenter(PRESENTER_PAGE);
    const channelId = (owner.presenterChannelName as string).replace('walkdown-presenter:', '');
    const joined = createDeck('# Other\n\n* One\n');
    const events: unknown[] = [];
    joined.addEventListener('presenter-deck', (e) => events.push((e as CustomEvent).detail));
    joined.joinPresenterChannel(channelId);
    expect(events).toHaveLength(1);
    const detail = events[0] as { deck: { title?: string }; state: unknown };
    expect(detail.deck.title).toBe('Walkdown');
    expect(detail.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    // The presenter page loads the deck from the event, then
    // applies the state: the joined element now shows the deck.
    joined.loadDeck(detail.deck as never);
    joined.applyRemoteState(detail.state as never);
    expect(joined.screens).toHaveLength(29);
    expect(joined.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
  });

  it('P never opens the presenter view; P on a link does not pause either', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'p');
    expect(openSpy).toHaveBeenCalledTimes(0);
    // A link is an interactive target (§6.1, issue #73): `p`
    // must type there, not pause — and on a deck without
    // auto-advance there is nothing to pause anyway.
    const linked = createDeck('# T\n\n* [Example](https://example.com)\n');
    const link = panels(linked)[0]?.querySelector('a') as HTMLElement;
    expect(link).toBeDefined();
    link.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'p', bubbles: true, composed: true, cancelable: true }),
    );
    expect(openSpy).toHaveBeenCalledTimes(0);
  });

  it('closePresenter closes the window, leaves the channel, and stops broadcasts', () => {
    const el = createDeck(SAMPLE_DECK);
    el.openPresenter(PRESENTER_PAGE);
    const listener = listenTo(el);
    el.closePresenter();
    expect(fakeWindow.close).toHaveBeenCalledTimes(1);
    expect(el.presenterChannelName).toBeNull();
    el.next();
    expect(listener.received).toEqual([]);
  });

  it('notes never render in the deck — they live on the model only', () => {
    const el = createDeck(
      '<!-- notes: Tell the room this deck is one Markdown file. -->\n\n# Hello\n\n* One\n',
    );
    expect(el.screens[0]?.notes).toBe('Tell the room this deck is one Markdown file.');
    const html = screenEl(el).innerHTML;
    expect(html).not.toContain('Tell the room');
    expect(progressText(el)).toBe('1 / 1');
  });
});

describe('video panels (issue #163)', () => {
  it('the video screen renders a YouTube iframe and a local video player', () => {
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(18);
    const ps = panels(el);
    expect(ps).toHaveLength(2);
    // The YouTube panel: a privacy-enhanced embed, lazy, titled —
    // and its caption and snippet ride in the same card (issue
    // #234), so the reader sees the video with the line that
    // explains it, not the explanations trailing behind.
    expect(ps[0]?.classList.contains('wd-panel--video')).toBe(true);
    const iframe = ps[0]?.querySelector('iframe');
    expect(iframe?.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/jNQXAC9IVRw');
    expect(iframe?.getAttribute('title')).toBe('YouTube video');
    expect(iframe?.getAttribute('loading')).toBe('lazy');
    expect(iframe?.hasAttribute('allowfullscreen')).toBe(true);
    expect(ps[0]?.textContent).toContain('Embed an online video (YouTube or Vimeo) with:');
    // The marker shown as code is text, not a second player: one
    // iframe in the whole panel, and the code block holds the
    // marker text verbatim.
    expect(ps[0]?.querySelectorAll('iframe')).toHaveLength(1);
    expect(ps[0]?.querySelectorAll('video')).toHaveLength(0);
    expect(ps[0]?.querySelector('pre code')?.textContent).toBe(
      '<!-- video: https://www.youtube.com/watch?v=jNQXAC9IVRw -->',
    );
    // The local clip panel: native controls, lazy metadata.
    expect(ps[1]?.classList.contains('wd-panel--video')).toBe(true);
    const video = ps[1]?.querySelector('video');
    expect(video?.getAttribute('src')).toBe('./videos/walkdown-sample.mp4');
    expect(video?.hasAttribute('controls')).toBe(true);
    expect(video?.getAttribute('preload')).toBe('metadata');
    expect(video?.getAttribute('loading')).toBe('lazy');
    expect(video?.hasAttribute('playsinline')).toBe(true);
    expect(video?.getAttribute('width')).toBe('1280');
    expect(video?.getAttribute('height')).toBe('720');
    // The poster is the clip's title card, not a black box (issue #181).
    expect(video?.getAttribute('poster')).toBe('./videos/walkdown-sample-poster.jpg');
    expect(ps[1]?.textContent).toContain('Embed a local video file with:');
    expect(ps[1]?.querySelectorAll('video')).toHaveLength(1);
    expect(ps[1]?.querySelectorAll('iframe')).toHaveLength(0);
    expect(ps[1]?.querySelector('pre code')?.textContent).toBe('<!-- video: ./videos/walkdown-sample.mp4 -->');
    // The reveal order is YouTube first: at step 0 only it shows.
    expect(panelVisible(el, 0)).toBe(true);
    expect(panelVisible(el, 1)).toBe(false);
  });

  it('a tap on the local video does not navigate, and a tap elsewhere still does (issue #181)', () => {
    // Samir's report: tapping the clip's play button advanced the
    // deck instead of playing. The play button sits at the
    // screen's horizontal centre, so an unguarded tap lands in
    // the right half and reads as "next".
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(18);
    el.next(); // reveal the local video panel (step 1)
    const video = screenEl(el).querySelector('video') as HTMLElement;
    expect(video).not.toBeNull();
    video.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 700, clientY: 300 }));
    video.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: 700, clientY: 300 }));
    expect(el.state).toMatchObject({ screenIndex: 18, stepIndex: 1 });
    // A drag starting on the video (a scrub) does not navigate either.
    video.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 400, clientY: 300 }));
    video.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: 300, clientY: 300 }));
    video.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: 300, clientY: 300 }));
    expect(el.state).toMatchObject({ screenIndex: 18, stepIndex: 1 });
    // But a plain tap on the screen still advances — past the
    // last step of this screen, to the next screen.
    pointer(el, 'pointerdown', 700);
    pointer(el, 'pointerup', 700);
    expect(el.state).toMatchObject({ screenIndex: 19, stepIndex: 0 });
  });

  it('the fit reserves the video panels’ fixed height (the wiring)', () => {
    // At 390×844 the two fixed video rows bind the fit — without
    // the video height the fit would believe the panels are
    // caption lines and the players would overflow. The comparison
    // deck is the same screen with the two players replaced by
    // one-character text lines: the captions join them into the
    // same two panels (a text run), so the shape matches — only
    // the players are gone. If the renderer forgot to pass
    // `videoPanels`, the two decks would fit the same.
    const el = createDeck(SAMPLE_DECK);
    el.setContainerSize(390, 844);
    el.jumpTo(18);
    const videoBody = parseFloat(varOf(el, '--wd-font-body'));
    const textOnly = SAMPLE_DECK.replace(
      '<!-- video: https://www.youtube.com/watch?v=jNQXAC9IVRw -->',
      'x',
    ).replace('<!-- video: ./videos/walkdown-sample.mp4 -->', 'x');
    const el2 = createDeck(textOnly);
    el2.setContainerSize(390, 844);
    el2.jumpTo(18);
    const textBody = parseFloat(varOf(el2, '--wd-font-body'));
    expect(videoBody).toBeLessThan(textBody);
    expect(textBody - videoBody).toBeGreaterThan(5);
  });
});

describe('wd-panel--current (issue #297)', () => {
  const STEP_DECK = `<!-- reveal: step -->\n\n# T\n\n* One\n* Two\n* Three\n`;

  /** The index of the single panel carrying wd-panel--current; fails when it is not exactly one. */
  function currentPanelIndex(el: WalkdownDeckElement): number {
    const current = panels(el).filter((p) => p.classList.contains('wd-panel--current'));
    expect(current).toHaveLength(1);
    return panels(el).indexOf(current[0] as HTMLElement);
  }

  it('on entering a screen the first panel is current', () => {
    const el = createDeck(STEP_DECK);
    expect(el.state).toMatchObject({ screenIndex: 0, stepIndex: 0 });
    expect(currentPanelIndex(el)).toBe(0);
  });

  it('a step forward moves current to the newly revealed panel', () => {
    const el = createDeck(STEP_DECK);
    el.next();
    expect(currentPanelIndex(el)).toBe(1);
    el.next();
    expect(currentPanelIndex(el)).toBe(2);
  });

  it('a step backward moves current to the last still-visible panel', () => {
    const el = createDeck(STEP_DECK);
    el.next();
    el.next();
    el.prev();
    expect(currentPanelIndex(el)).toBe(1);
    el.prev();
    expect(currentPanelIndex(el)).toBe(0);
  });

  it('a jump makes the last panel in the reveal sequence up to the target step current', () => {
    const el = createDeck(STEP_DECK);
    el.goToEnd();
    expect(el.state).toMatchObject({ stepIndex: 2 });
    expect(currentPanelIndex(el)).toBe(2);
  });

  it('entering a new screen makes that screen’s first panel current', () => {
    const el = createDeck(`${STEP_DECK}\n***\n\n<!-- reveal: step -->\n\n# Second\n\n* Alpha\n* Beta\n`);
    el.jumpTo(1);
    expect(el.state).toMatchObject({ screenIndex: 1, stepIndex: 0 });
    expect(currentPanelIndex(el)).toBe(0);
    el.next();
    expect(currentPanelIndex(el)).toBe(1);
  });

  it('current follows the reveal sequence, not DOM order', () => {
    const el = createDeck(`<!-- reveal: step; sequence: 2, 3, 1 -->\n\n# T\n\n* One\n* Two\n* Three\n`);
    // Step 0 reveals panel 2 ("Two", index 1) first.
    expect(currentPanelIndex(el)).toBe(1);
    el.next();
    expect(currentPanelIndex(el)).toBe(2);
    el.next();
    expect(currentPanelIndex(el)).toBe(0);
  });

  it('on an all-at-once screen current is the last panel in sequence', () => {
    const el = createDeck(`# T\n\n* One\n* Two\n* Three\n`);
    expect(el.state).toMatchObject({ stepIndex: 0 });
    expect(currentPanelIndex(el)).toBe(2);
  });

  it('exactly one panel is current at every step of the sample deck', () => {
    const el = createDeck(SAMPLE_DECK);
    for (let i = 0; i < 10; i++) {
      expect(panels(el).filter((p) => p.classList.contains('wd-panel--current'))).toHaveLength(1);
      el.next();
    }
  });
});

describe('Markdown mode (§6.13, issue #329)', () => {
  function indicator(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-progress-text') as HTMLButtonElement;
  }
  function menu(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-nav-menu') as HTMLElement;
  }
  function menuItems(el: WalkdownDeckElement): HTMLElement[] {
    return [...(el.shadowRoot?.querySelectorAll('.wd-nav-menu-item') as NodeListOf<HTMLElement>)];
  }
  function surface(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-markdown') as HTMLElement;
  }
  function editor(el: WalkdownDeckElement): HTMLTextAreaElement {
    return el.shadowRoot?.querySelector('.wd-markdown-editor') as HTMLTextAreaElement;
  }
  function exitBtn(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-markdown-exit') as HTMLButtonElement;
  }
  function markdownView(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-markdown-view') as HTMLElement;
  }
  function modeBtn(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-markdown-mode') as HTMLButtonElement;
  }
  function codeBtn(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-markdown-code') as HTMLButtonElement;
  }
  function schemeBtn(el: WalkdownDeckElement): HTMLButtonElement {
    return el.shadowRoot?.querySelector('.wd-markdown-scheme') as HTMLButtonElement;
  }
  function barLabels(el: WalkdownDeckElement): string[] {
    return [
      ...(el.shadowRoot?.querySelectorAll('.wd-markdown-bar > button') as NodeListOf<HTMLButtonElement>),
    ].map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '');
  }
  // The rendered preview's deck title (the only h1) and
  // screen titles (h2s), in document order. The deck title
  // falls back to the first screen title when there is no
  // frontmatter title (parser §2.3), so the two are read
  // separately — the first screen title legitimately
  // appears twice, once as h1 and once as its own h2.
  function previewTitle(el: WalkdownDeckElement): string | null {
    return markdownView(el).querySelector('.wd-static-deck-title')?.textContent ?? null;
  }
  function previewHeadings(el: WalkdownDeckElement): string[] {
    return [...(markdownView(el).querySelectorAll('.wd-static-screen-title') as NodeListOf<HTMLElement>)].map(
      (heading) => heading.textContent ?? '',
    );
  }
  /** Enter Edit mode from the View default: the mode button is the only way in. */
  function switchToEdit(el: WalkdownDeckElement): void {
    modeBtn(el).click();
    expect(el.markdownEditMode).toBe('edit');
  }
  function shadowActive(el: WalkdownDeckElement): Element | null {
    return el.shadowRoot?.activeElement ?? null;
  }
  // A stored scheme from an earlier test must never leak
  // into a defaults assertion: each test starts unstored.
  beforeEach(() => {
    window.localStorage.removeItem('walkdown:markdown-scheme');
  });
  function keyOn(target: Element, keyName: string): void {
    target.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: keyName, bubbles: true, composed: true, cancelable: true }),
    );
  }
  function type(el: WalkdownDeckElement, text: string): void {
    editor(el).value = text;
    editor(el).dispatchEvent(new window.Event('input', { bubbles: true, composed: true }));
  }

  it('"View markdown (M)" is the first menu item, a button with muted suffix; activating it opens the editor on the source (issue #359)', () => {
    const el = createDeck(SAMPLE_DECK);
    el.jumpTo(7);
    const before = el.state;
    indicator(el).click();
    const items = menuItems(el);
    const view = items[0] as HTMLButtonElement;
    expect(view.textContent).toBe('View markdown (M)');
    expect(view.tagName).toBe('BUTTON');
    expect(view.type).toBe('button');
    expect(view.getAttribute('role')).toBe('menuitem');
    expect(view.classList.contains('wd-nav-menu-item--view-markdown')).toBe(true);
    expect(view.getAttribute('aria-keyshortcuts')).toBe('m');
    expect(view.getAttribute('href')).toBeNull();
    expect(view.querySelector('.wd-nav-menu-item-shortcut')?.textContent).toBe('(M)');
    expect(surface(el).hidden).toBe(true);
    // Click the muted suffix, as a tap on the "(M)" text would land there.
    (view.querySelector('.wd-nav-menu-item-shortcut') as HTMLElement).click();
    expect(menu(el).hidden).toBe(true);
    expect(el.markdownMode).toBe(true);
    expect(surface(el).hidden).toBe(false);
    expect(surface(el).getAttribute('role')).toBe('region');
    expect(surface(el).getAttribute('aria-label')).toBe('Markdown mode');
    expect(editor(el).getAttribute('aria-label')).toBe('Deck Markdown');
    expect(editor(el).value).toBe(SAMPLE_DECK);
    // View is the default: focus lands in the rendered preview,
    // the editor is hidden, and the Code button — which has
    // nothing to do in View — is hidden until Edit.
    expect(el.markdownEditMode).toBe('view');
    expect(el.markdownCodeVisible).toBe(false);
    expect(markdownView(el).hidden).toBe(false);
    expect(editor(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(markdownView(el));
    expect(markdownView(el).getAttribute('aria-label')).toBe('Deck preview, read-only');
    expect(barLabels(el)).toEqual(['View', 'Walkdown Code Off', 'Light', 'Walkdown (M)']);
    expect(codeBtn(el).hidden).toBe(true);
    // The preview renders the deck, it does not quote it: the
    // frontmatter title is a heading, the first screen title
    // follows, and no plumbing leaks through.
    expect(previewTitle(el)).toBe('Walkdown');
    expect(previewHeadings(el)).toContain('What it is');
    expect(markdownView(el).querySelector('.wd-markdown-line')).toBeNull();
    expect(markdownView(el).querySelector('.wd-markdown-fold')).toBeNull();
    expect(markdownView(el).textContent).not.toContain('title: Walkdown');
    // (The deck documents its own reveal syntax in visible
    // panels, so 'reveal: step' legitimately appears in the
    // preview text — the marker comments themselves do not.)
    expect(el.state).toEqual(before);
    // The exit button is always visible in the mode, labelled with its shortcut.
    expect(exitBtn(el).textContent).toBe('Walkdown (M)');
    expect(exitBtn(el).getAttribute('aria-keyshortcuts')).toBe('m');
    expect(exitBtn(el).querySelector('.wd-nav-menu-item-shortcut')?.textContent).toBe('(M)');
    // Editor is body font, not monospace; presentation chrome hides behind the mode.
    expect(DEFAULT_CSS).toContain('.wd-markdown-editor {');
    expect(DEFAULT_CSS).toContain('font-family: var(--_wd-font-family-body);');
    expect(DEFAULT_CSS).toContain('.wd-deck--markdown-open .wd-screen,');
  });

  it('the Code button shows one label at a time; the accessible name is always the full label (issue #347)', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'm');
    expect(el.markdownMode).toBe(true);
    const code = codeBtn(el);
    expect(code.textContent).toBe('Walkdown Code Off');
    expect(code.getAttribute('aria-label')).toBe('Walkdown Code Off');
    // The bar reads by accessible name, which is the full
    // label even where the short label shows.
    expect(barLabels(el)).toEqual(['View', 'Walkdown Code Off', 'Light', 'Walkdown (M)']);
    code.click();
    expect(el.markdownCodeVisible).toBe(true);
    expect(code.textContent).toBe('Walkdown Code On');
    expect(code.getAttribute('aria-label')).toBe('Walkdown Code On');
    expect(barLabels(el)).toEqual(['View', 'Walkdown Code On', 'Light', 'Walkdown (M)']);
    // jsdom's matchMedia never matches, so the narrow swap
    // itself is pinned in real Chromium (e2e, issue #347),
    // not here.
  });

  it('M enters from the deck, types in the editor, and exits from the Walkdown button', () => {
    const el = createDeck('# One\n\n* A\n');
    key(el, 'm');
    expect(el.markdownMode).toBe(true);
    expect(el.markdownEditMode).toBe('view');
    expect(shadowActive(el)).toBe(markdownView(el));
    // M from the read-only view exits: the view is not a text
    // input, so M is the exit key there, not a character.
    keyOn(markdownView(el), 'm');
    expect(el.markdownMode).toBe(false);
    expect(surface(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(screenEl(el));
    // Re-enter, switch to Edit, and M types there instead.
    key(el, 'm');
    switchToEdit(el);
    expect(shadowActive(el)).toBe(editor(el));
    keyOn(editor(el), 'm');
    keyOn(editor(el), 'M');
    expect(el.markdownMode).toBe(true);
    // Outside the editor M exits — including on the Walkdown button.
    exitBtn(el).focus();
    keyOn(exitBtn(el), 'm');
    expect(el.markdownMode).toBe(false);
    expect(surface(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(screenEl(el));
    // Scoped like O/P/B/W: M on a control does not enter.
    const next = el.shadowRoot?.querySelector('.wd-next') as HTMLButtonElement;
    keyOn(next, 'm');
    expect(el.markdownMode).toBe(false);
    // Uppercase enters too.
    key(el, 'M');
    expect(el.markdownMode).toBe(true);
  });

  it('M does nothing with no deck and no Markdown source', () => {
    const el = document.createElement('walkdown-deck') as WalkdownDeckElement;
    document.body.appendChild(el);
    key(el, 'm');
    expect(el.markdownMode).toBe(false);
    expect(surface(el).hidden).toBe(true);
  });

  it('the editor shows placeholders intact, never resolved values', () => {
    const el = createDeck('# {{customer.name}}\n\n* Revenue {{revenue}}\n');
    el.variables = { customer: { name: 'Acme' }, revenue: 42 };
    key(el, 'm');
    expect(editor(el).value).toContain('{{customer.name}}');
    expect(editor(el).value).toContain('{{revenue}}');
    expect(editor(el).value).not.toContain('Acme');
    expect(editor(el).value).not.toContain('42');
  });

  it('edits apply live after the debounce: deck, property, event, place and focus preserved', () => {
    const el = createDeck('# One\n\n* A\n\n***\n\n<!-- reveal: step -->\n\n# Two\n\n* B\n* C\n');
    el.jumpTo(1);
    el.next();
    expect(el.state).toEqual({ screenIndex: 1, stepIndex: 1, zoom: 0 });
    const events: string[] = [];
    el.addEventListener('markdown-change', (e) => {
      events.push((e as CustomEvent<{ markdown: string }>).detail.markdown);
    });
    key(el, 'm');
    switchToEdit(el);
    // Code On: this test is about the debounce, not the
    // folded surface, so type into the whole source.
    codeBtn(el).click();
    expect(el.markdownCodeVisible).toBe(true);
    vi.useFakeTimers();
    try {
      const edited = editor(el).value.replace('* C', '* C edited');
      type(el, edited);
      // Debounced: nothing applied yet.
      expect(el.markdown).not.toContain('C edited');
      expect(events).toEqual([]);
      vi.advanceTimersByTime(299);
      expect(el.markdown).not.toContain('C edited');
      vi.advanceTimersByTime(1);
      expect(el.markdown).toBe(edited);
      expect(events).toEqual([edited]);
      expect(el.state).toEqual({ screenIndex: 1, stepIndex: 1, zoom: 0 });
      expect(panels(el).map((p) => p.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('C edited')]));
      // The editor is never rebuilt by an apply: focus and caret surface survive.
      expect(el.markdownMode).toBe(true);
      expect(shadowActive(el)).toBe(editor(el));
      expect(editor(el).value).toBe(edited);
    } finally {
      vi.useRealTimers();
    }
  });

  it('exiting via the Walkdown button flushes a pending edit at once', () => {
    const el = createDeck('# One\n\n* A\n');
    key(el, 'm');
    switchToEdit(el);
    type(el, '# One edited\n\n* A\n');
    exitBtn(el).click();
    expect(el.markdownMode).toBe(false);
    expect(el.markdown).toContain('One edited');
    expect(el.screens[0]?.title).toBe('One edited');
    expect(shadowActive(el)).toBe(screenEl(el));
  });

  it('Escape exits and flushes a pending edit', () => {
    const el = createDeck('# One\n\n* A\n');
    key(el, 'm');
    switchToEdit(el);
    type(el, '# Escaped\n\n* A\n');
    keyOn(editor(el), 'Escape');
    expect(el.markdownMode).toBe(false);
    expect(el.markdown).toContain('Escaped');
    expect(shadowActive(el)).toBe(screenEl(el));
  });

  it('typing in the editor never triggers deck shortcuts', () => {
    const el = createDeck('# One\n\n* A\n\n***\n\n# Two\n\n* B\n');
    key(el, 'm');
    switchToEdit(el);
    const before = el.state;
    for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End', '/', '2', 'Enter', ' ', 'b', 'w', 'o', '?', 'p', '+', '-']) {
      keyOn(editor(el), k);
    }
    expect(el.markdownMode).toBe(true);
    expect(el.state).toEqual(before);
    expect(el.blank).toBeNull();
    expect(el.pendingJump).toBeNull();
    expect(menu(el).hidden).toBe(true);
    expect((el.shadowRoot?.querySelector('.wd-overview') as HTMLElement).hidden).toBe(true);
    expect((el.shadowRoot?.querySelector('.wd-help') as HTMLElement).hidden).toBe(true);
  });

  it('M is swallowed while blanked, while the overview is open, and while help is open', () => {
    const el = createDeck('# One\n\n* A\n\n***\n\n# Two\n\n* B\n');
    key(el, 'b');
    expect(el.blank).toBe('black');
    key(el, 'm');
    expect(el.markdownMode).toBe(false);
    key(el, 'Escape');
    expect(el.blank).toBeNull();
    key(el, 'o');
    expect((el.shadowRoot?.querySelector('.wd-overview') as HTMLElement).hidden).toBe(false);
    key(el, 'm');
    expect(el.markdownMode).toBe(false);
    key(el, 'Escape');
    key(el, '?');
    expect((el.shadowRoot?.querySelector('.wd-help') as HTMLElement).hidden).toBe(false);
    key(el, 'm');
    expect(el.markdownMode).toBe(false);
    key(el, 'Escape');
    // And with every surface closed, M works again.
    key(el, 'm');
    expect(el.markdownMode).toBe(true);
  });

  it('malformed and empty edits never blank the editor; an emptied deck can be repaired via M', () => {
    const el = createDeck('# One\n\n* A\n');
    key(el, 'm');
    switchToEdit(el);
    vi.useFakeTimers();
    try {
      type(el, '{{{ not a deck\n\n<!-- reveal: ;;; -->\n');
      vi.advanceTimersByTime(300);
      expect(el.markdownMode).toBe(true);
      type(el, '   \n');
      vi.advanceTimersByTime(300);
      expect(el.markdownMode).toBe(true);
      expect(el.screens).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
    exitBtn(el).click();
    expect(el.markdownMode).toBe(false);
    expect((el.shadowRoot?.querySelector('.wd-empty') as HTMLElement).hidden).toBe(false);
    // Source survives the empty deck, so M re-enters to repair it.
    key(el, 'm');
    expect(el.markdownMode).toBe(true);
    switchToEdit(el);
    type(el, '# Back\n\n* A\n');
    exitBtn(el).click();
    expect(el.screens[0]?.title).toBe('Back');
  });

  it('a host loading a new deck exits the mode without flushing pending edits', () => {
    const el = createDeck('# One\n\n* A\n');
    const events: string[] = [];
    el.addEventListener('markdown-change', (e) => {
      events.push((e as CustomEvent<{ markdown: string }>).detail.markdown);
    });
    key(el, 'm');
    switchToEdit(el);
    type(el, '# Pending edit\n\n* A\n');
    el.markdown = '# Host deck\n\n* B\n';
    expect(el.markdownMode).toBe(false);
    expect(el.markdown).toBe('# Host deck\n\n* B\n');
    expect(el.screens[0]?.title).toBe('Host deck');
    expect(events).toEqual([]);
  });

  it('the scheme defaults to the deck theme and a toggle persists per host', () => {
    // The demo deck is ocean — a light scheme — so the mode opens Light.
    const el = createDeck(SAMPLE_DECK);
    key(el, 'm');
    expect(el.markdownScheme).toBe('light');
    expect(schemeBtn(el).textContent).toBe('Light');
    expect(surface(el).classList.contains('wd-markdown--dark')).toBe(false);
    expect(window.localStorage.getItem('walkdown:markdown-scheme')).toBeNull();
    // Toggle: Dark now, stored, and still Dark on re-entry —
    // the stored choice beats the deck theme.
    schemeBtn(el).click();
    expect(el.markdownScheme).toBe('dark');
    expect(schemeBtn(el).textContent).toBe('Dark');
    expect(surface(el).classList.contains('wd-markdown--dark')).toBe(true);
    expect(window.localStorage.getItem('walkdown:markdown-scheme')).toBe('dark');
    exitBtn(el).click();
    key(el, 'm');
    expect(el.markdownScheme).toBe('dark');
    expect(schemeBtn(el).textContent).toBe('Dark');
    // A stored value that is not a scheme is ignored: the deck
    // theme decides again.
    window.localStorage.setItem('walkdown:markdown-scheme', 'ocean');
    exitBtn(el).click();
    key(el, 'm');
    expect(el.markdownScheme).toBe('light');
  });

  it('a dark deck theme opens Dark with no stored choice', () => {
    const el = createDeck('---\ntheme: dark\n---\n\n# One\n\n* A\n');
    key(el, 'm');
    expect(el.markdownScheme).toBe('dark');
    expect(schemeBtn(el).textContent).toBe('Dark');
    expect(surface(el).classList.contains('wd-markdown--dark')).toBe(true);
    expect(barLabels(el)).toEqual(['View', 'Walkdown Code Off', 'Dark', 'Walkdown (M)']);
  });

  it('View / Edit and Walkdown Code follow the state model: Edit works with Code Off', () => {
    const el = createDeck('# One\n\n* A\n\n<!-- reveal: step -->\n\n***\n\n# Two\n\n* B\n');
    key(el, 'm');
    // Defaults: View, Code Off, view focused.
    expect(el.markdownEditMode).toBe('view');
    expect(el.markdownCodeVisible).toBe(false);
    expect(modeBtn(el).getAttribute('aria-pressed')).toBe('false');
    expect(codeBtn(el).getAttribute('aria-pressed')).toBe('false');
    // Edit keeps Code Off and stays in Edit: the editor
    // shows the folded projection, not the whole source.
    modeBtn(el).click();
    expect(el.markdownEditMode).toBe('edit');
    expect(el.markdownCodeVisible).toBe(false);
    expect(codeBtn(el).textContent).toBe('Walkdown Code Off');
    expect(editor(el).hidden).toBe(false);
    expect(markdownView(el).hidden).toBe(true);
    expect(shadowActive(el)).toBe(editor(el));
    expect(editor(el).value).not.toContain('<!-- reveal: step -->');
    expect(editor(el).value).toContain('# Two');
    // The buffer still holds the whole source.
    expect(el.markdown).toContain('<!-- reveal: step -->');
    // Flipping Code On in Edit stays in Edit and shows the
    // whole source; flipping Off again stays in Edit too.
    codeBtn(el).click();
    expect(el.markdownEditMode).toBe('edit');
    expect(el.markdownCodeVisible).toBe(true);
    expect(editor(el).value).toContain('<!-- reveal: step -->');
    codeBtn(el).click();
    expect(el.markdownEditMode).toBe('edit');
    expect(el.markdownCodeVisible).toBe(false);
    expect(editor(el).value).not.toContain('<!-- reveal: step -->');
    // Back in View, the preview renders both screens as
    // headings, the Code button is hidden, and no plumbing
    // shows — View has no Code state of its own.
    modeBtn(el).click();
    expect(el.markdownEditMode).toBe('view');
    expect(codeBtn(el).hidden).toBe(true);
    expect(previewHeadings(el)).toEqual(['One', 'Two']);
    expect(markdownView(el).textContent).not.toContain('reveal: step');
    expect(markdownView(el).querySelector('.wd-markdown-fold')).toBeNull();
    // The mode button toggles back and forth on its own too.
    modeBtn(el).click();
    expect(el.markdownEditMode).toBe('edit');
    modeBtn(el).click();
    expect(el.markdownEditMode).toBe('view');
  });

  it('preview keeps region reading order, wrappers flattened (§6.13, #381)', () => {
    const source =
      '**** Part\n\n# Offer\n\n* Before\n\n:::: 2:1\n* Left one\n\n**\n\n- plain left\n\n:::\n* Right one\n\n::::\n\n* After\n';
    const el = createDeck(source);
    indicator(el).click();
    (menuItems(el)[0] as HTMLButtonElement).click();
    expect(el.markdownEditMode).toBe('view');
    const view = markdownView(el);
    expect(view.querySelector('.wd-static-layout-region')).not.toBeNull();
    expect(view.querySelectorAll('.wd-static-layout-column')).toHaveLength(2);
    const text = view.textContent ?? '';
    const order = ['Part', 'Before', 'Left one', 'plain left', 'Right one', 'After'].map((t) =>
      text.indexOf(t),
    );
    expect(order.every((pos) => pos >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // Delimiter lines are structure, not preview content.
    expect(text).not.toContain('::::');
    expect(text).not.toContain(':::');
  });

  // A deck with every fold kind: doc-start frontmatter,
  // a whole-line reveal marker, a multi-line comment
  // block, and a trailing CSS fence.
  const FOLD_DECK =
    '---\ntitle: Folded\n---\n\n# One\n\n* A\n\n<!-- reveal: step -->\n\n# Two\n\n* B\n\n<!--\nmulti\nline\n-->\n\n# Three\n\n* C\n\n```css\n.wd-panel { color: red; }\n```\n';
  // Tight adjacency: the marker sits directly between two
  // content lines, so the fold boundary is a keydown away.
  const GUARD_DECK = '# One\n* A\n<!-- reveal: step -->\n# Two\n* B\n';

  it('editing a visible sentence while folded keeps the plumbing byte-identical', () => {
    const el = createDeck(FOLD_DECK);
    key(el, 'm');
    switchToEdit(el);
    expect(el.markdownCodeVisible).toBe(false);
    const projection = editor(el).value;
    expect(projection).not.toContain('title: Folded');
    expect(projection).not.toContain('<!-- reveal: step -->');
    expect(projection).not.toContain('.wd-panel');
    expect(projection).toContain('* A');
    vi.useFakeTimers();
    try {
      type(el, projection.replace('* A', '* A edited'));
      vi.advanceTimersByTime(300);
      expect(el.markdown).toBe(
        FOLD_DECK.replace('* A\n', '* A edited\n'),
      );
      // The editor still shows the projection, with the edit.
      expect(editor(el).value).toContain('* A edited');
      expect(editor(el).value).not.toContain('<!-- reveal: step -->');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a folded edit fires markdown-change with the full source, folds included', () => {
    const el = createDeck(GUARD_DECK);
    const events: string[] = [];
    el.addEventListener('markdown-change', (e) => {
      events.push((e as CustomEvent<{ markdown: string }>).detail.markdown);
    });
    key(el, 'm');
    switchToEdit(el);
    vi.useFakeTimers();
    try {
      type(el, editor(el).value.replace('* B', '* B edited'));
      expect(events).toEqual([]);
      vi.advanceTimersByTime(300);
      expect(events).toEqual(['# One\n* A\n<!-- reveal: step -->\n# Two\n* B edited\n']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Backspace at a line start next to a fold moves the caret instead of merging', () => {
    const el = createDeck(GUARD_DECK);
    key(el, 'm');
    switchToEdit(el);
    const before = editor(el).value;
    expect(before).toBe('# One\n* A\n# Two\n* B\n');
    const twoStart = before.indexOf('# Two');
    editor(el).setSelectionRange(twoStart, twoStart);
    keyOn(editor(el), 'Backspace');
    // Swallowed: the fold survives, the caret lands at the
    // end of the previous visible line.
    expect(editor(el).value).toBe(before);
    expect(editor(el).selectionStart).toBe(twoStart - 1);
    expect(el.markdown).toBe(GUARD_DECK);
  });

  it('Delete at a line end before a fold moves the caret instead of merging', () => {
    const el = createDeck(GUARD_DECK);
    key(el, 'm');
    switchToEdit(el);
    const before = editor(el).value;
    const aEnd = before.indexOf('\n# Two');
    editor(el).setSelectionRange(aEnd, aEnd);
    keyOn(editor(el), 'Delete');
    expect(editor(el).value).toBe(before);
    expect(editor(el).selectionStart).toBe(before.indexOf('# Two'));
    expect(el.markdown).toBe(GUARD_DECK);
  });

  it('a merge across a fold is refused by the reconcile guard, even without the keydown guard', () => {
    const el = createDeck(GUARD_DECK);
    key(el, 'm');
    switchToEdit(el);
    const before = editor(el).value;
    vi.useFakeTimers();
    try {
      // What a paste (or a programmatic set) across the fold
      // would leave in the textarea: the two lines joined.
      type(el, '# One\n* A# Two\n* B\n');
      expect(editor(el).value).toBe(before);
      vi.advanceTimersByTime(300);
      expect(el.markdown).toBe(GUARD_DECK);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a paste across a fold boundary is refused and the source is untouched', () => {
    const el = createDeck(GUARD_DECK);
    key(el, 'm');
    switchToEdit(el);
    vi.useFakeTimers();
    try {
      // A selection from mid '* A' to mid '# Two', replaced
      // by pasted text, joins the lines across the fold.
      type(el, '# One\n* PASTEwo\n* B\n');
      expect(editor(el).value).toBe('# One\n* A\n# Two\n* B\n');
      vi.advanceTimersByTime(300);
      expect(el.markdown).toBe(GUARD_DECK);
    } finally {
      vi.useRealTimers();
    }
  });

  it('deleting the line above a marker removes only that line', () => {
    const el = createDeck(GUARD_DECK);
    key(el, 'm');
    switchToEdit(el);
    vi.useFakeTimers();
    try {
      type(el, '# One\n# Two\n* B\n');
      vi.advanceTimersByTime(300);
      expect(el.markdown).toBe('# One\n<!-- reveal: step -->\n# Two\n* B\n');
    } finally {
      vi.useRealTimers();
    }
  });

  it('inserting a line next to a fold lands before the fold, and after frontmatter at the top', () => {
    const el = createDeck(GUARD_DECK);
    key(el, 'm');
    switchToEdit(el);
    vi.useFakeTimers();
    try {
      // Enter at the end of '* A': a blank line before the marker.
      type(el, '# One\n* A\n\n# Two\n* B\n');
      vi.advanceTimersByTime(300);
      expect(el.markdown).toBe('# One\n* A\n\n<!-- reveal: step -->\n# Two\n* B\n');
    } finally {
      vi.useRealTimers();
    }
    // Enter at the very start of a frontmatter-folded deck:
    // the new line lands after the frontmatter, never before it.
    const el2 = createDeck(FOLD_DECK);
    key(el2, 'm');
    switchToEdit(el2);
    const projection = editor(el2).value;
    vi.useFakeTimers();
    try {
      type(el2, `NEW\n${projection}`);
      vi.advanceTimersByTime(300);
      expect(el2.markdown.startsWith('---\ntitle: Folded\n---\nNEW\n\n# One\n')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('typing a whole-line comment folds it; editing it back unfolds it', () => {
    const el = createDeck(GUARD_DECK);
    key(el, 'm');
    switchToEdit(el);
    const projection = editor(el).value;
    vi.useFakeTimers();
    try {
      // Insert a comment line after '* B': it folds away on
      // the next render, but the buffer keeps it.
      type(el, `${projection}<!-- note -->\n`);
      expect(editor(el).value).toBe(projection);
      vi.advanceTimersByTime(300);
      expect(el.markdown).toBe(`${GUARD_DECK}<!-- note -->\n`);
      // Code On shows it; editing it into content unfolds it.
      codeBtn(el).click();
      expect(editor(el).value).toContain('<!-- note -->');
      type(el, editor(el).value.replace('<!-- note -->', '* D'));
      codeBtn(el).click();
      expect(editor(el).value).toContain('* D');
      expect(editor(el).value).not.toContain('<!-- note -->');
      vi.advanceTimersByTime(300);
      expect(el.markdown).toBe('# One\n* A\n<!-- reveal: step -->\n# Two\n* B\n* D\n');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a multi-line comment and the trailing CSS fence survive edits on both sides', () => {
    const el = createDeck(FOLD_DECK);
    key(el, 'm');
    switchToEdit(el);
    const projection = editor(el).value;
    vi.useFakeTimers();
    try {
      type(el, projection.replace('* B', '* B edited').replace('* C', '* C edited'));
      vi.advanceTimersByTime(300);
      expect(el.markdown).toBe(
        FOLD_DECK.replace('* B\n', '* B edited\n').replace('* C\n', '* C edited\n'),
      );
      expect(el.markdown).toContain('<!--\nmulti\nline\n-->');
      expect(el.markdown).toContain('```css\n.wd-panel { color: red; }\n```');
    } finally {
      vi.useRealTimers();
    }
  });

  it('fold/unfold round-trips byte-identical while folded edits apply', () => {
    const el = createDeck(FOLD_DECK);
    key(el, 'm');
    switchToEdit(el);
    const projection = editor(el).value;
    vi.useFakeTimers();
    try {
      type(el, projection.replace('* A', '* A edited'));
      codeBtn(el).click();
      expect(editor(el).value).toBe(FOLD_DECK.replace('* A\n', '* A edited\n'));
      codeBtn(el).click();
      expect(editor(el).value).toBe(projection.replace('* A', '* A edited'));
      vi.advanceTimersByTime(300);
      expect(el.markdown).toBe(FOLD_DECK.replace('* A\n', '* A edited\n'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('re-entering resets to View with Code Off, even after leaving in Edit', () => {
    const el = createDeck('# One\n\n* A\n');
    key(el, 'm');
    switchToEdit(el);
    exitBtn(el).click();
    key(el, 'm');
    expect(el.markdownEditMode).toBe('view');
    expect(el.markdownCodeVisible).toBe(false);
    expect(shadowActive(el)).toBe(markdownView(el));
  });

  it('the demo deck previews rendered in View, plumbing hidden, source byte-identical', () => {
    const el = createDeck(SAMPLE_DECK);
    key(el, 'm');
    // Frontmatter, comments, and the trailing CSS fence never
    // render: the first heading is the deck title, the first
    // screen title follows, and no plumbing text shows.
    expect(previewTitle(el)).toBe('Walkdown');
    expect(previewHeadings(el)).toContain('What it is');
    expect(previewHeadings(el)).toContain('Shortcuts at a glance');
    expect(markdownView(el).querySelector('.wd-markdown-line')).toBeNull();
    expect(markdownView(el).querySelector('.wd-markdown-fold')).toBeNull();
    expect(markdownView(el).textContent).not.toContain('title: Walkdown');
    // (The deck documents its own reveal syntax in visible
    // panels, so 'reveal: step' legitimately appears in the
    // preview text — the marker comments themselves do not.)
    expect(markdownView(el).textContent).not.toContain('.wd-panel.dimmed');
    // The preview is the same render as the deck: the demo's
    // shortcuts table renders as a table, captioned.
    const wrapper = markdownView(el).querySelector('.wd-table') as HTMLElement;
    expect(wrapper).not.toBeNull();
    const table = wrapper.querySelector('table') as HTMLTableElement;
    expect(table.querySelector('caption')?.textContent).toBe('Shortcuts at a glance');
    expect(Array.from(table.querySelectorAll('th')).map((h) => h.textContent)).toEqual(['Key', 'Action', 'When']);
    // The source never moved.
    expect(el.markdown).toBe(SAMPLE_DECK);
  });

  it('the View is read-only: keys and input attempts leave the source untouched', () => {
    const el = createDeck('# One\n\n* A\n\n<!-- reveal: step -->\n\n***\n\n# Two\n\n* B\n');
    key(el, 'm');
    expect(markdownView(el).getAttribute('contenteditable')).toBeNull();
    // The preview is rendered, not editable: no line rows,
    // no fold placeholders, nothing to type into.
    expect(markdownView(el).querySelector('.wd-markdown-line')).toBeNull();
    expect(markdownView(el).querySelector('.wd-markdown-fold')).toBeNull();
    expect(previewHeadings(el)).toEqual(['One', 'Two']);
    for (const k of ['Backspace', 'Delete', 'a', 'Enter', ' ']) {
      keyOn(markdownView(el), k);
    }
    markdownView(el).dispatchEvent(new window.Event('input', { bubbles: true, composed: true }));
    expect(el.markdown).toBe('# One\n\n* A\n\n<!-- reveal: step -->\n\n***\n\n# Two\n\n* B\n');
    expect(el.markdownMode).toBe(true);
    expect(previewHeadings(el)).toEqual(['One', 'Two']);
    // M from the view still exits, Escape too.
    keyOn(markdownView(el), 'Escape');
    expect(el.markdownMode).toBe(false);
  });

  it('switching back to View renders the buffer, including an unapplied edit', () => {
    const el = createDeck('# One\n\n* A\n');
    key(el, 'm');
    switchToEdit(el);
    type(el, '# One edited\n\n* A\n');
    // Still debounced: the deck property has not applied yet.
    expect(el.markdown).toBe('# One\n\n* A\n');
    modeBtn(el).click();
    expect(el.markdownEditMode).toBe('view');
    expect(previewHeadings(el)).toEqual(['One edited']);
    // Exiting flushes the pending edit.
    exitBtn(el).click();
    expect(el.markdown).toBe('# One edited\n\n* A\n');
  });

  it('the preview renders headings, lists, code, tables and hard breaks with Walkdown styling, and no presentation chrome', () => {
    const el = createDeck(
      '---\ntitle: Preview Doc\n---\n\n# One\n\n* First item\n* Second item with `inline code`\n\n```js\nconst x = 1;\n```\n\n| Key | Action |\n| --- | --- |\n| Right | Next |\n\nLine one\\\nLine two\n\n***\n\n# Two\n\n* More\n',
    );
    key(el, 'm');
    // The whole deck flows as one document: deck title first,
    // then each screen title as a heading.
    expect(previewTitle(el)).toBe('Preview Doc');
    expect(previewHeadings(el)).toEqual(['One', 'Two']);
    // Bullets are Walkdown panels: each renders as its own
    // text panel, inline code included.
    const texts = [...(markdownView(el).querySelectorAll('.wd-static-panel--text p') as NodeListOf<HTMLElement>)].map(
      (p) => p.textContent ?? '',
    );
    expect(texts).toContain('First item');
    expect(texts).toContain('Second item with inline code');
    expect(texts).toContain('More');
    expect(markdownView(el).querySelector('.wd-static-panel--text code')?.textContent).toBe('inline code');
    expect(markdownView(el).querySelector('pre code')?.textContent).toContain('const x = 1;');
    // The table renders as a table, captioned with its screen title.
    const wrapper = markdownView(el).querySelector('.wd-table') as HTMLElement;
    expect(wrapper).not.toBeNull();
    const table = wrapper.querySelector('table') as HTMLTableElement;
    expect(table.querySelector('caption')?.textContent).toBe('One');
    expect(Array.from(table.querySelectorAll('th')).map((h) => h.textContent)).toEqual(['Key', 'Action']);
    expect(Array.from(table.querySelectorAll('th')).every((h) => h.getAttribute('scope') === 'col')).toBe(true);
    // The hard break renders as a break, not a collapsed space.
    expect(markdownView(el).querySelectorAll('br')).toHaveLength(2);
    // No presentation chrome in View: no screens, no panels,
    // no pill, and the --- separator adds no break of its own.
    expect(markdownView(el).querySelector('.wd-screen')).toBeNull();
    expect(markdownView(el).querySelector('.wd-panel')).toBeNull();
    expect(markdownView(el).querySelector('.wd-pill')).toBeNull();
    expect(markdownView(el).querySelector('hr')).toBeNull();
    expect(markdownView(el).textContent).not.toContain('---');
  });

  it('the preview resolves variables, like the deck', async () => {
    const el = createDeck('# {{customer.name}}\n\n* Revenue {{revenue}}\n');
    el.variables = { customer: { name: 'Acme' }, revenue: 42 };
    // The variables flush is a microtask; let it land before entering.
    await Promise.resolve();
    await Promise.resolve();
    key(el, 'm');
    expect(markdownView(el).textContent).toContain('Acme');
    expect(markdownView(el).textContent).toContain('Revenue 42');
    expect(markdownView(el).textContent).not.toContain('{{customer.name}}');
    expect(markdownView(el).textContent).not.toContain('{{revenue}}');
    // The editor still shows the placeholders intact.
    expect(editor(el).value).toContain('{{customer.name}}');
  });

  it('the preview renders images, like the deck', () => {
    const el = createDeck('# One\n\n![Alt text](pic.png)\n\n* A\n');
    key(el, 'm');
    const img = markdownView(el).querySelector('img') as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.getAttribute('alt')).toBe('Alt text');
    expect(img.getAttribute('src')).toBe('pic.png');
  });

  it('malformed and empty edits never blank the preview: the last good render stays', () => {
    const el = createDeck('# One\n\n* A\n');
    key(el, 'm');
    expect(previewHeadings(el)).toEqual(['One']);
    switchToEdit(el);
    vi.useFakeTimers();
    try {
      type(el, '{{{ not a deck\n\n<!-- reveal: ;;; -->\n');
      vi.advanceTimersByTime(300);
      modeBtn(el).click();
      // Tolerant parse: the text renders literally, the preview is not blank.
      expect(markdownView(el).textContent).toContain('not a deck');
      switchToEdit(el);
      type(el, '   \n');
      vi.advanceTimersByTime(300);
      expect(el.screens).toHaveLength(0);
      modeBtn(el).click();
      // Empty deck: the last good preview stays.
      expect(markdownView(el).textContent).toContain('not a deck');
      expect((markdownView(el).textContent ?? '').trim().length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a variable change while in View re-renders the preview at once', async () => {
    const el = createDeck(
      '---\nvariables:\n  who:\n    type: string\n    default: World\n---\n\n# Hello {{who}}\n\n* A\n',
    );
    key(el, 'm');
    expect(previewHeadings(el)).toEqual(['Hello World']);
    el.setVariable('who', 'Mars');
    await Promise.resolve();
    await Promise.resolve();
    expect(previewHeadings(el)).toEqual(['Hello Mars']);
  });
});

describe('tables (issue #338)', () => {
  const TABLE_DECK = '# Shortcuts\n\n| Key | Action | When |\n| --- | --- | --- |\n| Right arrow | Next step | Always |\n| Left arrow | Previous step | Always |\n| O | All screens | Not blanked |\n| M | Markdown mode | Not blanked |\n';
  const LONG_CELL = 'Supercalifragilisticexpialidocious and more words here to fill the cell';

  /** Dispatch a pointer event on the table wrapper itself (the target the drag reads). */
  function tablePointer(table: HTMLElement, type: string, x: number, y = 300): void {
    table.dispatchEvent(new window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
  }

  it('the demo shortcuts screen opens with a table panel, captioned with its title', () => {
    const el = createDeck(SAMPLE_DECK);
    const idx = el.screens.findIndex((s) => s.title === 'Shortcuts at a glance');
    expect(idx).toBe(9);
    el.jumpTo(idx);
    expect(progressText(el)).toBe('10 / 29');
    expect(el.screens[idx]?.panels).toHaveLength(2);
    expect(el.screens[idx]?.panels[0]?.kind).toBe('table');
    const card = panels(el)[0];
    expect(card?.classList.contains('wd-panel--table')).toBe(true);
    const wrapper = screenEl(el).querySelector('.wd-table') as HTMLElement;
    expect(wrapper).not.toBeNull();
    const table = wrapper.querySelector('table') as HTMLTableElement;
    expect(table.querySelector('caption')?.textContent).toBe('Shortcuts at a glance');
    const heads = Array.from(table.querySelectorAll('th'));
    expect(heads.map((h) => h.textContent)).toEqual(['Key', 'Action', 'When']);
    expect(heads.every((h) => h.getAttribute('scope') === 'col')).toBe(true);
    expect(table.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(table.querySelectorAll('tbody td')).toHaveLength(12);
  });

  it('a horizontal drag inside the table scrolls the table and does not advance', () => {
    const el = createDeck(TABLE_DECK);
    const table = screenEl(el).querySelector('.wd-table') as HTMLElement;
    expect(table.scrollLeft).toBe(0);
    tablePointer(table, 'pointerdown', 400);
    tablePointer(table, 'pointermove', 300);
    expect(table.scrollLeft).toBe(100);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    // The drag keeps scrolling with the pointer.
    tablePointer(table, 'pointermove', 250);
    expect(table.scrollLeft).toBe(150);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    // Releasing ends the drag: a later move is a swipe, not a table scroll.
    tablePointer(table, 'pointerup', 250);
    tablePointer(table, 'pointermove', 200);
    expect(table.scrollLeft).toBe(150);
  });

  it('a tap inside the table does not navigate, but a tap outside it still does', () => {
    const el = createDeck(TABLE_DECK + '\n***\n\n# After\n\n* One\n');
    const table = screenEl(el).querySelector('.wd-table') as HTMLElement;
    tablePointer(table, 'pointerdown', 700);
    tablePointer(table, 'pointerup', 700);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
    // The same tap on the screen (outside the table) advances.
    pointer(el, 'pointerdown', 700, 100);
    pointer(el, 'pointerup', 700, 100);
    expect(el.state.screenIndex).toBe(1);
  });

  it('a vertical drag inside the table does not advance either', () => {
    const el = createDeck(TABLE_DECK);
    const table = screenEl(el).querySelector('.wd-table') as HTMLElement;
    tablePointer(table, 'pointerdown', 400, 300);
    tablePointer(table, 'pointermove', 400, 500);
    expect(table.scrollLeft).toBe(0);
    expect(el.state).toEqual({ screenIndex: 0, stepIndex: 0, zoom: 0 });
  });

  it('a horizontal drag starting outside the table still swipes', () => {
    const el = createDeck(TABLE_DECK + '\n***\n\n# After\n\n* One\n');
    const table = screenEl(el).querySelector('.wd-table') as HTMLElement;
    expect(table).not.toBeNull();
    pointer(el, 'pointerdown', 400);
    pointer(el, 'pointermove', 300);
    pointer(el, 'pointerup', 300);
    expect(el.state).toEqual({ screenIndex: 1, stepIndex: 0, zoom: 0 });
  });

  it('the fit counts table text: a long table fits smaller than a short one', () => {
    const shortDeck = createDeck(TABLE_DECK);
    const shortBody = parseFloat(varOf(shortDeck, '--wd-font-body'));
    const longDeck = createDeck(
      `# Shortcuts\n\n| Key | Action | When |\n| --- | --- | --- |\n| ${LONG_CELL} | ${LONG_CELL} | ${LONG_CELL} |\n| ${LONG_CELL} | ${LONG_CELL} | ${LONG_CELL} |\n`,
    );
    const longBody = parseFloat(varOf(longDeck, '--wd-font-body'));
    expect(longBody).toBeLessThan(shortBody);
    expect(longBody).toBeGreaterThanOrEqual(14);
  });

  it('the fit counts table text the same as paragraph text with the same words', () => {
    const tableDeck = createDeck(TABLE_DECK);
    const tableBody = parseFloat(varOf(tableDeck, '--wd-font-body'));
    const paraDeck = createDeck('# Shortcuts\n\nKey Action When Right arrow Next step Always Left arrow Previous step Always O All screens Not blanked M Markdown mode Not blanked\n');
    const paraBody = parseFloat(varOf(paraDeck, '--wd-font-body'));
    expect(tableBody).toBe(paraBody);
  });

  it('keyboard navigation still works from a table screen', () => {
    const el = createDeck(TABLE_DECK + '\n***\n\n# After\n\n* One\n');
    key(el, 'ArrowRight');
    expect(el.state.screenIndex).toBe(1);
    key(el, 'ArrowLeft');
    expect(el.state.screenIndex).toBe(0);
  });
});

describe('hard-break blank line fit (§7.2, issue #341)', () => {
  it('the fit counts one blank line per hard break', () => {
    // Same plain text, with and without breaks: the text length
    // is identical (`plainText` drops the break marker), so any
    // size difference is the blank lines alone — five breaks
    // are five extra line-heights the fit must leave room for.
    // (Built with '\n' escapes, not a template literal: a
    // backslash at a real line end would be a JS line
    // continuation and eat the break. Continuation lines are
    // indented two spaces, as in the demo deck: an unindented
    // line after a bullet is a new panel, not part of the
    // bullet — pre-existing #336 behaviour, not this issue.)
    const sentence = 'The quick brown fox jumps over the lazy dog. ';
    const plain = createDeck('# Sentences\n\n* ' + sentence.repeat(6).trim() + '\n');
    const plainBody = parseFloat(varOf(plain, '--wd-font-body'));
    const broken = createDeck(
      '# Sentences\n\n* ' + Array(6).fill(sentence.trim()).join('\\\n  ') + '\n',
    );
    const brokenBody = parseFloat(varOf(broken, '--wd-font-body'));
    expect(brokenBody).toBeLessThan(plainBody);
    expect(brokenBody).toBeGreaterThanOrEqual(14);
    // The break survives to the rendered panel as `<br><br>`.
    expect(panels(broken)[0]?.innerHTML).toContain('<br><br>');
    expect(panels(plain)[0]?.innerHTML).not.toContain('<br>');
  });
});

describe('image zoom lightbox (issue #360)', () => {
  const IMG_DECK = '# T\n\n![Alt](pic.png "Cap")\n\n***\n\n# Two\n\n* ![B](b.png)\n';
  function zoomEl(el: WalkdownDeckElement): HTMLElement {
    return el.shadowRoot?.querySelector('.wd-zoom') as HTMLElement;
  }
  function zoomImg(el: WalkdownDeckElement): HTMLImageElement {
    return el.shadowRoot?.querySelector('.wd-zoom-img') as HTMLImageElement;
  }
  function zoomBtn(el: WalkdownDeckElement, action: string): HTMLButtonElement {
    return el.shadowRoot?.querySelector(`[data-zoom-action="${action}"]`) as HTMLButtonElement;
  }
  function panelImg(el: WalkdownDeckElement): HTMLImageElement {
    return el.shadowRoot?.querySelector('.wd-panel img') as HTMLImageElement;
  }

  it('panel images are focusable and double-click opens the lightbox at fit', () => {
    const el = createDeck(IMG_DECK);
    const img = panelImg(el);
    expect(img.tabIndex).toBe(0);
    expect(img.classList.contains('wd-zoomable')).toBe(true);
    expect(zoomEl(el).hidden).toBe(true);
    img.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    expect(zoomEl(el).hidden).toBe(false);
    expect(zoomEl(el).getAttribute('role')).toBe('dialog');
    expect(zoomEl(el).getAttribute('aria-label')).toContain('Alt');
    expect(zoomImg(el).alt).toBe('Alt');
    expect(zoomImg(el).style.transform).toContain('scale(1)');
    // At fit, out/reset disable; in stays live.
    expect(zoomBtn(el, 'out').disabled).toBe(true);
    expect(zoomBtn(el, 'reset').disabled).toBe(true);
    expect(zoomBtn(el, 'in').disabled).toBe(false);
    expect(zoomBtn(el, 'close').getAttribute('aria-label')).toBe('Close image zoom');
  });

  it('Zoom in/out/reset buttons step by 1.5x around the centre', () => {
    const el = createDeck(IMG_DECK);
    panelImg(el).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    zoomBtn(el, 'in').click();
    expect(zoomImg(el).style.transform).toContain('scale(1.5)');
    expect(zoomBtn(el, 'out').disabled).toBe(false);
    zoomBtn(el, 'in').click();
    expect(zoomImg(el).style.transform).toContain('scale(2.25)');
    zoomBtn(el, 'out').click();
    expect(zoomImg(el).style.transform).toContain('scale(1.5)');
    zoomBtn(el, 'reset').click();
    expect(zoomImg(el).style.transform).toContain('scale(1)');
    expect(zoomEl(el).hidden).toBe(false);
  });

  it('Escape closes and focus returns to the image; reopening resets zoom', () => {
    const el = createDeck(IMG_DECK);
    const img = panelImg(el);
    img.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    zoomBtn(el, 'in').click();
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    expect(zoomEl(el).hidden).toBe(true);
    expect(el.shadowRoot?.activeElement).toBe(img);
    img.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    expect(zoomImg(el).style.transform).toContain('scale(1)');
  });

  it('keys while open never walk the deck; arrows close at fit, pan when zoomed', () => {
    const el = createDeck(IMG_DECK);
    // jsdom has no layout: give the lightbox a real box and the
    // image a natural size so pan geometry has room to move.
    zoomEl(el).getBoundingClientRect = () =>
      ({ width: 800, height: 600, left: 0, top: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    Object.defineProperty(panelImg(el), 'naturalWidth', { value: 800 });
    Object.defineProperty(panelImg(el), 'naturalHeight', { value: 400 });
    panelImg(el).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }));
    // Arrow at fit closed the lightbox instead of navigating.
    expect(zoomEl(el).hidden).toBe(true);
    expect(el.state.screenIndex).toBe(0);
    panelImg(el).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    el.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true, composed: true }));
    expect(zoomImg(el).style.transform).toContain('scale(1.5)');
    const before = zoomImg(el).style.transform;
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }));
    expect(zoomEl(el).hidden).toBe(false);
    expect(el.state.screenIndex).toBe(0);
    expect(zoomImg(el).style.transform).not.toBe(before);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', bubbles: true, composed: true }));
    expect(el.shadowRoot?.querySelector('.wd-overview')?.hasAttribute('hidden')).toBe(true);
  });

  it('Enter on a focused image opens; Space too', () => {
    const el = createDeck(IMG_DECK);
    const img = panelImg(el);
    img.focus();
    img.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }));
    expect(zoomEl(el).hidden).toBe(false);
    zoomBtn(el, 'close').click();
    expect(zoomEl(el).hidden).toBe(true);
    img.focus();
    img.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, composed: true }));
    expect(zoomEl(el).hidden).toBe(false);
    expect(el.state.screenIndex).toBe(0);
  });

  it('a linked image keeps its link and does not zoom', () => {
    const el = createDeck('# T\n\n* [![Alt](pic.png)](https://example.com)\n');
    const img = panelImg(el);
    expect(img.tabIndex).toBe(-1);
    img.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    expect(zoomEl(el).hidden).toBe(true);
  });
});
