# PL-145: Project page shows features at Scope or Visual as still deciding

Bug
Category: Serious bugs
Parent: PL-090
Serves: Better tools
Changes: Project page/feature list

## Current behavior

The server's `stepOf` (`src/server/http.js` ~153) has no scope or visual case, so a feature at Scope or Visual sits on the Decide dot and label. Since PL-090 the dots can also drop a skipped step; if `stepOf` returns a step no longer in the list, `indexOf` gives -1 and the dots fall back to Brief (`src/web/js/views/project.js` ~137). No test covers project.js using the server's steps. Found by the PL-090 run and review, 2026-12-05.

## Desired behavior

Each feature's current dot and label match the step it is actually on, including Scope and Visual, and a skipped step falls back to the nearest earlier step.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): one function, `currentStep` in `src/core/record.js` beside `effectiveSteps`, says where a feature is; the server's `stepOf` is gone and the project page's features read `currentStep`. It names the furthest of the feature's own steps its record has reached, so a skipped step is never named and the nearest earlier reached step is. Scope is reached once every decision on the slice's path is chosen; Visual once an agent has proposed directions, even while a decision is still open, because the column says how far the feature has reached.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): `project.js` is unchanged. The server now always names one of the feature's own steps, so the page's fallback to the first dot is never used; the page keeps no second copy of the step rule.

## Definition of done

```gherkin
Scenario: Feature at Visual
  Given a feature is on the Visual step
  When the user opens the project page
  Then its current dot and label are Visual
```
