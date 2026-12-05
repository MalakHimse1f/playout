# PL-136: Some slice tags say slice 1 until their first update

Bug
Category: Serious bugs
Parent: PL-081
Serves: Better tools
Changes: Feature page/slice tags

## Current behavior

Three placeholders read "slice 1" until they get data: the running total's tag (`bar/tools.js` ~33), the mock's tag, label and empty text (`spec/mock.js` ~52-54), and the "Slice 2" view name when no record is loaded (`backlog/model.js` ~228). Found by the PL-081 run and review, 2026-12-05.

## Desired behavior

Placeholders name the current slice, or no number, from the first paint.

## Definition of done

```gherkin
Scenario: Round 2 first paint
  Given the project is in round 2
  When the page first paints
  Then no tag or label says slice 1
```
