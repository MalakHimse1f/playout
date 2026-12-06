# PL-516: After Stop, autopilot workers keep going and can write run.json over a new run

Bug
Category: Moderate bugs
Parent: PL-396
Serves: Better tools
Changes: flow autopilot

## Current behavior

Found by the PL-396 run and review (2026-12-06). After Stop, an autopilot run's workers keep going in the background and can write run.json late, possibly over a new run that was started right away.

## Desired behavior

After Stop, a run's workers end or their late results are dropped, and nothing they do changes run.json once the run has stopped or a new run has started.

## Definition of done

```gherkin
Scenario: A new run is not overwritten by a stopped one
  Given an autopilot run was stopped while its workers were drawing
  And a new autopilot run was started right away
  When the stopped run's workers finish
  Then run.json still describes the new run
```
