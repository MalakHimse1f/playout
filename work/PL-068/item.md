# PL-068: Wide device column head looks uneven once panned

Bug

## Current behavior

PL-014 runner, 2026-12-04. In a device column wider than the viewport, the device name lines up on the left while Pose and Play stay centred.

## Desired behavior

The device name, Pose and Play line up as one group at every pan position.

## Definition of done

```gherkin
Scenario: Panned wide column
  Given a device column wider than the viewport
  When the user pans sideways across it
  Then the device name, Pose and Play stay aligned as one group
```
