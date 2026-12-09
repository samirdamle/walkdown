---
title: "{{customer.name}} quarterly review"
theme: "{{brand.theme}}"
stylesheets: "{{brand.stylesheets}}"
variables:
  customer:
    type: object
    label: Customer
    default:
      name: Acme
      health: green
      url: https://example.com/acme
  revenue:
    type: number
    label: Revenue
    format: currency:USD
    required: true
    default: 1250000
  brand:
    type: object
    label: Brand
    default:
      theme: ocean
      stylesheets:
        - ./walkdown-theme.css
      accent: "#20B2AA"
      class: acme
  intro:
    type: markdown
    label: Introduction
    default: |
      ## Welcome {{customer.name}}

      - What changed
      - What happens next

      ---

      # Embedded screen

      - This screen came from a Markdown fragment.
  summary:
    type: markdown
    label: Summary
    default: "**strong growth**"
---

<!-- section: Review -->

# {{customer.name}}

- Revenue is {{revenue}}.
- Health is {{customer.health | title}}.
- The result was {{{summary}}} this quarter.
- [Open the account]({{customer.url}})
- Code stays literal: `{{customer.name}}`
- Escaped braces stay literal: \{{customer.name}}

---

{{{intro}}}

---

<!-- reveal: step; class: {{brand.class}} -->

# Next steps

- Theme, stylesheet, accent, and this screen's class come from variables.
- Change the values and the same deck re-renders in place.

```css
.wd-deck { --wd-color-accent: {{brand.accent}}; }
.wd-screen.{{brand.class}} .wd-panel { border-color: {{brand.accent}}; }
```
