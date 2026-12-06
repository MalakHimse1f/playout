# PL-414: recovery.log grows without limit

Bug
Category: Minor bugs
Parent: PL-153
Serves: Better tools
Changes: flow transaction recovery

## Current behavior

Found by the PL-153 run and review (2026-12-06). `recovery.log` under `$PLAYOUT_HOME/state/<project>/` grows with no limit.

## Desired behavior

Only the last few hundred lines are kept.

## Definition of done

```gherkin
Scenario: Many recovery events
  Given recovery.log holds 1,000 lines
  When another event is written
  Then the file keeps only the newest lines
```
