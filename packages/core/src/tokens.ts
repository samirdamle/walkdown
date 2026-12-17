/**
 * Token constants, generated from `policies/design-tokens.json`
 * (schema `walkdown.design-tokens/v1`) — the JSON is the single
 * source of truth. The values live in
 * `tokens.generated.ts` (run `npm run tokens` to regenerate
 * after a JSON change); this module is the hand-written facade
 * over it: it keeps the import paths every other module uses,
 * holds the two values that are NOT tokens (the root font size
 * from design-policies §9), and defines `themeVars()`.
 *
 * If a token value changes, change the JSON, re-run
 * `npm run tokens`, and commit the regenerated file in the same
 * PR (the sync rule in `policies/README.md`). Never edit a
 * value in `tokens.generated.ts` by hand — `tokens.test.ts`
 * fails if it differs from a fresh regeneration.
 */
export * from './tokens.generated.js';
import {
  BG_IMAGES,
  COLORS,
  FONT_FAMILY_BODY_BY_THEME,
  FONT_FAMILY_CODE,
  FONT_FAMILY_TITLE_BY_THEME,
  PANEL_BORDER_WIDTHS,
  THEMES,
} from './tokens.generated.js';
import type { Theme } from './types.js';

/** Root font size (settled, design-policies §9) — not a §8 token, so it stays hand-written here. */
export const ROOT_FONT_PX = 16;

/** Theme CSS variables for `.wd-deck` — the settled font/colour tokens. */
export function themeVars(theme: Theme): Record<string, string> {
  const c = COLORS[theme];
  return {
    // Fonts and the panel border width vary per theme (issue
    // #226): the body/title stacks come from the per-theme
    // values maps (monospace in terracotta only), and the
    // border width is 2px in rose, 1px everywhere else. The
    // code stack is the same monospace stack in every theme.
    '--wd-font-family-body': FONT_FAMILY_BODY_BY_THEME[theme],
    '--wd-font-family-title': FONT_FAMILY_TITLE_BY_THEME[theme],
    '--wd-font-family-code': FONT_FAMILY_CODE,
    '--wd-panel-border-width': PANEL_BORDER_WIDTHS[theme],
    // Background image (issue #394): subtle circular radial
    // gradient in ocean/rose/terracotta, none in light/dark.
    // Painted over --wd-color-bg, the flat base colour.
    '--wd-bg-image': BG_IMAGES[theme],
    '--wd-color-bg': c.bg,
    '--wd-color-panel': c.panel,
    '--wd-color-ink': c.ink,
    '--wd-color-muted': c.muted,
    '--wd-color-border': c.border,
    '--wd-color-accent': c.accent,
    '--wd-color-thumb': c.thumb,
  };
}

/**
 * Built-in per-screen theme class for a theme (spec §11.3,
 * issue #316): a screen carrying `wd-theme--ocean` keeps the
 * ocean theme whatever the deck's central theme is. The class
 * rides the existing `class:` marker mechanism — no new
 * grammar — and the renderer generates its rule from
 * `themeVars()`, so a pinned screen can never drift from the
 * central theme of the same name.
 */
export function themeClassName(theme: Theme): string {
  return `wd-theme--${theme}`;
}

/**
 * The theme a screen pins with a built-in theme class, if any.
 * When a screen carries several theme classes, the one latest
 * in THEMES order wins — that is the order the renderer emits
 * the generated rules, so the last matching rule in the
 * stylesheet is the one that paints, and this helper (which
 * the font-fit reads) must agree with the paint.
 */
export function screenThemeFromClasses(classNames: readonly string[]): Theme | undefined {
  let found: Theme | undefined;
  for (const theme of THEMES) {
    if (classNames.includes(themeClassName(theme))) found = theme;
  }
  return found;
}
