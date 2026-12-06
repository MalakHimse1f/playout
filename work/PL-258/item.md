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

## Definition of done

```gherkin
Scenario: Slice 2 not reviewed yet
  Given slice 1 was reviewed
  And slice 2 has not been reviewed
  When I open the Backlog
  Then the Review page title, the Measured so far review line and the sidebar Review count show no review for slice 2
```
