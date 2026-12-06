# PL-415: A complete save with no audit entry can be undone after a crash and an outside edit

Bug
Category: Moderate bugs
Parent: PL-153
Serves: Better tools
Changes: flow transaction recovery

## Current behavior

Found by the PL-153 run and review (2026-12-06). A transaction with no audit entry or event that crashes after all its files are written, followed by an outside edit to one file, is refused on recovery and the other files are put back. The save was never acknowledged, but a complete save is undone.

## Desired behavior

A transaction whose files all hold their new bytes, except files edited since, is finished, not put back.

## Definition of done

```gherkin
Scenario: Crash after every file was written
  Given a save wrote both its files and crashed before removing its staged record
  And one file was then edited outside
  When recovery runs
  Then the other file keeps the save and the outside edit stays
```
