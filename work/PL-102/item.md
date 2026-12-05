# PL-102: Desktop never shows repository backlog rows or their conflicts

Bug

## Current behavior

The desktop web app loads repository backlogs into state.backlogs but never shows them, so a row's conflict and readOnly reach only the phone and API clients. Found by the PL-059 run and review, 2026-12-05.

## Desired behavior

The desktop shows repository backlog rows with their status, conflicts and read-only state.

## Definition of done

```gherkin
Scenario: Conflict visible on the desktop
  Given a backlog row is read only with a problem
  When the person opens the project on the desktop
  Then the row and its problem are shown
```
