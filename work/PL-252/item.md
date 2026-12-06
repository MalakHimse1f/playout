# PL-252: A slice size chart with one bar leaves most of its height empty

Bug
Category: UI/UX
Parent: PL-245
Serves: Better tools
Changes: Outcomes/slice size chart

## Current behavior

Found by the PL-245 run (2026-12-05). With a single slice, the Outcomes slice size chart leaves most of its height empty and the one bar sits squashed near the bottom.

## Desired behavior

A chart with one bar scales so the bar and the limit line use the chart's height, as they do with several bars.

## Definition of done

```gherkin
Scenario: One slice
  Given the project has handed off one slice
  When I open Outcomes
  Then the slice size bar uses most of the chart's height
  And the limit line is drawn at its true height against the bar
```
