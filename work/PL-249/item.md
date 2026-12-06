# PL-249: A slice handed off before the team rules counts as over in the tile and table but not in the chart

Bug
Category: Moderate bugs
Parent: PL-245
Serves: Better tools
Changes: Outcomes/slice size chart

## Current behavior

Found by the PL-245 review (2026-12-05). A slice handed off before the team rules were turned on counts as "went over without an exception" in the Limit exceptions tile, the Recent slices table and the bar's hover text, while the chart draws that bar grey with no limit line over it.

## Desired behavior

Every Outcomes surface treats a slice handed off before the team rules the same way: it has no limit, so it is never counted as over.

## Definition of done

```gherkin
Scenario: A slice from before the team rules
  Given slice 1 was handed off before the team rules were turned on
  And it is larger than today's limit
  When I open Outcomes
  Then the tile, the Recent slices table and the bar's hover text do not count it as over
```
