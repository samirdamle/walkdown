---
title: PENDING deck variables invalid and missing values
x-fixture-status: pending-deck-variables
theme: "{{brand.theme}}"
variables:
  revenue:
    type: number
    label: Revenue
    required: true
  brand:
    type: object
    default:
      theme: not-a-theme
      class: "bad class!"
      url: "javascript:alert(1)"
---

<!-- reveal: step; class: {{brand.class}} -->

# Invalid values degrade

- Missing required revenue: {{revenue}}
- Unknown value: {{missing.value}}
- Rejected path: {{__proto__.polluted}}
- Unsafe link: [Open]({{brand.url}})
- The deck must still render with diagnostics; strict export may fail.
