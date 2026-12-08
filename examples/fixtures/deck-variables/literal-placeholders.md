---
title: PENDING deck variables literal placeholders
x-fixture-status: pending-deck-variables
variables:
  name:
    type: string
    default: Acme
---

# Literal placeholders

- Escaped value placeholder: \{{name}}
- Escaped Markdown placeholder: \{{{name}}}
- Single braces are ordinary text: {name}
- Unescaped value still resolves: {{name}}
