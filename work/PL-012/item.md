# PL-012: Layout scenario links can select the wrong device

Bug

## Current behavior

Where each scenario is drawn opens the first frame on the first device, even for a scenario about another device. Other states appear only as text.

## Desired behavior

Let users open the right device and pose for a scenario and reach its other drawn states.

## Definition of done

```gherkin
Scenario: Device-specific scenario
  Given a scenario is drawn for a device that is not first on the canvas
  When the user opens its drawing from the scenario list
  Then the matching device, pose, page and state are selected

Scenario: Scenario spanning states
  Given a scenario appears in multiple drawn states
  When the user follows each listed state
  Then each entry opens its matching frame
```
