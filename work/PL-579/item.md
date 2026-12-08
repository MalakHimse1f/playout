# PL-579: A merge back silently replaces an ignored file of the owner's at a path the build adds

Bug
Category: Moderate bugs
Parent: PL-343
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-343 run and review of PR #5 (2026-12-08). When the build adds a file at a path where the owner's folder has an ignored file (for example a local config), the merge back overwrites it without a word. This is git's own rule for ignored files and was already so before PR #5.

## Desired behavior

The merge back refuses before anything changes and names the ignored file the build would replace, so the owner can move it first.

## Definition of done

```gherkin
Scenario: Ignored file in the way
  Given the owner's folder has an ignored file at a path the build adds
  When the owner merges the build back
  Then the merge is refused and names that file
  And the owner's file and main are unchanged
```
