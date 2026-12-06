# PL-253: Runs and cost and Measured so far disagree after slice 1

Bug
Category: Moderate bugs
Parent: PL-134
Serves: Better tools
Changes: Runs and cost/run list

## Current behavior

Found by the PL-134 run (2026-12-05). Since PL-134, Measured so far counts only the current slice, but Runs and cost lists every run of the feature with no way to see one slice. After slice 1 the two never match (for example 2 runs against 0 when slice 2 starts), with nothing saying why.

## Desired behavior

Runs and cost shows which slice each run belongs to and can total the current slice, so its numbers can be matched with Measured so far.

## Definition of done

```gherkin
Scenario: Slice 2 just started
  Given slice 1 used 2 runs
  And slice 2 has none yet
  When I open Runs and cost
  Then the 2 runs are marked as slice 1
  And the current slice's total reads 0 runs, as Measured so far does
```
