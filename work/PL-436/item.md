# PL-436: A written concept proposal can be written again after a restart

Bug
Category: Minor bugs
Parent: PL-206
Serves: Better tools
Changes: flow concept backlog

## Current behavior

Found by the PL-206 run and review (2026-12-06). If saving the "written" mark on a kept proposal fails after a successful write, the request errors and the proposal can be written again after a restart.

## Desired behavior

The written mark is saved before the request reports success, and a repeat write finds the rows already there and refuses.

## Definition of done

```gherkin
Scenario: Mark fails after writing
  Given a proposal was written but its written mark could not be saved
  When Playout restarts and Write backlog is pressed again
  Then no rows are written twice
```
