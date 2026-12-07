# PL-559: When the schedule strip is already at Fit, the Fit button's label states a fact instead of naming its action

Bug
Category: Minor bugs
Parent: PL-550
Serves: Better tools
Changes: Backlog/plan strip

## Current behavior

Found by the PL-550 run and review (2026-12-07). When the schedule strip is already at Fit, its Fit button's accessible label is "The whole plan fits", which states a fact rather than naming what the button does.

## Desired behavior

The Fit button's label names its action at every zoom, for example "Fit the whole plan", and says when the strip is already at Fit, for example by marking the button as unavailable.

## Definition of done

```gherkin
Scenario: The Fit button names its action at Fit
  Given the Plan strip at Fit
  When a screen reader reaches the Fit button
  Then it hears a label that names fitting the whole plan as the action
```
