# PL-015: Layout comment prompt covers toolbar controls

Bug

## Current behavior

While Layout waits for a part selection, the Click any part to comment on it banner can cover Guides and Component library.

## Desired behavior

Leave Guides and Component library reachable during comment selection.

## Definition of done

```gherkin
Scenario: Waiting for part selection
  Given the user activates the Layout comment tool
  When the part selection prompt appears
  Then Guides and Component library remain visible and operable in the toolbar or the narrow-screen menu
```
