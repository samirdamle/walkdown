/** Advanced: variable paths, validation, limits (docs/api-surface.md). */
export {
  parseVariablePath,
  resolveVariablePath,
  parseVariableFormatters,
  formatVariableValue,
  validateDeckVariableValue,
  validateVariableValue,
  validateVariableValues,
  effectiveDeckVariableValues,
  VARIABLE_MAX_DEPTH,
  VARIABLE_MAX_NODES,
  VARIABLE_MAX_STRING_LENGTH,
  VARIABLE_MAX_ARRAY_LENGTH,
  VARIABLE_MAX_OBJECT_KEYS,
  VARIABLE_MAX_PATTERN_LENGTH,
} from '../variables.js';
export type {
  EffectiveVariableValues,
  ParsedVariablePath,
  PlaceholderContext,
  PlaceholderKind,
  PlaceholderRef,
  VariableFormatResult,
  VariableFormatter,
  VariablePathResolution,
  VariablePathSegment,
  VariableResolveOptions,
  VariableSourceRange,
  VariableType,
  VariableDiagnosticSeverity,
} from '../variables.js';
export { VARIABLE_MAX_FRAGMENT_DEPTH, VARIABLE_MAX_EXPANDED_FRAGMENT_LENGTH } from '../compile.js';
