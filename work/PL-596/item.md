# PL-596: The activity-status and live-removed-field browser tests fail under full-suite load on Windows

Bug
Category: Minor bugs
Parent: PL-418
Serves: Better tools
Changes: flow tests

## Current behavior

Found by the PL-418 run and review of PR #7 (2026-12-08). `test/web/activity-status.test.js` (phone sheet) and `test/web/live-removed-field.test.js` (typed words) sometimes fail when the full `node --test` runs on Windows, and pass when run alone.

## Desired behavior

Both tests wait on the state they check instead of a fixed time, so they pass under full-suite load.

## Definition of done

```gherkin
Scenario: Full suite on Windows
  Given a Windows machine
  When the full node --test runs five times
  Then activity-status and live-removed-field pass every time
```
