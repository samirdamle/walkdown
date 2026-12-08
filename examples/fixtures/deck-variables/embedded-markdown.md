---
title: PENDING deck variables embedded Markdown
x-fixture-status: pending-deck-variables
variables:
  customer:
    type: object
    default:
      name: Acme
  intro:
    type: markdown
    default: |
      ## Welcome {{customer.name}}

      - What changed
      - What happens next

      ---

      # Embedded screen

      - This screen came from a Markdown fragment.
  resultSummary:
    type: markdown
    default: "**strong growth**"
---

# Embedded content

- The result was {{{resultSummary}}} this quarter.

---

{{{intro}}}

---

# After the fragment

- Navigation, steps, and identity must account for embedded screens.
