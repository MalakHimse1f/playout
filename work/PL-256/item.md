# PL-256: Records with a round missing its start time split runs and exceptions by different rules

Bug
Category: Minor bugs
Parent: PL-134
Serves: Better tools
Changes: flow slice measurement

## Current behavior

Found by the PL-134 review (2026-12-05). The slice-scoped run list looks only at the last round's start time, while exceptions are treated as belonging to no slice when any earlier round lacks a start time. An old record with mixed start times therefore places runs and exceptions in different slices.

## Desired behavior

Runs and exceptions are placed in slices by one rule, also for old records where a round has no start time.

## Definition of done

```gherkin
Scenario: An old record with a round missing its start
  Given round 1 has no start time and round 2 has one
  When Playout measures slice 2
  Then the runs and the exceptions it counts for slice 2 are chosen by the same rule
```
