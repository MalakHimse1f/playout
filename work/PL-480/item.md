# PL-480: Kept change files of concepts an autopilot run replaced stay until the next change or Make a demo

Bug
Category: Minor bugs
Parent: PL-408
Serves: Better tools
Changes: flow concept change

## Current behavior

Found by the PL-408 run and review (2026-12-06). After an autopilot run replaces the concepts, their old kept change files stay under `$PLAYOUT_HOME` until the next change or Make a demo on that concept.

## Desired behavior

An autopilot run that replaces the concepts removes their kept change files.

## Definition of done

```gherkin
Scenario: Autopilot replaces the concepts
  Given concept 2 has a kept change file
  When an autopilot run finishes and replaces the concepts
  Then concept 2 has no kept change file
```
