# PL-205: Autopilot and concept writes can follow a symlinked folder out of the concept

Bug

## Current behavior

PL-185 added a real-path check before writing `app/index.html`, but autopilot drawing (`src/server/autopilot.js`) and Ask changes (`src/server/concept-change.js`) write screens, spec.md and previous/ without checking that the target folder's real path is inside the concept folder, so a symlinked folder in the repository could redirect the write. Found by the PL-185 review, 2026-12-05.

## Desired behavior

Every autopilot and concept write checks the real path of its folder first (as store.js and concept-app.js do) and refuses otherwise.

## Definition of done

```gherkin
Scenario: Symlinked screens folder
  Given a concept whose screens folder is a link to a folder outside the project
  When autopilot or an Ask change writes the concept
  Then the write is refused and the outside folder is unchanged
```
