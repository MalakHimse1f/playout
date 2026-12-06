# PL-251: Outcomes says "1 days"

Bug
Category: Minor bugs
Parent: PL-245
Serves: Better tools
Changes: Outcomes/slice size chart

## Current behavior

Found by the PL-245 run (2026-12-05). Outcomes writes "Limit: 1 days" and "slice limit of 1 days".

## Desired behavior

One day is written "1 day"; other amounts keep "days".

## Definition of done

```gherkin
Scenario: A one-day limit
  Given the slice limit is 1 day
  When I open Outcomes
  Then it says "Limit: 1 day"
  And no text says "1 days"
```
