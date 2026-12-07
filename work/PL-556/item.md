# PL-556: At 360 px the schedule strip's zoom buttons wrap onto their own line under the play button

Bug
Category: UI/UX
Parent: PL-550
Serves: Better tools
Changes: Backlog/plan strip

## Current behavior

Found by the PL-550 run and review (2026-12-07). At 360 px the Plan card's header wraps and the zoom buttons (minus, Fit, plus) drop onto a line of their own, left-aligned under the play button, apart from the In flight stepper they belong beside.

## Desired behavior

At 360 px the zoom buttons stay beside the In flight stepper, on the same line and aligned to the right, as on wider screens; if the header must wrap, the stepper and the zoom buttons wrap together.

## Definition of done

```gherkin
Scenario: The zoom buttons sit beside the stepper on a phone
  Given the Backlog step of a feature with 11 work orders at 360 px wide
  When the Plan card shows
  Then the zoom buttons sit on the same line as the In flight stepper, at its right
```
