# PL-483: Comments in writeDemo and undoChange still say a change or Undo interrupted earlier

Bug
Category: Minor bugs
Parent: PL-407
Serves: Better tools
Changes: flow concept change swap

## Current behavior

Found by the PL-407 run and review (2026-12-06). The comments beside the settle calls in writeDemo (src/server/concept-app.js) and undoChange (src/server/concept-change.js) say "a change or Undo interrupted earlier" and leave out Make a demo, which the same settle step also puts back since PL-211.

## Desired behavior

Both comments say a change, Undo or Make a demo interrupted earlier is settled first.

## Definition of done

```gherkin
Scenario: Comments name every step
  Given src/server/concept-app.js and src/server/concept-change.js
  When a reader reads the comments beside the settle calls in writeDemo and undoChange
  Then each names a change, Undo or Make a demo interrupted earlier
```
