# PL-069: Layout inspector squeezes the canvas at phone width

Bug

## Current behavior

PL-013 runner, 2026-12-04. At phone width the Layout inspector pane leaves the canvas a narrow strip.

## Desired behavior

At phone width the canvas keeps a usable width, with the inspector shown in a way that does not squeeze it.

## Definition of done

```gherkin
Scenario: Inspector open on a phone
  Given Layout is open at phone width with the inspector showing
  When the user looks at the canvas
  Then the canvas is wide enough to read a frame and the inspector is still reachable
```
