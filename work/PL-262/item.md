# PL-262: Opening a feature can land on a different step than the project page shows

Bug
Category: Moderate bugs
Parent: PL-145
Serves: Better tools
Changes: Feature page/landing step

## Current behavior

Found by the PL-145 run (2026-12-05). Since PL-145 the project page names a feature's step with `currentStep` in `src/core/record.js`, but the feature page still picks the step it opens on by its own rule, so a row that says Visual can open on Decide.

## Desired behavior

Opening a feature lands on the step its project-page row shows, decided by the same function.

## Definition of done

```gherkin
Scenario: Open a feature at Visual
  Given the project page shows a feature at Visual
  When I open the feature
  Then it opens on the Visual step
```
