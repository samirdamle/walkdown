---
title: PENDING deck variables code literal
x-fixture-status: pending-deck-variables
variables:
  name:
    type: string
    default: Acme
  accent:
    type: color
    default: "#20B2AA"
---

# Code stays literal

- Inline code: `{{name}}` and `{{{name}}}`
- Outside code resolves: {{name}}

```markdown
# {{name}}
- {{{intro}}}
```

```css
.wd-deck { --wd-color-accent: {{accent}}; }
```
