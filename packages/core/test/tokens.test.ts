import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BG_IMAGES,
  COLORS,
  FONT_BODY_MAX_PX,
  FONT_CODE_MIN_PX,
  FONT_CODE_RATIO,
  FONT_FAMILY_BODY,
  FONT_FAMILY_BODY_BY_THEME,
  FONT_FAMILY_CODE,
  FONT_FAMILY_TITLE,
  FONT_FAMILY_TITLE_BY_THEME,
  FONT_FLOOR_PX,
  FONT_SMALL_PX,
  FONT_TITLE_MAX_PX,
  FONT_TITLE_MIN_PX,
  FONT_TITLE_PX,
  FONT_TITLE_VW,
  GAP_PANEL_MAX_PX,
  GAP_PANEL_MIN_PX,
  GAP_PANEL_PX,
  GAP_PANEL_VW,
  GAP_TITLE_MAX_PX,
  GAP_TITLE_MIN_PX,
  GAP_TITLE_PX,
  GAP_TITLE_VW,
  HERO_MAX_HEIGHT_PX,
  HERO_MAX_WIDTH_PX,
  HERO_MIN_HEIGHT_PX,
  HERO_MIN_HEIGHT_VH,
  IMAGE_MAX_HEIGHT_PX,
  IMAGE_MAX_HEIGHT_VH,
  LINE_HEIGHT_BODY,
  LINE_HEIGHT_TITLE,
  LINE_LENGTH_IDEAL_CH,
  LINE_LENGTH_MAX_CH,
  LINE_LENGTH_MIN_CH,
  LINE_LENGTH_PANEL_MIN_CH,
  MONOSPACE_THEMES,
  NAV_MENU_MAX_HEIGHT_CSS,
  PAD_PANEL_MAX_PX,
  PAD_PANEL_MIN_PX,
  PAD_PANEL_PX,
  PAD_PANEL_VW,
  PANEL_BORDER_WIDTHS,
  PANEL_MIN_WIDTH_PX,
  PORTRAIT_SINGLE_COL_MAX_WIDTH_PX,
  PROPOSAL_THEMES,
  PROPOSAL_TOKENS,
  RADIUS_MAX_PX,
  RADIUS_MIN_PX,
  RADIUS_PX,
  RADIUS_VW,
  SHADOW_BLUR_MAX_PX,
  SHADOW_BLUR_MIN_PX,
  SHADOW_BLUR_PX,
  SHADOW_BLUR_VW,
  COLS_MAX,
  SPACE_MAX_PX,
  SPACE_MIN_PX,
  SPACE_PX,
  SPACE_SCREEN_X_MAX_PX,
  SPACE_SCREEN_X_MIN_PX,
  SPACE_SCREEN_X_PX,
  SPACE_SCREEN_X_VW,
  SPACE_SCREEN_Y_MAX_PX,
  SPACE_SCREEN_Y_MIN_PX,
  SPACE_SCREEN_Y_PX,
  SPACE_SCREEN_Y_VH,
  SPACE_VW,
  STACK_OFFSET_PX,
  STACK_SCALE_STEP,
  STACK_SHADE_STEP,
  STACK_VISIBLE_BEHIND,
  THEME_SCHEMES,
  THEMES,
  TOKEN_META,
  ZOOM_MAX_STEPS,
  ZOOM_MIN_STEPS,
  ZOOM_STEP,
} from '../src/tokens.generated.js';
import { generateTokens, loadTokens, parseFormula } from '../../../scripts/generate-tokens.mjs';
import { screenThemeFromClasses, themeClassName, themeVars } from '../src/tokens.js';

const GENERATED_PATH = new URL('../src/tokens.generated.ts', import.meta.url);
const SECTION_8_PATH = new URL('../../../docs/design-policies.md', import.meta.url);

/**
 * One token source: the JSON is the truth, the generated file is
 * its mirror, and §8 is its human-readable form. These tests are
 * the drift net — a token change that does not regenerate, or a
 * §8/JSON disagreement, fails here instead of shipping silently.
 */
describe('one token source', () => {
  it('the checked-in generated file equals a fresh regeneration (no drift)', () => {
    const json = loadTokens();
    expect(Object.keys(TOKEN_META)).toHaveLength(json.tokens.length);
    expect(generateTokens(json)).toBe(readFileSync(GENERATED_PATH, 'utf8'));
  });

  it('the JSON and §8 agree: 32 §8 rows + 12 font/colour/border/bg-image tokens = 44', () => {
    const json = loadTokens();
    const doc = readFileSync(SECTION_8_PATH, 'utf8');
    const sec8 = doc.split('## 8.')[1].split('## 9.')[0];
    const rows = sec8.split('\n').filter((l) => l.startsWith('| `--wd-'));
    // The old count note said 26 rows / 35 total — the table
    // actually has 27 rows (it gained one without the note
    // being updated). This test locks the true count.
    expect(rows).toHaveLength(32);
    const section8 = new Map<string, { min: string; max: string; units: string; status: string; pref: string }>();
    for (const row of rows) {
      const cells = row
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|')
        // Strip backticks and bold markers — but not a bare `*`
        // inside a value (`env(safe-area-inset-*)` keeps its own).
        .map((c) => c.trim().replace(/`/g, '').replace(/\*\*/g, ''));
      section8.set(cells[0], { min: cells[2], pref: cells[3], max: cells[4], units: cells[5], status: cells[6] });
    }
    expect(json.token_count).toBe(44);
    expect(json.tokens).toHaveLength(44);
    const fontColour = [
      '--wd-color-accent',
      '--wd-color-bg',
      '--wd-color-border',
      '--wd-color-ink',
      '--wd-color-muted',
      '--wd-color-panel',
      '--wd-color-thumb',
      '--wd-font-family-body',
      '--wd-font-family-code',
      '--wd-font-family-title',
      '--wd-panel-border-width',
      '--wd-bg-image',
    ];
    for (const t of json.tokens) {
      if (fontColour.includes(t.name)) {
        // The palette and font stacks live only in the JSON +
        // policies/README.md — §8 holds no colour values.
        expect(section8.has(t.name)).toBe(false);
        continue;
      }
      const row = section8.get(t.name);
      expect(row, `${t.name} is in the JSON but not in §8`).toBeDefined();
      const norm = (v: string | null) => (v === null ? '—' : v.replace(/`/g, '').trim());
      expect(norm(t.min)).toBe(norm(row!.min));
      expect(norm(t.max)).toBe(norm(row!.max));
      expect(t.units.join(' / ')).toBe(row!.units);
      const status8 = row!.status.startsWith('Settled') ? 'settled' : 'proposal';
      expect(t.status).toBe(status8);
      // Preferred: only formula preferreds are comparable
      // exactly (the body preferred is prose in both places,
      // worded differently — same meaning, not a formula).
      const parses = (() => {
        try {
          parseFormula(String(t.preferred ?? '').replace(/\s+×\s*title factor\s*$/, ''), t.name);
          return true;
        } catch {
          return false;
        }
      })();
      if (parses && t.preferred !== null) {
        expect(norm(t.preferred).replace(/\s+× title factor$/, '')).toBe(
          norm(row!.pref).replace(/\s+× title factor$/, ''),
        );
      }
    }
    for (const name of section8.keys()) {
      expect(json.tokens.some((t: { name: string }) => t.name === name)).toBe(true);
    }
  });

  it('generated constants equal the hand-written values from main (no silent change)', () => {
    // Snapshot of the literals in tokens.ts + layout.ts on main
    // 1424d88, before generation. If a token changes on
    // purpose, update the JSON, regenerate, and update this
    // table in the same PR — a change here must be deliberate.
    expect(FONT_FAMILY_BODY).toBe("'Inter', system-ui, sans-serif");
    expect(FONT_FAMILY_TITLE).toBe("'Merriweather', Georgia, serif");
    expect(FONT_FAMILY_CODE).toBe('ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace');
    expect(COLORS).toEqual({
      light: { bg: '#FAFAF7', panel: '#FFFFFF', ink: '#1B1B18', muted: '#5C5C57', border: '#E5E5DF', accent: '#2E7D6B', thumb: '#7A7A7A' },
      dark: { bg: '#18181C', panel: '#202024', ink: '#F5F5F0', muted: '#A9A9A0', border: '#2E2E33', accent: '#7FC8B8', thumb: '#7A7A7A' },
      // Settled themes (issue #164, reworked issue #223, refined
      // issue #226, reworked issue #227; settled 2026-12-05,
      // issue #215): a light ocean (from Samir's photo), a light
      // rose, a dark terracotta — white panels except terracotta,
      // each with its own ink, a tinted muted and border, and one
      // accent each.
      ocean: { bg: '#A9DCD8', panel: '#FBF8F0', ink: '#003B52', muted: '#2C5057', border: '#8CCBC5', accent: '#005270', thumb: '#5A5A5A' },
      rose: { bg: '#FCEEF1', panel: '#FFFFFF', ink: '#6E2440', muted: '#714A58', border: '#A8576F', accent: '#9E294B', thumb: '#7A7A7A' },
      terracotta: { bg: '#4B200C', panel: '#5B2B15', ink: '#FFF3E0', muted: '#D8BFA6', border: '#864527', accent: '#ECB185', thumb: '#7A7A7A' },
    });
    expect(FONT_FLOOR_PX).toBe(14);
    expect(ZOOM_STEP).toBe(1.1);
    expect(ZOOM_MIN_STEPS).toBe(-4);
    expect(ZOOM_MAX_STEPS).toBe(4);
    expect(FONT_BODY_MAX_PX).toBe(80);
    expect([FONT_TITLE_MIN_PX, FONT_TITLE_VW, FONT_TITLE_PX, FONT_TITLE_MAX_PX]).toEqual([24, 3.2, 10, 120]);
    expect([FONT_CODE_MIN_PX, FONT_CODE_RATIO]).toEqual([14, 0.85]);
    expect(FONT_SMALL_PX).toBe(14);
    expect(LINE_HEIGHT_BODY).toBe(1.55);
    expect(LINE_HEIGHT_TITLE).toBe(1.1);
    expect([SPACE_MIN_PX, SPACE_VW, SPACE_PX, SPACE_MAX_PX]).toEqual([8, 1, 4, 44]);
    expect([SPACE_SCREEN_X_MIN_PX, SPACE_SCREEN_X_VW, SPACE_SCREEN_X_PX, SPACE_SCREEN_X_MAX_PX]).toEqual([16, 4, 4, 164]);
    expect([SPACE_SCREEN_Y_MIN_PX, SPACE_SCREEN_Y_VH, SPACE_SCREEN_Y_PX, SPACE_SCREEN_Y_MAX_PX]).toEqual([16, 3, 8, 75]);
    expect([GAP_PANEL_MIN_PX, GAP_PANEL_VW, GAP_PANEL_PX, GAP_PANEL_MAX_PX]).toEqual([12, 2, 4, 84]);
    expect([GAP_TITLE_MIN_PX, GAP_TITLE_VW, GAP_TITLE_PX, GAP_TITLE_MAX_PX]).toEqual([16, 2.5, 6, 106]);
    expect([PAD_PANEL_MIN_PX, PAD_PANEL_VW, PAD_PANEL_PX, PAD_PANEL_MAX_PX]).toEqual([16, 2, 8, 88]);
    expect([RADIUS_MIN_PX, RADIUS_VW, RADIUS_PX, RADIUS_MAX_PX]).toEqual([8, 1.5, 3, 64]);
    expect([SHADOW_BLUR_MIN_PX, SHADOW_BLUR_VW, SHADOW_BLUR_PX, SHADOW_BLUR_MAX_PX]).toEqual([8, 1, 4, 44]);
    expect(PANEL_MIN_WIDTH_PX).toBe(260);
    expect(COLS_MAX).toBe(3);
    expect(PORTRAIT_SINGLE_COL_MAX_WIDTH_PX).toBe(1024);
    expect([HERO_MAX_WIDTH_PX, HERO_MIN_HEIGHT_PX, HERO_MIN_HEIGHT_VH, HERO_MAX_HEIGHT_PX]).toEqual([720, 240, 45, 520]);
    expect([IMAGE_MAX_HEIGHT_VH, IMAGE_MAX_HEIGHT_PX]).toEqual([45, 1000]);
    expect([LINE_LENGTH_MIN_CH, LINE_LENGTH_IDEAL_CH, LINE_LENGTH_MAX_CH]).toEqual([45, 60, 75]);
    expect(LINE_LENGTH_PANEL_MIN_CH).toBe(30);
    expect(NAV_MENU_MAX_HEIGHT_CSS).toBe('min(50vh, 1125px)');
    expect([STACK_OFFSET_PX, STACK_SCALE_STEP, STACK_SHADE_STEP, STACK_VISIBLE_BEHIND]).toEqual([10, 0.03, 0.07, 2]);
  });

  it('Proposal tokens are marked, Settled tokens are not', () => {
    expect(PROPOSAL_TOKENS).toHaveLength(23);
    expect(PROPOSAL_TOKENS).toContain('--wd-panel-border-width');
    expect(PROPOSAL_TOKENS).toContain('--wd-nav-menu-max-height');
    expect(PROPOSAL_TOKENS).toContain('--wd-shadow-blur');
    expect(PROPOSAL_TOKENS).toContain('--wd-portrait-single-col-max-width');
    expect(PROPOSAL_TOKENS).toContain('--wd-stack-offset');
    expect(PROPOSAL_TOKENS).toContain('--wd-stack-scale-step');
    expect(PROPOSAL_TOKENS).toContain('--wd-stack-shade-step');
    expect(PROPOSAL_TOKENS).toContain('--wd-stack-visible-behind');
    expect(PROPOSAL_TOKENS).toContain('--wd-color-thumb');
    expect(PROPOSAL_TOKENS).not.toContain('--wd-font-floor');
    expect(PROPOSAL_TOKENS).not.toContain('--wd-font-body');
    expect(PROPOSAL_TOKENS).not.toContain('--wd-font-title');
    expect(PROPOSAL_TOKENS).not.toContain('--wd-color-accent');
    expect(TOKEN_META['--wd-font-floor'].status).toBe('settled');
    expect(TOKEN_META['--wd-font-title'].status).toBe('settled');
    expect(TOKEN_META['--wd-nav-menu-max-height'].status).toBe('proposal');
    expect(TOKEN_META['--wd-stack-offset'].status).toBe('proposal');
    expect(TOKEN_META['--wd-color-thumb'].status).toBe('proposal');
    expect(TOKEN_META['--wd-portrait-single-col-max-width'].status).toBe('proposal');
    const generated = readFileSync(GENERATED_PATH, 'utf8');
    expect(generated).toContain('// PROPOSAL — --wd-nav-menu-max-height');
    expect(generated).toContain('// PROPOSAL — --wd-shadow-blur');
    expect(generated).toContain('// PROPOSAL — --wd-stack-offset');
    expect(generated).toContain('// PROPOSAL — --wd-portrait-single-col-max-width');
    expect(generated).toContain('thumb: "#7A7A7A", // 4.1:1 on bg — non-text ≥3:1; PROPOSAL');
    expect(generated).not.toContain('// PROPOSAL — --wd-font-floor');
    expect(generated).not.toContain('// PROPOSAL — --wd-font-title');
    expect(generated).not.toContain('// PROPOSAL — --wd-color-accent');
  });

  it('the theme list, schemes, and settled themes come from the JSON (issues #164, #215)', () => {
    // The JSON `themes` array is the single list: the parser,
    // the element and the generator all read it, never a
    // hand-written list. A theme added to the JSON without its
    // colour values fails the generator loudly; a theme added
    // here without the JSON fails the drift test above.
    expect(THEMES).toEqual(['light', 'dark', 'ocean', 'rose', 'terracotta']);
    expect(Object.keys(COLORS)).toEqual([...THEMES]);
    expect(THEME_SCHEMES).toEqual({ light: 'light', dark: 'dark', ocean: 'light', rose: 'light', terracotta: 'dark' });
    // Every palette is settled now: ocean / rose / terracotta
    // were proposals Samir had not settled (issue #164, reworked
    // issue #223 — ocean went dark, forest became rose, sunset
    // was renamed terracotta — refined issue #226 — terracotta
    // went dark and monospaced — reworked issue #227 — ocean
    // went light again, from Samir's photo) until his eye
    // verdict on the live demo (issue #215, 2026-12-05: good
    // for now, will update later).
    expect(PROPOSAL_THEMES).toEqual([]);
    const json = loadTokens();
    for (const name of ['ocean', 'rose', 'terracotta']) {
      const theme = json.themes.find((t: { name: string }) => t.name === name);
      expect(theme?.status).toBe('settled');
      expect(theme?.settled_date).toBe('2026-12-05');
      expect(theme?.settled_source).toBe(
        "Samir's eye verdict on the live demo (2026-12-05): good for now, will update later",
      );
    }
    const generated = readFileSync(GENERATED_PATH, 'utf8');
    expect(generated).toContain('// Proposal themes — none: every palette is settled (issue #215)');
    expect(generated).not.toContain('// PROPOSAL — theme "ocean"');
    expect(generated).not.toContain('// PROPOSAL — theme "rose"');
    expect(generated).not.toContain('// PROPOSAL — theme "terracotta"');
    expect(generated).not.toContain('// PROPOSAL — theme "light"');
    expect(generated).not.toContain('// PROPOSAL — theme "dark"');
  });

  it('every theme passes AA on the pairs the issue requires, computed from COLORS (issue #164)', () => {
    // WCAG 2.x relative luminance, computed here — not copied
    // from the JSON strings — so a palette edit that breaks AA
    // fails this test instead of shipping silently. The function
    // reproduces the six recorded light/dark ratios exactly
    // (16.5/6.4/4.7 light, 16.2/7.5/9.2 dark).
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
    // Sanity: the recorded light/dark ratios, recomputed.
    expect(ratio(COLORS.light.ink, COLORS.light.bg)).toBeCloseTo(16.5, 1);
    expect(ratio(COLORS.light.accent, COLORS.light.bg)).toBeCloseTo(4.7, 1);
    expect(ratio(COLORS.dark.accent, COLORS.dark.bg)).toBeCloseTo(9.2, 1);
    for (const theme of THEMES) {
      const c = COLORS[theme];
      // Text pairs the issue requires: ink and accent on panel
      // and on bg, muted on bg — all AA (4.5:1).
      expect(ratio(c.ink, c.panel), `${theme} ink on panel`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(c.ink, c.bg), `${theme} ink on bg`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(c.accent, c.panel), `${theme} accent on panel`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(c.accent, c.bg), `${theme} accent on bg`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(c.muted, c.bg), `${theme} muted on bg`).toBeGreaterThanOrEqual(4.5);
      // The scrollbar thumb is non-text: 3:1 against the bg.
      expect(ratio(c.thumb, c.bg), `${theme} thumb on bg`).toBeGreaterThanOrEqual(3);
    }
  });

  it('ocean/rose/terracotta carry a radial gradient, AA at both outer stops (issue #394)', () => {
    // Light and dark stay flat; the three photo themes get a
    // circular radial gradient, lighter at centre, darker at
    // the border, mid stop exactly the flat base colour. The
    // stops are parsed from BG_IMAGES and every ratio
    // recomputed — a stop edit that breaks AA or reverses the
    // lightening fails here.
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
    expect(BG_IMAGES.light).toBe('none');
    expect(BG_IMAGES.dark).toBe('none');
    for (const theme of ['ocean', 'rose', 'terracotta'] as const) {
      const m = BG_IMAGES[theme].match(
        /^radial-gradient\(circle at center, (#[0-9A-F]{6}) 0%, (#[0-9A-F]{6}) 45%, (#[0-9A-F]{6}) 80%\)$/,
      );
      expect(m, `${theme} gradient form`).not.toBeNull();
      const [, centre, mid, edge] = m as unknown as [string, string, string, string];
      const c = COLORS[theme];
      expect(mid, `${theme} mid stop is the flat base`).toBe(c.bg);
      expect(luminance(centre), `${theme} centre lighter than base`).toBeGreaterThan(luminance(c.bg));
      expect(luminance(edge), `${theme} edge darker than base`).toBeLessThan(luminance(c.bg));
      for (const [stopName, stop] of [['centre', centre], ['edge', edge]] as const) {
        expect(ratio(c.ink, stop), `${theme} ink at ${stopName}`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(c.muted, stop), `${theme} muted at ${stopName}`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(c.accent, stop), `${theme} accent at ${stopName}`).toBeGreaterThanOrEqual(4.5);
      }
      // themeVars carries it, so the alias layer and pinned
      // screens inherit the same gradient.
      expect(themeVars(theme)['--wd-bg-image']).toBe(BG_IMAGES[theme]);
    }
    expect(themeVars('light')['--wd-bg-image']).toBe('none');
    expect(themeVars('dark')['--wd-bg-image']).toBe('none');
    // Issue #400: terracotta is orange, not brown — every
    // background-family colour sits at hue 18-22deg (the old
    // palette was ~26deg), darker orange at the edge.
    const hue = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max === min) return 0;
      const d = max - min;
      const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return ((h * 60) + 360) % 360;
    };
    const terra = COLORS.terracotta;
    const terraStops = BG_IMAGES.terracotta.match(/#[0-9A-F]{6}/g) ?? [];
    for (const hex of [terra.bg, terra.panel, terra.border, ...terraStops]) {
      expect(hue(hex), `terracotta ${hex} hue`).toBeGreaterThanOrEqual(18);
      expect(hue(hex), `terracotta ${hex} hue`).toBeLessThanOrEqual(22);
    }
  });

  it('the three settled palettes recompute to their recorded ratios (issues #215, #223, #226, #227)', () => {
    // The AA test above only bounds the ratios; this one pins
    // the exact recorded values for ocean / rose / terracotta, so
    // the numbers the demo deck quotes — and the PR body tables
    // — are the computed ones, not copy. Same WCAG 2.x relative
    // luminance as the AA test (kept local so each test stands
    // alone). Reworked in #223: ocean went dark, forest became
    // rose, sunset was renamed terracotta. Reworked in #227:
    // ocean went light again, from Samir's photo. Settled
    // 2026-12-05 (issue #215) — the values did not change, only
    // the status did, so the loop now names the three palettes
    // instead of reading PROPOSAL_THEMES, which is empty.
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
    const expected: Record<string, { ink: number; accent: number; muted: number }> = {
      ocean: { ink: 8.0, accent: 5.7, muted: 5.8 },
      rose: { ink: 9.4, accent: 6.5, muted: 6.6 },
      terracotta: { ink: 12.7, accent: 7.4, muted: 7.9 },
    };
    for (const theme of ['ocean', 'rose', 'terracotta']) {
      const c = COLORS[theme];
      const e = expected[theme];
      expect(ratio(c.ink, c.bg), `${theme} ink on bg`).toBeCloseTo(e?.ink ?? 0, 1);
      expect(ratio(c.accent, c.bg), `${theme} accent on bg`).toBeCloseTo(e?.accent ?? 0, 1);
      expect(ratio(c.muted, c.bg), `${theme} muted on bg`).toBeCloseTo(e?.muted ?? 0, 1);
    }
  });

  it('per-theme fonts and panel border widths come from the JSON (issue #226)', () => {
    // Themes now carry two dimensions beyond colour: the font
    // stacks and the panel border width. Both come from the
    // JSON per-theme `values` maps, via the generator — a
    // theme added without its font or border-width values
    // fails the generator loudly, and a theme's font changing
    // without its entry here fails this test. The `preferred`
    // stays the default (Inter); these records are what the
    // theme layer emits.
    const inter = "'Inter', system-ui, sans-serif";
    const merriweather = "'Merriweather', Georgia, serif";
    const mono = 'ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace';
    expect(FONT_FAMILY_BODY).toBe(inter);
    expect(FONT_FAMILY_TITLE).toBe(merriweather);
    expect(FONT_FAMILY_CODE).toBe(mono);
    expect(Object.keys(FONT_FAMILY_BODY_BY_THEME)).toEqual([...THEMES]);
    expect(Object.keys(FONT_FAMILY_TITLE_BY_THEME)).toEqual([...THEMES]);
    expect(Object.keys(PANEL_BORDER_WIDTHS)).toEqual([...THEMES]);
    for (const theme of THEMES) {
      // Merriweather headings, Inter body, every theme
      // (Samir, 2026-12-18, issue #397).
      expect(FONT_FAMILY_BODY_BY_THEME[theme], `${theme} body font`).toBe(inter);
      expect(FONT_FAMILY_TITLE_BY_THEME[theme], `${theme} title font`).toBe(merriweather);
      // 1px everywhere, 2px in rose — panel borders only.
      expect(PANEL_BORDER_WIDTHS[theme], `${theme} panel border`).toBe(theme === 'rose' ? '2px' : '1px');
    }
    // MONOSPACE_THEMES is derived from the body-font map, not
    // hand-written: the theme that adopts the monospace stack
    // joins this list on regeneration.
    expect(MONOSPACE_THEMES).toEqual([]);
    expect(MONOSPACE_THEMES.every((t) => FONT_FAMILY_BODY_BY_THEME[t] === mono)).toBe(true);
    // themeVars() emits the per-theme font and border width
    // alongside the colours — the theme layer's aliases come
    // from this record, so a missing entry here is a missing
    // alias in the deck.
    const terracottaVars = themeVars('terracotta');
    expect(terracottaVars['--wd-font-family-body']).toBe(inter);
    expect(terracottaVars['--wd-font-family-title']).toBe(merriweather);
    expect(terracottaVars['--wd-font-family-code']).toBe(mono);
    expect(terracottaVars['--wd-panel-border-width']).toBe('1px');
    expect(terracottaVars['--wd-color-bg']).toBe('#4B200C');
    const roseVars = themeVars('rose');
    expect(roseVars['--wd-font-family-body']).toBe(inter);
    expect(roseVars['--wd-panel-border-width']).toBe('2px');
    const oceanVars = themeVars('ocean');
    expect(oceanVars['--wd-font-family-body']).toBe(inter);
    expect(oceanVars['--wd-panel-border-width']).toBe('1px');
  });
});

describe('built-in per-screen theme classes (issue #316)', () => {
  it('names one class per theme, in the wd-theme-- namespace', () => {
    expect(THEMES.map(themeClassName)).toEqual([
      'wd-theme--light',
      'wd-theme--dark',
      'wd-theme--ocean',
      'wd-theme--rose',
      'wd-theme--terracotta',
    ]);
  });

  it('reads the pinned theme from a screen class list', () => {
    for (const theme of THEMES) {
      expect(screenThemeFromClasses([themeClassName(theme)])).toBe(theme);
      expect(screenThemeFromClasses(['hero', themeClassName(theme), 'custom'])).toBe(theme);
    }
  });

  it('no theme class means no pin — legacy dark and author classes do not pin', () => {
    expect(screenThemeFromClasses([])).toBeUndefined();
    expect(screenThemeFromClasses(['dark'])).toBeUndefined();
    expect(screenThemeFromClasses(['showcase', 'wd-panel--current'])).toBeUndefined();
    expect(screenThemeFromClasses(['wd-theme--unknown'])).toBeUndefined();
    expect(screenThemeFromClasses(['wd-theme--oceanx'])).toBeUndefined();
  });

  it('several theme classes: latest in THEMES order wins, matching generated CSS order', () => {
    expect(screenThemeFromClasses(['wd-theme--terracotta', 'wd-theme--ocean'])).toBe('terracotta');
    expect(screenThemeFromClasses(['wd-theme--ocean', 'wd-theme--terracotta'])).toBe('terracotta');
    expect(screenThemeFromClasses(['wd-theme--rose', 'wd-theme--light', 'wd-theme--dark'])).toBe('rose');
  });
});
