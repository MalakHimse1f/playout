# PL-551: The reduced-motion rule gives every CSS property a 0.01 ms transition, so layout read right after a style change is stale

Bug
Category: Moderate bugs
Parent: PL-550
Serves: Better tools
Changes: flow reduced motion

## Current behavior

Found by the PL-550 run and review (2026-12-07). When the system asks for reduced motion, the app-wide rule in app.css sets `transition-duration: .01ms` on every element, so every property that has a transition, width and left included, still transitions. Code that changes a style and then measures layout in the same frame (a bounding box, a scroll width) reads the old size. PL-550 exempted only the schedule strip's track (`.bl-track { transition: none }`); every other part of the app that measures after a style change can still read stale sizes.

## Desired behavior

With reduced motion, a style change that moves or resizes an element lands at once, so a measurement taken right after it reads the new size everywhere in the app, without each part needing its own exemption. The schedule strip's own exemption is then no longer needed.

## Definition of done

```gherkin
Scenario: A size change lands at once with reduced motion
  Given the system asks for reduced motion
  And an element whose width has a transition
  When its width is changed
  Then its measured width right after the change is the new width
```
