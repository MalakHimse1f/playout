# PL-364: Another export file that can't be written still stops the whole rebuild

Bug
Category: Moderate bugs
Parent: PL-169
Serves: Better tools
Changes: flow order rebuild

## Current behavior

Found by the PL-169 run and review (2026-12-06). Since PL-169 order files are written one by one and a failure affects only that feature. But `rebuildOutputs` in `src/server/pipeline.js` still stops for every remaining feature when another export file of one feature (`spec.md`, `brief.md`, `backlog.json`, `screens.json`) can't be written.

## Desired behavior

Any export file that can't be written affects only its feature, and the feature says which files are out of date in plain words.

## Definition of done

```gherkin
Scenario: spec.md can't be written
  Given two features with exports
  When the rebuild can't write the first feature's spec.md
  Then the second feature's exports are still rebuilt
  And the first feature says spec.md is out of date
```
