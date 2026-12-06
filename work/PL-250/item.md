# PL-250: With no slice limit, Outcomes still says every slice is inside the limit

Bug
Category: Minor bugs
Parent: PL-245
Serves: Better tools
Changes: Outcomes/Limit exceptions tile

## Current behavior

Found by the PL-245 run (2026-12-05). When the project sets no slice limit, the Limit exceptions tile still says "Every slice inside the limit".

## Desired behavior

With no limit set, the tile says no slice limit is set instead of claiming slices are inside one.

## Definition of done

```gherkin
Scenario: No slice limit
  Given the project sets no slice limit
  When I open Outcomes
  Then the Limit exceptions tile says no slice limit is set
  And it does not say every slice is inside the limit
```
