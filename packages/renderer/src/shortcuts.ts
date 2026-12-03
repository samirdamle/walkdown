// The single shortcut table (issue #173, spec §6.12): the
// one source that describes every keyboard shortcut the deck
// supports. The help overlay (`help.ts`) renders its rows
// from this table, and the drift test in
// `test/shortcuts.test.ts` pins that the table's key union
// is exactly the key set `_onKeyDown` handles — so a binding
// added to the handler without a row here (or a row without
// a binding) fails the suite.
//
// What is table-driven and what is not: the RENDERING is
// fully table-driven — the overlay lists exactly these rows,
// in this order, with these labels. The HANDLING is not: the
// handler keeps its switch (`element.ts`, `_onKeyDown`),
// because each case carries its own scoping and state
// (non-interactive targets, the blank/overview/pending-jump
// branches, Escape's context-dependent action). Unifying the
// handler into a dispatch table would be a big refactor for
// no user gain; the drift test is the contract instead.
//
// Inclusion rule: the table lists exactly the keys
// `_onKeyDown` handles, plus their shifted variants. That
// means arrows, Space, PageUp/Down, Home/End, +/-, Escape,
// `/`, B, W, O, digits+Enter, and P — which TODAY opens the
// presenter view, until issue #190 rebinds it to Pause.
// #190's job is a one-row change here (the P row's action),
// not a new table. NOT listed: Tab (browser focus movement,
// not a deck shortcut), the auto-advance Pause/Resume
// button (a button, not a key — there is no keyboard
// shortcut for pause until #190), mouse/touch gestures
// (click halves, swipe — not keyboard shortcuts).

export interface ShortcutRow {
  /** The `KeyboardEvent.key` values that trigger this row. */
  readonly keys: readonly string[];
  /** The key as shown in the help list (one kbd). */
  readonly label: string;
  /** What the shortcut does, as shown in the help list. */
  readonly action: string;
}

/** Every keyboard shortcut the deck supports, in help order. */
export const SHORTCUTS: readonly ShortcutRow[] = [
  { keys: ['ArrowRight', ' ', 'PageDown'], label: '→ / Space / PgDn', action: 'Next step' },
  { keys: ['ArrowLeft', 'PageUp'], label: '← / PgUp', action: 'Previous step' },
  { keys: ['ArrowUp', 'ArrowDown'], label: '↑ / ↓', action: 'Scroll within the screen' },
  { keys: ['Home'], label: 'Home', action: 'First screen' },
  { keys: ['End'], label: 'End', action: 'Last screen' },
  {
    keys: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'Enter'],
    label: '0–9, then Enter',
    action: 'Jump to a screen by number',
  },
  { keys: ['/'], label: '/', action: 'Open the navigation menu' },
  { keys: ['o', 'O'], label: 'O', action: 'Open the overview grid' },
  { keys: ['?'], label: '?', action: 'Open or close this shortcut help' },
  { keys: ['b', 'B'], label: 'B', action: 'Blank the screen to black' },
  { keys: ['w', 'W'], label: 'W', action: 'Blank the screen to white' },
  { keys: ['p', 'P'], label: 'P', action: 'Open the presenter view' },
  { keys: ['+', '=', 'Add'], label: '+ / =', action: 'Zoom in' },
  { keys: ['-', '_', 'Subtract'], label: '- / _', action: 'Zoom out' },
  {
    keys: ['Escape'],
    label: 'Esc',
    action: 'Close the menu, overview or help; un-blank the screen; cancel a pending number',
  },
];

/** The union of every `key` value across the table. */
export function shortcutKeys(): Set<string> {
  return new Set(SHORTCUTS.flatMap((row) => row.keys));
}
