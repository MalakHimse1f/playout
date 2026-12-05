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

## Definition of done

```gherkin
Scenario: Feature at Visual
  Given a feature is on the Visual step
  When the user opens the project page
  Then its current dot and label are Visual
```
