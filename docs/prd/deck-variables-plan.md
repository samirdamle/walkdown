# Walkdown deck variables — implementation plan

**Status:** Plan for review. Samir approved the recommended defaults on 2026-12-08.  
**Tracking issue:** [#301 — Plan deck variables with dynamic data wiring](https://github.com/samirdamle/walkdown/issues/301)  
**Feature name:** **Deck variables**  
**Placeholder syntax:** `{{variableName}}` for values; `{{{markdownBlock}}}` for embedded Markdown content.

## 1. Executive summary

Deck variables turn a Walkdown Markdown file into a reusable, data-bound template. The same deck can be personalised for a customer, wired to live metrics, restyled by changing a theme/class/stylesheet, or recomposed by embedding different content blocks — without rewriting the Markdown.

The design principle is **everything can be dynamic, but every context is resolved safely**:

- `{{customer.name}}` inserts an escaped, formatted value.
- `{{{introMarkdown}}}` embeds a Markdown fragment that is parsed as Walkdown content.
- Variables may appear in text, headings, links, images, notes, frontmatter, markers, classes, backgrounds, CSS, stylesheet lists, and embedded content.
- Code spans and code blocks stay literal by default, so code samples and documentation about placeholders do not accidentally become templates.
- The core remains data-source agnostic and zero-dependency. Hosts, React props, URL parameters, JSON endpoints, forms, files, or live streams supply values through adapters.
- Live updates preserve the presenter's place, zoom, blank/pause state, and focus wherever the underlying screen/panel still exists.

Architecturally, this is a **context-aware template compiler** in `@walkdown/core`, not naive string substitution and not a general-purpose expression language. It scans placeholders with their Markdown/frontmatter/CSS context, validates and encodes each resolved value for that context, splices explicit Markdown fragments, then feeds the resolved deck through the existing parser. The renderer gains a variables API and an update path that does not reset the presentation.

## 2. Goals

1. **Reusable decks:** one Markdown template renders correctly for many audiences, customers, products, regions, or scenarios.
2. **Live data:** values can change while presenting, including metrics, status, theme, stylesheets, and content blocks.
3. **Everything dynamic:** content, structure, styling, stylesheet attachment, and embedded blocks are all in scope.
4. **Safe by construction:** values are untrusted data, never code. No `eval`, no arbitrary JavaScript expressions, no raw HTML injection.
5. **Author-friendly:** placeholders are readable in Markdown; declarations are optional; diagnostics name the variable, context, and source location.
6. **Host-friendly:** a small, typed API for the web component and, later, React/desktop/mobile/editor surfaces.
7. **Compatible:** existing decks keep working; `parseDeck` remains available; literal placeholders can be escaped.
8. **Exportable:** a resolved snapshot can be printed, exported, or rendered statically with a reproducible value manifest.

## 3. Non-goals

- A general templating language with arbitrary expressions, functions, or JavaScript evaluation.
- Core-owned network fetching, authentication, secret storage, or data-source credentials.
- Raw HTML injection from variable values.
- Replacing CSS custom properties: deck variables can set theme values and stylesheet lists, while CSS variables remain the styling mechanism inside stylesheets.
- A visual data-binding builder in the first release. The data model must support one later; the builder itself is a later phase.

## 4. Author experience

### 4.1 A personalised, live deck

```markdown
---
title: "{{customer.name}} quarterly review"
theme: "{{brand.theme}}"
stylesheets: "{{brand.stylesheets}}"
variables:
  customer:
    type: object
    label: Customer
  revenue:
    type: number
    label: Revenue
    format: currency:USD
    required: true
  brand:
    type: object
    label: Brand
  intro:
    type: markdown
    label: Introduction
    default: |
      ## Welcome

      - What changed
      - What happens next
---

# {{customer.name}}

- Revenue is {{revenue}}.
- Health is {{customer.health | title}}.
- [Open the account]({{customer.url}})

---

{{{intro}}}

---

<!-- reveal: step; class: {{brand.sectionClass}}; background: {{brand.background}} -->

# Next steps

- Owner: {{owner.name}}
- Due: {{dueDate | date}}
```

The host supplies values:

```js
deck.variables = {
  customer: { name: 'Acme', health: 'green', url: 'https://example.com/acme' },
  revenue: 1250000,
  brand: {
    theme: 'ocean',
    stylesheets: ['./acme-theme.css'],
    sectionClass: 'acme',
    background: '#0B2545',
  },
  owner: { name: 'Samir' },
  dueDate: '2026-12-31',
};

// Later, while presenting:
deck.setVariable('revenue', 1310000);
deck.updateVariables({ customer: { health: 'amber' } });
```

### 4.2 Dynamic styling

Variables can drive the theme, classes, CSS values, and stylesheet attachment:

```markdown
---
theme: "{{brand.theme}}"
stylesheets:
  - ./base.css
  - "{{brand.stylesheet}}"
---
```

```css
.wd-deck {
  --wd-color-accent: {{brand.accent}};
}
.wd-screen.{{brand.sectionClass}} .wd-panel {
  border-color: {{brand.accent}};
}
```

A variable may also supply a whole stylesheet list or a CSS fragment:

```markdown
---
stylesheets: "{{brand.stylesheets}}"
---
```

```css
{{{brand.extraCss}}}
```

CSS fragments are sanitised with the same rules as deck CSS before injection. Stylesheet URLs keep the existing rules: relative paths resolve against the deck URL; remote stylesheets must be `https`.

### 4.3 Embedded content blocks

Triple braces embed Markdown:

```markdown
{{{executiveSummary}}}
```

At a block boundary, the fragment may contain panels, screens, and sections. Inline, it is parsed as inline Markdown:

```markdown
The result was {{{resultSummary}}} this quarter.
```

The fragment's own placeholders are resolved recursively, with cycle and depth limits. Raw HTML inside a fragment is not blessed: it goes through the same Markdown rendering and link-safety rules as authored deck content.

## 5. Syntax

### 5.1 Value placeholders

```markdown
{{name}}
{{ customer.name }}
{{items[0].title}}
{{revenue | currency:USD}}
{{dueDate | date}}
{{nickname | default:"Guest"}}
```

Rules:

- Double braces are required. Single-brace `{name}` is ordinary text.
- Whitespace inside the braces is insignificant.
- A path is dot-separated identifiers with optional array indexes: `customer.name`, `items[0].title`, `items.0.title`.
- Identifiers use letters, digits, `_`, and `$`, and must not start with a digit. Kebab-case names are not paths; use camelCase.
- Formatters are a small safe set, chained left to right: `number`, `currency:USD`, `percent`, `date`, `time`, `datetime`, `upper`, `lower`, `title`, `default:"…"`, `join:", "`, and `json` for diagnostics/export only.
- No arbitrary expressions, arithmetic, function calls, or property access outside the supplied value tree. Computed values are supplied by the host in v1; declarative computed variables are a later phase.

### 5.2 Markdown placeholders

```markdown
{{{introMarkdown}}}
```

- Triple braces mean: this value is Markdown content, parse it.
- The value must be a string. Non-strings produce a diagnostic and render nothing for that fragment.
- Block position can introduce panels/screens/sections. Inline position can introduce inline formatting and links, not new panels.
- Nested placeholders inside the fragment resolve against the same value tree.

### 5.3 Escaping and code

- `\{{name}}` renders the literal text `{{name}}`.
- `\{{{name}}}` renders the literal text `{{{name}}}`.
- Placeholders inside inline code and fenced code blocks are literal by default.
- A later opt-in may allow placeholders in code for generated code samples, but it must be explicit because documentation and code decks commonly contain brace syntax.

### 5.4 Logic blocks (later phase)

The syntax reserves Mustache-style block forms for a later phase:

```markdown
{{#if customer.isEnterprise}}
- Enterprise support is included.
{{/if}}

{{#each milestones}}
- {{title}} — {{date | date}}
{{/each}}
```

These are not required for the first release. The compiler's scanner and identity model must not paint us into a corner that prevents them.

## 6. Declarations and defaults

Declarations are optional. Undeclared placeholders are auto-discovered. A frontmatter `variables:` map adds types, defaults, labels, validation, formatting, and editor metadata:

```yaml
variables:
  customer:
    type: object
    label: Customer
    description: Account shown throughout the deck
  revenue:
    type: number
    label: Revenue
    format: currency:USD
    required: true
    min: 0
  brandTheme:
    type: enum
    values: [light, dark, ocean, rose, terracotta]
    default: ocean
  stylesheets:
    type: stylesheet-list
    default: []
  intro:
    type: markdown
    default: |
      ## Welcome
```

Supported declaration types:

- `string`, `number`, `boolean`, `date`, `enum`
- `object`, `array`, `any`
- `url`, `color`, `class-list`, `stylesheet-list`
- `markdown`, `css`

Declaration fields: `type`, `label`, `description`, `default`, `required`, `format`, `values` (for `enum`), `min`/`max` (numbers), and `pattern` (strings, validated safely).

The current frontmatter reader is a deliberately minimal YAML subset. This plan extends it only as far as declarations need: nested maps, scalar lists, quoted strings, numbers, booleans, null, and block scalars for Markdown/CSS defaults. No YAML anchors, tags, or arbitrary YAML features, and no new runtime dependency in core.

Value precedence, highest first:

1. Explicit host updates (`setVariable` / `updateVariables`).
2. Host-supplied initial values (`variables` property / React prop).
3. Adapter values (URL, JSON, form, file, stream), in adapter registration order.
4. Frontmatter declaration defaults.
5. Formatter `default:` fallback at the placeholder site.

## 7. Where placeholders may appear

| Context | Example | Resolution rule |
| --- | --- | --- |
| Text, headings, notes | `Revenue is {{revenue}}` | Formatted, then Markdown-escaped so the value cannot create structure, links, or HTML |
| Link/image destination | `[Open]({{customer.url}})` | Whole-URL validation and existing link allowlist; partial URLs are percent-encoded |
| Alt text / link title | `![{{chart.alt}}](chart.png)` | Attribute-escaped; cannot break out of the attribute |
| Frontmatter scalars | `theme: "{{brand.theme}}"` | Coerced and validated for the target key; invalid theme falls back as today |
| Frontmatter lists | `stylesheets: "{{brand.stylesheets}}"` | String becomes one item; string array flattens in order |
| Section/screen/panel markers | `class: {{brand.class}}` | Class tokens validated; numeric/enum marker values coerced and clamped as today |
| Backgrounds | `background: {{brand.background}}` | Classified as colour or image by the existing background rules |
| CSS values | `--wd-color-accent: {{brand.accent}}` | Validated/escaped for CSS value context, then stylesheet sanitised |
| CSS selectors | `.wd-screen.{{brand.class}}` | Identifier-validated; invalid selector fragment drops the rule with a diagnostic |
| CSS fragments | `{{{brand.extraCss}}}` | Parsed as CSS text and sanitised before injection |
| Markdown fragments | `{{{intro}}}` | Parsed as Walkdown Markdown; may add panels/screens/sections at block boundaries |
| Code spans/blocks | `` `{{name}}` `` | Literal by default |

Everything dynamic does not mean everything is a string splice. Each context has an encoder and validator. That is the difference between a template system and an injection vulnerability.


## 8. Core architecture

### 8.1 Current shape

Today `@walkdown/core` is a zero-dependency parser/model/layout package. `parseDeck(markdown)` produces a fully resolved `Deck` model; `@walkdown/renderer` consumes that model, owns Shadow DOM rendering, fetches external stylesheets, sanitises inline CSS, and must not re-resolve parser defaults. `loadDeck` is a new-presentation operation: it resets walk state, pause, blank, pending jump, and the presentation timer.

Deck variables must respect that split:

- **Core** owns template scanning, declarations, value resolution, diagnostics, and compilation to a resolved `Deck`.
- **Renderer** owns live value state, DOM updates, stylesheet loading/diffing, state preservation, and events.
- **Adapters/hosts** own data access: fetching, auth, polling, streams, forms, files, and secrets.

### 8.2 New core module: template compiler

Add a variables/template layer to core, conceptually:

```ts
export type DeckVariableValue =
  | string | number | boolean | null
  | DeckVariableValue[]
  | { [key: string]: DeckVariableValue };

export interface VariableDeclaration {
  type?: VariableType;
  label?: string;
  description?: string;
  default?: DeckVariableValue;
  required?: boolean;
  format?: string;
  values?: string[];
  min?: number;
  max?: number;
  pattern?: string;
}

export interface VariableDiagnostic {
  code: string;
  severity: 'error' | 'warning' | 'info';
  path?: string;
  message: string;
  source?: { start: number; end: number; line: number; column: number };
  context?: string;
}

export interface DeckTemplate {
  source: string;
  declarations: Record<string, VariableDeclaration>;
  placeholders: PlaceholderRef[];
  diagnostics: VariableDiagnostic[];
}

export interface ResolvedDeck {
  deck: Deck;
  values: Record<string, DeckVariableValue>;
  diagnostics: VariableDiagnostic[];
  dependencies: string[];
}

export function parseDeckTemplate(markdown: string): DeckTemplate;
export function resolveDeck(
  template: DeckTemplate,
  values?: Record<string, DeckVariableValue>,
  options?: ResolveOptions,
): ResolvedDeck;
export function compileDeck(
  markdown: string,
  values?: Record<string, DeckVariableValue>,
  options?: ResolveOptions,
): ResolvedDeck;
```

`parseDeck` stays unchanged for existing callers. `compileDeck` is the one-call convenience path; `parseDeckTemplate` + `resolveDeck` is the live-update path because the template is scanned once and resolved many times.

### 8.3 Compilation pipeline

1. **Split regions:** frontmatter, body Markdown, and the trailing inline CSS block.
2. **Parse declarations first:** the `variables:` map is static metadata. Declaration defaults are literals; they do not reference other variables in v1.
3. **Scan placeholders with context:** frontmatter value/list, marker parameter, text, heading, link/image destination, alt/title, notes, CSS selector/value/fragment, Markdown fragment, code (literal).
4. **Resolve values:** merge defaults, adapter values, and host values by precedence; validate against declarations; format scalars; collect diagnostics instead of throwing.
5. **Encode per context:** Markdown-escape text values, validate URLs, validate class/CSS identifiers, coerce frontmatter/marker values, sanitise CSS fragments later in the renderer, and splice Markdown fragments as content.
6. **Parse resolved deck:** feed the resolved Markdown/frontmatter/CSS through the existing parser so reveal cascade, panels, sections, layout inputs, and static rendering keep one implementation.
7. **Attach identity and provenance:** map resolved sections/screens/panels back to template source identities where possible; return dependencies and diagnostics for the renderer/editor.

Why not naive preprocessing? Replacing `{{name}}` in the raw string and calling `parseDeck` is smaller, but it lets a text value inject screens, links, HTML, CSS, or marker parameters; breaks code samples; loses diagnostics; and makes identity/state preservation guesswork. Why not placeholders only in the parsed model? That is safer for text, but cannot make frontmatter, stylesheet lists, markers, CSS, or structure dynamic. The hybrid compiler is the simplest design that satisfies “everything could be dynamic” without giving up safety.

### 8.4 Identity and state preservation

Dynamic structure needs stable identity. The template compiler assigns source identities to sections, screens, and panels:

- Authored content: derived from source position plus an optional explicit marker `id:` when authors need durability across edits.
- Embedded fragments: identity includes the placeholder path and fragment-local position.
- Repeated content (later phase): identity includes the item key when available, otherwise the index.

On a live update, the renderer captures the current screen/panel identity, step, zoom, blank state, pause state, timer origin, focus target, and hash. After resolving the new deck it restores by identity; if the current screen/panel disappeared, it falls back to the nearest previous surviving screen, then clamps. Hash updates must not trigger a navigation animation or steal focus.

### 8.5 Dependency tracking and performance

`resolveDeck` returns the variable paths the deck depends on. The renderer coalesces rapid updates, skips no-op value changes, and re-resolves only when a depended-on path changes. Phase 1 may recompile the whole deck per accepted update, but it must benchmark against the demo deck and a large synthetic deck. If full recompilation is too slow for live metrics, the dependency index is the seam for incremental invalidation by context/screen/stylesheet.

## 9. Renderer API

The `<walkdown-deck>` element gains a variables surface while keeping existing attributes/properties:

```ts
interface WalkdownDeckElement {
  variables: Record<string, DeckVariableValue>;
  readonly variableDeclarations: Record<string, VariableDeclaration>;
  readonly variableDiagnostics: VariableDiagnostic[];
  setVariable(path: string, value: DeckVariableValue): void;
  updateVariables(values: Record<string, DeckVariableValue>): void;
  clearVariables(): void;
}
```

Semantics:

- Setting `variables` replaces host-supplied values.
- `updateVariables` merges plain objects recursively and replaces arrays/scalars.
- `setVariable('customer.health', 'amber')` sets one path, creating intermediate objects.
- Setting `markdown` or `src` keeps current host values and resolves the new template against them.
- A declarative `variables` attribute containing JSON is supported for simple embedding; the property is preferred for large or sensitive values.
- Events: `variables-change` after an accepted update, with changed paths; `variables-diagnostics` when diagnostics change. Events do not carry secret values by default.
- Variable updates use an internal apply-resolved-deck path, not `loadDeck`, so they do not reset state, timer, blank, pause, or hash.

React, when built, mirrors this as controlled props:

```tsx
<Walkdown
  markdown={template}
  variables={values}
  onVariablesChange={...}
  onVariableDiagnostics={...}
/>
```

## 10. Dynamic styling and stylesheets

Dynamic styling has four levers, in increasing power:

1. **Theme variable:** `theme: "{{brand.theme}}"` selects a built-in theme. Host `theme` attribute still wins over frontmatter, as today.
2. **Classes:** marker classes resolve from variables and are token-validated.
3. **CSS values/selectors/fragments:** placeholders in the inline CSS block resolve, then the whole stylesheet is sanitised.
4. **Stylesheet attachment:** the resolved `stylesheets` list can change live.

The stylesheet loader becomes a small manager:

- Diff old vs new resolved lists; keep unchanged sheets applied.
- Cache by resolved URL; abort superseded fetches; ignore stale completions.
- Preserve listed cascade order regardless of fetch completion order.
- Keep the last good sheet on fetch failure; log a diagnostic; never blank the deck.
- Sanitise external stylesheet CSS with the same presentation-only rules as inline CSS. This is a deliberate hardening step because variable-supplied stylesheet URLs/CSS are untrusted input.
- Relative URLs resolve against the deck URL; remote URLs must be `https`; `http:`, `data:`, and `blob:` stylesheet URLs remain ignored.

## 11. Dynamic content and structure

Embedded Markdown is the structural lever. A fragment can add a panel, a screen, or a whole section depending on where the placeholder sits. The compiler must define placement precisely:

- A triple-brace placeholder alone in a block is a block splice.
- A triple-brace placeholder inside a paragraph/list item is an inline splice and cannot create panels.
- A fragment containing `---` creates screens only when spliced at block level.
- A fragment containing section/reveal markers is honoured only at block level and only where those markers are legal in authored decks.
- Recursion depth and total expanded size are capped; cycles produce diagnostics and render the last good fragment or nothing, never an infinite loop.

Async content is host-supplied: an adapter fetches Markdown and calls `setVariable`. Core does not fetch content. While a fragment is loading, the previous fragment remains visible; first load uses the declaration default or an empty fragment with a diagnostic.

## 12. Data wiring adapters

Adapters are thin helpers outside core. Each adapter produces values and calls the renderer API; none bypass validation or diagnostics.

Planned adapters, in order:

1. **Host object / React props:** the primary API.
2. **URL query:** `?customer=Acme&revenue=1250000`, coerced using declarations. Never put secrets in URLs.
3. **JSON endpoint:** fetch once or poll with backoff, abort, last-good values, and visible diagnostics. Host supplies URL/headers/auth.
4. **Form binding:** editor or host form fields generated from declarations.
5. **Stream:** Server-Sent Events/WebSocket messages mapped to `updateVariables`; host owns reconnection and auth.
6. **File/local data:** desktop/mobile apps read local JSON/Markdown/CSS and push values; offline decks keep last-good snapshots.

## 13. Security, privacy, and accessibility

Threat model: the deck template may be trusted, but variable values may come from a customer record, an API, a URL, or audience input. Treat values as untrusted.

- No `eval`, no arbitrary expressions, no prototype-chain access (`__proto__`, `constructor`, and `prototype` paths are rejected).
- Text values are escaped; Markdown fragments are parsed as Markdown, not injected as HTML; link/image/video/background/stylesheet URLs keep existing allowlists.
- CSS fragments and external sheets are sanitised; deck CSS still cannot hide screens/panels or change step count by presentation alone.
- Diagnostics and events name paths and error codes, not raw secret values. Export manifests can hash or redact values.
- Dynamic updates must not steal focus, reset scroll unexpectedly, or announce every metric change. Screen-reader announcements are opt-in and rate-limited.
- Reduced-motion behaviour is unchanged: value changes do not introduce new animation by default.

## 14. Export, print, offline, and static rendering

Exports use a resolved snapshot:

- `compileDeck(markdown, values)` produces the resolved `Deck`; existing `renderStatic(deck)` then works unchanged.
- HTML/PDF export records a manifest: template hash, value hash or redacted values, timestamp, diagnostics, and Walkdown version.
- Strict export can fail on required/missing/invalid variables; normal presenting degrades with diagnostics and last-good/default values.
- Offline/desktop/mobile decks store the last good values with the deck so a reopened presentation is not blank.


## 15. Editor, desktop, and mobile implications

The editor should treat declarations as the contract:

- Placeholder autocomplete from declarations and auto-discovered paths.
- A variables panel generated from declarations: label, type, default, required, validation, sample values.
- Inline diagnostics for unknown paths, type mismatches, invalid URLs/classes/CSS, and unresolved required variables.
- Preview data sets (for example “Acme”, “Enterprise”, “Live metrics”) that can be switched without editing Markdown.
- Data-source connectors later: URL, JSON endpoint, local file, form, stream. Credentials stay in the app/host, never in the deck file.

Desktop/mobile presenting uses the same renderer API. Editing is secondary to presenting on mobile; variable forms should be tablet/desktop-first, with phone presenting consuming values supplied by the host or last-good snapshot.

## 16. Compatibility and migration

- Existing decks without placeholders render identically.
- `parseDeck(markdown)` remains the non-template API. `compileDeck` and the element's `markdown`/`src` paths recognise placeholders.
- Literal `{{...}}` in prose becomes a placeholder; authors escape it as `\{{...}}`. Code spans/blocks are already literal.
- Unknown variables do not throw. In authoring/preview they are visibly diagnosed; in presenting they use defaults/last-good values or render empty for that placeholder, with diagnostics available to the host.
- The demo deck gains a dynamic example only after the core/renderer phases land, so the live demo does not promise unfinished behaviour.

## 17. Testing strategy

Testing follows the existing gates: core unit tests, renderer unit tests, typecheck/build, token/noscript checks, CI, and Playwright interaction tests.

Required coverage:

- **Scanner/parser:** placeholders in every context; escapes; code literalness; malformed placeholders; frontmatter declarations; nested paths/indexes; formatters; diagnostics with source ranges.
- **Resolution:** precedence, defaults, required/type validation, enum/url/color/class/stylesheet validation, Markdown fragments, recursion/cycle caps, dependency lists.
- **Security:** HTML/Markdown injection, `javascript:` URLs, CSS hiding/animation attacks, selector injection, prototype pollution paths, oversized values/fragments, stylesheet scheme attacks.
- **Renderer:** live scalar updates, theme/class/CSS changes, stylesheet add/remove/reorder/failure, content insertion/removal, state/focus/hash preservation, events, diagnostics.
- **Playwright:** real browser updates while presenting, dynamic stylesheet application, structural insertion before/after current screen, keyboard navigation after updates, phone viewport.
- **Export/static:** resolved snapshot, manifest, strict-mode failure, redaction.
- **Performance:** compile/update benchmarks for the demo deck and a large synthetic deck; update coalescing; no layout thrash on metric-only changes.
- **Differential checks:** for each phase, reverting the new code should fail the new tests; a green run alone is not evidence.

## 18. Implementation phases

### Phase 0 — Spec and fixtures

- Add the deck-variables section to `docs/spec.md`: syntax, declarations, contexts, resolution, diagnostics, security, renderer API, stylesheet behaviour, export snapshot.
- Add fixture decks for personalised text, dynamic theme/stylesheets, embedded Markdown, invalid values, and literal placeholders.
- Acceptance: spec reviewed; fixtures encode the defaults Samir approved; no implementation code yet.

### Phase 1 — Core compiler MVP

- Placeholder scanner with contexts and escapes; declarations/defaults; path resolution; safe formatters; diagnostics; `parseDeckTemplate`, `resolveDeck`, `compileDeck`.
- Resolve text/headings/notes, URLs/alt/title, frontmatter, markers/classes/backgrounds, CSS values/selectors, and stylesheet lists.
- Acceptance: core tests green; existing `parseDeck` behaviour unchanged; security tests for injection contexts pass.

### Phase 2 — Renderer live updates

- Element `variables` property/attribute, `setVariable`, `updateVariables`, diagnostics/events.
- Apply-resolved-deck path preserving state/focus/hash/timer/blank/pause.
- Dynamic theme/classes/inline CSS; stylesheet manager with diff/cache/abort/order/last-good/sanitisation.
- Acceptance: renderer + Playwright tests green; metric/theme/stylesheet updates while presenting do not reset position.

### Phase 3 — Embedded content and structural dynamics

- Triple-brace Markdown fragments, recursion/cycle/size caps, source identity mapping, structural insert/remove/reorder with state preservation.
- Async fragment handling through host-supplied values and last-good rendering.
- Acceptance: content blocks can add/remove panels/screens/sections live; current position survives by identity or nearest-surviving fallback.

### Phase 4 — Logic, adapters, and React

- Conditional/repeat blocks and computed variables, if still wanted after Phases 1–3 prove the model.
- URL-query and JSON/polling adapters; stream adapter pattern; React `variables` prop and callbacks.
- Acceptance: adapters cannot bypass validation; React controlled updates preserve state like the web component.

### Phase 5 — Editor, desktop/mobile, export, docs

- Variables panel, autocomplete, diagnostics, preview data sets, data-source connectors.
- Export snapshot/manifest/redaction; offline last-good values.
- Update README, custom-themes guide, demo deck/example, and author documentation.
- Acceptance: an author can discover, declare, preview, wire, present, and export a dynamic deck without reading source code.

## 19. Proposed issue split

After Samir approves this plan, split implementation into issues in dependency order:

1. Spec: deck variables syntax, declarations, contexts, diagnostics, security.
2. Core: placeholder scanner, declarations, path resolution, formatters, diagnostics.
3. Core: context-aware compiler for text/URLs/frontmatter/markers/CSS/stylesheet lists.
4. Renderer: variables API and state-preserving live updates.
5. Renderer: dynamic stylesheet manager and uniform CSS sanitisation.
6. Core/renderer: Markdown fragment embedding and structural identity/state preservation.
7. Adapters: URL query and JSON/polling helpers.
8. React: `variables` prop, diagnostics, and change callbacks.
9. Editor/desktop/mobile: variables panel, preview data, connectors, offline snapshot.
10. Export/docs/demo: snapshot manifest, guide updates, dynamic example deck.

Each issue follows the standing SOP: spec first, issue, branch/worktree, implementation, PR to `develop`, Samir merges. Deploy PRs still need Samir's word.

## 20. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Injection through values | Context-aware encoding/validation; no raw HTML; CSS/URL sanitisation; security tests |
| Structural updates lose presenter's place | Source identities, nearest-surviving fallback, focus/hash preservation, Playwright tests |
| Stylesheet races or flashes | Diff/cache/abort, listed-order application, last-good sheets, diagnostics |
| Frontmatter YAML scope creep | Constrained subset only; no anchors/tags; core stays zero-dependency |
| Live updates thrash layout | Dependency tracking, coalescing, no-op skipping, benchmarks, incremental invalidation seam |
| Existing decks with literal `{{...}}` | Code stays literal; `\{{...}}` escape; diagnostics make the change visible |
| Secrets leak through URLs/events/exports | Host-owned auth; events/diagnostics omit raw values; export redaction/hash manifest |
| Template language grows into a programming language | Safe formatters only; logic blocks phased; no arbitrary expressions |

## 21. Alternatives considered

- **Naive string substitution before `parseDeck`:** smallest code, rejected because values could inject structure/CSS/HTML and diagnostics/identity would be poor.
- **Mustache/Handlebars dependency:** familiar syntax, rejected because core is zero-dependency and generic templating does not know Walkdown contexts, markers, stylesheet rules, or state preservation.
- **JavaScript expressions in placeholders:** powerful, rejected for security, determinism, exportability, and authoring complexity.
- **Model-only placeholders after parsing:** safe for text, rejected because frontmatter, stylesheet attachment, CSS, and structure could not be dynamic.
- **Single braces `{name}`:** shorter, rejected because it collides with CSS/JSON/code/prose and is less recognisable as a template placeholder.

## 22. Numbered assumptions, recommendations, and decisions

### Assumptions

- **VA1:** The primary value is reusable, data-bound decks; live dashboards are an important use case but not the only one.
- **VA2:** Hosts can supply JSON-like values; core does not need to fetch or authenticate data.
- **VA3:** Authors prefer readable Markdown placeholders over a separate binding file for common cases.
- **VA4:** Structural dynamics are desired, but they can be phased after scalar/styling dynamics prove the compiler.

### Recommendations

- **VR1:** Name the feature **deck variables**; use `{{variableName}}` and `{{{markdownBlock}}}`.
- **VR2:** Build a context-aware compiler in core; do not do naive string substitution.
- **VR3:** Keep core zero-dependency and data-source agnostic; adapters live outside core.
- **VR4:** Sanitise all deck CSS layers uniformly once stylesheet attachment is variable-driven.
- **VR5:** Preserve presenter state by identity, not by screen index alone.
- **VR6:** Phase logic blocks and editor connectors after the compiler/renderer foundation.

### Decisions approved by Samir's “Defaults”

- **VD1:** Everything can be dynamic: content, styling, stylesheet attachment, embedded blocks, and structure.
- **VD2:** Double-brace placeholders; triple braces for Markdown content; code stays literal by default.
- **VD3:** Frontmatter defaults plus host API first; URL/API/editor adapters later.
- **VD4:** Live updates from the start through the host API, preserving current screen/step.
- **VD5:** JSON-like values, dot paths, safe formatters; no arbitrary JavaScript expressions.
- **VD6:** Escaped values by default; Markdown only through explicit triple braces.
- **VD7:** Auto-discovered variables with optional declarations; diagnostics instead of hard failures while presenting.
- **VD8:** Core/renderer and host API first; React next; desktop/mobile editor wiring after.
- **VD9:** Values are untrusted; hosts own fetching, auth, and secrets.
- **VD10:** Exports snapshot resolved values with a manifest; strict export may fail on unresolved required variables.

## 23. Open questions for plan review

No blocking questions remain if the defaults stand. The review questions are whether Samir wants any default changed before implementation issues are split:

1. Should logic blocks (`{{#if}}`, `{{#each}}`) move earlier than Phase 4?
2. Should placeholders in code be opt-in from the first release for generated code samples?
3. Should the plan be filed in `docs/prd/` and implementation issues split immediately after approval?
