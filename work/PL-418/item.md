# PL-418: Playout's own status edits to BACKLOG.md make the merge refuse a branch that also edits it

Bug
Category: Serious bugs
Parent: PL-154
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-154 run and review (2026-12-06). Status moves made by a build leave BACKLOG.md edited in the owner's folder, so a branch that also edits BACKLOG.md is refused by the `--ff-only` merge. PL-154 recorded this as not small and left it.

## Desired behavior

The merge sets Playout's own status edit aside, merges, and puts the status back, so only the owner's own uncommitted changes can refuse it.

## Definition of done

```gherkin
Scenario: Branch edits BACKLOG.md
  Given a phone build moved its item's status in the owner's BACKLOG.md
  And the build's branch also edits BACKLOG.md
  When the owner presses Merge back
  Then the merge goes ahead and the status is kept
```
