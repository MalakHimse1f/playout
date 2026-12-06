# PL-540: On a waiting run's Agent activity row the time wraps onto a line of its own

Bug
Category: Minor bugs
Parent: PL-370
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the browser check of Agent activity with real agents (2026-12-06). On a waiting run's Agent activity row, the time wraps onto a line of its own as "· 38s" instead of staying on the row's line.

## Desired behavior

A waiting run's time stays on the same line as the rest of its Agent activity row.

## Definition of done

```gherkin
Scenario: A waiting run's time stays on its row's line
  Given a run that is waiting
  When the person opens Agent activity
  Then the run's time shows on the same line as its name
```
