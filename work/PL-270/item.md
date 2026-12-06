# PL-270: Open slice 1's review shows raw JSON

Bug
Category: UI/UX
Parent: PL-258
Serves: Better tools
Changes: Backlog/Review the build

## Current behavior

Found by the PL-258 review (2026-12-05). The "Open slice 1's review" link on the Review page opens the review's raw JSON file in a new tab instead of a readable page.

## Desired behavior

The link shows slice 1's review the way the Review page shows a review: headline, verdicts and checks, readable without opening JSON.

## Definition of done

```gherkin
Scenario: Read slice 1's review in slice 2
  Given slice 1 was reviewed and slice 2 is not
  When I choose Open slice 1's review
  Then I see slice 1's headline and verdicts as readable text
  And no raw JSON
```
