# PL-341: A merge that stops between committing review leftovers and the reset makes every retry refuse

Bug
Category: Moderate bugs
Parent: PL-152
Serves: Better tools
Changes: Backlog/merge and discard dialogs

## Current behavior

Found by the PL-152 run and review (2026-12-06). If the merge fails after moving the branch to Playout's commit of the review's leftover changes but before `git reset`, the record's `reviewed` is not updated. Every retry then refuses with "Changed since the review" over Playout's own commit.

## Desired behavior

Playout's own leftover commit counts as reviewed, so a retry after such a stop merges.

## Definition of done

```gherkin
Scenario: Retry after a stop at the reset
  Given a merge stopped after Playout committed the review's leftover changes
  When the owner presses Merge back again
  Then the merge goes ahead without Changed since the review
```
