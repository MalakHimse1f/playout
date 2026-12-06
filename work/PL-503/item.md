# PL-503: At 360 px the bar still gets a width limit for the Agent activity title while the title is hidden

Bug
Category: Minor bugs
Parent: PL-371
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-371 run and review (2026-12-06). At 360 px the Agent activity title is hidden and only the spinner and count show, but src/web/js/bar/steps-room.js still measures the bar and writes its width limit to it. Nothing visible changes; the work is wasted.

## Desired behavior

While the Agent activity title is hidden, the steps-room code does not measure the bar or write a width limit to it.

## Definition of done

```gherkin
Scenario: No width limit while the title is hidden
  Given the bar is 360 px wide
  And Agent activity shows only the spinner and count
  When the activity label changes
  Then no width limit for the title is written to the bar
```
