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

Decided 2026-12-08 by the orchestrator for Lane (Lane may change it): Playout's own edit is every status the phone builds of that folder last wrote and nobody committed, not only the merging build's, so a second build still merges after the first one's status was put back. A status set by hand, on the Backlog page or in an editor, and any other uncommitted change to BACKLOG.md count as the owner's and still refuse the merge.

Decided 2026-12-08 by the orchestrator for Lane (Lane may change it): when the merged branch itself changes an item's Status cell, or removes its row, the branch's version stands and Playout's uncommitted status for that item is not put back.

## Definition of done

```gherkin
Scenario: Branch edits BACKLOG.md
  Given a phone build moved its item's status in the owner's BACKLOG.md
  And the build's branch also edits BACKLOG.md
  When the owner presses Merge back
  Then the merge goes ahead and the status is kept
```
