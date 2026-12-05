# PL-175: A downward pin bubble points away from its pin

Bug
Category: UI/UX
Parent: PL-120
Serves: Better tools
Changes: Layout/comment pins

## Current behavior

Since PL-120 a pin's bubble opens downward when opening upward would go under a heading, but the downward bubble keeps its tail corner at the bottom and `transform-origin: … bottom` (`src/web/css/pins.css` ~28), so it points away from the pin and grows from the wrong edge; the downward choice never checks the canvas's bottom edge (`src/web/js/comments/bubble.js` ~36); the heading list (`.ly-cols, .ly-rh`) is Layout's, written into the shared comments code; while the frame's 5px hover lift is moving the bubble can tuck about 1px under a heading (EDGE = 4); the flow map's CSS zoom may put the slide off at other zoom levels (unverified); pins are not measured again after a repaint under the pointer. Found by the PL-120 run and review, 2026-12-05.

## Desired behavior

A downward bubble points at its pin and grows from it, stays inside the canvas's bottom edge, and each surface names its own headings.

## Definition of done

```gherkin
Scenario: Downward bubble points at its pin
  Given a pin near the top of a frame under a heading
  When the user hovers it
  Then the bubble opens below the pin with its tail pointing up at the pin
```
