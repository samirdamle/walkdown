---
title: Defaults cascade
columns: 2
auto-advance: 10
defaults:
  reveal: step
  effect: fade-in
  duration: 500ms
  direction: right
  sequence: 2, 1
---

<!-- section: Plain -->

# Deck defaults only

- Panel one.
- Panel two.

---

<!-- section: Overridden; duration: 250ms; effect: slide-in; columns: 4 -->

# Section overrides

- Panel three.
- Panel four.

---

<!-- reveal: step; duration: 1s; columns: 1; auto-advance: off -->

# Screen overrides

- Panel five.
- Panel six.

---

<!-- reveal: all -->

# Reveal all, the rest cascades

- Panel seven.
