# PL-068: Wide device column head looks uneven once panned

Bug

## Current behavior

PL-014 runner, 2026-12-04. In a device column wider than the viewport, the device name lines up on the left while Pose and Play stay centred.

## Desired behavior

The device name, Pose and Play line up as one group at every pan position.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the device name, the pose with Play and the notes under them share one width, the pose's existing 320px (or the column, when narrower), so they stick to the view's edge together. A device name longer than 320px in a wider column now ends in an ellipsis at 320px instead of using the column's full width.

## Definition of done

```gherkin
Scenario: Panned wide column
  Given a device column wider than the viewport
  When the user pans sideways across it
  Then the device name, Pose and Play stay aligned as one group
```
