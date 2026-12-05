# PL-019: Gap child can lose the parent order’s pinned context

Bug

## Current behavior

A one-scenario gap child records the parent order and spec version, and inherits the targets. Its own work can start without the evidence and other context pinned to the parent release.

## Desired behavior

Carry the relevant evidence and pinned context from the parent order into the child gap so its work can be judged against the same source.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the gap child inherits the parent release's pinned project profile reference (`profileRef`: revision digest, route, footing line, used entries). Its decisions, layout, plan, work order and hand-off read that revision and its evidence sources, and so do the engineering records read from it. The child does not inherit the parent's component kit pins or playbook pin. It takes the project's current ones, as every new feature does. The owner can still deliberately adopt a newer profile on the child draft through the profile impact review.

## Definition of done

```gherkin
Scenario: Parent context changes later
  Given a released order has pinned evidence and a project profile revision
  When the owner opens a gap and project context later changes
  Then the child’s decisions and work order can still use the parent release’s relevant pinned evidence with its source
```
