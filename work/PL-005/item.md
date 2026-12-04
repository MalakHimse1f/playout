# PL-005: Standalone walkthrough can hide copy results and share controls

Bug

## Current behavior

Using Tab through the standalone walkthrough or Back from a screen can leave the copy result or share controls outside the visible area.

## Desired behavior

Keep the share controls and copy feedback in view as the user navigates with Tab or Back.

## Definition of done

```gherkin
Scenario: Tab to share
  Given a standalone walkthrough is open at actual size with a scrollable canvas
  When the user tabs to the share controls and copies
  Then the focused controls and the copy result are visible

Scenario: Back from another screen
  Given the user moved to another screen in an actual-size walkthrough
  When the user goes Back and reaches the share controls
  Then the controls are visible and usable
```
