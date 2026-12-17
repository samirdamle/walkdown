---
title: Walkdown
author: Samir Damle
theme: ocean
defaults:
  reveal: step
  effect: fade-in
  duration: 500ms
stylesheets:
  - "https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;700&display=swap"
  - ./walkdown-theme.css
---

<!-- section: Intro -->

<!-- reveal: all; class: hero; background: ./images/title-bg.svg -->

<!-- notes: Welcome the room: this deck explains Walkdown itself. The whole deck is one Markdown file — this screen is its first line. -->

# Walkdown

## Walkdown

Simple, magical presentation from Markdown

***

# What it is

* Walkdown turns a Markdown file into a presentation you can walk through, one step at a time.
* It works on a phone, a tablet, and a desktop, and it reshapes itself for each one.
* A deck is a plain Markdown file.\
  Read it as a document, or walk it as a presentation.

***

<!-- reveal: step; effect: stack; direction: left -->

# Screens, not slides

* A screen is one unit of the walk.\
  Walkdown calls them screens because they are not fixed slides.
* Three asterisks on their own line start a new screen.\
  Headings do not.
* A screen holds panels.\
  Panels are the cards you see, and the walk reveals them one step at a time.

***

<!-- section: How it works -->

# Bullets become panels

* Each bullet becomes a panel.
* Three bullets make three panels in a row on a wide screen.
* Six bullets make six panels, two rows of three.
* On a phone the same six panels stack in one column.
* Nothing in the file changes.\
  The layout adapts to the screen it is on.
* Panels are cards.\
  The walk is the order you meet them in.

***

<!-- reveal: step; sequence: 3, 1, 2; effect: fade-in; duration: 1s -->

# The punchline first

* First you write the deck.
* Then you walk it, one step at a time.
* The point of this screen is that order is a choice, not an accident.

***

# Lists inside panels

* A panel can hold more than one line.
  - A nested list stays inside its panel.
  - It never becomes a panel of its own.
  - It never becomes a step of its own.
* So a panel can carry a little structure of its own, without changing the walk.

***

# When a screen is too tall

* A screen has a height, and sometimes the content is taller than it.\
  Walkdown does not shrink the words until they are unreadable, and it does not cut anything off.
* Instead, the screen scrolls inside itself.\
  The deck stays put.\
  You scroll the screen, and you keep walking.
* Type never goes below 14 pixels on a phone.\
  If the words will not fit at a readable size, the screen scrolls sooner.
* Scroll with the wheel, or with the up and down arrows.\
  A swipe up and down scrolls too.
* A long screen is not a failure.\
  It is a screen with more to say, and the reader gets to it by scrolling.
* This screen is deliberately long.\
  Keep scrolling, and you will reach the end of it.
* The next screen starts when you press Next, not when you run out of scroll.
* That is the whole idea: a presentation that can hold a long thought, without turning it into ten tiny slides.

***

<!-- section: Walking -->

# Next and Previous

* Next is the main move.\
  It reveals the next panel, or it takes you to the next screen.
* Previous goes back one step.\
  It hides the last panel you revealed, or it takes you back to the last step of the screen before.
* Start takes you to the first step of the first screen.\
  End takes you to the last step of the last screen.

***

# Scroll or advance, never both

* The wheel and the up and down arrows scroll inside the current screen.
* The right arrow advances.\
  So does a tap on the right half of the screen.
* The left arrow goes back.\
  So does a tap on the left half.\
  One input, one job.
* Plus zooms the type in, minus zooms it out, and the zoom stays with you for the whole deck.
* Tap the screen number to jump — first screen, any Section, or last screen, in a menu just above the controls.

***

<!-- reveal: step; columns: 1 -->

# Shortcuts at a glance

| Key | Action | When |
| --- | --- | --- |
| Right arrow | Next step | Always |
| Left arrow | Previous step | Always |
| O | All screens | Not blanked |
| M | Markdown mode | Not blanked |

* On a phone, drag this wider table sideways.

  | Shortcut | Presentation | Overview | Markdown | Navigation | Blanked | Remember |
  | --- | --- | --- | --- | --- | --- | --- |
  | Right | Advance | Next tile | Preview | Forward | Still works | One job |
  | O / M | Overview / Markdown | All screens | Source | Jump anywhere | Ignored | Menu too |

***

<!-- section: Customize; reveal: step; effect: slide-in; duration: 250ms; class: dark -->

# Defaults, then overrides

* Deck defaults live in frontmatter, under `defaults`.\
  They set the reveal, the effect, and the duration for the whole deck.
* A Section can override them for its own screens.\
  This section slides in, faster than the rest of the deck, because its marker says so.
* A screen can override them again.\
  The screen marker is the last word.

***

<!-- reveal: step -->

# Make it look like yours

* A deck can link to an external stylesheet in frontmatter, under `stylesheets`.\
  This deck links to one.
* A CSS block at the end of the file styles this deck only.\
  It is the last block in the file, and the renderer takes it out of the content.
* Classes tie the two together: the first screen carries `hero`, this section carries `dark`, and the stylesheet says what each one looks like.

***

<!-- reveal: step -->

# Make it move

<!-- reveal: effect: fade-in -->
* Fade in is the default: a panel fades and rises a short distance, gentle enough to disappear into the reading.\
  Set it with `effect: fade-in` — or set nothing at all.
<!-- reveal: effect: slide-in -->
* Slide in glides a panel in from the side — from the right going forward, from the left going back.\
  Set it with `effect: slide-in`.
<!-- reveal: effect: zoom-in -->
* Zoom in grows a panel from slightly smaller, with a fade.\
  Set it with `effect: zoom-in` — for a moment you want to land.
* Pick one with the `effect:` key in a reveal marker: on the deck in frontmatter, on a Section, on a screen — or on a single panel, the way this screen does.

***

<!-- reveal: step -->

# Make it yours

* Style and motion are both yours to change.\
  The look comes from CSS, the movement from a comment.
* Inline code gets a highlighted background, so a phrase like `custom styling using CSS` stands out.\
  Your own stylesheet can highlight anything else — and a comment can move a panel, like this:
```html
<!-- reveal: effect: zoom-in; duration: 1s -->
```
<!-- reveal: effect: zoom-in; duration: 1s -->
* This panel zooms in slowly, over a full second — because the comment above it says so.

***

# The smallest deck

* Here is the whole of Walkdown in twenty-two lines.\
  Copy it into a file, walk it, then change one thing.
```markdown
---
title: My first walkdown
defaults:
  reveal: step
  effect: fade-in
---

<!-- section: Start -->

# Hello

* One bullet is one panel.
* The walk reveals them one step at a time.

***

# One more screen

<!-- reveal: effect: slide-in; duration: 1s -->

* Three asterisks start a new screen.
* Headings do not.
```
* That is the smallest deck that still shows how it works.\
  Order, nesting, and per-panel effects are variations on it — this deck walks through them a few screens back.

***

# Your first deck

* Write a Markdown file.\
  Split it with three asterisks.\
  Put a bullet on each idea.
* Walk it.\
  Then change one thing, and walk it again.
* That is Walkdown.\
  Markdown in, a presentation that walks.

***

<!-- section: Examples -->

# Links in the text

* A plain link just works: [Walkdown on GitHub](https://github.com/samirdamle/walkdown).
* A titled link carries a title: [the Walkdown spec](https://github.com/samirdamle/walkdown/blob/develop/docs/spec.md "Walkdown spec") — hover to see it.
* A URL with balanced parentheses survives: [PC (personal computer)](https://en.wikipedia.org/wiki/PC_(personal_computer)).

***

# Pictures in the deck

* A plain image, no title: ![A random photograph](https://picsum.photos/seed/walkdown/800/500)
* A titled image — hover for its title: ![A random photograph](https://picsum.photos/seed/walkdown-2/800/500 "Random photograph")
* A URL with balanced parentheses: ![Walkdown cover art](./images/cover(dark).svg)

***

# A video, right here

<!-- video: https://www.youtube.com/watch?v=jNQXAC9IVRw -->
Embed an online video (YouTube or Vimeo) with:
```html
<!-- video: https://www.youtube.com/watch?v=jNQXAC9IVRw -->
```

<!-- video: ./videos/walkdown-sample.mp4 -->
Embed a local video file with:
```html
<!-- video: ./videos/walkdown-sample.mp4 -->
```

***

<!-- reveal: step; class: showcase -->

# A screen of its own

* This screen wears its own theme: a dark blue background, light sea green headings, Georgia type — set by one class and a few lines of CSS.
* The class sits on the screen marker; the CSS sets the theme variables on that screen only.\
  Everything inside it follows; nothing outside it changes.
* The next screen is back to the deck's theme.\
  A class styles one screen; the deck stays itself.

***

# Back to default

* This screen carries no class, so it renders in the deck's theme — same deck, same stylesheet, no overrides.
* The custom theme never leaks: it lives on one screen's class, and only there.

***

# Built-in themes

* `theme: ocean` — this deck: a pale aqua background with a deep ocean-navy font, the colours of Samir's photo — turquoise shallows and white sand.\
  The theme you are looking at.
* `theme: rose` — a light pink background with a dark rose font.\
  White panels, a different mood.
* `theme: terracotta` — a pale peach background with a brown font and a terracotta accent.\
  One frontmatter line picks the whole palette; a `class:` on a screen still wins over the theme, like the showcase screen before this one.

***

<!-- reveal: step; panel-class: dimmed -->

# One panel, standing out

* Every panel on this screen is dimmed: the screen marker says `panel-class: dimmed`, and the class lands on all three cards.
* This one carries its own class — `class: highlight` on the bullet itself — and wins: it is bright, with an accent edge, while its neighbours stay dim. <!-- class: highlight -->
* A per-panel class never leaks: the panels around it are unchanged — the class lives on this card only.

***

<!-- section: Themes -->

# Three palettes, settled

* `light` and `dark` are settled — the palettes this deck has used since November.
* `ocean`, `rose` and `terracotta` are settled as of 2026-12-05: a light ocean (from Samir's photo), a light rose, a dark terracotta — and future updates may change them.
* Preview them live: [ocean](?theme=ocean#/24/1), [rose](?theme=rose#/24/1), [terracotta](?theme=terracotta#/24/1) — one tap each changes the deck's central theme, and each preview lands back here on this section.\
  The next three screens are pinned to their own palettes with `wd-theme--ocean`, `wd-theme--rose`, and `wd-theme--terracotta` classes, so they keep their themes whatever the central theme is (the cover keeps its own background under light themes; under a dark theme it goes dark with the deck).

***

<!-- reveal: step; class: wd-theme--ocean -->

# Ocean

* Background `#A9DCD8`, panels `#FBF8F0`, ink `#003B52` — this deck's theme, the palette the demo opens in: pale aqua shallows and white sand, with a deep ocean-navy font — the colours of Samir's photo.
* Muted `#2F565E`, border `#8CCBC5`, accent `#005A7A` deep ocean blue (the photo's vivid `#027AB3` was too light to read here at 3.1:1, so the accent is that blue darkened).
* Contrast on the background: ink 8.0:1, accent 5.1:1, muted 5.3:1 — all AA.\
  [Preview ocean](?theme=ocean#/24/1).

***

<!-- reveal: step; class: wd-theme--rose -->

# Rose

* Background `#FCEEF1`, panels `#FFFFFF`, ink `#6E2440` — a light pink background with a dark rose font.
* Muted `#8A5A6B`, border `#A8576F` dark rose, accent `#A62B4F` rose.\
  Panel borders are 2px here, not 1px — the only theme with thicker borders; every other hairline in the deck stays 1px.
* Contrast on the background: ink 9.4:1, accent 6.1:1, muted 5.0:1 — all AA.\
  [Preview rose](?theme=rose#/24/1).

***

<!-- reveal: step; class: wd-theme--terracotta -->

# Terracotta

* Background `#3A2413`, panels `#4A2C16`, ink `#FFF3E0` — a dark orange-brown background with a light cream font.\
  This theme speaks in monospace — body and title both render in the monospace stack, the only theme that does.
* Muted `#D8BFA6`, border `#6B4A2E`, accent `#E8A06B` light terracotta.
* Contrast on the background: ink 13.3:1, accent 6.7:1, muted 8.3:1 — all AAA.\
  [Preview terracotta](?theme=terracotta#/24/1).

**** Layout

# One hierarchy, by count

* Four asterisks start a Section — this screen opened one, called Layout.
* Three asterisks start a screen — the line above this title did.

**

- A hyphen list is not a panel.
- It sits directly on the screen background, revealed as one step.

**

* An asterisk bullet is a panel, like this one.\
  Hyphens list; asterisks present.

**

* Three hyphens stay a horizontal rule, as in Markdown — the line after this panel.

**

---

**

Two asterisks separate panels, so a panel can hold whole blocks.

This paragraph and the one above it are one card, because no separator stands between them.

***

# Columns, authored

:::: 2:1
* The wide column takes two shares.\
  Four colons and a ratio open the region; on a phone the columns stack in reading order.
:::
<!-- reveal: all -->
* The narrow column takes one share.
**
* Its rows reveal together, because its column marker says `reveal: all`.\
  Three colons separated the columns; four colons close the region.
::::

* Panels after a region are full width again.

```css
/* Open Sans is this deck's default font — deck-scoped, not the
   renderer default (the renderer stays on its system stack).
   The font itself loads from the Google Fonts URL in
   frontmatter; if it cannot load, the stack below falls back
   to the system stack and the deck still renders.
   The theme vars live in the renderer's #wd-theme layer as
   aliases reading the public vars with the theme value as
   fallback (issue #75) — so a public-var value set here wins
   over the theme default without !important; the !important
   stays so this deck font also beats any other font rule in
   this block. The rule is scoped off terracotta (issue
   #226): terracotta's voice is monospace, and the deck's
   Open Sans would mask the theme's font — under terracotta
   the rule does not apply and the theme's monospace stack
   shows. The host's `theme` attribute carries the preview
   theme too (`?theme=` sets it on the element), so the
   scoping works for the preview links as well. */
:host(:not([theme="terracotta"])) .wd-deck {
  --wd-font-family-body: 'Open Sans', system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif !important;
  --wd-font-family-title: 'Open Sans', system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif !important;
}

/* The pinned Ocean and Rose screens (issue #316) keep this
   deck's Open Sans voice even under a central terracotta
   theme, where the rule above is scoped off and the built-in
   theme class would otherwise give them the Inter stack.
   Equal specificity, later layer: this deck rule wins over
   the renderer's generated theme-class rule. The pinned
   Terracotta screen needs no rule here: its theme class sets
   the monospace stack on the screen itself, which beats the
   Open Sans value inherited from .wd-deck above. */
.wd-screen.wd-theme--ocean,
.wd-screen.wd-theme--rose {
  --wd-font-family-body: 'Open Sans', system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --wd-font-family-title: 'Open Sans', system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
}

.hero {
  text-align: left;
}

/* The showcase screen (Examples section) wears its own theme.
   The class sits on the screen marker; the rules below set the
   theme's public variables on that screen, and the renderer's
   aliases re-resolve per element — so the whole screen subtree
   follows with no !important, and the screens after it (no class)
   keep the default theme. The screen's own background and text
   color are direct rules, like the deck's .dark rule in
   walkdown-theme.css: the deck background lives on .wd-deck, not
   on the screen, so a variable alone would not paint it. */
.wd-screen.showcase {
  background: #0B2545;
  color: #F5F5F0;
  --wd-color-panel: #13315C;
  --wd-color-ink: #F5F5F0;
  --wd-color-muted: #C9D6E8;
  --wd-color-border: #3D5A80;
  --wd-color-accent: lightseagreen;
  --wd-font-family-body: Georgia, 'Times New Roman', serif;
  --wd-font-family-title: Georgia, 'Times New Roman', serif;
}
.wd-screen.showcase .wd-panel {
  color: var(--_wd-color-ink);
}
.wd-screen.showcase .wd-title,
.wd-screen.showcase .wd-panel h2 {
  color: lightseagreen;
}

/* Per-panel classes (§4.2, issue #165): the screen dims every
   panel with `panel-class: dimmed`, and one panel's own
   `class: highlight` brings it back. The highlight rule comes
   after the dim rule, so on a property they both set — opacity
   here — the panel's own class wins (equal specificity, later
   wins: the specialization-override pattern). */
.wd-panel.dimmed {
  opacity: 0.45;
}
.wd-panel.highlight {
  opacity: 1;
  border-color: var(--wd-color-accent);
  box-shadow: 0 0 clamp(8px, 1vw + 4px, 16px) rgb(0 0 0 / 0.06), 0 0 0 2px var(--wd-color-accent);
}
```
