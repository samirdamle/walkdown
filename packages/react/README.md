# @walkdown/react

Walkdown React viewer: a thin controlled wrapper around the
`<walkdown-deck>` web component. React owns the props; the
element owns parsing, rendering, navigation, and deck-variable
resolution. No rendering logic is reimplemented in React, and
there is no second variables model — the `variables` prop
mirrors the renderer's host-values API exactly (spec §12.8).

```tsx
import { Walkdown } from '@walkdown/react';

<Walkdown
  markdown={text}
  theme="ocean"
  variables={{ customer: { name: 'Acme' }, revenue: 42 }}
  onVariablesChange={({ changedPaths }) => {}}
  onVariablesDiagnostics={({ diagnostics }) => {}}
  onNavigate={({ screenIndex, stepIndex }) => {}}
/>
```

Props: `markdown` (deck template string) or `src` (URL to
fetch), `theme`, `variables`, `className`, `style`,
`placeholder`, and the callbacks above plus `onLoad`.

## Deck variables

`variables` is controlled: pass a new object to update values
live. The deck re-resolves in place, preserving screen/step,
zoom, focus, and hash exactly as the web component does.
Re-rendering with an equal object under a new identity is a
no-op. Removing the prop clears host values back to
declaration defaults. Invalid values produce diagnostics
(forwarded to `onVariablesDiagnostics`) and keep last-good
values; callbacks carry changed paths and diagnostics only,
never raw values, so secrets cannot leak through them.

The value, declaration, and diagnostic types are the same
types core and the renderer expose, re-exported from this
package: `DeckVariableValue`, `VariableDeclaration`,
`VariableDiagnostic`, `VariablesChangeDetail`,
`VariablesDiagnosticsDetail`, `Theme`, `WalkState`.

## SSR

The component is client-only. Server rendering produces an
explicit placeholder containing neither the Markdown nor any
variable values, and importing the package during SSR does not
evaluate the custom-element class (the renderer is imported
dynamically after mount). In SSR frameworks, load it
client-side only — for Next.js App Router, a `'use client'`
component with `next/dynamic` and `ssr: false`.

## Requirements

React 18 or 19 (peer dependency). ESM only, TypeScript types
included. Runtime dependencies are the pinned workspace
`@walkdown/core` and `@walkdown/renderer` 0.1.0.

## Tests

```sh
npm test
```

vitest + jsdom, rendering through `react-dom/client`.
