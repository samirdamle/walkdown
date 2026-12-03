/**
 * A screen background (issue #166, §4.2): the `background:` value
 * in a screen marker — either a CSS colour or an image URL.
 * The renderer paints it on the screen element, behind the
 * panels; the layout engine never sees it, so it cannot change
 * the fit (§7.2).
 */
import type { ScreenBackground } from './types.js';

/**
 * Classify a `background:` marker value. Returns null when the
 * value cannot be a background — the parser then carries no
 * background on the screen (§3.3: ignored, never an error).
 *
 * - A colour: `#hex`, a functional colour (`rgb(`, `hsl(`, …),
 *   or a single identifier (a named colour — an invalid name
 *   degrades to no background in the browser, never a crash).
 * - An image: a relative path, or an `https:` URL. `http:` is
 *   never an image — it would be blocked as mixed content (the
 *   #83 / video precedent); protocol-relative (`//host/…`) is
 *   remote, not local, and is rejected the same way. `data:` is
 *   rejected too, for the same consistency.
 * - An optional `url(…)` wrapper is unwrapped first, so
 *   `background: url(./images/title.jpg)` means the same as the
 *   bare path.
 */
export function parseBackground(value: string): ScreenBackground | null {
  let v = value.trim();
  if (v === '') return null;
  const wrapped = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)$/i.exec(v);
  if (wrapped !== null) {
    v = (wrapped[1] ?? wrapped[2] ?? wrapped[3] ?? '').trim();
    if (v === '') return null;
  }
  // A scheme that is not https is never an image (see above).
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(v);
  if (scheme !== null) {
    if ((scheme[1] ?? '').toLowerCase() !== 'https') return null;
    return { kind: 'image', value: v };
  }
  if (v.startsWith('//')) return null;
  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v)) {
    return { kind: 'color', value: v };
  }
  if (/^(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix)\(/i.test(v)) {
    return { kind: 'color', value: v };
  }
  // A single identifier is a named colour. Anything else — a
  // path with a `/` or a `.`, a filename — is an image URL.
  if (/^[a-zA-Z][a-zA-Z0-9-]*$/.test(v)) return { kind: 'color', value: v };
  return { kind: 'image', value: v };
}
