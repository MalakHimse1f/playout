# PL-410: A Windows link refusal skips every check in the PL-084 reports test

Bug
Category: Minor bugs
Parent: PL-211
Serves: Better tools
Changes: flow tests

## Current behavior

Found by the PL-211 run and review (2026-12-06). `test/server/reports.test.js` (PL-084) skips the whole test when Windows refuses to make a file link (EPERM), so its checks that don't need links are lost on Windows.

## Desired behavior

Only the link part skips; the rest of the test runs on every system.

## Definition of done

```gherkin
Scenario: Windows without Developer Mode
  Given file links are refused
  When the reports test runs
  Then its checks that need no link still run
```
