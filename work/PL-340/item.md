# PL-340: Any failed git merge in a work tree is reported as changes that conflict with the build

Bug
Category: Moderate bugs
Parent: PL-152
Serves: Better tools
Changes: Backlog/merge and discard dialogs

## Current behavior

Found by the PL-152 run and review (2026-12-06). Any failure of `git merge` in the work tree, such as a held `index.lock` or an untracked file in the way, is reported as "has changes that conflict with this build", which is the wrong reason.

## Desired behavior

A merge failure names its real reason in plain words: a conflict, a locked repository, or a file in the way.

## Definition of done

```gherkin
Scenario: Locked repository
  Given another git process holds index.lock in the work tree
  When the owner presses Merge back
  Then the refusal says the repository is busy, not that there are conflicting changes
```
