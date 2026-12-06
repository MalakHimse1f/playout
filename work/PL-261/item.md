# PL-261: The Runs and cost link under Measured so far hides under the sticky Build button

Bug
Category: UI/UX
Parent: PL-136
Serves: Better tools
Changes: Backlog/Measured so far

## Current behavior

Found by the PL-136 review (2026-12-05). At 1440 px wide, the "Runs and cost" link under "Measured so far" sits half under the sticky Build button until the page is scrolled.

## Desired behavior

The sticky Build button never covers the link; the pane leaves room for it at every width.

## Definition of done

```gherkin
Scenario: Backlog at 1440 px
  Given the Backlog pane shows Measured so far and the sticky Build button
  When I open it at 1440, 800 and 360 px wide without scrolling
  Then the Runs and cost link is fully visible and can be clicked
```
