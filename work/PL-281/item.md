# PL-281: The decision picker in Required details cuts off its text and drops its arrow

Bug
Category: UI/UX
Parent: PL-132
Serves: Better tools
Changes: Feature page/Required details drawer

## Current behavior

Found by the PL-132 run and review (2026-12-05). In the Required details drawer, the "Choose a decision" picker clips its placeholder and wraps its arrow below it at 1440 px. It may share a cause with PL-127.

## Desired behavior

The picker shows its whole placeholder with the arrow beside it at every width.

## Definition of done

```gherkin
Scenario: Required details at 1440, 800 and 360 px
  Given a slot that takes a decision
  When I open the Required details drawer
  Then Choose a decision is fully visible
  And its arrow sits on the same line
```
