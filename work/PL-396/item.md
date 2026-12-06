# PL-396: A killed autopilot run says running forever

Bug
Category: Moderate bugs
Parent: PL-209
Serves: Better tools
Changes: flow autopilot

## Current behavior

Found by the PL-209 run and review (2026-12-06). After an autopilot run is killed, its `run.json` still says `running` (with live lines) forever; nothing marks it stopped on start, even though PL-209 now cleans up its `.drawing/` folder.

## Desired behavior

On start, a run whose process is gone is marked stopped with a plain note.

## Definition of done

```gherkin
Scenario: Start after a killed run
  Given an autopilot run was killed while drawing
  When Playout starts
  Then the run shows as stopped, not running
```
