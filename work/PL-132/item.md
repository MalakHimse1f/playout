# PL-132: Slice 1's playbook slot answers fill slice 2

Bug
Category: Serious bugs
Parent: PL-081
Serves: Better tools
Changes: flow next round

## Current behavior

Playbook slot answers for the whole slice are stored under the scope id `slice-1`, so after Start next round slice 1's answers fill slice 2. Found by the PL-081 run and review, 2026-12-05.

## Desired behavior

Each slice keeps its own slot answers; slice 1's stay on the record as history.

## Definition of done

```gherkin
Scenario: Slot answers in round 2
  Given slice 1 answered its playbook slots
  When the user starts the next round
  Then slice 2's slots start unanswered
```
