# PL-403: The autopilot swap doesn't retry when Windows reports a file busy

Bug
Category: Minor bugs
Parent: PL-209
Serves: Better tools
Changes: flow autopilot

## Current behavior

Found by the PL-209 run and review (2026-12-06). The autopilot run's swap uses `fs.renameSync` without the retries `renamePath` makes when Windows reports a file busy (EPERM, EBUSY). This predates PL-209.

## Desired behavior

The autopilot swap uses the same retrying rename as concept changes.

## Definition of done

```gherkin
Scenario: Busy file during the autopilot swap
  Given a concept file is briefly held open on Windows
  When the autopilot run swaps its concepts in
  Then the rename is retried and succeeds
```
