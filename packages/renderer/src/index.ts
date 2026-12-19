/**
 * @walkdown/renderer — stable root entry (docs/api-surface.md).
 *
 * Importing this module registers the `<walkdown-deck>` custom
 * element (once) — a declared side effect. Advanced surfaces:
 * /adapters, /editor. Sanitizer, loader, styles, and presenter
 * internals are not package exports.
 */
import { WalkdownDeckElement } from './element.js';

export { WalkdownDeckElement } from './element.js';
export type {
  AdapterVariablesOptions,
  MarkdownChangeDetail,
  VariablesChangeDetail,
  VariablesDiagnosticsDetail,
} from './element.js';

/** Register `<walkdown-deck>` if it is not already defined. Safe to call twice. */
export function defineWalkdownDeck(): void {
  if (typeof customElements !== 'undefined' && customElements.get('walkdown-deck') === undefined) {
    customElements.define('walkdown-deck', WalkdownDeckElement);
  }
}

defineWalkdownDeck();
