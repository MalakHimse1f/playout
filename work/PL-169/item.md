# PL-169: One order file that can't be written stops the whole rebuild

Bug
Category: Serious bugs
Parent: PL-115
Serves: Better tools
Changes: flow order rebuild

## Current behavior

`rebuildOutputs` in `src/server/pipeline.js` ~312 calls the order writer with no catch, so on a fresh checkout one order file that can't be written stops the rebuild for every remaining feature. If a write fails partway (~347), some order files are rewritten and others aren't, and the record of which files Playout wrote isn't saved, so an order later dropped from the plan can stay on disk as if edited by hand. Stale order files carry no mark, so an agent can follow outdated orders without warning. Since PL-115 the review's warning shows the raw system error with the full file path. Found by the PL-115 run and review, 2026-12-05.

## Desired behavior

A failed order write affects only that feature, is shown in plain words, and stale order files are marked as out of date.

## Definition of done

```gherkin
Scenario: Rebuild continues past a failed order
  Given two features with exported orders
  When the rebuild can't write the first feature's order file
  Then the second feature's orders are still rebuilt
  And the first feature shows that its orders are out of date
```
