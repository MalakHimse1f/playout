# PL-515: A killed refactor research run probably also says running forever

Bug
Category: Moderate bugs
Parent: PL-396
Serves: Better tools
Changes: flow refactor research

## Current behavior

Found by the PL-396 run and review (2026-12-06). A refactor research run (src/server/refactor-research.js) that is killed while it runs probably stays saying running on disk: nothing marks it stopped when Playout starts, and only the web card hides it. This is inferred from the code, not tested.

## Desired behavior

When Playout starts, a refactor research run left saying running, with no live Playout on this machine running it, is marked stopped with a plain note, as an autopilot run is since PL-396.

## Definition of done

```gherkin
Scenario: Start after a killed refactor research run
  Given a refactor research run was killed while it ran
  When Playout starts
  Then the run is saved as stopped, not running
```
