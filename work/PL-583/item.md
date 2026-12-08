# PL-583: A held index.lock in the owner's folder is reported as "main is busy"

Bug
Category: Minor bugs
Parent: PL-343
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-343 run and review of PR #5 (2026-12-08). When another git process holds `.git/index.lock` in the owner's folder, the merge back refuses with "main is busy, another Git process is using it there", though it is the folder that is busy, not the branch.

## Desired behavior

A held index lock is reported as the owner's folder being busy with another Git process, with the same "Nothing of yours was changed" and try-again advice.

## Definition of done

```gherkin
Scenario: Index lock held
  Given .git/index.lock exists in the owner's folder
  When the owner merges the build back
  Then the refusal says the folder is busy with another Git process
  And it does not say main is busy
```
