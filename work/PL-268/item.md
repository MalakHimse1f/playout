# PL-268: Slice 2's first review overwrites slice 1's review file

Bug
Category: Moderate bugs
Parent: PL-258
Serves: Better tools
Changes: flow review history

## Current behavior

Found by the PL-258 run and review (2026-12-05). Every slice writes its review to the same `review.json` under `$PLAYOUT_HOME`, so slice 2's first review replaces slice 1's. After that slice 1's review survives only as its verdicts in the record's `pastSlices`, and the "Open slice 1's review" link added by PL-258 would open slice 2's.

## Desired behavior

Each slice's review is kept in its own file, and earlier slices' reviews stay readable after later slices are reviewed.

## Definition of done

```gherkin
Scenario: Slice 2 reviewed
  Given slice 1 was reviewed
  When slice 2 is reviewed
  Then slice 1's full review can still be opened
  And it is not slice 2's review
```
