# PL-413: Two settings tests use a Mac-only path and fail on Windows

Bug
Category: Minor bugs
Parent: PL-153
Serves: Better tools
Changes: flow tests

## Current behavior

Found by the PL-153 run and review (2026-12-06). The PL-100 and PL-099 settings tests expect `/Volumes/Elsewhere/notes`, but on Windows `path.resolve` turns it into `C:\Volumes\Elsewhere\notes`, so the PL-100 test fails there although the replay works.

## Desired behavior

The tests build the expected path with `path.resolve`, so they pass on every system.

## Definition of done

```gherkin
Scenario: Settings replay test on Windows
  Given the settings replay test runs on Windows
  When it compares the saved notes folder
  Then it passes
```
