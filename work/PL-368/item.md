# PL-368: Out-of-date order notes repeat in the log, give one reason for many files, and stay after the orders are cleared

Bug
Category: Minor bugs
Parent: PL-169
Serves: Better tools
Changes: flow order rebuild

## Current behavior

Found by the PL-169 run and review (2026-12-06). The plain-words note is added to the log on every export and every copy while a file stays blocked. The review's `why` uses only the first failed file's reason when several files failed for different reasons. If the plan is cleared, `writeOrders` returns early and leaves the old marks, so the Spec still says orders are out of date.

## Desired behavior

The log notes a blocked file once until it changes, each failed file keeps its own reason, and clearing the plan clears the marks.

## Definition of done

```gherkin
Scenario: Plan cleared
  Given a feature has an out-of-date order file
  When its plan is cleared
  Then the Spec no longer says its orders are out of date
```
