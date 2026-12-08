---
title: "PENDING deck variables: {{customer.name}} quarterly review"
x-fixture-status: pending-deck-variables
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
  chart:
    type: object
    default:
      alt: Revenue chart
      src: ./revenue.png
      title: Revenue by quarter
---

<!-- notes: Welcome {{customer.name}}; revenue is {{revenue}}. -->

# {{customer.name}}

- Revenue is {{revenue}}.
- Health is {{customer.health | title}}.
- [Open the account]({{customer.url}} "Account for {{customer.name}}")
- ![{{chart.alt}}]({{chart.src}} "{{chart.title}}")
