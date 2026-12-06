# PL-447: Decisions on assumption wording that has changed linger and count in the spec version

Bug
Category: Moderate bugs
Parent: PL-219
Serves: Better tools
Changes: flow ready check

## Current behavior

Found by the PL-219 run and review (2026-12-06). Assumption decisions are tied to exact wording. Decisions on wording that has since changed stay in `record.assumptionCalls`, keep counting in the spec version, and `reopen` refuses to clear them.

## Desired behavior

Decisions whose wording no longer exists stop counting in the spec version and can be cleared.

## Definition of done

```gherkin
Scenario: Assumption reworded
  Given an accepted assumption is reworded by a later stage
  When the spec version is worked out
  Then the old decision does not count
```
