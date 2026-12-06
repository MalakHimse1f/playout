# PL-258: Slice 1's review shows as the current review in slice 2

Bug
Category: Serious bugs
Parent: PL-135
Serves: Better tools
Changes: Backlog/Review the build

## Current behavior

Found by the PL-135 review (2026-12-05). Slice 1's `review.json` stays in place when the next round starts. In slice 2 the Review page title and headline, the review line under Measured so far, and the Review count in the sidebar all show slice 1's review as if it were the current slice's. (PL-135 only covers the Review page body, which now says nothing is built yet.)

## Desired behavior

Every place that shows a review shows the current slice's review, or none when the current slice has not been reviewed; slice 1's review stays reachable as history.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): a stored review is the current slice's when it was made at or after the current round started (its `at` against the round start, `inSlice` in src/core/sizing.js). One helper, `sliceReview` in src/core/verdicts.js, decides it; the Backlog's file cache (src/web/js/backlog/files.js) and a work order's hand-off read the review through it. No slice number is added to review.json, so reviews written before this change are told apart the same way. A review with no time is not counted as a later slice's.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): slice 1's review.json stays where it is. While slice 2 has no review, the Review page's "Not reviewed yet" box ends with one line, "Slice 1 was reviewed <when>. Open slice 1's review", which opens the kept file in a new tab. Once slice 2 is reviewed, its review is the one shown, and slice 1's verdicts stay in the record with slice 1 (`pastSlices`).

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): a work order's hand-off for an agent in slice 2 also leaves out slice 1's review: no "Last review of the feature" line, and no path to it under the files.

## Definition of done

```gherkin
Scenario: Slice 2 not reviewed yet
  Given slice 1 was reviewed
  And slice 2 has not been reviewed
  When I open the Backlog
  Then the Review page title, the Measured so far review line and the sidebar Review count show no review for slice 2
```
