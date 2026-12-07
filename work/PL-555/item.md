# PL-555: The schedule strip's chip hover lift and chevron press use a fixed 0.4 s spring instead of the motion tokens

Bug
Category: UI/UX
Parent: PL-550
Serves: Better tools
Changes: Backlog/plan strip

## Current behavior

Found by the PL-550 run and review (2026-12-07). In backlog.css the schedule strip's chips lift on hover and its chevrons press with `transform .4s var(--spring)`, a duration written into each rule, while their other transitions use the app's motion tokens such as `var(--fast)` and `var(--glide-d)`. Changing the motion tokens leaves these two out of step with the rest of the app.

## Desired behavior

The chip hover lift and the chevron press take their duration from the app's motion tokens, like the strip's other transitions, so they change when the tokens change.

## Definition of done

```gherkin
Scenario: The chip lift follows the motion tokens
  Given the app's spring duration token is changed
  When I hover a work-order chip in the Plan strip
  Then the chip's lift takes the new duration
  And so does a chevron's press
```
