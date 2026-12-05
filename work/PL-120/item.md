# PL-120: Pin bubbles can run off the canvas or under headings

Bug

## Current behavior

Now that pins sit on their frames (PL-070): at phone width a bubble opening right from a pin near the middle of a narrow frame (34px + 236px) can run past the canvas's right edge, since it only flips when x > 55%; a long bubble on a pin near the top of a frame grows upward under its own page's heading or the device heads; and pins.css lifts a pin's frame on hover only, not on keyboard focus. Found by the PL-070 run and review, 2026-12-05.

## Desired behavior

A pin's bubble always opens fully inside the visible canvas and above headings, by hover or keyboard focus.

## Definition of done

```gherkin
Scenario: Bubble stays readable at the edges
  Given Layout at phone width with pins near the middle and the top of a narrow frame
  When the user hovers or focuses each pin
  Then each bubble is fully inside the canvas and not covered by a heading
```
