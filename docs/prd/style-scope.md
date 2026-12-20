# Style scope by position

Status: **implemented, including discoverability** (Samir, 2026-12-19, Q1–Q9 defaults; issue #416). Core scoping and renderer/static parity landed in step 1; step 3 adds Markdown-preview scope chips and the zero-container diagnostic. `panel-class:` is removed with a diagnostic.

## 1. Principle

**Position determines scope.** One comment form, `<!-- class: x y -->`, everywhere. Where it sits decides what it styles:

- **Above a container's delimiter** — scopes to everything that container level holds from there, until the next container of the same or a higher level begins.
- **Inside a container** (after its delimiter, before its content) — scopes to that container only.
- **Above the very first delimiter** — document level: scopes to the whole deck.

One consistent rule across document / section / screen / panel (and columns, §6), replacing today's patchwork of frontmatter deck defaults for classes, the deck → Section → screen cascade, screen `class:` in its reveal comment, `panel-class:` for all panels, the per-panel comment, and Section `class:` inheritance.

## 2. Locked decisions

| # | Decision |
|---|---|
| Q1 | One comment form everywhere: `<!-- class: x y -->`. No `panel-class:` keyword (removed, §8). |
| Q2 | A style comment above the very first delimiter is document level — it scopes to the whole deck. Frontmatter stays for theme/reveal defaults only, not classes. |
| Q3 | Scope ends at the next delimiter of the same **or higher** level. A screen-scope style inside one section does not leak into the next section. |
| Q4 | A comment inside a container, before its content, scopes to that container only. A comment mid-panel scopes to that panel only. |
| Q5 | Multiple scoped styles accumulate outer → inner. Inner wins on CSS conflict by source order in the author's CSS. No removal syntax in v1. |
| Q6 | `<!-- reveal: step; class: x -->` keeps working; its class part obeys position scope. The standalone class comment is the clean form. |
| Q7 | Hard switch pre-1.0, like the asterisk migration: `panel-class:` removed, no aliases, demo/fixtures migrated. Old positions reinterpreted only where meaning is identical. |
| Q8 | Columns free via the same rule: style above `::::` scopes the region, above `:::` scopes the following column. |
| Q9 | Scope must be discoverable: Markdown preview shows active scope, docs teach it with one diagram, diagnostics warn on a scope covering zero containers. |

## 3. Grammar

```ebnf
style-comment := "<!--" ws "class:" ws class-list ws "-->"
class-list    := class-token (ws class-token)*
class-token   := [A-Za-z_-][A-Za-z0-9_-]*
```

- Space-separated tokens (not commas), as today. Invalid tokens are ignored, never an error.
- The comment must be on its own line to carry scope, except the existing inline per-panel form (`* point <!-- class: highlight -->`), which scopes to that panel only (Q4 mid-panel).
- A `class:` key inside a reveal/section marker comment is equivalent to a standalone style comment at that position (Q6).
- Authors supply the CSS (trailing CSS block or attached stylesheet); a class no stylesheet defines is never an error. Avoid the reserved `wd-` prefix except the built-in `wd-theme--*` pins.
- Class values may come from deck variables (`class: {{brand.class}}`), validated per token as today.

## 4. Scope rules

Levels, highest to lowest: **document > section (`****`) > screen (`***`) > panel (`**` / `*` bullet)**, with column region (`::::`) and column (`:::`) between screen and panel (§6).

A style comment's scope is decided by the next structural delimiter after it:

| Position | Scopes to |
|---|---|
| Above the first delimiter of the deck | Whole deck (document) |
| Above a `****` section delimiter | Every screen in that section |
| Above a `***` screen delimiter | Exactly that screen (§5; audit fix 1) |
| Above a `**` panel separator or `*` bullet panel | Every panel in that screen from there until scope ends |
| Inside a section/screen/panel, before content | That container only |
| Mid-panel / inline in a bullet | That panel only |
| Above `::::` | The column region |
| Above `:::` | The following column |

**First-delimiter precedence (audit fix 2):** document wins above the first delimiter, whatever it is (`****` or `***`); first-screen-only goes inside the screen.

"Above" means: the comment is the last non-blank line before the delimiter, or part of a run of style comments immediately preceding it (blank lines between style comments in the run are allowed, §9). A style comment followed by content before any delimiter belongs to the container it sits inside.

### Examples

Document level — every screen wears `brand`:

```markdown
<!-- class: brand -->
****
# Opening
***
# Second screen
```

Section scope — screens in Results wear `showcase`, the next section does not:

```markdown
<!-- class: showcase -->
**** Results
***
# Revenue
***
# Growth
**** Appendix
***
# Detail
```

Screen scope — exactly this screen; there is no from-this-screen-onward run (that is section scope, or repeat the comment). Panel scope is asymmetric — it runs past panel boundaries, because it replaces `panel-class:` (audit fix 1):

```markdown
<!-- class: wd-theme--ocean -->
***
# Ocean screen
***
# Back to deck theme
```

Panel scope — every panel on the screen from the comment onward:

```markdown
***
# One panel, standing out
<!-- class: dimmed -->
* first
* second
```

Inside-container (this screen only) and one panel only:

```markdown
***
<!-- class: hero -->
# Title screen
* point
* <!-- class: highlight --> the key point
```

## 5. Scope termination

A scope opened above a delimiter ends at the next delimiter of the **same or a higher** level:

| Scope opened above | Ends at |
|---|---|
| Document (before first delimiter) | End of deck |
| `****` section | Next `****`, or end of deck |
| `***` screen | Next `***` or `****`, or end of deck |
| `**` / `*` panel | Next `**`/`*` panel boundary at the same level is *not* a terminator for a run started above the first panel — see below; ends at `***` or `****` |
| `::::` region | End of region, `***`, or `****` |
| `:::` column | Next `:::`, end of region, `***`, or `****` |

Panel scope clarification: a style above the first panel of a screen scopes to all panels of that screen (the `panel-class:` replacement). A style above a later panel scopes to that panel and following panels on the screen. In both cases the scope ends at the screen/section boundary, never leaking to the next screen.

Inside-container scope ends with its container by construction.

## 6. Columns

Same rule, no new syntax (Q8): a style comment above `:::: ratio` lands on the region wrapper; above a `:::` separator it lands on the following column wrapper; inside a column before its first panel it scopes to that column only. Panel scope inside a column ends at the column boundary (`:::` is higher than panel).

## 7. Stacking and reveal interaction

- Classes accumulate outer → inner: document, then section, then screen, then panel — appended in that order to the element's class list. On equal CSS specificity the author's later rule wins; the recommended pattern is inner-scope rules later in the stylesheet (the specialization-override pattern the demo already uses).
- No removal/negation syntax in v1 (Q5). To exempt one container, give it its own class and override.
- Reveal markers: `<!-- reveal: step; class: x -->` remains valid; the `class:` part is treated as a style comment at that exact position (Q6). A class never changes reveal; a reveal setting never changes class scope. New decks should prefer the standalone comment.
- Built-in theme pins (`wd-theme--ocean` etc.) work at any scope: a section-scope pin themes every screen in the section; document-scope pin is equivalent to the deck theme. If several theme classes land on one screen, the innermost scope wins; theme order only breaks ties within the same scope (audit fix 4). Only the winning pin is kept on the screen model.
- Static render and Markdown preview apply identical scoping; the preview additionally surfaces it (§9 discoverability).

## 8. Migration

Hard switch pre-1.0 (Q7), no aliases:

| Today | After |
|---|---|
| `panel-class: dimmed` on screen marker | `<!-- class: dimmed -->` above the first panel |
| Section `class:` on `**** Title; class: x` / section comment | `<!-- class: x -->` above the `****` |
| Screen `class:` in reveal comment | Standalone comment above `***` or inside the screen — both exactly this screen; reveal-marker form also still works in place |
| Per-panel `<!-- class: x -->` | Unchanged |
| Frontmatter class defaults (if any) | Document-level comment above the first delimiter |

The demo deck and fixtures migrate in the implementation PR; totals unchanged. A deck still using `panel-class:` gets a diagnostic naming the replacement, and the key is ignored (never silently reinterpreted).

## 9. Discoverability and edge cases

Discoverability (Q9) is a requirement, not polish — an invisible comment carrying scope across many screens can surprise someone editing later:

- Markdown preview shows active scope: a subtle scope chip/gutter on each screen/panel listing inherited classes and where each scope opened.
- Docs (custom-themes guide + demo deck) teach position-scope with one diagram: above = from here, inside = only here.
- Diagnostics warn when a scope covers zero containers (e.g. style above a delimiter at end of deck, or two section scopes with no screens between).

Edge cases, pinned:

- **Blank lines** between a style comment and its delimiter, or between style comments in a run, do not break "above".
- **After content:** a style comment after panel content belongs to that panel / opens a run for following panels by position; headings/screen preamble before the first panel do not break panel-run position — content *inside a panel* does (audit fix 3).
- **Zero-container scope:** diagnostic warning, classes apply nowhere, never an error.
- **Invalid tokens:** ignored individually; valid tokens in the same comment still apply.
- **Fences/quotes/tables/list items:** a class comment inside a fenced code block, blockquote, table, or list item content is literal text, never scope — same literalness rule as structural delimiters. The loose-fence guard applies.
- **Variables:** `class: {{brand.class}}` resolves then validates tokens; an unresolved/empty value applies no classes and follows existing variable diagnostics.
- **Duplicate classes** from nested scopes are de-duplicated, first (outermost) position kept.

## 10. Implementation queue

Split so each step is independently reviewable; spec first (this PR), then:

1. **Core scoping — done** — parser/model position-scope, class lists on deck/section/screen/panel/region/column, `panel-class:` removal + diagnostic, demo/fixtures migrated.
2. **Renderer + static parity** — apply scoped classes in live render and `renderStatic`, theme-pin interaction, budgets/API snapshot.
3. **Discoverability — done** — Markdown preview scope chips (screen + panel, origins labelled outer to inner, preview-only via `renderStatic(deck, { scopeChips: true })`; noscript/export stay clean), zero-container diagnostic (`style-scope-empty` on `Deck.diagnostics`), custom-themes diagram, demo panel pointing at the chips (totals unchanged).

Each step: issue, branch, rigorous tests with differential check, PR to develop.
