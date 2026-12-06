# PL-373: A finished job marks every planned stage done, even stages it only waited before

Bug
Category: Minor bugs
Parent: PL-170
Serves: Better tools
Changes: flow decisions run

## Current behavior

Found by the PL-170 run and review (2026-12-06). In `trackJob` in `src/web/js/state.js`, the web marks every planned stage of a finished job as done, including stages a run only waited before.

## Desired behavior

A stage a run waited before stays not done on the page.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a finished job marks done only what the job reports it ran (each stage's end entry, and the stage it was in when it ended); a stage it waited before, skipped or never reached keeps its not-done state, and the Brief's stage cards for a finished job follow those states instead of the plan.

## Definition of done

```gherkin
Scenario: Range waits before decisions
  Given a range run of ground to decisions waits before decisions
  When the job finishes
  Then the page does not mark decisions done
```
