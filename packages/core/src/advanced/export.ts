/** Advanced: snapshot export + secret redaction (docs/api-surface.md). */
export {
  exportDeckSnapshot,
  exportResolvedDeck,
  isSecretVariablePath,
  redactSecretVariableValues,
  DeckExportError,
  WALKDOWN_VERSION,
} from '../export.js';
export type {
  DeckExport,
  DeckExportManifest,
  DeckExportManifestValues,
  DeckExportOptions,
  RedactedVariableValues,
} from '../export.js';
