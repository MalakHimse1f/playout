# PL-375: The Platforms fact can't be deferred with I don't know yet

Bug
Category: UI/UX
Parent: PL-171
Serves: Better tools
Changes: Decide/Platforms fact card

## Current behavior

Found by the PL-171 run and review (2026-12-06). Since PL-171 the Platforms fact card lists answers like every other fact card, but it still has no "I don't know yet" row (`!isPlatforms` in `deferRow`).

## Desired behavior

The Platforms card offers I don't know yet like every other fact card.

## Definition of done

```gherkin
Scenario: Defer Platforms
  Given the Platforms card is open
  When I look under its answers
  Then I can choose I don't know yet
```
