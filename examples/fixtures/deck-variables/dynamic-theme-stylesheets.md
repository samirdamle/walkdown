---
title: Deck variables dynamic theme and stylesheets
theme: "{{brand.theme}}"
stylesheets: "{{brand.stylesheets}}"
variables:
  brand:
    type: object
    label: Brand
    default:
      theme: ocean
      stylesheets:
        - ../fixture-theme.css
      sectionClass: acme
      background: "#0B2545"
      accent: "#20B2AA"
      extraCss: ".acme .wd-panel { outline-color: #20B2AA; }"
---

<!-- reveal: step; class: {{brand.sectionClass}}; background: {{brand.background}} -->

# Dynamic styling

<!-- class: card -->

* Theme, stylesheet list, class, and background come from variables.
* CSS selector, value, and fragment below also come from variables.

```css
.wd-deck { --wd-color-accent: {{brand.accent}}; }
.wd-screen.{{brand.sectionClass}} .wd-panel { border-color: {{brand.accent}}; }
{{{brand.extraCss}}}
```
