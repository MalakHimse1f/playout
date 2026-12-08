# PL-599: A status the owner set by hand to the same value a build wrote is dropped without a word when the branch changes that cell

Bug
Category: Minor bugs
Parent: PL-418
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-418 run and review of PR #7 (2026-12-08). A status cell the owner set by hand to the same value a phone build wrote counts as Playout's. If the merged branch changes that cell, the branch's value stands and the owner's is dropped. The build's note never says when a build's status gave way to the branch's.

## Desired behavior

When a set-aside status is not put back because the branch changed that cell, the merge note names the item and both values.

## Definition of done

```gherkin
Scenario: Branch changes the cell
  Given BACKLOG.md has Done for PL-1, uncommitted
  And the branch sets PL-1 to In progress
  When the owner merges the build back
  Then the merge note says PL-1's Done gave way to the branch's In progress
```
