# PL-011: Layout check misses a Save button under the device camera

Bug

## Current behavior

The habit tracker’s New habit sheet has a Save button under the inner camera in iPhone Duo Vertical controls. Guides expose it, but the Layout check misses it.

## Desired behavior

Keep controls clear of camera cutouts and flag controls that overlap them.

## Definition of done

```gherkin
Scenario: Reserved region overlaps a control
  Given a shipped device pose has a camera cutout over a control
  When the user runs the Layout check
  Then the result identifies the affected screen, pose and control even with Guides off

Scenario: Habit tracker fixture
  Given the New habit sheet is drawn for iPhone Duo Vertical controls
  When the user views the drawing
  Then Save is clear of the inner camera
```
