# PL-526: A stopped run's stages show "Not run" or "waiting" instead of stopped

Bug
Category: Minor bugs
Parent: PL-373
Serves: Better tools
Changes: Concept/Brief stage cards

## Current behavior

Found by the PL-373 run and review (2026-12-06). A job has no "stopped" stage state: when a run is stopped, the stage it was in and the stages it never reached stay "waiting", so the Brief's stage cards for a stopped run say "Not run" or "waiting", as if nothing had happened.

## Desired behavior

The stage a run was in when it was stopped shows as stopped, and the stages it never reached show as idle.

## Definition of done

```gherkin
Scenario: A stopped run's stage cards say it was stopped
  Given a Ground to Decisions run is in Facts
  When the person stops the run
  Then the Brief's Facts card says stopped
  And the Decisions card shows idle, not waiting
```
