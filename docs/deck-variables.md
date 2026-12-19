# Deck variables — dynamic Walkdown decks

Deck variables turn a Markdown deck into a reusable, data-bound
template: the same deck can be personalised for an audience,
wired to live values, restyled by changing a theme, class, CSS
value, or stylesheet list, or recomposed by embedding different
Markdown blocks — without rewriting the deck. Everything can be
dynamic, but every context is resolved safely: a placeholder is
never a raw string splice, and values are treated as untrusted
data, never code.

The working example is
[`examples/dynamic-deck.md`](../examples/dynamic-deck.md). It
renders from its declaration defaults with no host code, and the
test suite compiles it strict-clean and re-renders it from
supplied values, so this guide cannot drift from the shipped
behaviour. The normative contract is
[`docs/spec.md`](spec.md) §12.

## Placeholders

```markdown
{{customer.name}}
{{revenue | currency:USD}}
{{{intro}}}
```

- `{{path}}` inserts a formatted, escaped value. Paths are
  dot-separated with optional array indexes
  (`items[0].title`). Single braces `{name}` are ordinary text.
- `{{{path}}}` embeds a Markdown string. Alone in a block it
  may add panels, screens, and sections; inline it stays inline.
- `\{{name}}` renders the literal text `{{name}}`. Placeholders
  inside code spans and fenced code blocks stay literal.
- Safe formatters: `number`, `currency:<code>`, `percent`,
  `date`, `time`, `datetime`, `upper`, `lower`, `title`,
  `default:"…"`, `join:", "`, and `json`. There are no
  expressions, conditionals, or function calls.

Placeholders work in text, headings, notes, link/image
destinations and titles, frontmatter (`theme:`,
`stylesheets:`), section/screen/panel markers (`class:`,
`background:`), and the trailing CSS block (values, selectors,
and `{{{cssFragment}}}` fragments). Each context validates and
encodes the value for that context: a text value cannot create
screens, links, or HTML; a URL value keeps the link allowlist;
a class value must be valid class tokens; dynamic CSS is
sanitised with the same presentation-only rules as authored CSS
(see [`docs/custom-themes.md`](custom-themes.md)).

## Declarations and defaults

Declarations are optional — undeclared placeholders are
auto-discovered — but declaring variables gives you defaults,
validation, labels for the editor panel, and strict export:

```yaml
variables:
  customer:
    type: object
    label: Customer
    default:
      name: Acme
      health: green
  revenue:
    type: number
    label: Revenue
    format: currency:USD
    required: true
    default: 1250000
  intro:
    type: markdown
    default: |
      ## Welcome {{customer.name}}

      - What changed
```

Types: `string`, `number`, `boolean`, `date`, `enum`,
`object`, `array`, `any`, `url`, `color`, `class-list`,
`stylesheet-list`, `markdown`, `css`. Fields: `type`, `label`,
`description`, `default`, `required`, `format`, `values`
(enum), `min`/`max`, `pattern`.

Value precedence, highest first: explicit host updates
(`setVariable` / `updateVariables`), host-supplied initial
values, adapter values in registration order, declaration
defaults, then a formatter `default:` fallback.

Missing or invalid values never blank the deck while
presenting: they degrade (fallback, last-good, or empty) and
produce structured diagnostics naming the path and context,
never raw secret values.

## Supplying values

In the browser, set values on the element; updates preserve
the presenter's screen, step, zoom, focus, and hash, including
when a fragment adds or removes screens:

```ts
const el = document.querySelector('walkdown-deck');
el.markdown = templateMarkdown;
el.variables = { customer: { name: 'Globex' }, revenue: 2500000 };
el.setVariable('customer.health', 'amber');
el.addEventListener('variables-diagnostics', (event) => {
  console.log(event.detail.diagnostics);
});
```

Adapters supply values from outside core: URL query and JSON
fetch/polling from `@walkdown/renderer/adapters`, the React
`variables` prop from `@walkdown/react`, and the editor panel,
preview data sets, connectors, and offline snapshot from
`@walkdown/renderer/editor`. Hosts own fetching, auth, and
secrets; credentials never belong in the deck file or in URLs.

## Export: resolved snapshot + manifest

Static, HTML, and print/PDF export resolve the template once
against a value snapshot and render the resolved deck:

```ts
import { exportDeckSnapshot, DeckExportError } from '@walkdown/core/export';

const { html, manifest } = exportDeckSnapshot(markdown, values, {
  strict: true,
});
```

`html` is the linear static render of the resolved deck (the
same output the no-JS `<noscript>` path embeds); embed it in a
page or print it to PDF. `manifest` records
`format: 'walkdown.deck-export/v1'`, the Walkdown version, an
export timestamp, the SHA-256 template hash, diagnostics,
dependencies, and deck totals (sections/screens/panels/steps).

Value recording is controlled by `manifestValues`:

- `'hash'` (default) — only `valuesHash`, the SHA-256 of the
  canonical redacted effective values.
- `'redacted'` — the hash plus the redacted values.
- `'none'` — neither.

Credential-looking paths (`apiToken`, `customer.password`, …)
and any host-named `secretPaths` are removed before hashing or
embedding, in every mode, so rotating a secret does not change
the values hash and no secret reaches the manifest. Name any
secret whose path does not look credential-bearing:

```ts
exportDeckSnapshot(markdown, values, {
  manifestValues: 'redacted',
  secretPaths: ['internalNote'],
  exportedAt: new Date(), // inject for reproducible exports
});
```

With `strict: true`, an error or missing-variable diagnostic — required, missing,
invalid, malformed, or unsafe input — throws `DeckExportError`
carrying the secret-free `diagnostics` and the `manifest` that
would have been recorded, so strict output never retains an
unresolved placeholder. Without `strict`, export degrades
exactly as presenting does and records the diagnostics in the
manifest. Literal braces from escapes and code spans are
content, not unresolved placeholders, and pass strict export.
