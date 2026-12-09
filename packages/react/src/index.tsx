/**
 * @walkdown/react — a thin controlled React viewer around the
 * `<walkdown-deck>` web component (issue #310).
 *
 * React owns the props; the element owns parsing, rendering,
 * navigation, and deck-variable resolution. There is no second
 * variables model: `variables` mirrors the renderer's host-values
 * layer exactly, and the callbacks forward the element's
 * `variables-change` / `variables-diagnostics` details, which
 * carry changed paths and diagnostics only — never raw values
 * (spec §12.8/§12.11).
 *
 * Client-only: server rendering (and the first client render)
 * produces an explicit placeholder that contains neither the
 * Markdown nor any variable values. The renderer module is
 * imported dynamically after mount, so importing this package
 * during SSR never evaluates the custom-element class.
 */

import { createElement, forwardRef, useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { DeckVariableValue, Theme, WalkState } from '@walkdown/core';
import type {
  VariablesChangeDetail,
  VariablesDiagnosticsDetail,
  WalkdownDeckElement,
} from '@walkdown/renderer';

export type { DeckVariableValue, Theme, VariableDeclaration, VariableDiagnostic, WalkState } from '@walkdown/core';
export type { VariablesChangeDetail, VariablesDiagnosticsDetail, WalkdownDeckElement } from '@walkdown/renderer';

/** Host variable values, exactly as the renderer's `variables` property. */
export type WalkdownVariables = Record<string, DeckVariableValue>;

export interface WalkdownProps {
  /** Markdown deck template. Setting a new string loads a new deck. */
  markdown?: string;
  /** URL of a Markdown deck to fetch. Ignored while `markdown` is set. */
  src?: string;
  /** Theme override; wins over the deck's frontmatter theme. */
  theme?: Theme;
  /**
   * Controlled deck variables (spec §12.8). Replaces the host
   * layer on the element when the values actually change;
   * re-rendering with an equal object (new identity) is a no-op
   * and preserves presenter state. Removing the prop clears
   * host values and explicit updates back to defaults.
   */
  variables?: WalkdownVariables;
  /** Called after an accepted variables update, with changed paths only. */
  onVariablesChange?: (detail: VariablesChangeDetail) => void;
  /** Called when variable diagnostics change. Never carries raw values. */
  onVariablesDiagnostics?: (detail: VariablesDiagnosticsDetail) => void;
  /** Called on hash navigation with the element's current position. */
  onNavigate?: (position: Pick<WalkState, 'screenIndex' | 'stepIndex'>) => void;
  /** Called once after the deck element is mounted and first synced. */
  onLoad?: () => void;
  className?: string;
  style?: CSSProperties;
  /**
   * Rendered on the server and until the client mounts. The
   * default placeholder is an empty box; a custom placeholder
   * must not embed variable values if they are sensitive.
   */
  placeholder?: ReactNode;
}

let rendererPromise: Promise<typeof import('@walkdown/renderer')> | null = null;

function loadRenderer(): Promise<typeof import('@walkdown/renderer')> {
  rendererPromise ??= import('@walkdown/renderer');
  return rendererPromise;
}

/**
 * Structural equality for variable values without invoking
 * getters: accessor properties are never read (the element
 * drops them when cloning), and cycles compare by pairing.
 */
function variablesEqual(a: unknown, b: unknown, seen = new WeakMap<object, object>()): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return false;
  if (seen.get(a) === b) return true;
  seen.set(a, b);
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, i) => variablesEqual(item, b[i], seen))
    );
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    const descA = Object.getOwnPropertyDescriptor(a, key);
    const descB = Object.getOwnPropertyDescriptor(b, key);
    if (descA === undefined || descB === undefined) return false;
    if (!('value' in descA) || !('value' in descB)) return false;
    return variablesEqual(descA.value, descB.value, seen);
  });
}

interface SyncedProps {
  markdown?: string;
  src?: string;
  theme?: Theme;
  variables?: WalkdownVariables;
}

export const Walkdown = forwardRef<WalkdownDeckElement | null, WalkdownProps>(function Walkdown(props, ref) {
  const [ready, setReady] = useState(false);
  const elementRef = useRef<WalkdownDeckElement | null>(null);
  const syncedRef = useRef<SyncedProps | null>(null);
  const loadedRef = useRef(false);
  const callbacksRef = useRef(props);
  callbacksRef.current = props;

  useEffect(() => {
    let cancelled = false;
    void loadRenderer().then(({ defineWalkdownDeck }) => {
      if (cancelled) return;
      defineWalkdownDeck();
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Listeners are attached once per mounted element and always
  // call the latest callbacks, so callback identity churn never
  // re-subscribes or resets the deck.
  useEffect(() => {
    if (!ready) return;
    const el = elementRef.current;
    if (el === null) return;
    const onChange = (event: Event): void => {
      callbacksRef.current.onVariablesChange?.((event as CustomEvent<VariablesChangeDetail>).detail);
    };
    const onDiagnostics = (event: Event): void => {
      callbacksRef.current.onVariablesDiagnostics?.(
        (event as CustomEvent<VariablesDiagnosticsDetail>).detail,
      );
    };
    const onHashChange = (): void => {
      const { screenIndex, stepIndex } = el.state;
      callbacksRef.current.onNavigate?.({ screenIndex, stepIndex });
    };
    el.addEventListener('variables-change', onChange);
    el.addEventListener('variables-diagnostics', onDiagnostics);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      el.removeEventListener('variables-change', onChange);
      el.removeEventListener('variables-diagnostics', onDiagnostics);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [ready]);

  // Prop sync: variables first, so a new template resolves
  // against the current values on its first render. Only real
  // changes are applied — equal values under a new identity
  // never touch the element, so presenter state is preserved
  // exactly as the web component preserves it (§12.8).
  useEffect(() => {
    if (!ready) return;
    const el = elementRef.current;
    if (el === null) return;
    const prev = syncedRef.current;
    if (props.variables === undefined) {
      if (prev !== null && prev.variables !== undefined) el.clearVariables();
    } else if (prev === null || !variablesEqual(prev.variables, props.variables)) {
      el.variables = props.variables;
    }
    if (props.theme !== prev?.theme) {
      if (props.theme === undefined) el.removeAttribute('theme');
      else el.setAttribute('theme', props.theme);
    }
    if (props.markdown !== undefined) {
      if (props.markdown !== prev?.markdown) el.markdown = props.markdown;
    } else if (props.src !== prev?.src || prev?.markdown !== undefined) {
      el.src = props.src ?? null;
      if (props.src === undefined && prev?.markdown !== undefined) el.markdown = '';
    }
    syncedRef.current = {
      markdown: props.markdown,
      src: props.src,
      theme: props.theme,
      variables: props.variables,
    };
    if (!loadedRef.current) {
      loadedRef.current = true;
      callbacksRef.current.onLoad?.();
    }
  }, [ready, props.markdown, props.src, props.theme, props.variables]);

  const setElementRef = useCallback(
    (el: WalkdownDeckElement | null) => {
      elementRef.current = el;
      if (typeof ref === 'function') ref(el);
      else if (ref !== null && typeof ref === 'object') ref.current = el;
    },
    [ref],
  );

  if (!ready) {
    return (
      props.placeholder ?? (
        <div className={props.className} style={props.style} data-walkdown-placeholder="" aria-hidden="true" />
      )
    );
  }

  return createElement('walkdown-deck', {
    ref: setElementRef,
    className: props.className,
    style: props.style,
  });
});

