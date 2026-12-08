# PL-585: On git older than 2.36 the owner's post-merge hook is silently skipped

Bug
Category: Minor bugs
Parent: PL-343
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-343 run and review of PR #5 (2026-12-08). The merge back runs the owner's `post-merge` hook with `git hook run`, which git added in 2.36. On an older git the command fails and the hook does not run, with no word to the owner.

## Desired behavior

On git older than 2.36 the merge back says once that the post-merge hook was not run and why, or runs it as git merge would.

## Definition of done

```gherkin
Scenario: Old git
  Given git 2.35 and a post-merge hook in the owner's repository
  When the owner merges the build back
  Then the owner is told the hook was not run because git is older than 2.36, or the hook runs
```
