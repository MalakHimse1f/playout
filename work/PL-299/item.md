# PL-299: A malformed backlog link shows a second error row in Backlog questions

Bug
Category: UI/UX
Parent: PL-166
Serves: Better tools
Changes: Decide/backlog questions list

## Current behavior

Found by the PL-166 review (2026-12-05). Since PL-166 a malformed item ID shows a problem line on its decision, but Decide still requests the item from the server (which answers 400) and shows a second error row in the left "Backlog questions" list.

## Desired behavior

A malformed link is not requested and shows only its problem line.

## Definition of done

```gherkin
Scenario: A link with a bad item ID
  Given a decision links item ID PL-xx
  When I open Decide
  Then the decision shows its problem line
  And the Backlog questions list shows no error row for it
```
