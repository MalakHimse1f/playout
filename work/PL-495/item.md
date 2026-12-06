# PL-495: The focused autopilot row shows no focus ring when Agent activity opens from a click

Bug
Category: Minor bugs
Parent: PL-237
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-237 run and review (2026-12-06). When the Agent activity panel opens from a mouse click on the Brief's "Show in Agent activity", focus is put on the autopilot row from code after a click, so the browser draws no focus ring and nothing shows which row has focus.

## Desired behavior

The autopilot row shows that it has focus however the panel was opened.

## Definition of done

```gherkin
Scenario: Focus ring after a click
  Given autopilot is running
  When the person clicks "Show in Agent activity"
  Then the autopilot row in Agent activity shows a focus ring
```
