# PL-398: A folder swapped for a link between the write check and the write is still followed

Bug
Category: Minor bugs
Parent: PL-209
Serves: Better tools
Changes: flow concept change swap

## Current behavior

Found by the PL-209 run and review (2026-12-06). Since PL-209 temp files are created exclusively, but a folder on the path swapped for a link between the `writeTarget` check and the write is still followed, because Node has no `openat`. It needs a local attacker.

## Desired behavior

Writes resolve and check the final folder after opening, or write only through folders Playout created and holds.

## Definition of done

```gherkin
Scenario: Folder swapped for a link mid-write
  Given a concept folder is swapped for a link to an outside folder after the check
  When Playout writes a file there
  Then nothing is written outside the concept
```
