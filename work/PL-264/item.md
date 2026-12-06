# PL-264: One unreadable feature record breaks the whole project page

Bug
Category: Moderate bugs
Parent: PL-145
Serves: Better tools
Changes: Project page/feature list

## Current behavior

Found by the PL-145 review (2026-12-05). A badly shaped feature record makes the project page fail as a whole instead of only its row. Since PL-145, a hand-edited record missing `slice` or `thin` also does this, because `currentStep` throws on it.

## Desired behavior

A feature whose record cannot be read shows its own row with a short note that its record cannot be read; every other feature still shows.

## Definition of done

```gherkin
Scenario: A record missing fields
  Given one feature's record has no slice field
  When I open the project page
  Then the other features show with their steps
  And that feature's row says its record cannot be read
```
