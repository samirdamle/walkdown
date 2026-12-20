---
'@walkdown/core': patch
'@walkdown/renderer': patch
---

Style-scope discoverability (#416 step 3): Markdown preview scope
chips per screen/panel with origins labelled outer to inner
(`renderStatic(deck, { scopeChips: true })`, preview-only), and a
`style-scope-empty` warning on `Deck.diagnostics` when a class
comment's scope covers zero containers. No presentation change.
