# PL-409: The test helper that waits for a job leaves it running when it gives up

Bug
Category: Minor bugs
Parent: PL-211
Serves: Better tools
Changes: flow tests

## Current behavior

Found by the PL-211 run and review (2026-12-06). `finished()` in `test/http/helpers.test.js` now waits up to the suite's 30 s limit, but when it times out it leaves the job running past its test.

## Desired behavior

When `finished()` gives up it stops the job and waits for it before failing.

## Definition of done

```gherkin
Scenario: A build outlives its wait
  Given a test build is still running after 30 s
  When finished gives up
  Then the build is stopped before the test fails
```
