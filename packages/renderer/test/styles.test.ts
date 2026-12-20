import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseDeck, THEMES, themeVars } from '@walkdown/core';
import { HEADING_FONT_FACTORS, HERO_FONT_FACTOR, VIDEO_ASPECT_RATIO, bottomReservePx, computeLayout, controlsHeightFallbackPx, controlSizePx, longestHeadingWordLength, longestWordLength } from '@walkdown/core/layout';
import { COLORS, NAV_MENU_MAX_HEIGHT_CSS, SHADOW_BLUR_MAX_PX, SHADOW_BLUR_MIN_PX, SHADOW_BLUR_PX, SHADOW_BLUR_VW, SPACE_MIN_PX, THEME_SCHEMES, themeClassName } from '@walkdown/core/theme';
import type { Theme } from '@walkdown/core';
import { DEFAULT_CSS, screenThemeCss, themeVarsCss } from '../src/styles.js';

/**
 * The three values in the stylesheet that come from the tokens,
 * and the one formula the stylesheet shares with TS.
 * styles.ts interpolates the generated constants; these tests
 * pin the shipped CSS to them, so a hand edit to either side
 * fails here instead of shipping a silent mismatch.
 */
describe('generated token values in the stylesheet', () => {
  it('the nav-menu cap is the generated token value (Proposal)', () => {
    expect(NAV_MENU_MAX_HEIGHT_CSS).toBe('min(50vh, 1125px)');
    expect(DEFAULT_CSS).toContain(`--wd-nav-menu-max-height: ${NAV_MENU_MAX_HEIGHT_CSS};`);
    expect(DEFAULT_CSS).toContain(`max-height: var(--wd-nav-menu-max-height, ${NAV_MENU_MAX_HEIGHT_CSS});`);
    // No second, hand-written copy of the value may hide in the CSS.
    expect(DEFAULT_CSS.split('min(50vh, 1125px)').length - 1).toBe(2);
  });

  it('the shadow blur is the generated token value (Proposal, issue #213)', () => {
    // The blur was a hardcoded clamp(8px, 1vw + 4px, 16px) in
    // two places — the panel and the nav menu — and the 16px
    // cap stopped it scaling at 1200px wide, like the space
    // unit and the title gap. The scaling audit tokenized it
    // (--wd-shadow-blur, §4.1) and raised the cap to bind at
    // ~4000px; the min and preferred are unchanged, so the
    // shadow is identical below 1200px. Parse the clamp out
    // of the shipped CSS and assert it agrees with the
    // constants, so a change to either side without the other
    // fails here instead of shipping a mismatch.
    expect([SHADOW_BLUR_MIN_PX, SHADOW_BLUR_VW, SHADOW_BLUR_PX, SHADOW_BLUR_MAX_PX]).toEqual([8, 1, 4, 44]);
    const shadow = `box-shadow: 0 0 clamp(${SHADOW_BLUR_MIN_PX}px, ${SHADOW_BLUR_VW}vw + ${SHADOW_BLUR_PX}px, ${SHADOW_BLUR_MAX_PX}px) rgb(0 0 0 / 0.06);`;
    expect(DEFAULT_CSS).toContain(shadow);
    // Exactly two occurrences: the panel and the nav menu —
    // one shadow, everywhere, no per-kind chrome (§4.1).
    expect(DEFAULT_CSS.split(shadow).length - 1).toBe(2);
    // No hand-written copy of the old value may hide in the CSS.
    expect(DEFAULT_CSS).not.toContain('clamp(8px, 1vw + 4px, 16px)');
  });

  it('the reserve fallback uses the generated space-unit floor', () => {
    expect(SPACE_MIN_PX).toBe(8);
    expect(DEFAULT_CSS).toContain(`--wd-reserve-bottom: calc(var(--wd-control-size) + var(--wd-space, ${SPACE_MIN_PX}px) * 2.5);`);
  });

  it('the hero panel multiplier matches HERO_FONT_FACTOR (issue #143)', () => {
    // The hero panel renders at 1.15× the fitted body size —
    // and the fit in the core accounts for exactly that factor.
    // Parse the multiplier out of the shipped CSS and assert it
    // agrees with the constant, so a change to either side
    // without the other fails here instead of shipping a fit
    // that clips (the first screen did exactly that: the fit
    // said 80px and the panel rendered at 92px).
    expect(HERO_FONT_FACTOR).toBe(1.15);
    const m = /\.wd-screen--hero \.wd-panel \{[^}]*font-size: calc\(var\(--wd-font-body\) \* ([0-9.]+)\);/.exec(DEFAULT_CSS);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBe(HERO_FONT_FACTOR);
  });

  it('the panel heading sizes match HEADING_FONT_FACTORS (issue #178)', () => {
    // Headings inside panels have explicit sizes — never the
    // browser's default — and the fit in the core accounts
    // for exactly these factors. Parse each level's size out
    // of the shipped CSS and assert it agrees with the
    // constant, so a change to either side without the other
    // fails here instead of shipping a fit that clips (the
    // hero's "Walkdown" did exactly that: the CSS said
    // nothing, the browser said 1.5em, and the fit said
    // 46.2px). h2 is 1.25em, not the 1.5em UA default: at
    // 1.5 the hero's body collapsed to 35.5px on a phone to
    // fit the heading word, while 1.25 keeps it at 42.6px
    // for the same absolute heading size.
    expect(HEADING_FONT_FACTORS).toEqual({ 1: 1.5, 2: 1.25, 3: 1.125, 4: 1, 5: 0.875, 6: 0.75 });
    for (const [level, factor] of Object.entries(HEADING_FONT_FACTORS)) {
      const m = new RegExp(`\\.wd-panel h${level} \\{ font-size: ([0-9.]+)em; \\}`).exec(DEFAULT_CSS);
      expect(m).not.toBeNull();
      expect(Number(m![1])).toBe(factor);
    }
    // Headings balance when they wrap (Modern Web Guidance,
    // typography): a two-line heading balances instead of
    // stranding a single word on the last line.
    expect(DEFAULT_CSS).toContain('text-wrap: balance;');
  });

  it('the TS control-size function matches the CSS clamp at every width', () => {
    // The control size is chrome, not a §8 token: the CSS rule
    // is the source, the TS function is its mirror. Parse the
    // clamp out of the shipped CSS and assert the mirror
    // agrees — so a change to either side without the other
    // fails here.
    const m = /--wd-control-size: clamp\(([0-9.]+)px, ([0-9.]+)vw \+ ([0-9.]+)px, ([0-9.]+)px\);/.exec(DEFAULT_CSS);
    expect(m).not.toBeNull();
    const [, min, vw, px, max] = m!.map(Number);
    const cssSize = (w: number) => Math.min(max, Math.max(min, (vw * w) / 100 + px));
    for (const w of [0, 360, 768, 1024, 1440, 1920, 2560]) {
      expect(controlSizePx(w)).toBeCloseTo(cssSize(w), 5);
    }
  });
});

describe('no content-width cap (issue #133)', () => {
  it('the stylesheet carries no --wd-content-max-width and no max-width on title, label or grid', () => {
    // The 1200px bound is gone: the title, the section label
    // and the panels grid all span the full width (width: 100%
    // of the screen minus its padding). The hero panel box
    // keeps its own 720px max, and panel images keep
    // max-width: 100% — those are deliberate, not the cap.
    expect(DEFAULT_CSS).not.toContain('--wd-content-max-width');
    for (const selector of ['.wd-title {', '.wd-section-label {', '.wd-panels {']) {
      const start = DEFAULT_CSS.indexOf(selector);
      expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
      const block = DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
      expect(block).not.toContain('max-width');
    }
    expect(DEFAULT_CSS).toContain('max-width: var(--wd-hero-max-width);');
    expect(DEFAULT_CSS).toContain('.wd-panel img {');
  });
});

describe('dark-screen chrome (issue #74)', () => {
  it('the label and cue use the dark muted on dark screens (issue #208)', () => {
    // The values are the settled dark theme tokens; the ratios are
    // hand-verified and recorded in policies/design-tokens.json and
    // policies/README.md (7.5:1 on the dark bg, 6.9:1 on the dark panel).
    expect(COLORS.dark.muted).toBe('#A9A9A0');
    expect(COLORS.dark.bg).toBe('#18181C');
    expect(DEFAULT_CSS).toContain(`.wd-screen.dark .wd-section-label,`);
    // The cue reaches through the controls container, the screen's
    // following sibling — the old sibling rule retired with the
    // strip (issue #208). The cue no longer fades: there is no
    // strip, so there is no gradient to re-theme, dark or light.
    expect(DEFAULT_CSS).toContain(`.wd-screen.dark ~ .wd-controls .wd-scroll-cue {`);
    expect(DEFAULT_CSS).toContain(`color: ${COLORS.dark.muted};`);
    expect(DEFAULT_CSS).not.toContain(
      `background: linear-gradient(to bottom, transparent, ${COLORS.dark.bg} 80%);`,
    );
    // No second, hand-written copy of either value may hide in the CSS:
    // the token is the one source, here and in themeVars(). The muted
    // appears five times: this rule, the dark-panel alias
    // redefinition below (issue #111), the generated
    // wd-theme--dark rule's variable plus its cue rule (issue
    // #316), and the Markdown mode's neutral dark rule (issue
    // #344) — all interpolate the token. The dark background
    // appears twice: in that generated rule and in the
    // Markdown mode's neutral dark rule.
    expect(DEFAULT_CSS.split('#A9A9A0').length - 1).toBe(5);
    expect(DEFAULT_CSS.split('#18181C').length - 1).toBe(2);
  });

  it('the light chrome is untouched: the base cue uses the light muted like the pill', () => {
    // F4 renamed every DEFAULT_CSS reference to the private alias;
    // the intent is unchanged: the base cue still reads the light
    // muted — it sits on the deck background, like the pill.
    // The light fade gradient retired with the strip (issue #208).
    const cueRule = DEFAULT_CSS.slice(
      DEFAULT_CSS.indexOf('.wd-scroll-cue {'),
      DEFAULT_CSS.indexOf('.wd-scroll-cue--visible'),
    );
    expect(cueRule).toContain('color: var(--_wd-color-muted);');
    expect(DEFAULT_CSS).not.toContain(
      'background: linear-gradient(to bottom, transparent, var(--_wd-color-bg) 80%);',
    );
    expect(DEFAULT_CSS).toContain('.wd-section-label {');
  });
});

/**
 * Read the sample deck's theme file. Same pattern as the demo
 * test (demo.test.ts): under the jsdom environment
 * import.meta.url is not a file: URL, so fall back to cwd.
 */
function themeFile(): string {
  // Cwd first: Vite rewrites `new URL('*.css', import.meta.url)`
  // to the importing file itself (issue #307 exposed this).
  try {
    return readFileSync(resolve(process.cwd(), '../../examples/walkdown-theme.css'), 'utf8');
  } catch {
    return readFileSync(
      fileURLToPath(new URL('../../../examples/walkdown-theme.css', import.meta.url)),
      'utf8',
    );
  }
}

/** Read the sample deck. Same fallback pattern as themeFile above. */
function deckFile(): string {
  try {
    return readFileSync(
      fileURLToPath(new URL('../../../examples/walkdown-itself.md', import.meta.url)),
      'utf8',
    );
  } catch {
    return readFileSync(resolve(process.cwd(), '../../examples/walkdown-itself.md'), 'utf8');
  }
}

describe('dark-screen panels (issue #111)', () => {
  it('dark-screen panels use the dark token set; light screens are byte-identical', () => {
    // The values are the settled dark theme tokens.
    expect(COLORS.dark.panel).toBe('#202024');
    expect(COLORS.dark.ink).toBe('#F5F5F0');
    expect(COLORS.dark.muted).toBe('#A9A9A0');
    expect(COLORS.dark.border).toBe('#2E2E33');
    expect(COLORS.dark.accent).toBe('#7FC8B8');
    // The alias redefinition: panel + every descendant, five
    // colour aliases, dark token as the var() fallback — the
    // same form the theme layer uses.
    const aliasBlock = /\.wd-screen\.dark \.wd-panel,\n\.wd-screen\.dark \.wd-panel \* \{([^}]*)\}/.exec(
      DEFAULT_CSS,
    );
    expect(aliasBlock).not.toBeNull();
    const body = aliasBlock![1];
    for (const [name, value] of [
      ['panel', COLORS.dark.panel],
      ['ink', COLORS.dark.ink],
      ['muted', COLORS.dark.muted],
      ['border', COLORS.dark.border],
      ['accent', COLORS.dark.accent],
    ] as Array<[string, string]>) {
      expect(body).toContain(`--_wd-color-${name}: var(--wd-color-${name}, ${value});`);
    }
    // No color: on the descendants: a color on the * selector
    // would outrank the link and blockquote rules and flatten
    // them to ink. The text color lives on the panel alone.
    expect(body).not.toContain('color:');
    expect(DEFAULT_CSS).toContain('.wd-screen.dark .wd-panel {\n  color: var(--_wd-color-ink);\n}');
    // The panel subtree derives from the aliases, so the
    // redefinition takes it dark: blockquote muted, code an ink
    // mix, links accent.
    expect(DEFAULT_CSS).toContain('color: var(--_wd-color-muted);');
    expect(DEFAULT_CSS).toContain(
      'background: color-mix(in srgb, var(--_wd-color-ink) 7%, transparent);',
    );
    expect(DEFAULT_CSS).toContain('.wd-panel a { color: var(--_wd-color-accent); }');
    // Light screens unchanged: the base panel rule still reads
    // the aliases, with no dark literal in it.
    const panel = /\.wd-panel \{[^}]*\}/.exec(DEFAULT_CSS);
    expect(panel).not.toBeNull();
    expect(panel![0]).toContain('background: var(--_wd-color-panel);');
    // The border width is a per-theme token (issue #226): the
    // width comes from the theme layer's alias, 1px everywhere
    // except rose (2px) — the colour still comes from the
    // border alias.
    expect(panel![0]).toContain('border: var(--_wd-panel-border-width) solid var(--_wd-color-border);');
    expect(panel![0]).not.toContain('#202024');
    // No second, hand-written copy of any dark value: each
    // appears three times in the CSS — in the alias block, in
    // the generated wd-theme--dark rule (issue #316), and in
    // the Markdown mode's neutral dark rule (issue #344) —
    // except the muted, which F3 already uses for the label
    // and cue and the generated cue rule repeats (see counts
    // there).
    expect(DEFAULT_CSS.split('#202024').length - 1).toBe(3);
    expect(DEFAULT_CSS.split('#F5F5F0').length - 1).toBe(3);
    expect(DEFAULT_CSS.split('#2E2E33').length - 1).toBe(3);
    expect(DEFAULT_CSS.split('#7FC8B8').length - 1).toBe(3);
    expect(DEFAULT_CSS.split('#A9A9A0').length - 1).toBe(5);
    // The bottom controls are untouched — except the cue: no
    // dark-screen rule reaches the chevron buttons or the pill
    // (they sit on light circles / a light chip, and are already
    // readable). The cue is the exception: it is bare text on
    // the deck background, so it takes the dark muted on dark
    // screens — the rule is pinned in the #74 test above, and
    // the cue is the only .wd-controls descendant it names
    // (issue #208).
    expect(DEFAULT_CSS).not.toContain('.wd-screen.dark .wd-controls');
    expect(DEFAULT_CSS).not.toContain('.wd-screen.dark ~ .wd-controls button');
    expect(DEFAULT_CSS).not.toContain('.wd-screen.dark ~ .wd-controls .wd-progress-text');
    expect(DEFAULT_CSS.split('.wd-screen.dark ~ .wd-controls').length - 1).toBe(1);
  });

  it('dark text on the dark panel clears 4.5:1', () => {
    // The issue quoted 16.19:1 for the ink — that is the ink on
    // the dark BACKGROUND; on the dark panel it is 14.84:1.
    // Still AAA, still far above the 4.5:1 minimum.
    const cases: Array<[string, string, number]> = [
      [COLORS.dark.ink, COLORS.dark.panel, 14.84],
      [COLORS.dark.muted, COLORS.dark.panel, 6.86],
      [COLORS.dark.accent, COLORS.dark.panel, 8.39],
    ];
    for (const [fg, bg, expected] of cases) {
      const ratio = contrastRatio(fg, bg);
      expect(ratio).toBeGreaterThanOrEqual(4.5);
      expect(ratio).toBeCloseTo(expected, 1);
    }
  });

  it("the deck's own .dark rule still owns the screen background", () => {
    // The renderer does not touch deck stylesheets: the sample
    // deck's .dark rule still sets the screen background and
    // text colour the panels sit on.
    const css = themeFile();
    expect(css).toContain('.dark {');
    expect(css).toContain('background: #18181c;');
    expect(css).toContain('color: #f5f5f0;');
  });
});

/**
 * Theme vars live in a stylesheet layer, not inline style
 * (issue #75, spec §11.2). The theme layer defines one private
 * alias per theme var — each reading the public var with the
 * theme value as fallback — and the default stylesheet reads
 * only the aliases, so a deck stylesheet setting a theme var
 * wins without `!important`.
 */
describe('theme vars in a stylesheet layer (issue #75)', () => {
  const THEME_VAR_NAMES = Object.keys(themeVars('light'));

  it('themeVarsCss emits one private alias per theme var, with the theme value as fallback', () => {
    for (const theme of ['light', 'dark'] as const) {
      const css = themeVarsCss(theme);
      for (const [name, value] of Object.entries(themeVars(theme))) {
        expect(css).toContain(`--_${name.slice(2)}: var(${name}, ${value});`);
      }
      // No hand-written copy: a theme value appears once per theme
      // var that carries it — the alias fallback is its only home.
      // (Body and title share one stack, so that value appears
      // twice — once in each alias line, not as a copy.)
      const values = Object.values(themeVars(theme));
      for (const value of new Set(values)) {
        expect(css.split(value).length - 1).toBe(values.filter((v) => v === value).length);
      }
    }
  });

  it('light and dark layers differ only in the colour fallbacks', () => {
    expect(themeVarsCss('light')).toContain('--_wd-color-bg: var(--wd-color-bg, #FAFAF7);');
    expect(themeVarsCss('dark')).toContain('--_wd-color-bg: var(--wd-color-bg, #18181C);');
    expect(themeVarsCss('light')).toContain('--_wd-color-accent: var(--wd-color-accent, #2E7D6B);');
    expect(themeVarsCss('dark')).toContain('--_wd-color-accent: var(--wd-color-accent, #7FC8B8);');
    // Font families are theme-independent for light and dark:
    // the same alias line in both layers. (Terracotta is the
    // exception — monospace, issue #226 — pinned in the test
    // below, not here.)
    for (const name of ['--wd-font-family-body', '--wd-font-family-title', '--wd-font-family-code']) {
      const line = (theme: Theme) =>
        themeVarsCss(theme)
          .split('\n')
          .find((l) => l.includes(`--_${name.slice(2)}:`));
      expect(line('light')).toBe(line('dark'));
    }
  });

  it('the alias is defined on .wd-deck and every element inside it', () => {
    // That is what lets a deck rule on .wd-deck — or on a screen
    // or a panel — re-theme through the alias, and what lets a
    // page set a theme var on an ancestor of the host: the alias
    // re-resolves at each element from that element's own public
    // var. The public var is never seeded on :host.
    expect(themeVarsCss('light')).toContain('.wd-deck, .wd-deck * {');
    expect(themeVarsCss('light')).not.toContain(':host');
  });

  it('the theme layer sets color-scheme on .wd-deck per theme (§11.2, issue #85)', () => {
    // One declaration, driven by the theme: the browser themes
    // the UA surfaces inside the deck (scrollbars, form
    // controls, canvas) to match the theme the deck chose. The
    // value is the theme name itself, not a token — and each
    // layer carries only its own value, exactly once.
    expect(themeVarsCss('light')).toContain('.wd-deck {\n  color-scheme: light;\n}');
    expect(themeVarsCss('dark')).toContain('.wd-deck {\n  color-scheme: dark;\n}');
    expect(themeVarsCss('light')).not.toContain('color-scheme: dark');
    expect(themeVarsCss('dark')).not.toContain('color-scheme: light');
    for (const theme of ['light', 'dark'] as const) {
      expect(themeVarsCss(theme).split('color-scheme:').length - 1).toBe(1);
    }
  });

  it('per-theme fonts and panel border widths ride the theme layer (issue #226)', () => {
    // Themes now carry font stacks and a panel border width,
    // not just colours — and the layer emits them as aliases
    // like every other theme var, so a deck stylesheet can
    // override them the same way. Inter everywhere except
    // terracotta (monospace, body AND title); the code stack
    // is the same monospace stack in every theme; the border
    // width is 2px in rose, 1px everywhere else.
    const inter = "'Inter', system-ui, sans-serif";
    const merriweather = "'Merriweather', Georgia, serif";
    const mono = 'ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace';
    for (const theme of ['light', 'dark', 'ocean', 'rose'] as const) {
      const css = themeVarsCss(theme);
      expect(css).toContain(`--_wd-font-family-body: var(--wd-font-family-body, ${inter});`);
      expect(css).toContain(`--_wd-font-family-title: var(--wd-font-family-title, ${merriweather});`);
      expect(css).toContain(`--_wd-font-family-code: var(--wd-font-family-code, ${mono});`);
      expect(css).toContain(`--_wd-panel-border-width: var(--wd-panel-border-width, ${theme === 'rose' ? '2px' : '1px'});`);
    }
    const terracotta = themeVarsCss('terracotta');
    expect(terracotta).toContain(`--_wd-font-family-body: var(--wd-font-family-body, ${inter});`);
    expect(terracotta).toContain(`--_wd-font-family-title: var(--wd-font-family-title, ${merriweather});`);
    expect(terracotta).toContain(`--_wd-font-family-code: var(--wd-font-family-code, ${mono});`);
    expect(terracotta).toContain('--_wd-panel-border-width: var(--wd-panel-border-width, 1px);');
    // The other 1px hairlines are NOT this token: controls,
    // the progress pill, the nav menu and the overview items
    // keep their hardcoded 1px in every theme.
    expect(DEFAULT_CSS).toContain('border: 1px solid var(--_wd-color-border);');
    expect(DEFAULT_CSS).not.toContain('border: var(--_wd-panel-border-width) solid var(--_wd-color-accent);');
  });

  it('the built-in themes each get their own layer, with color-scheme from the theme scheme (issues #164, #223, #226)', () => {
    // A theme name is not a CSS value: terracotta is a dark
    // scheme (in #226), so its layer declares color-scheme:
    // dark, while ocean (light again in #227, from Samir's
    // photo) and rose are light schemes — the UA surfaces
    // match the scheme, not the name. The fallbacks are the
    // theme's own palette.
    const palettes = {
      ocean: { bg: '#A9DCD8', accent: '#005270', scheme: 'light' },
      rose: { bg: '#FCEEF1', accent: '#9E294B', scheme: 'light' },
      terracotta: { bg: '#4B200C', accent: '#ECB185', scheme: 'dark' },
    } as const;
    for (const [theme, { bg, accent, scheme }] of Object.entries(palettes)) {
      const css = themeVarsCss(theme as Theme);
      expect(css).toContain(`--_wd-color-bg: var(--wd-color-bg, ${bg});`);
      expect(css).toContain(`--_wd-color-accent: var(--wd-color-accent, ${accent});`);
      expect(css).toContain(`.wd-deck {\n  color-scheme: ${scheme};\n}`);
      expect(css).not.toContain(`color-scheme: ${scheme === 'dark' ? 'light' : 'dark'}`);
      expect(css.split('color-scheme:').length - 1).toBe(1);
    }
    // And the alias-per-var property holds for every theme, not
    // just light and dark: one private alias per theme var, with
    // the theme value as its fallback.
    for (const theme of ['ocean', 'rose', 'terracotta'] as const) {
      const css = themeVarsCss(theme);
      for (const [name, value] of Object.entries(themeVars(theme))) {
        expect(css).toContain(`--_${name.slice(2)}: var(${name}, ${value});`);
      }
    }
  });

  it('ocean/rose/terracotta paint the radial gradient over the flat base (issue #394)', () => {
    // The alias fallback carries the gradient for the three
    // photo themes and none for light/dark; deck, overview and
    // help paint background-image from the alias over the flat
    // base colour, so forced-colors/print keep the base.
    for (const theme of ['ocean', 'rose', 'terracotta'] as const) {
      expect(themeVarsCss(theme)).toContain(
        `--_wd-bg-image: var(--wd-bg-image, radial-gradient(circle at center,`,
      );
    }
    expect(themeVarsCss('light')).toContain('--_wd-bg-image: var(--wd-bg-image, none);');
    expect(themeVarsCss('dark')).toContain('--_wd-bg-image: var(--wd-bg-image, none);');
    for (const selector of ['.wd-deck {', '.wd-screen {', '.wd-overview {', '.wd-help {']) {
      const start = DEFAULT_CSS.indexOf(selector);
      const block = DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
      expect(block, selector).toContain('background-color: var(--_wd-color-bg);');
      expect(block, selector).toContain('background-image: var(--_wd-bg-image);');
    }
  });

  it('the default stylesheet reads only the private aliases for theme vars', () => {
    // The one exception: the dark-panel alias redefinition (issue
    // #111) DEFINES the aliases, so it reads the public vars with
    // the dark values as fallbacks — exactly like themeVarsCss
    // does. Everything else reads only the aliases.
    const darkPanels = /\.wd-screen\.dark \.wd-panel,\n\.wd-screen\.dark \.wd-panel \* \{[^}]*\}/.exec(
      DEFAULT_CSS,
    );
    expect(darkPanels).not.toBeNull();
    // Exactly the five colour aliases the panel subtree reads —
    // no font alias, no background, no thumb.
    expect(darkPanels![0].split('var(--wd-color-').length - 1).toBe(5);
    const rest = DEFAULT_CSS.replace(darkPanels![0], '');
    expect(rest).not.toContain('var(--wd-color-');
    expect(rest).not.toContain('var(--wd-font-family-');
    for (const name of THEME_VAR_NAMES) {
      expect(DEFAULT_CSS).toContain(`var(--_${name.slice(2)})`);
    }
    // Layout vars still go through the public names — they are
    // set inline per pass, not themed.
    expect(DEFAULT_CSS).toContain('var(--wd-font-body)');
    expect(DEFAULT_CSS).toContain('var(--wd-reserve-bottom)');
  });
});

describe('idle auto-hide (§6.5, issue #77)', () => {
  it('idle-hidden buttons leave the tab order after the fade', () => {
    // The idle rule hides with visibility, delayed until the
    // 300ms fade completes, so the fade still plays; the base
    // rule flips visibility back with no delay, so the buttons
    // reappear the moment the idle class lifts.
    // The rule targets the chevrons and the pause control, not
    // the `.wd-controls` container (§6.5, issue #201): the
    // pill stays visible while idle, and a child cannot
    // override a parent's `opacity: 0`.
    const idle =
      /\.wd-deck--idle \.wd-controls button\.wd-prev,\s*\.wd-deck--idle \.wd-controls button\.wd-next,\s*\.wd-deck--idle \.wd-controls button\.wd-auto-advance \{[^}]*\}/.exec(
        DEFAULT_CSS,
      );
    expect(idle).not.toBeNull();
    expect(idle![0]).toContain('opacity: 0;');
    expect(idle![0]).toContain('visibility: hidden;');
    expect(idle![0]).toContain('transition: opacity 300ms ease-out, visibility 0s 300ms;');
    expect(DEFAULT_CSS).toContain('transition: opacity 300ms ease-out, visibility 0s;');
  });

  it('the pill stays visible while idle — it is the reveal path', () => {
    // No idle rule may touch the container or the pill (§6.5,
    // issue #201): the pill is the way back to the bar on
    // touch, so it must never be hidden by the idle state.
    expect(DEFAULT_CSS).not.toContain('.wd-deck--idle .wd-controls {');
    expect(DEFAULT_CSS).not.toMatch(/\.wd-deck--idle [^{]*\.wd-progress-text/);
  });

  it('the menu-open and touch overrides keep the buttons visible and focusable', () => {
    // Either override must restore both properties: opacity
    // alone would leave the buttons opaque but unfocusable
    // while the menu is open, or on touch. The touch override
    // is mode-scoped (issue #169): it applies only under
    // `controls: always`, via the deck class — under `auto`
    // there is no exemption to keep: the pill is the reveal
    // path on touch (issue #201), so the idle timer runs on
    // touch too. Both overrides target the same three buttons
    // as the idle rule.
    expect(DEFAULT_CSS).toContain(
      '.wd-deck--nav-open .wd-controls button.wd-prev,\n.wd-deck--nav-open .wd-controls button.wd-next,\n.wd-deck--nav-open .wd-controls button.wd-auto-advance { opacity: 1; visibility: visible; }',
    );
    expect(DEFAULT_CSS).toContain(
      '.wd-deck--controls-always.wd-deck--idle .wd-controls button.wd-prev,\n  .wd-deck--controls-always.wd-deck--idle .wd-controls button.wd-next,\n  .wd-deck--controls-always.wd-deck--idle .wd-controls button.wd-auto-advance { opacity: 1; visibility: visible; }',
    );
    expect(DEFAULT_CSS.split('visibility: visible;').length - 1).toBe(2);
  });

  it('the idle deck hides the mouse cursor, but not over the open menu', () => {
    // The cursor hides with the bar (§6.5, issue #169) — the
    // same idle state, the same clean screen. The nav-open
    // guard keeps it over the menu: the menu is not idle. The
    // overview-open guard (§6.10, issue #171) keeps it over
    // the grid for the same reason: the user is picking a
    // screen, and the cursor must stay visible over the tiles.
    // The help-open guard (§6.12, issue #173) keeps it over
    // the list for the same reason: the user is reading it.
    // The markdown-open guard (§6.13, issue #329) keeps it
    // over the editor: the user is editing.
    expect(DEFAULT_CSS).toContain(
      '.wd-deck--idle:not(.wd-deck--nav-open):not(.wd-deck--overview-open):not(.wd-deck--help-open):not(.wd-deck--markdown-open) { cursor: none; }',
    );
  });
});

/**
 * WCAG relative luminance + contrast, so the ≥3:1 acceptance
 * for the scrollbar thumb is enforced, not just recorded.
 * (No helper exists in the repo — F3 recorded its ratios in
 * docs only. The thumb's margins are comfortable, but a future
 * token change must fail here rather than ship a thumb below
 * 3:1 on some backdrop.)
 */
function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const linear = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('scrollbar thumb contrast (issue #80)', () => {
  it('the thumb has its own token, 4.10:1 on light and 4.12:1 on dark', () => {
    // The token is a Proposal (Samir has not settled the value);
    // the value is the same mid-grey in both themes — the thumb
    // must clear 3:1 against BOTH backgrounds in either theme,
    // and #7A7A7A is the maximin.
    expect(COLORS.light.thumb).toBe('#7A7A7A');
    expect(COLORS.dark.thumb).toBe('#7A7A7A');
    // The rule reads the thumb alias, not the border: the border
    // was 1.21:1 on light / 1.31:1 on dark.
    expect(DEFAULT_CSS).toContain('scrollbar-color: var(--_wd-color-thumb) transparent;');
    expect(DEFAULT_CSS).not.toContain('scrollbar-color: var(--_wd-color-border)');
    // No second, hand-written copy of the value may hide in the
    // CSS: the token is the one source. Five literals: the
    // comment on the rule itself plus the generated theme-class
    // rules for the four themes whose thumb is this grey
    // (issue #316; ocean's thumb differs).
    expect(DEFAULT_CSS.split('#7A7A7A').length - 1).toBe(5);
    // The theme layer carries the thumb var with the token value
    // as fallback, so a deck override wins without !important.
    expect(themeVars('light')['--wd-color-thumb']).toBe('#7A7A7A');
    expect(themeVarsCss('light')).toContain('--_wd-color-thumb: var(--wd-color-thumb, #7A7A7A);');
    expect(themeVarsCss('dark')).toContain('--_wd-color-thumb: var(--wd-color-thumb, #7A7A7A);');
  });

  it('the thumb clears 3:1 on every backdrop it can sit on', () => {
    // Four cases, not two: a light deck shows dark screens
    // (background #18181C) as well as light ones, so the light
    // thumb is measured against both backgrounds — and the dark
    // thumb against both too, for the light screen in a dark
    // deck (still open, same class as F3's).
    const cases: Array<[string, string, number]> = [
      [COLORS.light.thumb, COLORS.light.bg, 4.1],
      [COLORS.light.thumb, COLORS.dark.bg, 4.12],
      [COLORS.dark.thumb, COLORS.dark.bg, 4.12],
      [COLORS.dark.thumb, COLORS.light.bg, 4.1],
    ];
    for (const [thumb, bg, expected] of cases) {
      const ratio = contrastRatio(thumb, bg);
      expect(ratio).toBeGreaterThanOrEqual(3);
      expect(ratio).toBeCloseTo(expected, 1);
    }
  });
});

describe('visually-hidden utility (issue #82)', () => {
  it('the rule hides visually but keeps the text in the accessibility tree', () => {
    // The step-count description (§6.6) lives in this class: the
    // rule is the accessibility guide's utility verbatim.
    const m = /\.wd-visually-hidden:where\(:not\(:focus-within, :active\)\) \{([^}]*)\}/.exec(DEFAULT_CSS);
    expect(m).not.toBeNull();
    const body = m![1];
    expect(body).toContain('position: absolute');
    expect(body).toContain('clip-path: inset(50%)');
    expect(body).toContain('width: 1px');
    expect(body).toContain('height: 1px');
    // Never display: none / visibility: hidden — either would drop
    // the description from the accessibility tree with the text.
    expect(body).not.toContain('display: none');
    expect(body).not.toContain('visibility: hidden');
    // One rule, one selector — no second copy elsewhere.
    expect(DEFAULT_CSS.split('.wd-visually-hidden').length - 1).toBe(1);
  });
});

describe('host hidden attribute (issue #87)', () => {
  it('a hidden host is display: none, despite :host setting display: block', () => {
    // One rule, one selector — no second copy elsewhere.
    expect(DEFAULT_CSS.split(':host([hidden])').length - 1).toBe(1);
    expect(DEFAULT_CSS).toContain(':host([hidden]) {\n  display: none;\n}');
    // The rule exists because :host sets display: block above,
    // which would otherwise override the hidden attribute.
    expect(DEFAULT_CSS).toContain(':host {\n  display: block;');
  });
});

describe('stack pile fills the available space (issue #146)', () => {
  // Rule-block extractor, as the overscroll test below does:
  // the base rule is the unindented selector; the block ends
  // at the next unindented closing brace.
  function rule(selector: string): string {
    const start = DEFAULT_CSS.indexOf(`\n${selector} {`);
    expect(start).toBeGreaterThan(-1);
    const end = DEFAULT_CSS.indexOf('\n}', start);
    return DEFAULT_CSS.slice(start, end);
  }

  it('the pile stretches to fill the screen height above the bottom controls', () => {
    const pile = rule('.wd-panels--stack');
    // A flex column that grows into the screen's free height
    // (css-layout guide: the `flex` shorthand for grow /
    // shrink / basis) — the deck occupies the whole space
    // above the bottom nav bar, not just its front card's
    // content height. It never shrinks below its content
    // (min-height: auto, the flex default), so a tall pile
    // still scrolls instead of clipping.
    expect(pile).toContain('display: flex;');
    expect(pile).toContain('flex-direction: column;');
    expect(pile).toContain('flex: 1 1 auto;');
    expect(pile).toContain('position: relative;');
    // The peek padding is unchanged: the top padding still
    // absorbs the peek.
    expect(pile).toContain('padding-top: calc(var(--wd-stack-visible-behind) * var(--wd-stack-offset));');
    // Width is NOT set here: the pile takes the base
    // .wd-panels width — 100% of the content width, already
    // full (issue #133) — so there is no second width to drift.
    expect(pile).not.toContain('width:');
    expect(pile).not.toContain('max-width');
    // Exactly two `flex: 1 1 auto` declarations in the whole
    // stylesheet: the pile and its front card, nothing else.
    expect(DEFAULT_CSS.split('flex: 1 1 auto;').length - 1).toBe(2);
  });

  it('the front card stretches to fill the pile and centres its content', () => {
    const front = rule('.wd-panel--stack[data-stack-level="0"]');
    expect(front).toContain('position: relative;');
    expect(front).toContain('flex: 1 1 auto;');
    // Every pile card centres its content vertically when the
    // card is taller than its content — like the hero panel
    // (§7.4) — so the text does not sit at the top of a tall
    // card with empty space below it. All levels centre, so a
    // promoted card's content does not jump when it reaches
    // the front.
    const card = rule('.wd-panel--stack');
    expect(card).toContain('display: flex;');
    expect(card).toContain('flex-direction: column;');
    expect(card).toContain('justify-content: center;');
  });

  it('the cards behind stretch to the pile height too', () => {
    const behind = rule('.wd-panel--stack:not([data-stack-level="0"])');
    expect(behind).toContain('position: absolute;');
    expect(behind).toContain('top: calc(var(--wd-stack-visible-behind) * var(--wd-stack-offset));');
    expect(behind).toContain('left: 0;');
    expect(behind).toContain('right: 0;');
    // bottom: 0 is the new declaration: a behind card is the
    // front card's height, so a promotion never changes the
    // pile's height. (Its peek transform still lifts it, so
    // its bottom edge sits behind the front card — invisible.)
    expect(behind).toContain('bottom: 0;');
  });

  it('a non-stack grid does not stretch: .wd-panels stays content-height', () => {
    // The stretch is scoped to the pile. A grid screen keeps
    // `flex: 0 0 auto` — stretching a grid would stretch its
    // rows — and its width is already 100%.
    const panels = rule('.wd-panels');
    expect(panels).toContain('width: 100%;');
    expect(panels).toContain('flex: 0 0 auto;');
    expect(panels).toContain('align-content: start;');
  });
});

describe('screen overscroll behavior (issue #88)', () => {
  it('.wd-screen carries overscroll-behavior-x: none and overscroll-behavior-y: contain', () => {
    // One declaration each — no second copy elsewhere.
    expect(DEFAULT_CSS.split('overscroll-behavior-x: none').length - 1).toBe(1);
    expect(DEFAULT_CSS.split('overscroll-behavior-y: contain').length - 1).toBe(1);
    // The declarations live on the base .wd-screen rule — the
    // vertical scroller with the JS horizontal swipe — not on
    // the deck, the host, or the reduced-motion override (the
    // only other .wd-screen rule, indented inside the media
    // query). The base rule is the unindented one.
    const start = DEFAULT_CSS.indexOf('\n.wd-screen {');
    expect(start).toBeGreaterThan(-1);
    const end = DEFAULT_CSS.indexOf('\n}', start);
    const screenRule = DEFAULT_CSS.slice(start, end);
    expect(screenRule).toContain('overscroll-behavior-x: none;');
    expect(screenRule).toContain('overscroll-behavior-y: contain;');
    // The screen is the scroller: overflow-y auto, horizontal
    // gestures handed to JS — the declarations belong here.
    expect(screenRule).toContain('overflow-y: auto;');
    expect(screenRule).toContain('touch-action: pan-y;');
  });
});

describe('focus ring on panel links and the screen region (issue #270)', () => {
  function ruleBlock(selector: string): string {
    const start = DEFAULT_CSS.indexOf(selector);
    expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
    return DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
  }

  it('a focused panel link shows the 2px accent ring, like a control', () => {
    // Before this a focused link showed the UA-default 1px
    // outline — near-invisible on a dark screen — even
    // though :focus-visible matched. The ring is the same
    // accent the controls use, and the offset is outward
    // (+2px) like the controls: a link sits inside a panel
    // with room around it.
    const link = ruleBlock('.wd-panel a:focus-visible {');
    expect(link).toContain('outline: 2px solid var(--_wd-color-accent);');
    expect(link).toContain('outline-offset: 2px;');
  });

  it('the focused screen region shows the 2px accent ring, inset', () => {
    // The region is the deck's delegating tab stop (§6.1) and
    // focus lands here on every screen change, so a keyboard
    // user must see where focus is. The offset is -2px,
    // inset: the screen fills the deck, so an outward ring
    // would clip at the deck edge — the same reason the menu
    // items and the help overlay use -2px.
    const screen = ruleBlock('.wd-screen:focus-visible {');
    expect(screen).toContain('outline: 2px solid var(--_wd-color-accent);');
    expect(screen).toContain('outline-offset: -2px;');
  });

  it('the ring is theme-aware: it uses the accent token, not a fixed colour', () => {
    // A fixed colour could vanish on some theme's
    // background; the accent token is per-theme, so the ring
    // reads on light and dark screens alike. Both new rules
    // — and only these two besides the controls — carry it.
    expect(DEFAULT_CSS).toContain('.wd-panel a:focus-visible {');
    expect(DEFAULT_CSS).toContain('.wd-screen:focus-visible {');
    const accentRings = DEFAULT_CSS.split(
      'outline: 2px solid var(--_wd-color-accent);',
    ).length - 1;
    // Controls, menu items, overview tiles, help, end note,
    // panel links, screen region, zoomable panel images
    // (issue #360): one ring rule each. The Markdown mode's
    // rings (issue #344) are not counted here: they use the
    // mode's own neutral accent alias, so the count is
    // eight, not ten.
    expect(accentRings).toBe(8);
  });
});

describe('uniform nav-menu items + divider (issue #368)', () => {
  function ruleBlock(selector: string): string {
    const start = DEFAULT_CSS.indexOf(selector);
    expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
    return DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
  }

  it('one shared item style flex-centres buttons and anchors alike', () => {
    // As plain blocks the two kinds disagreed: a button
    // centres its label in the min-height box, an anchor
    // top-aligns it after the padding — the visible gap
    // after All screens shrank. Flex centring plus the
    // margin/appearance resets make both kinds identical.
    const item = ruleBlock('.wd-nav-menu-item {');
    expect(item).toContain('display: flex;');
    expect(item).toContain('align-items: center;');
    expect(item).toContain('margin: 0;');
    expect(item).toContain('appearance: none;');
    expect(item).toContain('min-height: clamp(48px, 3vw + 12px, 56px);');
    // Equal vertical padding, from the one space unit.
    expect(item).toContain('padding: calc(var(--wd-space) * 0.5) var(--wd-space);');
    expect(item).not.toContain('display: block;');
  });

  it('the divider is a 1px theme-border line with quarter-space margins', () => {
    const divider = ruleBlock('.wd-nav-menu-divider {');
    expect(divider).toContain('height: 1px;');
    expect(divider).toContain('margin: calc(var(--wd-space) * 0.25) var(--wd-space);');
    expect(divider).toContain('background: var(--_wd-color-border);');
  });
});

describe('double-tap zoom on the chrome buttons (issue #144)', () => {
  it('the Previous / Next, nav-menu and Start over buttons carry touch-action: manipulation', () => {
    // Double-tapping Previous / Next zoomed the page: the
    // buttons had no touch-action, so the browser's
    // double-tap-to-zoom applied. manipulation disables it
    // while keeping pinch zoom and panning — the viewport meta
    // stays untouched (no user-scalable=no). The overview
    // tiles (§6.10, issue #171) are buttons too: a double-tap
    // on a tile must jump, not zoom.
    for (const selector of [
      '.wd-controls button {',
      '.wd-nav-menu-item {',
      '.wd-end-note button {',
      '.wd-overview-tile {',
    ]) {
      const start = DEFAULT_CSS.indexOf(selector);
      expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
      const block = DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
      expect(block).toContain('touch-action: manipulation;');
    }
    // Exactly eight declarations — one per button rule, the
    // Markdown exit button (§6.13) included, plus panel
    // images, the zoom controls (issue #360), and the table
    // grid editor buttons (issue #417) — and the
    // screen's pan-y is still the only other touch-action
    // besides the lightbox's none.
    expect(DEFAULT_CSS.split('touch-action: manipulation;').length - 1).toBe(8);
    expect(DEFAULT_CSS.split('touch-action: pan-y;').length - 1).toBe(1);
  });
});

describe('chevron centring (issue #145)', () => {
  function ruleBlock(selector: string): string {
    const start = DEFAULT_CSS.indexOf(selector);
    expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
    return DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
  }

  it('the Previous / Next buttons flex-centre the chevron, sized off the button — not the fitted body', () => {
    const button = ruleBlock('.wd-controls button {');
    // Centred by layout, not by the font's metrics.
    expect(button).toContain('display: flex;');
    expect(button).toContain('align-items: center;');
    expect(button).toContain('justify-content: center;');
    // The 44px minimum touch target is the button size.
    expect(button).toContain('width: var(--wd-control-size);');
    expect(button).toContain('height: var(--wd-control-size);');
    // The chevron is no longer a text glyph: no font-size tied
    // to the fitted body in the button rule at all.
    expect(button).not.toContain('font-size: 1.25em;');
    expect(button).not.toContain('--wd-font-body');
    // The SVG sizes off the button: 0.4x the control size —
    // 17.6px in a 44px button, constant across screens (the
    // old 1.25em glyph was 100px on the hero screen).
    const svgStart = DEFAULT_CSS.indexOf('.wd-prev svg,');
    expect(svgStart).toBeGreaterThanOrEqual(0);
    const svg = DEFAULT_CSS.slice(svgStart, DEFAULT_CSS.indexOf('}', svgStart));
    expect(svg).toContain('width: calc(var(--wd-control-size) * 0.4);');
    expect(svg).toContain('height: calc(var(--wd-control-size) * 0.4);');
    expect(svg).toContain('flex: none;');
  });

  it('the progress pill keeps its own sizing rule', () => {
    // The pill is NOT a chevron: it fits its text at the small
    // size, with its own line-height — the base button rule no
    // longer sets either.
    const pill = ruleBlock('.wd-controls button.wd-progress-text {');
    expect(pill).toContain('width: auto;');
    expect(pill).toContain('height: auto;');
    expect(pill).toContain('font-size: var(--wd-font-small);');
    expect(pill).toContain('line-height: 1;');
    // Count-to-caret gap (issue #332); centring itself comes
    // from the base button flex rule.
    expect(pill).toContain('gap: calc(var(--wd-space) * 0.25);');
    const caret = ruleBlock('.wd-progress-caret {');
    expect(caret).toContain('width: 1em;');
    expect(caret).toContain('height: 1em;');
    expect(caret).toContain('flex: none;');
    expect(DEFAULT_CSS).toContain('.wd-progress-caret[hidden] { display: none; }');
    // And the base rule carries no text sizing for it to inherit.
    const button = ruleBlock('.wd-controls button {');
    expect(button).not.toContain('font-size:');
    expect(button).not.toContain('line-height:');
  });
});

describe('video player (issue #163)', () => {
  function ruleBlock(selector: string): string {
    const start = DEFAULT_CSS.indexOf(selector);
    expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
    return DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
  }

  it('the player is 16:9 at full panel width, capped at the image max-height', () => {
    // The aspect ratio the CSS renders and the ratio the fit
    // reserves are the same number: parse the CSS literal and
    // assert it agrees with VIDEO_ASPECT_RATIO, so a change to
    // either side without the other fails here instead of
    // shipping a player the fit did not reserve.
    expect(VIDEO_ASPECT_RATIO).toBeCloseTo(16 / 9, 10);
    const box = ruleBlock('.wd-panel--video .wd-video {');
    const m = /aspect-ratio: ([0-9.]+) \/ ([0-9.]+);/.exec(box);
    expect(m).not.toBeNull();
    expect(Number(m![1]) / Number(m![2])).toBeCloseTo(VIDEO_ASPECT_RATIO, 10);
    expect(box).toContain('width: 100%;');
    expect(box).toContain('max-height: var(--wd-image-max-height);');
    // The black background is the letterbox colour when the cap
    // binds and the box is wider than 16:9; the box is rounded
    // like an image and clips the player to that rounding.
    expect(box).toContain('background: #000;');
    expect(box).toContain('border-radius: calc(var(--wd-radius-panel) / 2);');
    expect(box).toContain('overflow: hidden;');
  });

  it('the iframe and the video fill the box with no border, and the video letterboxes', () => {
    const inner = ruleBlock('.wd-panel--video .wd-video iframe,');
    expect(inner).toContain('display: block;');
    expect(inner).toContain('width: 100%;');
    expect(inner).toContain('height: 100%;');
    expect(inner).toContain('border: 0;');
    // The standalone video rule (not the combined iframe/video
    // rule above it): the video letterboxes inside the box.
    expect(DEFAULT_CSS).toContain('.wd-panel--video .wd-video video {\n  object-fit: contain;\n}');
  });
});

describe('auto-advance pause control (§6.8, issue #167)', () => {
  function ruleBlock(selector: string): string {
    const start = DEFAULT_CSS.indexOf(selector);
    expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
    return DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
  }

  it('the pause button parks left of Next without disturbing the three-slot row', () => {
    // Absolutely positioned, so the space-between row (Prev /
    // progress / Next) keeps its layout and the pill stays
    // centred — the button is out of flow, not a fourth child.
    const button = ruleBlock('.wd-controls button.wd-auto-advance {');
    expect(button).toContain('position: absolute;');
    expect(button).toContain('right: calc(var(--wd-space-screen-x) + var(--wd-control-size) + var(--wd-space));');
    expect(button).toContain('top: 50%;');
    expect(button).toContain('transform: translateY(-50%);');
    // Its icon sizes off the button like the chevrons: 0.4x
    // the control size, constant across screens.
    const svg = ruleBlock('.wd-auto-advance svg {');
    expect(svg).toContain('width: calc(var(--wd-control-size) * 0.4);');
    expect(svg).toContain('height: calc(var(--wd-control-size) * 0.4);');
    expect(svg).toContain('flex: none;');
  });

  it('the hidden attribute really hides it (author display:flex beats the UA rule)', () => {
    // The base .wd-controls button rule sets display:flex,
    // which outranks the UA [hidden] display:none — without
    // this explicit rule the pause button would show on every
    // deck, auto-advance or not.
    const hidden = ruleBlock('.wd-controls button[hidden] {');
    expect(hidden).toContain('display: none;');
  });
});

describe('slide-in travel (issue #168)', () => {
  /** Extract the travel (in em) out of a keyframe's from-rule, so a
      change to the shipped CSS fails here instead of shipping a
      slide stronger or weaker than the spec (§8) claims. */
  function travelEm(keyframe: string): number {
    const m = new RegExp(
      `@keyframes ${keyframe} \\{\\s*from \\{ opacity: 0; transform: translateX\\((-?[0-9.]+)em\\); \\}`,
    ).exec(DEFAULT_CSS);
    expect(m, `${keyframe} exists`).not.toBeNull();
    return Number(m![1]);
  }

  it('panel slide-in travels 2em, screens 1.5em (doubled from 1em / 0.75em)', () => {
    expect(travelEm('wd-slide-in-forward')).toBe(2);
    expect(travelEm('wd-slide-in-backward')).toBe(-2);
    expect(travelEm('wd-screen-in-forward')).toBe(1.5);
    expect(travelEm('wd-screen-in-backward')).toBe(-1.5);
  });

  it('durations and easing are unchanged', () => {
    expect(DEFAULT_CSS).toContain(
      '.wd-panel.wd-enter--slide-in-forward { animation: wd-slide-in-forward var(--wd-anim-duration, 300ms) ease-out; }',
    );
    expect(DEFAULT_CSS).toContain(
      '.wd-panel.wd-enter--slide-in-backward { animation: wd-slide-in-backward var(--wd-anim-duration, 300ms) ease-out; }',
    );
    expect(DEFAULT_CSS).toContain(
      '.wd-screen.wd-screen-enter--forward { animation: wd-screen-in-forward 200ms ease-out; }',
    );
    expect(DEFAULT_CSS).toContain(
      '.wd-screen.wd-screen-enter--backward { animation: wd-screen-in-backward 200ms ease-out; }',
    );
  });

  it('fade-in and zoom-in are unchanged', () => {
    expect(DEFAULT_CSS).toContain('@keyframes wd-fade-in {');
    expect(DEFAULT_CSS).toContain('from { opacity: 0; transform: translateY(0.5em); }');
    expect(DEFAULT_CSS).toContain('@keyframes wd-zoom-in {');
    expect(DEFAULT_CSS).toContain('from { opacity: 0; transform: scale(0.92); }');
  });

  it('reduced motion has no enter animation: animations opt in under no-preference', () => {
    // The enter animations only exist inside the no-preference
    // block — under reduced motion there is no animation property
    // at all, so nothing needs cancelling (issue #253).
    const start = DEFAULT_CSS.indexOf('@media (prefers-reduced-motion: no-preference)');
    expect(start).toBeGreaterThanOrEqual(0);
    const optIn = DEFAULT_CSS.slice(start);
    expect(optIn).toContain('.wd-panel.wd-enter--fade-in { animation: wd-fade-in');
    expect(optIn).toContain('.wd-panel.wd-enter--slide-in-forward { animation: wd-slide-in-forward');
    expect(optIn).toContain('.wd-screen.wd-screen-enter--forward { animation: wd-screen-in-forward');
    // And no reduce override remains anywhere in the stylesheet.
    expect(DEFAULT_CSS).not.toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('progress bar has no transition by default; the transition opts in under no-preference', () => {
    // The bar jumps to its new width under reduced motion (issue #253).
    const bar = /\.wd-progress-bar \{[^}]*\}/.exec(DEFAULT_CSS);
    expect(bar, '.wd-progress-bar exists').not.toBeNull();
    // No transition declaration on the base rule (the comment inside
    // it mentions the transition; only a declaration counts).
    expect(bar![0]).not.toContain('transition:');
    const start = DEFAULT_CSS.indexOf('@media (prefers-reduced-motion: no-preference)');
    const optIn = DEFAULT_CSS.slice(start);
    expect(optIn).toContain('.wd-progress-bar { transition: width 200ms ease-out; }');
  });

  it('measuring switches enter animations off, so the pass reads the rest state (issue #203)', () => {
    // The measurement pass reads scrollWidth/scrollHeight; a panel
    // at its enter animation's from transform (slide-in 2em,
    // fade-in 0.5em) extends the screen's scrollable overflow,
    // so the pass would shrink the type for a transform, not for
    // content. While wd-screen--measuring is on, the animations
    // are off — the pass measures at rest. Mirrors the
    // opt-in rule above, but unconditional: it applies
    // on every measurement, not only under reduced motion.
    const start = DEFAULT_CSS.indexOf('.wd-screen--measuring .wd-panel[class*="wd-enter"]');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(DEFAULT_CSS).toContain('.wd-screen--measuring[class*="wd-screen-enter"]');
    const block = DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
    expect(block).toContain('animation: none;');
  });

  it('computed px travel at the standard sizes (real fit on the demo deck)', () => {
    // The travel in px is the keyframe em value times the fitted
    // body size — so pin it against the real fit, not arithmetic:
    // the hero at 390px fits at 42.6px (panel type 49.0px), the
    // densest screen sits at the 14px floor, and the hero at
    // 1440px fits at the 80px ceiling (panel type 92px).
    const deck = parseDeck(deckFile());
    const screens = deck.sections.flatMap((s) => s.screens);
    const fit = (index: number, width: number, height: number): number => {
      const screen = screens[index]!;
      return computeLayout({
        containerWidth: width,
        containerHeight: height,
        panelCount: screen.panels.length,
        contentLengths: screen.panels.map((p) => p.text.length),
        isStack: screen.reveal.effect === 'stack',
        maxColumns: screen.maxColumns,
        reservedBottomPx: bottomReservePx(controlsHeightFallbackPx(width), width),
        zoom: 0,
        rootFontSizePx: 16,
        videoPanels: screen.panels.map((p) => p.kind === 'video'),
        isHero: screen.panels.length === 1,
        longestWordLength: longestWordLength(screen.panels.map((p) => p.text)),
        longestHeadingWordLength: longestHeadingWordLength(screen.panels),
      }).fontBodyPx;
    };
    const panelEm = travelEm('wd-slide-in-forward');
    const screenEm = travelEm('wd-screen-in-forward');
    // Hero, 390x844: body 42.6, panel type 49.0.
    const hero390 = fit(0, 390, 844);
    expect(hero390).toBeCloseTo(42.6, 1);
    expect(panelEm * hero390 * HERO_FONT_FACTOR).toBeCloseTo(98, 1);
    expect(screenEm * hero390).toBeCloseTo(63.9, 1);
    // Densest screen, 390x844: body at the 14px floor.
    const dense390 = fit(6, 390, 844);
    expect(dense390).toBe(14);
    expect(panelEm * dense390).toBe(28);
    expect(screenEm * dense390).toBe(21);
    // Hero, 1440x900: body 77.9px — 2.1px below the 80px
    // ceiling (the wider panel padding from #138 makes the
    // two-line hero height-bound at 1440px, and the scaling
    // audit's wider title gap and screen padding, #213, drop
    // it a further 1.6px), panel type 89.6.
    const hero1440 = fit(0, 1440, 900);
    expect(hero1440).toBe(77.9);
    expect(panelEm * hero1440 * HERO_FONT_FACTOR).toBeCloseTo(179.17, 2);
    expect(screenEm * hero1440).toBeCloseTo(116.85, 2);
  });
});

describe('blank screen overlay (§6.9, issue #170)', () => {
  function ruleBlock(selector: string): string {
    const start = DEFAULT_CSS.indexOf(selector);
    expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
    return DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
  }

  it('the overlay is a plain full-screen layer above the menu and the controls', () => {
    // z-index 5 sits above the nav menu (4) and the controls
    // (3); inset: 0 is the whole deck box, and there is no
    // animation — blanking is instant.
    const blank = ruleBlock('.wd-blank {');
    expect(blank).toContain('position: absolute;');
    expect(blank).toContain('inset: 0;');
    expect(blank).toContain('z-index: 5;');
    expect(blank).toContain('background: #000;');
    expect(blank).not.toContain('animation');
    expect(blank).not.toContain('transition');
    const white = ruleBlock('.wd-blank--white {');
    expect(white).toContain('background: #fff;');
    // The hidden attribute really hides it: no display rule
    // on .wd-blank outranks the UA [hidden] rule, but the
    // explicit rule pins it anyway.
    expect(DEFAULT_CSS).toContain('.wd-blank[hidden] { display: none; }');
  });
});

describe('overview grid (§6.10, issue #171)', () => {
  function ruleBlock(selector: string): string {
    const start = DEFAULT_CSS.indexOf(selector);
    expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
    return DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
  }

  it('the grid is a full-deck overlay above the blank, the menu and the controls', () => {
    // z-index 6 sits above the blank (5), the menu (4) and the
    // controls (3); inset: 0 is the whole deck box. The grid
    // scrolls within itself and contains overscroll, so many
    // screens never push it past the deck.
    const grid = ruleBlock('.wd-overview {');
    expect(grid).toContain('position: absolute;');
    expect(grid).toContain('inset: 0;');
    expect(grid).toContain('z-index: 6;');
    expect(grid).toContain('overflow-y: auto;');
    expect(grid).toContain('overscroll-behavior: contain;');
    expect(DEFAULT_CSS).toContain('.wd-overview[hidden] { display: none; }');
    const tiles = ruleBlock('.wd-overview-grid {');
    expect(tiles).toContain('display: grid;');
    expect(tiles).toContain('grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));');
    // Tiles are finger targets: panel background, border and
    // radius, at least 6rem tall, menu-size type.
    const tile = ruleBlock('.wd-overview-tile {');
    expect(tile).toContain('min-height: 6rem;');
    expect(tile).toContain('background: var(--_wd-color-panel);');
    expect(tile).toContain('border-radius: var(--wd-radius-panel);');
    expect(tile).toContain('touch-action: manipulation;');
    // The current tile is a background highlight only, like
    // the menu's current item — no left border.
    const current = ruleBlock('.wd-overview-tile--current {');
    expect(current).toContain('color-mix(in srgb, var(--_wd-color-accent) 20%, var(--_wd-color-panel))');
    expect(current).not.toContain('border-left');
    // The idle cursor stays visible over the grid (§6.10) —
    // and over the help (§6.12) and Markdown editor (§6.13),
    // for the same reason.
    expect(DEFAULT_CSS).toContain('.wd-deck--idle:not(.wd-deck--nav-open):not(.wd-deck--overview-open):not(.wd-deck--help-open):not(.wd-deck--markdown-open) { cursor: none; }');
    // An empty deck hides the grid with the rest of the chrome.
    expect(DEFAULT_CSS).toContain('.wd-deck--empty .wd-overview,');
  });
});

describe('shortcut help (§6.12, issue #173)', () => {
  function ruleBlock(selector: string): string {
    const start = DEFAULT_CSS.indexOf(selector);
    expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
    return DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
  }

  it('the help is a full-deck overlay above the overview, the blank, the menu and the controls', () => {
    // z-index 7 sits above the overview (6), the blank (5),
    // the menu (4) and the controls (3); inset: 0 is the
    // whole deck box. The two never coexist (opening one
    // closes the other), so the order is a belt under the
    // precedence rule, not a visible stack. The list scrolls
    // within itself and contains overscroll, like the grid.
    const help = ruleBlock('.wd-help {');
    expect(help).toContain('position: absolute;');
    expect(help).toContain('inset: 0;');
    expect(help).toContain('z-index: 7;');
    expect(help).toContain('overflow-y: auto;');
    expect(help).toContain('overscroll-behavior: contain;');
    expect(help).toContain('background-color: var(--_wd-color-bg);');
    expect(help).toContain('background-image: var(--_wd-bg-image);');
    expect(DEFAULT_CSS).toContain('.wd-help[hidden] { display: none; }');
    // The title reads one step larger than the rows, centred;
    // the list is a centred column, 32em at most.
    const title = ruleBlock('.wd-help-title {');
    expect(title).toContain('font-family: var(--_wd-font-family-title);');
    expect(title).toContain('text-align: center;');
    const list = ruleBlock('.wd-help-list {');
    expect(list).toContain('max-width: 32em;');
    expect(list).toContain('margin: 0 auto;');
    // Rows are a key column sized to the widest label and an
    // action column; the key reads as a keycap at menu size.
    const row = ruleBlock('.wd-help-row {');
    expect(row).toContain('display: grid;');
    expect(row).toContain('grid-template-columns: max-content 1fr;');
    const kbd = ruleBlock('.wd-help-key kbd {');
    expect(kbd).toContain('background: var(--_wd-color-panel);');
    expect(kbd).toContain('border: 1px solid var(--_wd-color-border);');
    expect(kbd).toContain('white-space: nowrap;');
    // The action has no definition-list indent.
    const action = ruleBlock('.wd-help-action {');
    expect(action).toContain('margin: 0;');
    // The container is the focus target, so it carries the
    // accent focus ring, like a tile.
    const focus = ruleBlock('.wd-help:focus-visible {');
    expect(focus).toContain('outline: 2px solid var(--_wd-color-accent);');
    // An empty deck hides the help with the rest of the chrome.
    expect(DEFAULT_CSS).toContain('.wd-deck--empty .wd-help,');
  });
});

describe('jump by number (§6.11, issue #172)', () => {
  function ruleBlock(selector: string): string {
    const start = DEFAULT_CSS.indexOf(selector);
    expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
    return DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
  }

  it('the indicator is a pill above the controls band, outside the controls', () => {
    // Bottom-centred at the reserve, like the end note: its
    // bottom edge sits half a space above the top of the
    // controls bar, so it clears the band at every width.
    // z-index 4 sits above the controls (3), below the blank
    // (5), the overview (6) and the help (7). pointer-events: none, so a tap
    // on it still navigates. The accent border marks it as
    // live input, not a readout — the pill's text is muted.
    const jump = ruleBlock('.wd-jump {');
    expect(jump).toContain('position: absolute;');
    expect(jump).toContain('left: 50%;');
    expect(jump).toContain('bottom: var(--wd-reserve-bottom);');
    expect(jump).toContain('transform: translateX(-50%);');
    expect(jump).toContain('z-index: 4;');
    expect(jump).toContain('pointer-events: none;');
    expect(jump).toContain('background: var(--_wd-color-panel);');
    expect(jump).toContain('border: 1px solid var(--_wd-color-accent);');
    expect(jump).toContain('border-radius: 999px;');
    expect(jump).toContain('color: var(--_wd-color-ink);');
    // The hidden attribute really hides it: the display rule
    // on .wd-jump would otherwise outrank the UA [hidden] rule.
    expect(DEFAULT_CSS).toContain('.wd-jump[hidden] { display: none; }');
    // An empty deck hides it with the rest of the chrome.
    expect(DEFAULT_CSS).toContain('.wd-deck--empty .wd-jump,');
  });
});

describe('built-in per-screen theme classes (issue #316)', () => {
  it('generates one rule per theme carrying exactly themeVars() values — no hand-copied palette', () => {
    const css = screenThemeCss();
    for (const theme of THEMES) {
      const selector = `.wd-screen.${themeClassName(theme)} {`;
      const start = css.indexOf(selector);
      expect(start, `${theme} rule exists`).toBeGreaterThanOrEqual(0);
      const block = css.slice(start, css.indexOf('}', start));
      for (const [name, value] of Object.entries(themeVars(theme))) {
        expect(block, `${theme} ${name}`).toContain(`${name}: ${value};`);
      }
      // Direct paint: the deck background lives on .wd-deck, so
      // the screen needs its own background/color/font/scheme.
      expect(block).toContain('background-color: var(--_wd-color-bg);');
      expect(block).toContain('background-image: var(--_wd-bg-image);');
      expect(block).toContain('color: var(--_wd-color-ink);');
      expect(block).toContain('font-family: var(--_wd-font-family-body);');
      expect(block).toContain(`color-scheme: ${THEME_SCHEMES[theme]};`);
      // Label and scroll cue follow the pinned muted.
      expect(css).toContain(
        `.wd-screen.${themeClassName(theme)} .wd-section-label { color: var(--_wd-color-muted); }`,
      );
      expect(css).toContain(
        `.wd-screen.${themeClassName(theme)} ~ .wd-controls .wd-scroll-cue { color: ${COLORS[theme].muted}; }`,
      );
    }
  });

  it('emits rules in THEMES order so the latest theme class wins, and ships inside DEFAULT_CSS once', () => {
    const css = screenThemeCss();
    const positions = THEMES.map((theme) => css.indexOf(`.wd-screen.${themeClassName(theme)} {`));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(DEFAULT_CSS.split(css).length - 1).toBe(1);
  });

  it('legacy .dark rules remain alongside the theme classes', () => {
    expect(DEFAULT_CSS).toContain('.wd-screen.dark .wd-panel,');
    expect(DEFAULT_CSS).toContain(`--_wd-color-panel: var(--wd-color-panel, ${COLORS.dark.panel});`);
    expect(DEFAULT_CSS).toContain('.wd-screen.dark ~ .wd-controls .wd-scroll-cue');
  });
});

describe('Markdown mode (§6.13, issues #329, #344)', () => {
  it('is a full-deck surface above the help, with a body-font editor and hidden presentation chrome', () => {
    const start = DEFAULT_CSS.indexOf('.wd-markdown {');
    expect(start).toBeGreaterThanOrEqual(0);
    const surface = DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
    expect(surface).toContain('position: absolute;');
    expect(surface).toContain('inset: 0;');
    expect(surface).toContain('z-index: 8;');
    expect(DEFAULT_CSS).toContain('.wd-markdown[hidden] { display: none; }');
    const editorStart = DEFAULT_CSS.indexOf('.wd-markdown-editor {');
    const editor = DEFAULT_CSS.slice(editorStart, DEFAULT_CSS.indexOf('}', editorStart));
    expect(editor).toContain('font-family: var(--_wd-font-family-body);');
    expect(editor).toContain('overscroll-behavior: contain;');
    expect(DEFAULT_CSS).toContain('.wd-markdown-editor { resize: none; }');
    // Chrome hides by visibility, so Tab never lands behind the editor.
    expect(DEFAULT_CSS).toContain('.wd-deck--markdown-open .wd-controls,');
    expect(DEFAULT_CSS).toContain('visibility: hidden;');
    // An edited-to-empty deck must not hide the editor with the chrome.
    expect(DEFAULT_CSS).not.toContain('.wd-deck--empty .wd-markdown');
  });

  it('is decoupled from the deck theme: neutral light/dark palettes, fluid padding, 900px column', () => {
    // The light rule interpolates the light tokens, the dark
    // rule the dark tokens — the values can never drift from
    // the settled AAA pairs, and no Ocean/Rose/Terracotta
    // value appears anywhere in the mode's rules.
    const lightStart = DEFAULT_CSS.indexOf('.wd-markdown {');
    const light = DEFAULT_CSS.slice(lightStart, DEFAULT_CSS.indexOf('}', lightStart));
    expect(light).toContain(`--_wd-md-bg: ${COLORS.light.bg};`);
    expect(light).toContain(`--_wd-md-ink: ${COLORS.light.ink};`);
    expect(light).toContain('padding: clamp(16px, 3vw, 24px);');
    const darkStart = DEFAULT_CSS.indexOf('.wd-markdown--dark {');
    expect(darkStart).toBeGreaterThanOrEqual(0);
    const dark = DEFAULT_CSS.slice(darkStart, DEFAULT_CSS.indexOf('}', darkStart));
    expect(dark).toContain(`--_wd-md-bg: ${COLORS.dark.bg};`);
    expect(dark).toContain(`--_wd-md-ink: ${COLORS.dark.ink};`);
    expect(dark).toContain('color-scheme: dark;');
    const innerStart = DEFAULT_CSS.indexOf('.wd-markdown-inner {');
    const inner = DEFAULT_CSS.slice(innerStart, DEFAULT_CSS.indexOf('}', innerStart));
    expect(inner).toContain('max-width: 900px;');
    // The view shares the editor's frame and scrolls itself.
    // View is a rendered preview (§6.13, issue #349): the
    // static render's wrappers flatten away (display:
    // contents), headings take the title font, code the
    // monospace stack, links the mode's neutral accent —
    // and the old line-projection rules are gone.
    expect(DEFAULT_CSS).toContain('.wd-markdown-view { overflow-y: auto; }');
    expect(DEFAULT_CSS).toContain('.wd-markdown-view .wd-static-layout-region,');
    expect(DEFAULT_CSS).toContain('.wd-markdown-view .wd-static-layout-column,');
    expect(DEFAULT_CSS).toContain('.wd-markdown-view .wd-static-panel { display: contents; }');
    expect(DEFAULT_CSS).toContain('.wd-markdown-view .wd-static-screen-title,');
    expect(DEFAULT_CSS).toContain('font-family: var(--_wd-font-family-title);');
    expect(DEFAULT_CSS).toContain('.wd-markdown-view code {');
    expect(DEFAULT_CSS).toContain('font-family: var(--_wd-font-family-code);');
    expect(DEFAULT_CSS).toContain('.wd-markdown-view a { color: var(--_wd-md-accent); }');
    expect(DEFAULT_CSS).not.toContain('.wd-markdown-line');
    expect(DEFAULT_CSS).not.toContain('.wd-markdown-fold');
    // The mode's focus rings use its own neutral accent, not
    // the deck accent — two grouped rules, view and editor
    // plus the four bar buttons.
    expect(DEFAULT_CSS).toContain('outline: 2px solid var(--_wd-md-accent);');
  });

  it('the bar is compact below 480px: short Code label, no overflow, 40px tap targets (issue #347)', () => {
    const barStart = DEFAULT_CSS.indexOf('.wd-markdown-bar {');
    const bar = DEFAULT_CSS.slice(barStart, DEFAULT_CSS.indexOf('}', barStart));
    expect(bar).toContain('flex-wrap: wrap;');
    const mqStart = DEFAULT_CSS.indexOf('@media (max-width: 480px)');
    expect(mqStart).toBeGreaterThanOrEqual(0);
    const mq = DEFAULT_CSS.slice(mqStart, mqStart + 600);
    expect(mq).toContain('.wd-markdown-bar { gap: 6px; }');
    expect(mq).toContain('font-size: 0.8125rem;');
    expect(mq).toContain('min-height: 2.5rem;');
    expect(mq).toContain('padding: 10px 8px;');
    expect(mq).toContain('border-radius: 20px;');
  });
});

describe('table styles (issue #338)', () => {
  function ruleBlock(selector: string): string {
    const start = DEFAULT_CSS.indexOf(selector);
    expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
    return DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
  }

  it('the wrapper scrolls horizontally on narrow screens and never vertically', () => {
    const box = ruleBlock('.wd-table {');
    expect(box).toContain('overflow-x: auto;');
    expect(box).toContain('overflow-y: hidden;');
    // Both pan directions: the screen's pan-y touch-action leaves
    // no native horizontal pan, so the element drags the table
    // by hand (element.ts) — the wrapper must still accept the
    // vertical pan the screen scrolls with.
    expect(box).toContain('touch-action: pan-x pan-y;');
    expect(box).toContain('overscroll-behavior-x: contain;');
    expect(box).toContain('-webkit-overflow-scrolling: touch;');
    expect(box).toContain('scrollbar-width: thin;');
    expect(box).toContain('scrollbar-color: var(--_wd-color-thumb) transparent;');
  });

  it('the table is the panel width so columns share it and cells wrap (issue #355)', () => {
    const box = ruleBlock('.wd-table table {');
    expect(box).toContain('border-collapse: collapse;');
    // width 100%: columns share the panel width and cell text
    // wraps, so a table that can fit never clips a column.
    // The old max-content natural width outgrew the hero-capped
    // panel on desktop and cut the last column off. Horizontal
    // scroll remains only when the table's minimum content
    // cannot fit — the wrapper's overflow-x: auto above.
    expect(box).toContain('width: 100%;');
    expect(box).not.toContain('max-content');
    // Body font size: the table reads at the screen's fitted
    // size, never shrunk to fit.
    expect(box).toContain('font-size: 1em;');
  });

  it('a hero panel holding a table spans the content width, uncapped (issue #355)', () => {
    const box = ruleBlock('.wd-screen--hero .wd-panel:has(.wd-table) {');
    // No 720px hero cap and no fit-content sizing from the auto
    // margins: the panel is the whole content width, so the
    // table gets every pixel the screen has.
    expect(box).toContain('max-width: none;');
    expect(box).toContain('width: 100%;');
  });

  it('the caption is the screen title, muted and left-aligned', () => {
    const box = ruleBlock('.wd-table caption {');
    expect(box).toContain('text-align: left;');
    expect(box).toContain('font-size: 0.875em;');
    expect(box).toContain('color: var(--_wd-color-muted);');
  });

  it('cells wrap, never nowrap, and read their colours from the theme', () => {
    const box = ruleBlock('.wd-table th,');
    expect(box).toContain('border: 1px solid var(--_wd-color-border);');
    expect(box).toContain('padding: 0.35em 0.6em;');
    expect(box).toContain('overflow-wrap: break-word;');
    // No nowrap in the table rules: a long cell wraps instead of
    // forcing the whole table wider than the panel.
    expect(box).not.toContain('white-space: nowrap');
    expect(ruleBlock('.wd-table table {')).not.toContain('white-space: nowrap');
    const head = ruleBlock('.wd-table thead th {');
    expect(head).toContain('font-weight: 700;');
    expect(head).toContain('border-bottom-width: 2px;');
  });
});

describe('direct image styles (issue #361)', () => {
  function ruleBlock(selector: string): string {
    const start = DEFAULT_CSS.indexOf(selector);
    expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
    return DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
  }

  it('the direct panel has no card chrome and spans the grid', () => {
    const box = ruleBlock('.wd-panel--direct {');
    expect(box).toContain('background: none;');
    expect(box).toContain('border: none;');
    expect(box).toContain('border-radius: 0;');
    expect(box).toContain('padding: 0;');
    expect(box).toContain('box-shadow: none;');
    expect(box).toContain('grid-column: 1 / -1;');
  });

  it('the direct image is uncropped at full width with the taller cap', () => {
    const box = ruleBlock('.wd-panel--direct img {');
    expect(box).toContain('width: 100%;');
    expect(box).toContain('max-height: min(75vh, 1000px);');
    expect(box).toContain('object-fit: contain;');
    expect(box).toContain('border-radius: 0;');
    // Bullet images keep the card cover treatment.
    expect(ruleBlock('.wd-panel img {')).toContain('object-fit: cover;');
  });

  it('the caption is muted, smaller, centred', () => {
    const box = ruleBlock('.wd-direct-image figcaption {');
    expect(box).toContain('font-size: 0.875em;');
    expect(box).toContain('color: var(--_wd-color-muted);');
    expect(box).toContain('text-align: center;');
  });

  it('a hero direct image is uncapped with no hero min-height', () => {
    const box = ruleBlock('.wd-screen--hero .wd-panel--direct {');
    expect(box).toContain('max-width: none;');
    expect(box).toContain('width: 100%;');
    expect(box).toContain('min-height: 0;');
  });
});

describe('image zoom styles (issue #360)', () => {
  function ruleBlock(selector: string): string {
    const start = DEFAULT_CSS.indexOf(selector);
    expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
    return DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
  }

  it('the lightbox covers the deck above markdown mode and owns touch', () => {
    const box = ruleBlock('.wd-zoom {');
    expect(box).toContain('position: absolute;');
    expect(box).toContain('inset: 0;');
    expect(box).toContain('z-index: 9;');
    expect(box).toContain('touch-action: none;');
    expect(box).toContain('overflow: hidden;');
  });

  it('cursors: zoom-in on panel images, grab/grabbing in the lightbox', () => {
    expect(ruleBlock('.wd-panel img {')).toContain('cursor: zoom-in;');
    expect(ruleBlock('.wd-panel img {')).toContain('touch-action: manipulation;');
    expect(ruleBlock('.wd-zoom--zoomed {')).toContain('cursor: grab;');
    expect(ruleBlock('.wd-zoom--grabbing {')).toContain('cursor: grabbing;');
  });

  it('controls are 44px targets in the top right', () => {
    const btn = ruleBlock('.wd-zoom-btn {');
    expect(btn).toContain('width: 44px;');
    expect(btn).toContain('height: 44px;');
    const cluster = ruleBlock('.wd-zoom-controls {');
    expect(cluster).toContain('position: absolute;');
    expect(cluster).toContain('right: var(--wd-space-screen-x);');
  });

  it('the zoom transform animates only under no-preference', () => {
    expect(DEFAULT_CSS).toContain(
      '@media (prefers-reduced-motion: no-preference) {\n  .wd-zoom-img--animate { transition: transform 250ms ease-out; }',
    );
    expect(ruleBlock('.wd-zoom-img {')).toContain('transform-origin: 0 0;');
    expect(ruleBlock('.wd-zoom-img {')).toContain('touch-action: none;');
  });
});

describe('plain list and rule styles (issue #385, Approach F)', () => {
  function ruleBlock(selector: string): string {
    const start = DEFAULT_CSS.indexOf(selector);
    expect(start, `${selector} exists`).toBeGreaterThanOrEqual(0);
    return DEFAULT_CSS.slice(start, DEFAULT_CSS.indexOf('}', start));
  }

  it('plain and hr panels have no card chrome and span the grid', () => {
    const box = ruleBlock('.wd-panel--plain, .wd-panel--hr {');
    expect(box).toContain('background: none;');
    expect(box).toContain('border: none;');
    expect(box).toContain('border-radius: 0;');
    expect(box).toContain('padding: 0;');
    expect(box).toContain('box-shadow: none;');
    expect(box).toContain('grid-column: 1 / -1;');
  });

  it('the rule itself is a quiet hairline', () => {
    const box = ruleBlock('.wd-panel hr {');
    expect(box).toContain('border-top: 1px solid var(--_wd-color-border);');
    expect(box).toContain('margin: 0;');
  });

  it('a lone plain list is not a hero card', () => {
    const box = ruleBlock('.wd-screen--hero .wd-panel--plain, .wd-screen--hero .wd-panel--hr {');
    expect(box).toContain('max-width: none;');
    expect(box).toContain('min-height: 0;');
    expect(box).toContain('font-size: var(--wd-font-body);');
  });
});
