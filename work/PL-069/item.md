# PL-069: Layout inspector squeezes the canvas at phone width

Bug

## Current behavior

PL-013 runner, 2026-12-04. At phone width the Layout inspector pane leaves the canvas a narrow strip.

## Desired behavior

At phone width the canvas keeps a usable width, with the inspector shown in a way that does not squeeze it.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the pane in the PL-013 phone screenshot is Layout's page list (the left pane), which opened as a 300px drawer over a 390px canvas; the details pane already sits under the canvas on a phone. On a phone the page list now rises into the details pane's place under the canvas, with no wash over the canvas, so the frames stay readable and scrollable while the list marks the page in view. List, Escape or picking a page closes it. Other steps keep their side drawer; tablet and desktop are unchanged.

## Definition of done

```gherkin
Scenario: Inspector open on a phone
  Given Layout is open at phone width with the inspector showing
  When the user looks at the canvas
  Then the canvas is wide enough to read a frame and the inspector is still reachable
```
