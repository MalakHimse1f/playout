# PL-553: At Fit, the schedule strip's day axis runs to the one-at-a-time total and leaves empty days on the right

Bug
Category: UI/UX
Parent: PL-550
Serves: Better tools
Changes: Backlog/plan strip

## Current behavior

Found by the PL-550 run and review (2026-12-07). At Fit, the schedule strip's day axis runs to the total for doing one work order at a time (for example day 12) while the plan ends on day 8, so the right third of the strip holds only empty days and the "days sooner" band, and the chips are squeezed into the rest.

## Desired behavior

At Fit, the day axis ends at the plan's last day, so the chips fill the strip's width. The saving against one at a time is still stated, for example in the header line or a hint, without widening the axis.

## Definition of done

```gherkin
Scenario: The axis ends with the plan at Fit
  Given a feature whose plan is done on day 8 and would take 12 days one at a time
  When I open its Backlog step with the strip at Fit
  Then the day axis ends at day 8
  And the last work order's chip ends at the strip's right edge
```
