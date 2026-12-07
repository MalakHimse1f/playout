# PL-552: The schedule strip's play button, in-flight slot numbers, "days sooner" band and "a team rule" text still show only a delayed native tooltip

Bug
Category: UI/UX
Parent: PL-550
Serves: Better tools
Changes: Backlog/plan strip

## Current behavior

Found by the PL-550 run and review (2026-12-07). PL-550 gave the schedule strip's chips, waves and days a styled hint that shows at once on hover and on keyboard focus. The play button ("Play the plan as a preview (P)"), the in-flight slot numbers, the "days sooner" band ("sooner than one work order at a time") and the "a team rule" text ("Engineering sets the in-flight limit") still show only the browser's native title tooltip, which appears after a delay, is unstyled and never shows on keyboard focus.

## Desired behavior

Each of these shows the same styled hint as the chips, at once on hover and on keyboard focus where it can take focus, with the hint as its description and no native title tooltip.

## Definition of done

```gherkin
Scenario: The days sooner band explains itself like a chip
  Given the Plan strip of a feature whose plan finishes 4 days sooner than one at a time
  When I hover the "days sooner" band
  Then the styled strip hint shows at once and says it is 4 days sooner than one work order at a time
  And the band has no native title tooltip
```
