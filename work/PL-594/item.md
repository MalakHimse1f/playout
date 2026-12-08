# PL-594: If Playout stops between setting aside its backlog statuses and putting them back, they are lost

Bug
Category: Moderate bugs
Parent: PL-418
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-418 run and review of PR #7 (2026-12-08). During a merge back Playout takes its own status edits out of `BACKLOG.md`, merges, and puts them back. If Playout stops in between, the statuses are lost and nothing records them, and the next status move is refused as out of date.

## Desired behavior

Playout writes the set-aside statuses to a local recovery file before taking them out, and on start puts back any it finds there.

## Definition of done

```gherkin
Scenario: Stopped mid-merge
  Given Playout set aside a build's Done status for a merge back
  When Playout stops before putting it back and is started again
  Then the Done status is back in BACKLOG.md
  And the next status move is not refused as out of date
```
