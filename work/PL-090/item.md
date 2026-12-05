# PL-090: Project page progress dots ignore per-feature stages

Bug

## Current behavior

The project page step dots (src/web/js/views/project.js) use a fixed concept step list, so per-feature steps such as Visual never show. Found by the PL-046 run and review, 2026-12-05.

## Desired behavior

Step dots reflect each feature's actual steps, including Visual when it applies.

## Definition of done

```gherkin
Scenario: Visual step shows in the dots
  Given a feature has the Visual step
  When the user opens the project page
  Then its step dots include Visual
```
