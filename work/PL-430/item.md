# PL-430: Recovery log lines can be faked by a cloned file name, and a kindless check allows feature files

Bug
Category: Minor bugs
Parent: PL-157
Serves: Better tools
Changes: flow transaction recovery

## Current behavior

Found by the PL-157 run and review (2026-12-06). A cloned transaction's file name goes into `recovery.log` as written, so a newline in it could fake log lines. `refusedName` with no `kind` still allows feature record and log files; both callers pass a kind today.

## Desired behavior

Names are escaped in recovery.log, and a check with no kind refuses every name.

## Definition of done

```gherkin
Scenario: File name with a newline
  Given a cloned transaction names a file whose name holds a newline
  When recovery drops it
  Then recovery.log has one line for it
```
