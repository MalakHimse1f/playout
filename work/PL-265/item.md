# PL-265: After the next round starts, the project page shows Layout for a slice not laid out again

Bug
Category: Serious bugs
Parent: PL-145
Serves: Better tools
Changes: Project page/feature list

## Current behavior

Found by the PL-145 review (2026-12-05). When the next round starts, the previous slice's layout is kept on the record, so the project page says Layout (Spec for a concept) for the new slice although it has not been laid out. This predates PL-145.

## Desired behavior

The current step reflects the current slice: a new slice shows the step it has actually reached.

## Definition of done

```gherkin
Scenario: Slice 2 just started
  Given slice 1 was laid out and handed off
  And the next round has just started
  When I open the project page
  Then the feature does not show Layout or Spec as its current step
```
