# PL-271: After the next round starts, the Layout banner says the drawing is behind the choices

Bug
Category: UI/UX
Parent: PL-265
Serves: Better tools
Changes: Feature page/Layout banner

## Current behavior

Found by the PL-265 run and review (2026-12-05). When the next round starts, slice 1's screens stay as the starting point and the Layout step's banner says "The drawing is behind the choices" (drawn for earlier choices), which suggests a choice changed rather than that a new slice began.

## Desired behavior

In a new slice that has not been laid out yet, the banner says the screens were drawn for the previous slice and offers to lay out this one.

## Definition of done

```gherkin
Scenario: Layout in a fresh slice 2
  Given the next round has just started
  When I open the Layout step
  Then the banner says the screens were drawn for slice 1
  And it does not say the drawing is behind the choices
```
