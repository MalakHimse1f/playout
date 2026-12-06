# PL-454: A demo built before PL-234 keeps the old player until it is rebuilt or changed

Bug
Category: Minor bugs
Parent: PL-234
Serves: Better tools
Changes: Concepts canvas/demo frame

## Current behavior

Found by the PL-234 review (2026-12-06). The player is written into the demo when it is built. A demo built before PL-234 keeps the old player, so canned text on fields and back after going to an earlier screen stay broken there until the demo is rebuilt or changed.

## Desired behavior

An old demo plays with the current player, or Playout says it was built with an older player and offers to rebuild it.

## Definition of done

```gherkin
Scenario: Demo built before PL-234
  Given a demo built before PL-234
  When a person plays a tap with canned text aimed at a field
  Then the field shows the canned text as its value
```
