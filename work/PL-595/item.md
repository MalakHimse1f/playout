# PL-595: The check whether a merge leaves BACKLOG.md alone uses git diff, which can run the owner's diff drivers

Bug
Category: Minor bugs
Parent: PL-418
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-418 run and review of PR #7 (2026-12-08). Before a merge back, Playout checks whether the branch changes `BACKLOG.md` with `git diff --quiet <onto> <tip> -- BACKLOG.md`. `git diff` consults configured diff drivers and textconv; `git diff-tree --quiet` compares objects only.

## Desired behavior

The check uses `git diff-tree --quiet`, so no diff driver or textconv the owner configured runs.

## Definition of done

```gherkin
Scenario: Diff driver configured
  Given the owner's repository sets a textconv diff driver for .md files
  When the owner merges a build back
  Then the driver's command is not run by Playout's check
```
