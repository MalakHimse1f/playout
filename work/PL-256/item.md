# PL-256: Records with a round missing its start time split runs and exceptions by different rules

Bug
Category: Minor bugs
Parent: PL-134
Serves: Better tools
Changes: flow slice measurement

## Current behavior

Found by the PL-134 review (2026-12-05). The slice-scoped run list looks only at the last round's start time, while exceptions are treated as belonging to no slice when any earlier round lacks a start time. An old record with mixed start times therefore places runs and exceptions in different slices. The PL-135 review (2026-12-05) found a second case: when the last earlier slice has no `started.at`, the round start reads as 0, so slice 1's builds count as slice 2's and Review the build is offered on an unbuilt slice 2.

## Desired behavior

Runs and exceptions are placed in slices by one rule, also for old records where a round has no start time.

## Definition of done

```gherkin
Scenario: An old record with a round missing its start
  Given round 1 has no start time and round 2 has one
  When Playout measures slice 2
  Then the runs and the exceptions it counts for slice 2 are chosen by the same rule

Scenario: The last earlier slice has no start time
  Given slice 1 was built and has no start time
  And slice 2 has nothing built
  When I open the Backlog
  Then slice 1's builds do not count as slice 2's
```
