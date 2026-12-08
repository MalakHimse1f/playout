# PL-593: A status set on the desktop Backlog page, left uncommitted, still blocks merging a branch that edits BACKLOG.md

Bug
Category: Moderate bugs
Parent: PL-418
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-418 run and review of PR #7 (2026-12-08). Since PL-418 only the statuses phone builds wrote are set aside for a merge. A status the owner moves on the desktop Backlog page is also Playout's own write, but left uncommitted it still refuses the merge of a branch that edits `BACKLOG.md`.

## Desired behavior

Status cells Playout itself wrote from the Backlog page are set aside and put back like a build's, while edits made in an editor still refuse the merge.

## Definition of done

```gherkin
Scenario: Desktop status move
  Given the owner moved an item to In progress on the Backlog page and did not commit
  And a build's branch also edits BACKLOG.md
  When the owner merges the build back
  Then the merge goes ahead
  And the item is still In progress in BACKLOG.md, uncommitted
```
