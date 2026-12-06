# PL-517: Another Playout starting on the same folder can remove a new autopilot run's marker

Bug
Category: Moderate bugs
Parent: PL-396
Serves: Better tools
Changes: flow autopilot

## Current behavior

Found by the PL-396 run and review (2026-12-06). In the moment between writing autopilot/.running.json and the first save of run.json that says running, another Playout starting on the same folder sees no running run and removes the marker as stale.

## Desired behavior

A marker that names a live Playout on this machine is never removed by another Playout's start, whatever run.json says at that moment.

## Definition of done

```gherkin
Scenario: A new run's marker survives another start
  Given one Playout has just written autopilot/.running.json for a new run
  And run.json does not say running yet
  When another Playout starts on the same folder
  Then autopilot/.running.json is still there
```
