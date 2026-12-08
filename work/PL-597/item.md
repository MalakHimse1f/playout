# PL-597: A phone build that ends while a merge back waits for the lock can make the merge refuse wrongly

Bug
Category: Minor bugs
Parent: PL-418
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-418 run and review of PR #7 (2026-12-08). The merge back reads which backlog statuses are Playout's own before it waits for the project write lock. A build that ends during that wait writes a status the merge does not know, so the merge is refused as an edit of the owner's. Nothing is lost.

## Desired behavior

Playout reads its own statuses after it holds the lock.

## Definition of done

```gherkin
Scenario: Build ends during the wait
  Given a merge back is waiting for the write lock
  When another phone build ends and writes its status meanwhile
  Then the merge goes ahead with both builds' statuses kept
```
