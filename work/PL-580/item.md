# PL-580: When main moved but the files could not follow and main could not be moved back, a retry does not bring the files up

Bug
Category: Moderate bugs
Parent: PL-343
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-343 run and review of PR #5 (2026-12-08). If main is moved, the owner's files cannot follow, and moving main back also fails, Playout says so, but the part is not recorded as merged. Main already points at the build, so a retry finds nothing to move and the owner's files stay behind.

## Desired behavior

A retry after that failure sees main already at the build and brings the owner's files up to it (keeping uncommitted work), then records the part as merged.

## Definition of done

```gherkin
Scenario: Retry after a half-done merge
  Given main was moved to the build but the owner's files could not follow and main could not be moved back
  When the owner merges the build back again
  Then the owner's files match the build, uncommitted work kept
  And the part is recorded as merged
```
