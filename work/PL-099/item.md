# PL-099: A refused settings save still writes local folders

Bug

## Current behavior

In src/server/settings-log.js, writeLocalFolders writes local.json before the guarded commit, so a save refused with changed-while-saving still leaves the draft's local folders and checks behind. Found by the PL-057 run and review, 2026-12-05.

## Desired behavior

A refused save writes nothing, local.json included.

## Definition of done

```gherkin
Scenario: Refused save leaves local.json alone
  Given a settings draft that changes local folders
  When the save is refused because the settings changed
  Then local.json is unchanged
```
