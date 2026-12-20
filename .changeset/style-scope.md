---
'@walkdown/core': minor
'@walkdown/renderer': minor
---

Style scope by position (#416 step 1): one `<!-- class: ... -->`
form scopes by where it sits — document, section, screen,
panel run, inline, region, column — stacking outer to inner,
theme pins innermost-wins. `panel-class:` is removed (diagnostic
on `Deck.diagnostics`, ignored; put the class comment above the
first panel). Model gains `Deck.classNames`, region/column
`classNames`, and `DeckDiagnostic`. Pre-1.0 breaking, hence minor.
