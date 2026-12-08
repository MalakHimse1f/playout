# PL-581: The merge back copies only what it needs before moving main, so large builds do not double disk use

Enhancement
Category: Enhancements
Parent: PL-343
Serves: Better tools
Changes: flow merge back

## Desired behavior

Found by the PL-343 run and review of PR #5 (2026-12-08). Before moving main, the merge back copies every file it will change in the owner's folder, so it can put them back if git stops partway. For builds that change large files this briefly doubles disk use and time. Files git can restore from its own objects (unchanged since the last commit) are not copied; only files with uncommitted content are.

```gherkin
Scenario: Large committed file
  Given the build changes a 500 MB file the owner has not edited
  When the owner merges the build back
  Then Playout makes no copy of that file
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: No copy of clean files
  Given the build changes files the owner has not edited
  When the owner merges the build back
  Then Playout copies none of them before moving main

Scenario: Restore still works
  Given git stops partway through writing the owner's files
  When Playout puts them back
  Then every file is as it was before the merge
```
