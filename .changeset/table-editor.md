---
'@walkdown/renderer': minor
---

Table grid editor (#417): in Markdown Edit, the caret
entering a pipe table opens an editable grid overlay with
add/delete/move row and add/delete column controls.
Explicit Save rewrites only the table's lines, preserving
alignment markers and escaped pipes; Cancel discards.
