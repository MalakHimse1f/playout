# PL-247: The exception history misses exceptions cleared by restores before PL-081

Bug
Category: Minor bugs
Parent: PL-133
Serves: Better tools
Changes: Outcomes/exception list

## Current behavior

Found by the PL-133 review (2026-12-05). Restores made before PL-081 cleared every exception on the record, including earlier slices'. Those exceptions now survive only in the log and in the restore's cleared field, so the project's list of exceptions on Outcomes misses them.

## Desired behavior

The list of exceptions includes exceptions a restore cleared, read from the restore's cleared field, marked with their slice.

## Definition of done

```gherkin
Scenario: An exception cleared by an old restore
  Given a record whose restore before PL-081 cleared slice 1's exception
  When I open Outcomes
  Then the list of exceptions shows slice 1's exception
```
