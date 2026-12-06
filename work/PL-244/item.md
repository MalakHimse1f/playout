# PL-244: About 26 tests always fail on Windows, and some layout tests are flaky there

Bug
Category: Minor bugs
Serves: Better tools
Changes: flow test suite

## Current behavior

Found by the PL-149, PL-133 and PL-229 runs on the Windows desktop (2026-12-05). About 26 tests fail on every Windows run: symlink and hard-link refusals, git merges, project moves and clones, test/web/settings-base.test.js building a "C:\\C:\\…" path, EPERM when test/server/helpers.js removes temp folders, and an fsync EPERM in src/server/reports.js place() that fails test/http/settled-history.test.js. The headless-Chrome layout tests (detail-sheet footer at 390x844, toast with the Ask sheet) fail only when the whole suite runs. A Windows run cannot be read at a glance.

## Desired behavior

A full Windows run passes: tests that need macOS or symlink rights are skipped there with a reason, path and cleanup bugs are fixed, and the layout tests are stable under load.

## Definition of done

```gherkin
Scenario: A clean Windows run
  Given the Windows desktop with the repository's Node version
  When I run node --test twice
  Then both runs report no failures
```
