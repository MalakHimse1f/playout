# PL-444: The spec and the ready check count assumptions differently

Bug
Category: Minor bugs
Parent: PL-219
Serves: Better tools
Changes: Spec/ready check

## Current behavior

Found by the PL-219 run and review (2026-12-06). The spec's "assumed, to confirm" count and the ready check's "N for engineering to confirm" count differ (for example 4 against 21) because they count differently.

## Desired behavior

Both counts use one definition and agree.

## Definition of done

```gherkin
Scenario: Counts agree
  Given a slice has assumptions of several kinds
  When I read the spec and its ready check
  Then both give the same number to confirm
```
