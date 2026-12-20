---
'@walkdown/core': patch
'@walkdown/renderer': patch
---

Table audit fixes (#422): a row ending in an escaped pipe
keeps its last cell in the parser and the grid editor;
Enter/Escape/Tab no longer act on the grid during IME
composition; cell inputs disable autocapitalize/autocorrect.
