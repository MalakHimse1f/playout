# PL-391: The exported order file doesn't give each engineering reference's id

Bug
Category: Minor bugs
Parent: PL-177
Serves: Better tools
Changes: flow export

## Current behavior

Found by the PL-177 run and review (2026-12-06). The exported order file names each engineering reference's owner but not its id, so an agent working from the file alone can't cite `<parent>:eng-N` when it stops.

## Desired behavior

The order file gives each reference's id beside its title and owner.

## Definition of done

```gherkin
Scenario: Agent reads the order file
  Given a gap child's order pins streaks:eng-7
  When the order is exported
  Then the order file shows the id streaks:eng-7
```
