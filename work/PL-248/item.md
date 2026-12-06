# PL-248: Outcomes loses the Limit exceptions tile once any agent spend is recorded

Bug
Category: Moderate bugs
Parent: PL-245
Serves: Better tools
Changes: Outcomes/Limit exceptions tile

## Current behavior

Found by the PL-245 run and review (2026-12-05). Once any feature has recorded agent spend, the fourth Outcomes tile turns into "Agent spend per slice". The Limit exceptions tile, and with it the sentence about slices that went over without an exception, then appears nowhere.

## Desired behavior

The Limit exceptions tile and its sentence stay visible whether or not agent spend is recorded; spend gets its own place.

## Definition of done

```gherkin
Scenario: Spend recorded and a slice over without an exception
  Given a feature has recorded agent spend
  And slice 2 went over the limit with no exception
  When I open Outcomes
  Then the Limit exceptions tile says 1 slice went over without an exception
  And agent spend per slice is still shown
```
