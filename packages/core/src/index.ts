/**
 * @walkdown/core — stable root entry (docs/api-surface.md).
 * Advanced surfaces live on subpaths: /layout, /variables,
 * /export, /markdown, /theme. Everything else is internal.
 */
export { parseDeck, isEmptyDeck } from './parser.js';
export {
  revealUnits,
  stepsForScreen,
  flatScreens,
  totalSteps,
  visiblePanelIndexes,
  isPanelVisible,
  clampState,
  startState,
  endState,
  nextState,
  prevState,
  jumpToScreen,
  hashFor,
  stateFromHash,
  zoomIn,
  zoomOut,
  zoomFactor,
} from './model.js';
export type { RevealUnit } from './model.js';
export { renderStatic } from './static.js';
export { parseDeckTemplate } from './variables.js';
export type { DeckTemplate, DeckVariableValue, VariableDeclaration, VariableDiagnostic } from './variables.js';
export { resolveDeck, compileDeck } from './compile.js';
export type { ResolvedDeck, ResolveDeckOptions } from './compile.js';
export { THEMES, themeVars } from './tokens.js';
export type {
  Block,
  BlockType,
  ControlsMode,
  Deck,
  DeckDiagnostic,
  DeckIdentity,
  LayoutColumn,
  LayoutInput,
  LayoutRegion,
  LayoutResult,
  Panel,
  PanelKind,
  Reveal,
  RevealDirection,
  RevealEffect,
  RevealMode,
  Screen,
  ScreenBackground,
  ScreenIdentity,
  Section,
  SectionIdentity,
  Theme,
  WalkState,
} from './types.js';
