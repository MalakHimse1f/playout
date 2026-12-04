# PL-010: Layout check can show a pass for stale drawings

Bug

## Current behavior

After adding a feature device, Layout says the drawing is behind the choices, but the check can pass based on adapted drawings.

## Desired behavior

Show whether the result covers current drawings for the selected feature targets.

## Definition of done

```gherkin
Scenario: Device added after drawing
  Given a device was added after Layout was drawn
  When the user runs the Layout check before redrawing
  Then the result explains that the drawing is stale and does not report a pass for the new device
```
