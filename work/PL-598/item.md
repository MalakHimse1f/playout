# PL-598: Putting set-aside statuses back into BACKLOG.md is not atomic

Bug
Category: Minor bugs
Parent: PL-418
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-418 run and review of PR #7 (2026-12-08). After a merge back, Playout writes `BACKLOG.md` in place to put its statuses back. A failure partway through the write can leave the file truncated (git can recover the committed part, but the statuses are lost).

## Desired behavior

Playout writes the file to a temporary name beside it and renames it over, as its other writes do.

## Definition of done

```gherkin
Scenario: Write fails partway
  Given a merge back is putting statuses back into BACKLOG.md
  When the write fails partway
  Then BACKLOG.md is either the merged file or the merged file with the statuses, never truncated
```
