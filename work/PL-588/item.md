# PL-588: A question file that could not be given back after its link was dropped is never tried again

Bug
Category: Moderate bugs
Parent: PL-385
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Found by the PL-385 run and review of PR #6 (2026-12-08). When a save drops a record link, Playout writes `record.json` and then gives the question file back. If that second write fails (for example the file is held open on Windows) or Playout stops between the two writes, nothing tries again, and the file stays marked `Authority: record` with no link.

## Desired behavior

A file marked as Playout's view that no record links is given back the next time Playout reads the project, or the next save, so the state heals without the owner doing anything.

## Definition of done

```gherkin
Scenario: Give-back failed once
  Given a redraft dropped the link to D-01 and giving D-01 back failed
  When Playout next starts or saves the record
  Then D-01 is Open again and no longer marked as Playout's view
```
