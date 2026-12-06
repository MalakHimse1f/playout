# PL-440: Required states are checked only for screen scenarios in a slice that is screen work

Bug
Category: Moderate bugs
Parent: PL-219
Serves: Better tools
Changes: flow ready check

## Current behavior

Found by the PL-219 run and review (2026-12-06). Since PL-219 a slice counts as screen work when the brief asks for a screen or the layout has drawings, but the "Required states filled" line still checks only `screen` scenarios, so a system scenario in such a slice skips empty and error coverage.

## Desired behavior

In a slice that is screen work, required states are checked for every scenario the layout shows.

## Definition of done

```gherkin
Scenario: System scenario in a screen slice
  Given a slice's brief asks for a screen and its only scenario is system
  When the ready check runs
  Then the required states line checks that scenario's empty and error states
```
