/**
 * Deck-variables host-value helpers for the renderer (spec
 * §12.8, issue #306): cloning/merging host layers through the
 * core's cycle- and getter-safe merge, leaf-path diffing for
 * no-op detection and dependency-aware re-resolution, and
 * diagnostic de-duplication.
 *
 * Events and diagnostics never carry raw values (spec §12.11):
 * the element reports changed paths and diagnostics only, so a
 * secret-looking value cannot leak through either channel.
 */

import { effectiveDeckVariableValues } from '@walkdown/core/variables';
import type { DeckVariableValue, VariableDiagnostic } from '@walkdown/core';
import type { VariablePathSegment } from '@walkdown/core/variables';

export type VariableValues = Record<string, DeckVariableValue>;

/** A plain record (not null, not an array) — the only valid host-values shape. */
export function isVariableRecord(value: unknown): value is VariableValues {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Sanitised clone of a host-values record through the core merge:
 * rejected keys and getters are dropped (never invoked), cycles
 * clone to empty containers. Inputs are not mutated.
 */
export function cloneVariables(values: VariableValues): VariableValues {
  return effectiveDeckVariableValues({ hostValues: values }).values;
}

/** Recursive plain-object merge; arrays/scalars replace (spec §12.8). */
export function mergeVariables(base: VariableValues, patch: VariableValues): VariableValues {
  return effectiveDeckVariableValues({ hostValues: base, updates: patch }).values;
}

/** Host initial values with explicit updates layered on top (§12.3 precedence). */
export function combinedVariables(host: VariableValues, updates: VariableValues): VariableValues {
  return effectiveDeckVariableValues({ hostValues: host, updates }).values;
}

/** Adapter layers (registration order), then host, then explicit updates (§12.3). */
export function layeredVariables(
  adapters: readonly VariableValues[],
  host: VariableValues,
  updates: VariableValues,
): VariableValues {
  return effectiveDeckVariableValues({ adapterValues: [...adapters], hostValues: host, updates }).values;
}

function isPlainRecord(value: DeckVariableValue | undefined): value is VariableValues {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deepEqual(a: DeckVariableValue | undefined, b: DeckVariableValue | undefined): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  if (isPlainRecord(a) && isPlainRecord(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    return keysA.length === keysB.length && keysA.every((k) => k in b && deepEqual(a[k], b[k]));
  }
  return false;
}

/**
 * Leaf paths whose values differ between two snapshots, in
 * first-seen order. Plain objects recurse; arrays recurse by
 * index so `items.1.title` is reported, not just `items`.
 */
export function diffVariablePaths(prev: VariableValues, next: VariableValues): string[] {
  const out: string[] = [];
  const walk = (a: DeckVariableValue | undefined, b: DeckVariableValue | undefined, path: string): void => {
    if (deepEqual(a, b)) return;
    // A container appearing/disappearing reports its leaves.
    const left = a === undefined && (isPlainRecord(b) || Array.isArray(b)) ? (Array.isArray(b) ? [] : {}) : a;
    const right = b === undefined && (isPlainRecord(a) || Array.isArray(a)) ? (Array.isArray(a) ? [] : {}) : b;
    if (isPlainRecord(left) && isPlainRecord(right)) {
      for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
        walk(left[key], right[key], path === '' ? key : `${path}.${key}`);
      }
      return;
    }
    if (Array.isArray(left) && Array.isArray(right)) {
      const length = Math.max(left.length, right.length);
      for (let i = 0; i < length; i++) walk(left[i], right[i], path === '' ? String(i) : `${path}.${i}`);
      return;
    }
    out.push(path);
  };
  walk(prev, next, '');
  return out;
}

/**
 * Whether any changed path can affect a dependency: equal, an
 * ancestor of it (`customer` changed, deck reads
 * `customer.name`), or a descendant of it (`customer.name`
 * changed, deck reads the whole `customer` object).
 */
export function pathsIntersectDependencies(changed: readonly string[], dependencies: readonly string[]): boolean {
  return changed.some((path) =>
    dependencies.some(
      (dep) => dep === path || dep.startsWith(`${path}.`) || path.startsWith(`${dep}.`),
    ),
  );
}

/**
 * Set one path in a cloned values record, creating intermediate
 * containers (arrays where the next segment is an index, plain
 * objects otherwise). A non-container in the way is replaced.
 * Returns the mutated clone; the input is not touched.
 */
export function setVariablePath(
  values: VariableValues,
  segments: readonly VariablePathSegment[],
  value: DeckVariableValue,
): VariableValues {
  const root = cloneVariables(values);
  let current: DeckVariableValue = root;
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i] as VariablePathSegment;
    const last = i === segments.length - 1;
    const nextSegment = segments[i + 1];
    const fresh = (): DeckVariableValue =>
      last ? cloneVariables({ v: value }).v ?? null : typeof nextSegment === 'number' ? [] : {};
    if (Array.isArray(current)) {
      const index = typeof segment === 'number' ? segment : Number(segment);
      if (!Number.isInteger(index) || index < 0) return root;
      const existing = current[index];
      if (last || existing === undefined || (typeof existing !== 'object' || existing === null)) {
        current[index] = fresh();
      }
      current = current[index] as DeckVariableValue;
    } else if (isPlainRecord(current)) {
      const key = String(segment);
      const existing = current[key];
      if (last || existing === undefined || (typeof existing !== 'object' || existing === null)) {
        current[key] = fresh();
      }
      current = current[key] as DeckVariableValue;
    } else {
      return root;
    }
  }
  return root;
}

/** De-duplicate diagnostics by code + path + message, first occurrence wins. */
export function dedupeVariableDiagnostics(diagnostics: readonly VariableDiagnostic[]): VariableDiagnostic[] {
  const seen = new Set<string>();
  const out: VariableDiagnostic[] = [];
  for (const d of diagnostics) {
    const key = `${d.code}\u0000${d.path ?? ''}\u0000${d.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...d });
  }
  return out;
}

/** Structural equality for diagnostic lists (event de-duplication). */
export function variableDiagnosticsEqual(
  a: readonly VariableDiagnostic[],
  b: readonly VariableDiagnostic[],
): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
