/**
 * Resolved snapshot export (spec §12.12, issue #312): compile a
 * deck template against one value snapshot, render the resolved
 * deck with the ordinary static renderer, and record a manifest
 * that identifies the template and values without leaking
 * secrets.
 *
 * This is the shared static/HTML/PDF-print path: hosts embed
 * `html` in a page or print it to PDF, and keep `manifest`
 * beside the output. Core stays pure and zero-dependency — no
 * DOM, network, filesystem, or host code is touched. Hashing is
 * a local SHA-256 over canonical text so the same template and
 * redacted values hash identically in Node and browsers.
 *
 * Strict export is opt-in. Presenting degrades with diagnostics
 * (§12.7); strict export instead throws `DeckExportError` when
 * resolution produced an error diagnostic or a missing-variable
 * warning (required, missing, invalid, malformed, or unsafe
 * input), carrying the same
 * secret-free diagnostics and manifest a non-strict export
 * would have recorded.
 */

import { compileDeck, resolveDeck, type ResolvedDeck, type ResolveDeckOptions } from './compile.js';
import { flatScreens, totalSteps } from './model.js';
import { renderStatic } from './static.js';
import type { Deck } from './types.js';
import {
  parseVariablePath,
  type DeckTemplate,
  type DeckVariableValue,
  type VariableDiagnostic,
} from './variables.js';

/** Walkdown version recorded in export manifests. Pinned to the package version by tests. */
export const WALKDOWN_VERSION = '0.1.0';

export type DeckExportManifestValues = 'hash' | 'redacted' | 'none';

export interface DeckExportOptions extends ResolveDeckOptions {
  /** Fail (throw `DeckExportError`) on error or missing-variable diagnostics. Default false. */
  strict?: boolean;
  /**
   * What the manifest records about values: `hash` (default)
   * records only the hash of the redacted values; `redacted`
   * also embeds the redacted values; `none` records neither.
   * Secret-looking and host-named paths are removed before
   * hashing or embedding in every mode.
   */
  manifestValues?: DeckExportManifestValues;
  /** Extra paths to treat as secrets, beyond credential-looking names. */
  secretPaths?: readonly string[];
  /** Export timestamp (ISO string or Date). Default: now. Inject for reproducible exports. */
  exportedAt?: string | Date;
  /** Version recorded in the manifest. Default `WALKDOWN_VERSION`. */
  walkdownVersion?: string;
}

export interface DeckExportManifest {
  format: 'walkdown.deck-export/v1';
  walkdownVersion: string;
  exportedAt: string;
  strict: boolean;
  /** `sha256:<hex>` of the exact template source. */
  templateHash: string;
  /** `sha256:<hex>` of the canonical redacted effective values; absent in `none` mode. */
  valuesHash?: string;
  /** Redacted effective values; present only in `redacted` mode. */
  values?: Record<string, DeckVariableValue>;
  /** Paths removed as secrets before hashing/embedding. Paths only, never values. */
  redactedPaths: string[];
  diagnostics: VariableDiagnostic[];
  dependencies: string[];
  deck: { sections: number; screens: number; panels: number; steps: number };
}

export interface DeckExport {
  /** The resolved deck model (ordinary `Deck`, §1.1). */
  deck: Deck;
  /** Static linear HTML for the resolved deck (`renderStatic`). */
  html: string;
  manifest: DeckExportManifest;
  diagnostics: VariableDiagnostic[];
  /** The full resolve result, for hosts that need identity/fragments/values. */
  resolved: ResolvedDeck;
}

/** Strict-export failure: secret-free diagnostics plus the manifest that would have been recorded. */
export class DeckExportError extends Error {
  readonly diagnostics: VariableDiagnostic[];
  readonly manifest: DeckExportManifest;

  constructor(diagnostics: VariableDiagnostic[], manifest: DeckExportManifest) {
    const codes = [...new Set(diagnostics.map((d) => d.code))].join(', ');
    super(`Strict deck export failed: ${codes}.`);
    this.name = 'DeckExportError';
    this.diagnostics = diagnostics;
    this.manifest = manifest;
  }
}

// --- Secret exclusion (shared with the editor surface, §12.11) --------------

const SECRET_WORDS = [
  'token',
  'secret',
  'password',
  'passwd',
  'credential',
  'apikey',
  'privatekey',
  'session',
  'cookie',
];

/** Whether a variable path looks credential-bearing and must never be persisted or exported. */
export function isSecretVariablePath(path: string): boolean {
  return path.split('.').some((segment) => {
    const normalized = segment.toLowerCase().replace(/[-_]/g, '');
    if (SECRET_WORDS.some((word) => normalized.includes(word))) return true;
    // `auth` alone or as a camel/snake prefix (`authToken` is
    // already caught above); `author` is not a credential.
    return segment === 'auth' || /^auth[-_A-Z]/.test(segment);
  });
}

export interface RedactedVariableValues {
  values: Record<string, DeckVariableValue>;
  /** Paths removed because they look secret or were named by the host. Paths only, never values. */
  excludedPaths: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/**
 * Clone values with credential-looking paths removed (any depth,
 * including inside arrays), plus any host-named `secretPaths`.
 * Getter- and cycle-safe: getters are never invoked (the path is
 * dropped), cycles clone to empty containers, and the input is
 * not mutated.
 */
export function redactSecretVariableValues(
  values: Record<string, DeckVariableValue>,
  options: { secretPaths?: readonly string[] } = {},
): RedactedVariableValues {
  const named = new Set(
    (options.secretPaths ?? []).map((p) => parseVariablePath(p).normalizedPath).filter(Boolean),
  );
  const excludedPaths: string[] = [];
  const walk = (value: unknown, path: string, stack: WeakSet<object>): DeckVariableValue => {
    if (Array.isArray(value)) {
      if (stack.has(value)) return [];
      stack.add(value);
      const out: DeckVariableValue[] = [];
      for (let i = 0; i < value.length; i++) {
        const childPath = path === '' ? String(i) : `${path}.${i}`;
        if (named.has(childPath) || isSecretVariablePath(childPath)) {
          excludedPaths.push(childPath);
          out.push(null);
          continue;
        }
        const desc = Object.getOwnPropertyDescriptor(value, String(i));
        out.push(desc !== undefined && 'value' in desc ? walk(desc.value, childPath, stack) : null);
      }
      stack.delete(value);
      return out;
    }
    if (isRecord(value)) {
      if (stack.has(value)) return {};
      stack.add(value);
      const out: Record<string, DeckVariableValue> = {};
      for (const key of Object.keys(value)) {
        const childPath = path === '' ? key : `${path}.${key}`;
        if (named.has(childPath) || isSecretVariablePath(childPath)) {
          excludedPaths.push(childPath);
          continue;
        }
        const desc = Object.getOwnPropertyDescriptor(value, key);
        if (desc === undefined || !('value' in desc)) continue;
        out[key] = walk(desc.value, childPath, stack);
      }
      stack.delete(value);
      return out;
    }
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return value;
    }
    return null;
  };
  const redacted = isRecord(values) ? walk(values, '', new WeakSet()) : {};
  return { values: redacted as Record<string, DeckVariableValue>, excludedPaths };
}

// --- Canonical form + SHA-256 ------------------------------------------------

/** Stable JSON: object keys sorted at every depth, arrays in order. */
function canonicalJson(value: DeckVariableValue): string {
  if (value === null) return 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return '"NaN"';
    if (value === Infinity) return '"Infinity"';
    if (value === -Infinity) return '"-Infinity"';
    if (Object.is(value, -0)) return '-0';
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k] as DeckVariableValue)}`).join(',')}}`;
}

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function sha256Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const bitLength = bytes.length * 8;
  const paddedLength = (((bytes.length + 9 + 63) >> 6) << 6) >>> 0;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 4, bitLength >>> 0);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000));

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15] as number, 7) ^ rotr(w[i - 15] as number, 18) ^ ((w[i - 15] as number) >>> 3);
      const s1 = rotr(w[i - 2] as number, 17) ^ rotr(w[i - 2] as number, 19) ^ ((w[i - 2] as number) >>> 10);
      w[i] = ((w[i - 16] as number) + s0 + (w[i - 7] as number) + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + (SHA256_K[i] as number) + (w[i] as number)) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

// --- Export ------------------------------------------------------------------

function exportedAtIso(value: string | Date | undefined): string {
  if (value === undefined) return new Date().toISOString();
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}

function buildExport(
  templateSource: string,
  resolved: ResolvedDeck,
  options: DeckExportOptions,
): DeckExport {
  const mode = options.manifestValues ?? 'hash';
  const { values: redacted, excludedPaths } = redactSecretVariableValues(resolved.values, {
    secretPaths: options.secretPaths,
  });
  const screens = flatScreens(resolved.deck);
  const manifest: DeckExportManifest = {
    format: 'walkdown.deck-export/v1',
    walkdownVersion: options.walkdownVersion ?? WALKDOWN_VERSION,
    exportedAt: exportedAtIso(options.exportedAt),
    strict: options.strict === true,
    templateHash: `sha256:${sha256Hex(templateSource)}`,
    ...(mode === 'none'
      ? {}
      : { valuesHash: `sha256:${sha256Hex(canonicalJson(redacted))}` }),
    ...(mode === 'redacted' ? { values: redacted } : {}),
    redactedPaths: excludedPaths,
    diagnostics: resolved.diagnostics,
    dependencies: resolved.dependencies,
    deck: {
      sections: resolved.deck.sections.length,
      screens: screens.length,
      panels: screens.reduce((sum, screen) => sum + screen.panels.length, 0),
      steps: totalSteps(resolved.deck),
    },
  };
  // Missing values are warnings while presenting (§12.7) but
  // unresolved placeholders in an export, so strict fails on
  // them too. Other warnings (unknown declaration fields,
  // duplicate ids) do not block a resolved snapshot.
  const errors = resolved.diagnostics.filter(
    (d) => d.severity === 'error' || d.code === 'missing-variable',
  );
  if (options.strict === true && errors.length > 0) {
    throw new DeckExportError(errors, manifest);
  }
  return {
    deck: resolved.deck,
    html: renderStatic(resolved.deck),
    manifest,
    diagnostics: resolved.diagnostics,
    resolved,
  };
}

/**
 * Export a resolved snapshot of a deck template (spec §12.12):
 * static HTML plus a secret-free manifest. Non-strict export
 * degrades exactly as presenting does and records diagnostics;
 * `strict: true` throws `DeckExportError` on any error or
 * missing-variable diagnostic, so strict output never retains
 * an unresolved
 * required/missing/invalid placeholder.
 */
export function exportDeckSnapshot(
  markdown: string,
  values?: Record<string, DeckVariableValue>,
  options: DeckExportOptions = {},
): DeckExport {
  return buildExport(markdown, compileDeck(markdown, values, options), options);
}

/** Export a previously scanned template against a value snapshot. */
export function exportResolvedDeck(
  template: DeckTemplate,
  values?: Record<string, DeckVariableValue>,
  options: DeckExportOptions = {},
): DeckExport {
  return buildExport(template.source, resolveDeck(template, values, options), options);
}
