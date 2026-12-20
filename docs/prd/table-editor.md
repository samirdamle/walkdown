# Table grid editor (issue #417)

Locked defaults, Samir 2026-12-19: option 2 — an editable
grid overlay in Markdown Edit, over display-only column
alignment and over full WYSIWYG cell editing. Spec §6.13
carries the normative summary; this note records the full
design.

## Principle

Editing a table as pipe text is tedious: cells do not line
up, and one missing pipe silently shifts a row. The grid
makes the table look like a table while it is edited, and
the Markdown source stays canonical: nothing is written
back until the author explicitly saves, and a save rewrites
only that table's lines.

## Trigger

- Edit view only (Code On or Off; tables are content, never
  folded). View preview is unchanged.
- The grid opens when the caret enters a valid GFM pipe
  table (§3.2: header row, separator row with matching cell
  count, then body rows) — by tap/click into the table, or
  by keyboard caret movement from outside the table into it.
- Typing never opens it: authoring a new table pipe by pipe
  stays plain text until the caret leaves and re-enters, and
  an incomplete table (no separator yet) never opens it.
- Table-like lines inside a fenced code block or folded
  plumbing are literal text and never open it.
- After Save or Cancel the caret returns to the editor
  inside the table without reopening the grid; it opens
  again only after the caret leaves the table and re-enters.

## Grid

- A labelled modal overlay over Markdown mode: a semantic
  `<table>` (header cells in `<thead>`, body rows in
  `<tbody>`), one text input per cell holding the cell's
  inline Markdown verbatim.
- Controls: Add row, Delete row, Move row up, Move row
  down, Add column, Delete column, Cancel, Save. Row
  controls act on the selected body row (the header row
  cannot be deleted or moved; Add row from the header
  inserts the first body row). Column controls act on the
  selected column; the last remaining column cannot be
  deleted. Move/Delete disable at their limits.
- Tab / Shift+Tab move cell to cell (wrapping row to row);
  Enter moves down a row (from the last row it adds a row);
  Escape cancels. Tab out of the last cell reaches Save;
  Shift+Tab out of the first cell reaches the toolbar.
- Wide tables scroll horizontally inside the overlay; cells
  keep a minimum width and never shrink below legibility.
  The header row stays visible while the grid scrolls
  vertically. At 390px the overlay fits the mode's padding
  and the toolbar wraps.
- No deck navigation while open: the overlay owns its keys
  and gestures; deck shortcuts never fire from a cell.

## Save / Cancel

- Explicit Save confirms; Cancel (or Escape) discards.
  There is no silent auto-write: cell edits, row/column
  operations, and even opening the grid change nothing in
  the source until Save.
- Save rewrites only the table's lines. Every other line of
  the deck is byte-identical. The header line's indent is
  kept on every row (a table inside a list item stays
  inside it).
- Alignment markers are preserved per column (`:---`,
  `:---:`, `---:`, `---`); an added column defaults to
  `---`, a deleted column drops its marker.
- Escaped pipes round-trip: a cell's literal `|` is written
  `\|`; a `|` inside a code span stays unescaped, exactly
  as §3.2 reads it. Cell text is trimmed; newlines typed
  or pasted into a cell collapse to spaces (one row is one
  line).
- Rows are normalised to the header's cell count, as the
  parser reads them: short rows pad with empty cells, extra
  cells drop. Saving an unedited table may therefore
  normalise its spacing — that is the one deliberate
  rewrite, and it happens only on Save.
- A save applies through the normal Markdown edit path
  (debounced live apply, `markdown-change`), so presenter
  place is preserved exactly as for typing.

## Non-goals

- No WYSIWYG editing in the preview, no alignment editing
  UI (markers are preserved, not changed), no multi-line
  cells, no nested tables — the §3.2 grammar is unchanged.
- No new public API: the grid is internal to Markdown
  mode, like the folding editor.
