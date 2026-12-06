# PL-282: Slice 2's spec counts slice 1's built scenarios as scenarios to build

Bug
Category: Moderate bugs
Parent: PL-132
Serves: Better tools
Changes: Spec/scenarios to build

## Current behavior

Found by the PL-132 run (2026-12-05). After Start next round, slice 2's spec lists slice 1's already-built scenarios among its "scenarios to build" (6 shown where one is new), because starting the round resets the slice assignment.

## Desired behavior

Slice 2's scenarios to build are the ones not built in an earlier slice; built ones are shown as already built, or not at all.

## Definition of done

```gherkin
Scenario: Slice 2 with one new scenario
  Given slice 1 built 5 scenarios
  And slice 2 adds 1 scenario
  When I open slice 2's spec
  Then it lists 1 scenario to build
```
