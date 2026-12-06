# PL-479: A kept change file with a null screen entry makes every change request for that concept fail

Bug
Category: Minor bugs
Parent: PL-408
Serves: Better tools
Changes: flow concept change

## Current behavior

Found by the PL-408 run and review (2026-12-06). A kept change file (`concept-changes/<n>.json` under `$PLAYOUT_HOME`) that is valid JSON but the wrong shape, such as a null entry in its screens, makes every change request for that concept throw.

## Desired behavior

A kept change file of the wrong shape is ignored, as a missing one is, and the change asks the agent for its screens.

## Definition of done

```gherkin
Scenario: Kept change file with a null screen
  Given concept 1's kept change file holds a screens list with a null entry
  When the owner asks for a change to concept 1
  Then the change starts and asks the agent for its screens
```
