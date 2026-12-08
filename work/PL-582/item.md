# PL-582: Two merge tests in test/http/work-trees.test.js fail on a machine with global core.autocrlf on

Bug
Category: Minor bugs
Parent: PL-343
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-343 run and review of PR #5 (2026-12-08). With `core.autocrlf=true` in the global git config (the Windows default), two merge tests in `test/http/work-trees.test.js` fail on line endings. Their throwaway repos take the machine's setting.

## Desired behavior

Each test repo sets `core.autocrlf false` in its own config, so the tests pass whatever the machine's global setting is.

## Definition of done

```gherkin
Scenario: Global autocrlf on
  Given the global git config sets core.autocrlf true
  When test/http/work-trees.test.js runs
  Then every merge test passes
```
