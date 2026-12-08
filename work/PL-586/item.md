# PL-586: A commit made in the owner's folder in the moment between moving main and writing its files records the build reversed

Bug
Category: Minor bugs
Parent: PL-343
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-343 run and review of PR #5 (2026-12-08). The merge back moves main first and writes the files after. For a few milliseconds the owner's folder points at the build while its files are still the old ones; a commit made at exactly that moment would record the build's changes undone.

## Desired behavior

The owner's folder is never seen with main at the build and the old files: the merge holds the index lock across both steps, so a commit in that moment waits or is refused.

## Definition of done

```gherkin
Scenario: Commit during the merge
  Given a merge back has moved main and not yet written the owner's files
  When another git process tries to commit in the owner's folder
  Then that commit waits or is refused
  And no commit records the build's changes undone
```
