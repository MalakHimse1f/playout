# PL-205: Autopilot and concept writes can follow a symlinked folder out of the concept

Bug

## Current behavior

PL-185 added a real-path check before writing `app/index.html`, but autopilot drawing (`src/server/autopilot.js`) and Ask changes (`src/server/concept-change.js`) write screens, spec.md and previous/ without checking that the target folder's real path is inside the concept folder, so a symlinked folder in the repository could redirect the write. Found by the PL-185 review, 2026-12-05.

## Desired behavior

Every autopilot and concept write checks the real path of its folder first (as store.js and concept-app.js do) and refuses otherwise.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): one helper, `writeTarget(root, file)` in `src/server/store.js`, gives the real path to write or refuses. The root is the feature's `autopilot/` folder for every autopilot and Ask-change write, and the concept folder for Make it work (`appTarget` now calls it). The rule is strict and simple: no folder between the root (itself included) and the file may be a link at all, even one that stays inside, so concepts/1/screens cannot point at concepts/2/screens either. The file itself may be a link, because the atomic write renames over it rather than writing through it. An Ask change and Undo check `screens/`, `previous/` and the temp folder before the agent runs, and every write checks again. In autopilot a refused write fails only that concept's drawing; a refused `run.json` fails the run.

## Definition of done

```gherkin
Scenario: Symlinked screens folder
  Given a concept whose screens folder is a link to a folder outside the project
  When autopilot or an Ask change writes the concept
  Then the write is refused and the outside folder is unchanged
```
