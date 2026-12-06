# PL-245: Outcomes says every slice is inside the limit while a slice is over without an exception

Bug
Category: Serious bugs
Parent: PL-133
Serves: Better tools
Changes: Outcomes/Limit exceptions tile

## Current behavior

Found by the PL-133 review (2026-12-05). The "Limit exceptions" tile on Outcomes says "Every slice inside the limit" whenever no exception exists, even when a slice went over the limit without one.

## Desired behavior

The tile says every slice is inside the limit only when no slice is over. When a slice is over without an exception it says how many slices went over and that none has an exception.

## Definition of done

```gherkin
Scenario: An over slice without an exception
  Given slice 2 went over the limit and has no exception
  When I open Outcomes
  Then the Limit exceptions tile says 1 slice went over without an exception
  And it does not say every slice is inside the limit
```
