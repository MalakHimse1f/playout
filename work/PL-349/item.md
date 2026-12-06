# PL-349: Ready to merge still lists a merged work tree that was removed

Bug
Category: UI/UX
Parent: PL-152
Serves: Better tools
Changes: Review/Ready to merge

## Current behavior

Found by the PL-152 run and review (2026-12-06). After a partial merge whose merged part's work tree was removed by hand, the Ready to merge area still says "Built in its own work tree a and b", listing the removed one.

## Desired behavior

Ready to merge lists only the work trees that still exist and says the merged part is merged.

## Definition of done

```gherkin
Scenario: Removed merged work tree
  Given app merged and its work tree was removed, server did not merge
  When I open Review
  Then Ready to merge says built in its own work tree server, and app is merged
```
